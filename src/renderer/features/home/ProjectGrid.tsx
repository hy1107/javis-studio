import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

export interface ProjectStats {
  tabs: number;
  nodes: number;
  refs: number;
  todo?: number;
  papers?: number;
  read?: number;
  status?: { plan?: number; ready?: number; done?: number };
}

export interface ProjectSummary {
  id: string;
  name?: string;
  topic?: string;
  nlm?: string;
  slideLink?: { u?: string; t?: string; date?: string };
  tabs?: Array<{ id: string }>;
  createdAt?: number;
  updatedAt?: number;
}

export interface BackupInfo {
  enabled?: boolean;
  dir?: string;
  projects?: Record<string, { last?: number }>;
}

export interface TrashItem {
  id: string;
  name: string;
  nodes: number;
  refs: number;
  deletedAt: number;
  expiresAt: number;
}

export interface ProjectGridProps {
  projects: ProjectSummary[];
  stats: Record<string, ProjectStats>;
  backup: BackupInfo | null;
  local: boolean;
  formatWhen: (ts: number) => string;
}

export interface TrashSectionProps {
  items: TrashItem[];
  formatWhen: (ts: number) => string;
}

function PaperIcon() {
  return (
    <svg
      className="ic"
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}

export function ProjectGrid({ projects, stats, backup, local, formatWhen }: ProjectGridProps) {
  if (!projects.length) {
    return (
      <div className="hempty">
        <h2>開始你的第一個論文專案</h2>
        <p>
          每個專案底下可以分章節頁籤，每個頁籤是一張泡泡流程圖。建立專案後，也可以在專案裡匯入 draw.io
          流程圖或 md 文件。
        </p>
        <div className="act">
          <button className="pri" id="e-new">建立新專案</button>
          <button id="e-imp">從備份還原</button>
          <button id="e-sample">載入範例</button>
        </div>
      </div>
    );
  }

  const bkOn = !!(backup && backup.enabled && backup.dir);

  return (
    <div className="pgrid">
      {projects.map(p => {
        const tabCount = (p.tabs || []).length;
        const s: ProjectStats = stats[p.id] || {
          tabs: tabCount,
          nodes: 0,
          refs: 0,
          todo: 0,
          status: { plan: tabCount, ready: 0, done: 0 },
        };
        const st = s.status || {};
        const done = st.done || 0;
        const ready = st.ready || 0;
        const plan = st.plan || 0;
        const tot = Math.max(1, plan + ready + done);
        const bp = backup?.projects?.[p.id];
        const title = p.name || '未命名專案';
        const lastEdit = p.updatedAt || p.createdAt || 0;

        return (
          <article
            key={p.id}
            className="pc"
            tabIndex={0}
            data-open={p.id}
            aria-label={'打開 ' + title}
          >
            <h2>{title}</h2>
            {p.topic && <p className="tp">{p.topic}</p>}
            {p.nlm && (
              <a className="pslide nlc" href={p.nlm} target="_blank" rel="noopener">
                NotebookLM ↗
              </a>
            )}
            {p.slideLink?.u && (
              <a
                className="pslide"
                href={p.slideLink.u}
                target="_blank"
                rel="noopener"
                title={p.slideLink.t || ''}
              >
                📊 進度簡報{p.slideLink.date ? '・' + p.slideLink.date : ''} ↗
              </a>
            )}
            <div className="ct">
              <span><b>{s.tabs}</b> 個頁籤</span>
              <span><b>{s.nodes}</b> 個泡泡</span>
              <span><b>{s.refs}</b> 篇文獻</span>
            </div>
            {local && (
              <button
                className="ghost"
                data-shelf={p.id}
                style={{
                  alignSelf: 'flex-start',
                  minHeight: 30,
                  padding: '2px 10px',
                  fontSize: 13,
                  display: 'inline-flex',
                  gap: 6,
                  alignItems: 'center',
                }}
              >
                <PaperIcon />
                {s.papers ? `論文 ${s.papers} 篇 · 已讀 ${s.read || 0}` : '加入論文 PDF'}
              </button>
            )}
            <div
              className="prog"
              role="img"
              aria-label={`已完成 ${done} 節，可以寫了 ${ready} 節，規劃中 ${plan} 節`}
            >
              <i className="pd" style={{ width: `${(done / tot) * 100}%` }} />
              <i className="pr" style={{ width: `${(ready / tot) * 100}%` }} />
            </div>
            <div className="pl">
              <span><i className="k" style={{ background: 'var(--ok)' }} />已完成 {done}</span>
              <span><i className="k" style={{ background: '#c9b27a' }} />可以寫了 {ready}</span>
              <span><i className="k" style={{ background: 'var(--ln2)' }} />規劃中 {plan}</span>
            </div>
            {!!s.todo && <span className="todo-b">待辦 {s.todo} 項</span>}
            <div className="pf">
              <span>最後編輯：{formatWhen(lastEdit) || '—'}</span>
              {!bkOn ? (
                <span className="bk no">未開啟自動備份</span>
              ) : bp?.last ? (
                <span className="bk">備份：{formatWhen(bp.last)}</span>
              ) : (
                <span className="bk no">尚未備份</span>
              )}
            </div>
            <button className="pm" data-menu={p.id} aria-label="更多動作" title="更多動作">
              ⋯
            </button>
          </article>
        );
      })}
    </div>
  );
}

export function TrashSection({ items, formatWhen }: TrashSectionProps) {
  if (!items.length) return null;
  const now = Date.now();
  return (
    <div className="hsec">
      <h3>最近刪除（{items.length}）</h3>
      <p className="hint" style={{ margin: '-4px 0 6px' }}>
        刪除的專案會保留 30 天，之後自動清掉。
      </p>
      {items.map(t => (
        <div key={t.id} className="trow">
          <span className="n">
            {t.name}
            <span className="hint">　{t.nodes} 個泡泡 · {t.refs} 篇文獻</span>
          </span>
          <span className="hint">
            {formatWhen(t.deletedAt)}刪除 · 還剩 {Math.max(0, Math.ceil((t.expiresAt - now) / 864e5))} 天
          </span>
          <button data-untrash={t.id}>救回</button>
        </div>
      ))}
    </div>
  );
}

export function createHomeProjectGridRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: ProjectGridProps | null) => {
    if (!container || !props) {
      if (activeRoot) {
        activeRoot.unmount();
        activeRoot = null;
        activeContainer = null;
      }
      return;
    }
    if (activeContainer !== container) {
      if (activeRoot) activeRoot.unmount();
      activeContainer = container;
      activeRoot = createRoot(container);
    }
    flushSync(() => {
      activeRoot?.render(<ProjectGrid {...props} />);
    });
  };
}

export function createHomeTrashRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: TrashSectionProps | null) => {
    if (!container || !props || !props.items.length) {
      if (activeRoot) {
        activeRoot.unmount();
        activeRoot = null;
        activeContainer = null;
      }
      return;
    }
    if (activeContainer !== container) {
      if (activeRoot) activeRoot.unmount();
      activeContainer = container;
      activeRoot = createRoot(container);
    }
    flushSync(() => {
      activeRoot?.render(<TrashSection {...props} />);
    });
  };
}
