import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Button, ProgressBar, Select, Textarea } from '../../ui/index.ts';

export interface ReaderProgressProps {
  pages: number;
  progressPct: number;
  transLabel: string;
  state: string;
  doneCount: number;
  targetCount: number;
  hasFailed: boolean;
  errorText: string;
  rangeMode: string;
  rangePages: string;
}

export interface ReaderNoteCard {
  id: string;
  page: number;
  kind?: string;
  b?: string | number;
  color: number;
  text: string;
  aiHtml?: string;
  note: string;
  groupTitle: string | null;
  showGroupHeader: boolean;
  groupCollapsed: boolean;
  groupCount: number;
}

export interface ReaderChatMessage {
  role: 'u' | 'a';
  page?: number;
  quote?: string;
  text: string;
  aiHtml?: string;
}

export type ReaderSideProps =
  | {
      mode: 'pdf';
      page: number;
      totalPages: string | number;
      hasPdf: boolean;
      hasPdfJs: boolean;
    }
  | {
      mode: 'notes';
      isBook: boolean;
      hasCurrentChapter: boolean;
      scope: string;
      multiGroup: boolean;
      allCollapsed: boolean;
      totalHighlights: number;
      allCount: number;
      filter: string;
      colorFilters: Array<{ index: number; label: string; count: number }>;
      noteCount: number;
      stickyCount: number;
      cards: ReaderNoteCard[];
    }
  | {
      mode: 'chat';
      isBook: boolean;
      busy: boolean;
      hasClaude: boolean;
      quote: { page: number; text: string } | null;
      messages: ReaderChatMessage[];
    };

const NOTE_COLORS = ['#e2c76a', '#9cc3a4', '#98b2cc', '#d99aa7', '#e3a671', '#b39bd0'];

export function ReaderProgressBar({
  pages,
  progressPct,
  transLabel,
  state,
  doneCount,
  targetCount,
  hasFailed,
  errorText,
  rangeMode,
  rangePages,
}: ReaderProgressProps) {
  return (
    <>
      <span>{pages} 頁</span>
      <ProgressBar
        value={state === 'none' && !doneCount ? 0 : progressPct}
        label={transLabel}
        style={{ width: 240 }}
      />
      {state === 'running' ? (
        <Button size="xs" data-tp="pause">暫停翻譯</Button>
      ) : state === 'error' ? (
        <>
          <span>{errorText}</span>
          <Button size="xs" data-tp="start">再試一次</Button>
        </>
      ) : state === 'none' || doneCount < targetCount ? (
        hasFailed ? (
          <Button size="xs" data-tp="retry">重試失敗的頁面</Button>
        ) : (
          <Button size="xs" data-tp="start">{doneCount && state !== 'none' ? '繼續翻譯' : '開始翻譯'}</Button>
        )
      ) : null}
      {state !== 'running' && (
        <>
          <span>範圍</span>
          <Select
            id="rdRange"
            selectSize="sm"
            autoWidth
            aria-label="翻譯範圍"
            style={{ minHeight: 28, padding: '1px 6px', fontSize: 12 }}
            defaultValue={rangeMode}
          >
            <option value="all">全文</option>
            <option value="body">正文（到參考文獻為止）</option>
            <option value="pages">{rangeMode === 'pages' ? `第 ${rangePages} 頁` : '指定頁…'}</option>
          </Select>
        </>
      )}
    </>
  );
}

