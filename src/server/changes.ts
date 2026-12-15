import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * 資料變更通知：讓 Claude（MCP）改了資料之後，開著的畫面知道要重新載入，
 * 也讓畫面裡的舊資料不會蓋掉 Claude 剛寫入的內容。
 *
 * 每一種資料用一個 key：`teaching`、`ideas`、`ms:<專案 id>`。
 * - rev：每次寫入都加一（起始值用時間，App 重開後也不會變小）。
 * - agentRev：最後一次由 Claude 寫入時的 rev。畫面送出的 `_rev` 比它小，代表畫面還沒看過 Claude 的修改。
 */
export type ChangeSource = 'ui' | 'agent';

export interface ChangeEvent {
  key: string;
  rev: number;
  by: ChangeSource;
  at: number;
}

export interface ChangeHub {
  rev(key: string): number;
  /** 畫面送來的 `_rev` 是否已經過時（Claude 在那之後改過） */
  isStale(key: string, seenRev: unknown): boolean;
  bump(key: string, by: ChangeSource): number;
  subscribe(listener: (ev: ChangeEvent) => void): () => void;
  /** GET /api/changes：Server-Sent Events */
  stream(req: IncomingMessage, res: ServerResponse): void;
  close(): void;
}

export function createChangeHub(options?: { heartbeatMs?: number; now?: () => number }): ChangeHub {
  const now = options?.now || Date.now;
  const base = now();
  const revs = new Map<string, number>();
  const agentRevs = new Map<string, number>();
  const listeners = new Set<(ev: ChangeEvent) => void>();
  const streams = new Set<ServerResponse>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const rev = (key: string) => revs.get(key) ?? base;

  function bump(key: string, by: ChangeSource): number {
    const n = rev(key) + 1;
    revs.set(key, n);
    if (by === 'agent') agentRevs.set(key, n);
    const ev: ChangeEvent = { key, rev: n, by, at: now() };
    for (const l of listeners) {
      try { l(ev); } catch { /* 單一訂閱者出錯不影響其他人 */ }
    }
    return n;
  }

  function isStale(key: string, seenRev: unknown): boolean {
    const a = agentRevs.get(key);
    if (a === undefined) return false;
    // 舊版畫面不會送 _rev：維持原本行為，不擋
    if (typeof seenRev !== 'number' || !Number.isFinite(seenRev)) return false;
    return seenRev < a;
  }

  function subscribe(listener: (ev: ChangeEvent) => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  // 連線已關（例如畫面重新載入）時不能再寫，否則 ServerResponse 會丟出沒人接的 error，讓整個 App 結束
  const safeWrite = (res: ServerResponse, chunk: string) => {
    if (res.destroyed || res.writableEnded) return;
    try { res.write(chunk); } catch { /* 連線剛好斷了 */ }
  };

  function stream(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    safeWrite(res, ': javis\n\n');
    streams.add(res);
    const off = subscribe(ev => safeWrite(res, `data: ${JSON.stringify(ev)}\n\n`));
    const done = () => { off(); streams.delete(res); };
    req.on('close', done);
    res.on('close', done);
    res.on('error', done);
    req.on('error', done);
    if (!timer) {
      timer = setInterval(() => { for (const s of streams) safeWrite(s, ': ping\n\n'); }, options?.heartbeatMs ?? 25000);
      timer.unref?.();
    }
  }

  function close() {
    if (timer) clearInterval(timer);
    timer = null;
    for (const s of streams) { try { s.end(); } catch { /* 已關 */ } }
    streams.clear();
    listeners.clear();
  }

  return { rev, isStale, bump, subscribe, stream, close };
}
