import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Badge, Button, SectionHeader } from '../../ui/index.ts';

export interface IdeaReadingItem {
  title?: string;
  authors?: string;
  year?: string | number;
  venue?: string;
  link?: string;
  why?: string;
  done?: boolean;
}

export interface IdeaLocalRef {
  pid?: string;
  rid: string;
  title?: string;
  project?: string;
  book?: boolean;
}

export interface IdeaClip {
  text: string;
  from?: string;
  page?: number | string;
}

export interface IdeaItem {
  id: string;
  title?: string;
  desc?: string;
  st: string;
  tags?: string[];
  src?: { kind?: string; text?: string };
  rq?: { bg?: string; gap?: string; q?: string; contrib?: string };
  notes?: string;
  clips?: IdeaClip[];
  local?: IdeaLocalRef[];
  reading?: IdeaReadingItem[];
  pid?: string;
  project?: string;
  crit?: string;
  critAt?: number;
}

export interface IdeasBoardProps {
  loaded: boolean;
  ideas: IdeaItem[];
  statusLabels: Record<string, string>;
  projectNames: Record<string, string>;
  truncate: (text: string, max: number) => string;
}

export interface IdeaDetailProps {
  idea: IdeaItem;
  statusLabels: Record<string, string>;
  sourceLabels: Record<string, string>;
  canvasProjectName: string | null;
  linkedProjectExists: boolean;
  hasClaude: boolean;
  critHtml: string;
  critWhen: string;
  matchedInLib: Array<{ pid: string; rid: string } | null>;
  truncate: (text: string, max: number) => string;
}

const BOARD_COLUMNS = ['idea', 'eval', 'plan'] as const;

const RQ_FIELDS: ReadonlyArray<readonly [keyof NonNullable<IdeaItem['rq']>, string, string]> = [
  ['bg', '背景', '這個領域現在怎麼做、為什麼重要'],
  ['gap', '研究缺口', '現有研究還做不到或沒注意到什麼'],
  ['q', '研究問題', 'RQ1、RQ2…'],
  ['contrib', '預期貢獻', '做完之後能帶來什麼'],
];