export function ReaderSideView(props: ReaderSideProps) {
  if (props.mode === 'pdf') {
    return (
      <>
        <div className="pdfbar">
          <button data-pg="-1" aria-label="上一頁">‹</button>
          <span id="pdfNo">第 {props.page} / {props.totalPages} 頁</span>
          <button data-pg="1" aria-label="下一頁">›</button>
          <span className="sp" />
          <button data-pg="sync" title="左邊的譯文跳到這一頁">譯文跳到這頁</button>
        </div>
        {props.hasPdf ? (
          <div className="pdfwrap">
            <canvas id="pdfCv" />
            <div id="pdfHl" />
          </div>
        ) : (
          <p className="hint" style={{ padding: 16 }}>
            {props.hasPdfJs ? 'PDF 載入中…' : '無法顯示 PDF。'}
          </p>
        )}
      </>
    );
  }

  if (props.mode === 'notes') {
    return (
      <>
        <div className="nbar">
          {props.isBook && props.hasCurrentChapter && (
            <div className="seg">
              <button data-nsc="ch" className={props.scope === 'ch' ? 'on' : ''}>本章</button>
              <button data-nsc="all" className={props.scope !== 'ch' ? 'on' : ''}>整本</button>
            </div>
          )}
          <span style={{ flex: 1 }} />
          {props.isBook && props.multiGroup && (
            <button data-ncall="1">{props.allCollapsed ? '全部展開' : '全部收合'}</button>
          )}
          <button data-nexp="1" disabled={!props.totalHighlights}>匯出 Markdown</button>
        </div>

        <div className="chips">
          <button data-nf="all" className={props.filter === 'all' ? 'on' : ''}>
            全部 {props.allCount}
          </button>
          {props.colorFilters.map(c => (
            <button
              key={c.index}
              data-nf={String(c.index)}
              className={props.filter === String(c.index) ? 'on' : ''}
            >
              {c.label} {c.count}
            </button>
          ))}
          <button data-nf="note" className={props.filter === 'note' ? 'on' : ''}>
            有筆記 {props.noteCount}
          </button>
          <button data-nf="pn" className={props.filter === 'pn' ? 'on' : ''}>
            便利貼 {props.stickyCount}
          </button>
        </div>

        <div className="nlist">
          {props.cards.length === 0 ? (
            <p className="hint">
              {props.allCount > 0
                ? '沒有符合的筆記。'
                : '選取一段文字，就可以用螢光筆劃線或加筆記；每頁上方的「＋ 筆記」可以寫這一頁的便利貼。'}
            </p>
          ) : (
            props.cards.map(h => {
              const isPn = h.kind === 'pn';
              const accent = isPn ? '#b07a5c' : (NOTE_COLORS[h.color] || NOTE_COLORS[0]);
              const style = { '--nc': accent } as CSSProperties;
              return (
                <div key={h.id}>
                  {h.showGroupHeader && h.groupTitle !== null && (
                    <button
                      className={'ngh' + (h.groupCollapsed ? ' off' : '')}
                      data-ncol={h.groupTitle}
                    >
                      <span className="ar">{h.groupCollapsed ? '▸' : '▾'}</span>
                      {h.groupTitle}
                      <span className="n">{h.groupCount}</span>
                    </button>
                  )}
                  {!h.groupCollapsed && (
                    <div className="ncard" style={style}>
                      <div className="meta">
                        <span>第 {h.page} 頁</span>
                        {isPn && <span>便利貼</span>}
                        {h.kind === 'ai' && <span>AI 回答</span>}
                        {h.b === 'o' && <span>劃在原文</span>}
                        <span style={{ flex: 1 }} />
                        <button
                          className="ghost"
                          data-go={h.id}
                          style={{ minHeight: 24, padding: '0 8px', fontSize: 12 }}
                        >
                          跳到這裡
                        </button>
                      </div>
                      {!isPn && (
                        h.kind === 'ai' && h.aiHtml ? (
                          <div className="q" dangerouslySetInnerHTML={{ __html: h.aiHtml }} />
                        ) : (
                          <div className="q">「{h.text}」</div>
                        )
                      )}
                      <Textarea
                        textareaSize="sm"
                        data-nt={h.id}
                        rows={2}
                        placeholder={isPn ? '這一頁的筆記' : '筆記'}
                        defaultValue={h.note}
                      />
                      <div className="row" style={{ marginTop: 4 }}>
                        <button className="ghost danger" data-nd={h.id}>刪除</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </>
    );
  }

  return (
    <div className="chat">
      <div className="msgs" id="msgs">
        {props.messages.length === 0 ? (
          <p className="hint">
            選取左邊的一段文字按「問 AI」，或直接在下面輸入問題。Claude 會根據
            {props.isBook ? '這本書' : '這篇論文'}回答，{props.isBook ? '書裡' : '論文'}沒寫的會直接說沒寫。
          </p>
        ) : (
          props.messages.map((m, i) =>
            m.role === 'u' ? (
              <div key={i} className="cmsg u">
                {m.quote && <div className="qt">第 {m.page} 頁：「{m.quote}」</div>}
                {m.text}
              </div>
            ) : (
              <div key={i} className="cmsg a">
                <div dangerouslySetInnerHTML={{ __html: m.aiHtml || '' }} />
                <div className="row" style={{ marginTop: 4 }}>
                  <button className="ghost" data-cp={i}>複製</button>
                  <button className="ghost" data-sv={i}>存成筆記</button>
                </div>
              </div>
            )
          )
        )}
        {props.busy && (
          <div className="cmsg a" id="aiLive">
            <span className="hint">思考中…</span>
          </div>
        )}
      </div>

      <div className="ask">
        {props.quote && (
          <div className="qchip">
            第 {props.quote.page} 頁：「{props.quote.text}」
            <button id="qx" aria-label="移除引用">×</button>
          </div>
        )}
        <Textarea
          id="askIn"
          textareaSize="sm"
          placeholder={
            props.quote
              ? '針對這段想問什麼？例：這個公式在算什麼？'
              : '例：這篇的主要貢獻是什麼？和 SASRec 差在哪？'
          }
          disabled={props.busy}
        />
        <div className="row" style={{ marginTop: 6 }}>
          <button className="pri" id="askGo" disabled={props.busy || !props.hasClaude}>
            送出
          </button>
          {!props.hasClaude && (
            <span className="hint">需要 Claude Code（右上角齒輪「設定」）</span>
          )}
          <span className="hint">⌘Enter 送出</span>
          {props.messages.length > 0 && (
            <>
              <span style={{ flex: 1 }} />
              <button className="ghost" id="askClr">清除對話</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function createReaderProgressRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: ReaderProgressProps | null) => {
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
      activeRoot?.render(<ReaderProgressBar {...props} />);
    });
  };
}

export function createReaderSideRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: ReaderSideProps | null) => {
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
      activeRoot?.render(<ReaderSideView {...props} />);
    });
  };
}