export function IdeasBoard({ loaded, ideas, statusLabels, projectNames, truncate }: IdeasBoardProps) {
  if (!loaded) {
    return (
      <div className="hsec2">
        <SectionHeader level="section" title="點子與規劃" />
        <p className="hint">載入中…</p>
      </div>
    );
  }

  const byStatus = (s: string) => ideas.filter(x => x.st === s);
  const doneList = byStatus('done');
  const parkList = byStatus('park');
  const rest = [...doneList, ...parkList];

  return (
    <div className="hsec2 ids">
      <SectionHeader level="section" title="點子與規劃" count={`${ideas.length} 個`} />
      <input
        id="idQ"
        className="idq"
        placeholder="想到新論文的點子？打一句話按 Enter 存起來"
        maxLength={200}
      />
      <div className="idb">
        {BOARD_COLUMNS.map(s => {
          const items = byStatus(s);
          return (
            <div key={s} className="idcol" data-idcol={s}>
              <div className="idh">
                {statusLabels[s] || s}
                <span>{items.length}</span>
              </div>
              {items.length === 0 ? (
                <p className="hint idph">拖到這裡</p>
              ) : (
                items.map(x => (
                  <div key={x.id} className="idc" draggable data-idea={x.id} tabIndex={0}>
                    <b>{x.title || '（沒有標題）'}</b>
                    {x.desc && <div className="hint">{truncate(x.desc, 70)}</div>}
                    <div className="idm">
                      {(x.tags || []).map((t, idx) => (
                        <Badge key={idx} tone="neutral" className="idt">{t}</Badge>
                      ))}
                      {(x.reading || []).length > 0 && (
                        <span className="hint">閱讀 {(x.reading || []).length}</span>
                      )}
                      {x.pid && <span className="hint">有流程圖</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>
      {rest.length > 0 && (
        <details className="idrest">
          <summary>已開專案 {doneList.length}・先放著 {parkList.length}</summary>
          <div className="idrl">
            {rest.map(x => {
              const projName = x.project ? projectNames[x.project] : '';
              return (
                <button key={x.id} className="tcl" data-idea={x.id}>
                  <span className="tclb">
                    <b>{x.title}</b>
                    <span className="hint">
                      {statusLabels[x.st] || x.st}
                      {projName ? '・' + projName : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}

export function IdeaDetailPage({
  idea: x,
  statusLabels,
  sourceLabels,
  canvasProjectName,
  linkedProjectExists,
  hasClaude,
  critHtml,
  critWhen,
  matchedInLib,
  truncate,
}: IdeaDetailProps) {
  const rq = x.rq || {};
  const clips = x.clips || [];
  const localRefs = x.local || [];
  const reading = x.reading || [];

  return (
    <div className="hw idp">
      <Button variant="ghost" data-ia="back">‹ 回到主頁</Button>
      <div className="idph2">
        <input id="iT" className="idti" defaultValue={x.title || ''} placeholder="論文點子的標題" />
        <select id="iS" aria-label="狀態" defaultValue={x.st}>
          {Object.entries(statusLabels).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {x.st === 'done' && linkedProjectExists ? (
          <Button data-ia="goproj">打開專案</Button>
        ) : (
          <Button variant="primary" data-ia="up">升級成專案</Button>
        )}
        <Button data-ia="nlm">NotebookLM</Button>
        <Button variant="danger" className="ghost" data-ia="del">刪除</Button>
      </div>

      <div className="grid2 idmeta">
        <div>
          <label htmlFor="iD">一句話描述</label>
          <textarea id="iD" rows={2} placeholder="這篇想做什麼" defaultValue={x.desc || ''} />
        </div>
        <div>
          <label htmlFor="iG">標籤（用逗號分開）</label>
          <input id="iG" defaultValue={(x.tags || []).join('、')} placeholder="例：推薦系統、LLM" />
          <label htmlFor="iK">來源</label>
          <div className="row" style={{ margin: 0, flexWrap: 'nowrap' }}>
            <select id="iK" style={{ width: 150 }} defaultValue={x.src?.kind || ''}>
              {Object.entries(sourceLabels).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <input id="iKs" defaultValue={x.src?.text || ''} placeholder="例：讀 Kang 2018 時想到" />
          </div>
        </div>
      </div>

      <div className="idgrid">
        <div>
          <section className="ids2">
            <div className="idsh">
              <h3>研究問題</h3>
              <span style={{ flex: 1 }} />
              {hasClaude && (
                <>
                  <button data-ia="ai-rq">請 Claude 寫成研究問題</button>
                  <button data-ia="ai-crit">請 Claude 挑毛病</button>
                </>
              )}
            </div>
            {RQ_FIELDS.map(([k, label, placeholder]) => (
              <div key={k}>
                <label htmlFor={'iq-' + k}>{label}</label>
                <textarea
                  id={'iq-' + k}
                  data-rq={k}
                  rows={3}
                  placeholder={placeholder}
                  defaultValue={rq[k] || ''}
                />
              </div>
            ))}
            {x.crit && (
              <details className="msai" open>
                <summary>Claude 的質疑（{critWhen}）</summary>
                <div dangerouslySetInnerHTML={{ __html: critHtml }} />
              </details>
            )}
          </section>

          <section className="ids2">
            <div className="idsh"><h3>流程設計</h3></div>
            {canvasProjectName !== null ? (
              <>
                <p>
                  已有流程圖：{canvasProjectName}。用你熟悉的泡泡畫資料、方法、模型和產出；升級成專案時會變成第一個頁籤。
                </p>
                <div className="row">
                  <button className="pri" data-ia="canvas">打開流程圖</button>
                </div>
              </>
            ) : (
              <>
                <p className="hint">
                  用泡泡流程圖畫出資料、方法、模型和產出。升級成專案時，這張圖會變成專案的第一個頁籤。
                </p>
                <div className="row">
                  <button className="pri" data-ia="canvas">開始畫流程圖</button>
                </div>
              </>
            )}
          </section>

          <section className="ids2">
            <div className="idsh"><h3>筆記</h3></div>
            <textarea
              id="iN"
              rows={5}
              placeholder="想法、可能的資料來源、要問老師的事"
              defaultValue={x.notes || ''}
            />
            {clips.length > 0 ? (
              <div className="idcl">
                {clips.map((c, i) => (
                  <div key={i} className="idclp">
                    <div>「{c.text}」</div>
                    <div className="hint">
                      {c.from || ''}{c.page ? '・p.' + c.page : ''}
                      <button className="ghost" data-iclip={i} aria-label="移除">×</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="hint">讀論文或書時選取一段文字，按「存成點子」，會出現在這裡。</p>
            )}
          </section>
        </div>

        <aside>
          <section className="ids2">
            <div className="idsh"><h3>相關閱讀</h3></div>
            <div className="row" style={{ marginTop: 0 }}>
              <button data-ia="local">從我的文獻找</button>
              {hasClaude && <button className="pri" data-ia="web">請 Claude 上網找</button>}
            </div>
            <p className="hint">上網找會用 Claude 額度，大約 2–5 分鐘。</p>
            {localRefs.length > 0 && (
              <>
                <div className="idsub">你已經有的</div>
                {localRefs.map((l, idx) => (
                  <button
                    key={idx}
                    className="tcl"
                    data-ibook={l.book ? l.rid : undefined}
                    data-hp={!l.book && l.pid ? `${l.pid}|${l.rid}` : undefined}
                  >
                    <span className="tclb">
                      <b>{l.title}</b>
                      <span className="hint">{l.book ? '書櫃' : (l.project || '')}</span>
                    </span>
                  </button>
                ))}
              </>
            )}
            {reading.length > 0 && (
              <>
                <div className="idsub">閱讀清單（{reading.length}）</div>
                {reading.map((r, i) => {
                  const match = matchedInLib[i];
                  return (
                    <div key={i} className={'idr' + (r.done ? ' done' : '')}>
                      <div>
                        <a href={r.link || undefined} target={r.link ? '_blank' : undefined} rel={r.link ? 'noopener' : undefined}>
                          <b>{r.title}</b>
                        </a>
                        <div className="hint">
                          {[truncate(r.authors || '', 50), r.year, r.venue].filter(Boolean).join(' · ')}
                        </div>
                        {r.why && <div className="idw">{r.why}</div>}
                        {match && (
                          <button className="ghost idin" data-hp={`${match.pid}|${match.rid}`}>
                            已在文獻庫・打開
                          </button>
                        )}
                      </div>
                      <div className="idra">
                        <label className="chk" style={{ margin: 0 }}>
                          <input type="checkbox" data-rdone={i} defaultChecked={!!r.done} />
                          <span>讀過</span>
                        </label>
                        <button className="ghost" data-rdel={i} aria-label="移除">×</button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

export function createIdeasBoardRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: IdeasBoardProps | null) => {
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
      activeRoot?.render(<IdeasBoard {...props} />);
    });
  };
}

export function createIdeaDetailRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: IdeaDetailProps | null) => {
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
      activeRoot?.render(<IdeaDetailPage {...props} />);
    });
  };
}
