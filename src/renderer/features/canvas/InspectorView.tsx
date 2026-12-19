import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Checkbox, Field, Input, Select, Textarea } from '../../ui/index.ts';

export interface RationaleSectionData {
  isEdge: boolean;
  statusKey: string;
  statusLabel: string;
  byLabel: string;
  rationale: string;
  canUseAI: boolean;
  suggestion: { busy: boolean; text: string } | null;
}

export interface RefsSectionData {
  attached: Array<{ id: string; key: string; title: string }>;
  available: Array<{ id: string; key: string; shortTitle: string }>;
}

export type InspectorProps =
  | { mode: 'empty' }
  | { mode: 'multi'; nodeCount: number; noteCount: number }
  | {
      mode: 'note';
      id: string;
      todo: boolean;
      text: string;
      done: boolean;
      size: string;
      color: number;
      ai: boolean;
      sizes: Array<[string, string]>;
      colors: Array<{ n: string; bg: string; bd: string }>;
    }
  | {
      mode: 'refCard';
      id: string;
      title: string;
      keyLabel: string;
      metaLine: string;
      note: string;
      targets: Array<{ k: string; id: string; name: string }>;
      local: boolean;
      hasPdf: boolean;
      hasCustomPos: boolean;
    }
  | {
      mode: 'refLink';
      id: string;
      refKey: string;
      refTitle: string;
      targetKind: 'n' | 'e';
      targetId: string;
      targetName: string;
    }
  | {
      mode: 'node';
      id: string;
      title: string;
      typeKey: string;
      typeName: string;
      frameTitle: string;
      types: Array<[string, string]>;
      desc: string;
      descPlaceholder: string;
      detailLabel: string;
      detail: string;
      detailPlaceholder: string;
      formula: string;
      figure: string;
      rationale: RationaleSectionData;
      refs: RefsSectionData;
    }
  | {
      mode: 'edge';
      id: string;
      fromTitle: string;
      toTitle: string;
      kind: 'flow' | 'data';
      label: string;
      rationale: RationaleSectionData;
      refs: RefsSectionData;
    }
  | {
      mode: 'frame';
      id: string;
      title: string;
      kidsCount: number;
      color: number;
      colors: Array<{ n: string; bg: string; bd: string }>;
    }
  | {
      mode: 'tab';
      tabId: string;
      sec: string;
      name: string;
      goal: string;
      status: string;
      statuses: Array<[string, string]>;
      todoTotal: number;
      todoOpen: number;
      todoDone: number;
      totalRefsCount: number;
      uncitedRefs: Array<{ id: string; key: string; title: string }>;
      uncitedMore: number;
      nodesCount: number;
      edgesCount: number;
      issues: Array<{ k: string; id: string; s: string; m: string }>;
      issuesMore: number;
    };

function RationaleBlock({ data }: { data: RationaleSectionData }) {
  return (
    <div className="blk">
      <div className="rh">
        {data.isEdge ? '為什麼這樣接' : '為什麼這樣做'}
        <span className={'pill ' + data.statusKey} id="ratPill">
          {data.statusLabel}
          {data.byLabel && data.statusKey !== 'none' ? ' · ' + data.byLabel : ''}
        </span>
      </div>
      <Textarea
        data-f="rationale"
        rows={4}
        placeholder={
          data.isEdge
            ? '為什麼資料要從這裡流到那裡？'
            : '為什麼選這個做法？有什麼替代方案、為什麼不用？'
        }
        defaultValue={data.rationale}
      />
      <div className="row">
        <button
          data-act="ai"
          disabled={!data.canUseAI}
          title={!data.canUseAI ? '這個檢視無法使用 AI' : undefined}
        >
          {data.suggestion?.busy ? '產生中…' : 'AI 建議理由'}
        </button>
        <button data-act="confirm" disabled={data.statusKey !== 'draft'}>
          確認理由
        </button>
      </div>
      {data.suggestion && (
        <div className="sugg">
          <small>AI 建議（還沒套用，請判斷是否合理）</small>
          <span id="sugText">{data.suggestion.text || '思考中…'}</span>
          {!data.suggestion.busy && (
            <div className="row">
              <button className="pri" data-act="sAccept">採用</button>
              <button data-act="sEdit">放進編輯框再改</button>
              <button data-act="sAgain">重新產生</button>
              <button className="ghost" data-act="sDrop">丟掉</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RefsBlock({ data }: { data: RefsSectionData }) {
  return (
    <div className="blk">
      <div className="rh">
        參考文獻<span className="hint">{data.attached.length} 篇</span>
      </div>
      <div className="chips">
        {data.attached.length === 0 ? (
          <span className="hint">還沒掛任何文獻。</span>
        ) : (
          data.attached.map(r => (
            <span key={r.id} className="chip" title={r.title}>
              {r.key}
              <button data-act="unref" data-r={r.id} aria-label="移除">✕</button>
            </span>
          ))
        )}
      </div>
      <Select data-act="addref" defaultValue="">
        <option value="">＋ 從文獻庫掛上…</option>
        {data.available.map(r => (
          <option key={r.id} value={r.id}>
            {r.key} · {r.shortTitle}
          </option>
        ))}
      </Select>
      <div className="row">
        <button data-act="find">請 Claude 找文獻</button>
        <button className="ghost" data-act="lib">開啟文獻庫</button>
      </div>
    </div>
  );
}

export function InspectorView(props: InspectorProps) {
  if (props.mode === 'empty') {
    return <p className="hint">建立或選擇一個論文專案開始。</p>;
  }

  if (props.mode === 'multi') {
    const total = props.nodeCount + props.noteCount;
    const sub = [
      props.nodeCount ? `${props.nodeCount} 個泡泡` : '',
      props.noteCount ? `${props.noteCount} 段文字或待辦` : '',
    ].filter(Boolean).join('、');
    return (
      <div>
        <h3>已選取 {total} 個項目</h3>
        <p className="sub">{sub}</p>
        <p className="hint">
          拖曳其中任何一個，會一起移動。按 <kbd>Delete</kbd> 一起刪除（泡泡之間的連線也會刪掉），
          <kbd>Esc</kbd> 取消選取。
        </p>
        <div className="blk row">
          <button className="danger" data-act="del">刪除這 {total} 個</button>
        </div>
      </div>
    );
  }

  if (props.mode === 'note') {
    return (
      <div key={'x:' + props.id}>
        <h3>{props.todo ? '待辦' : '文字'}</h3>
        <p className="sub">{props.todo ? '可以在畫布上直接打勾' : '畫布上的註解，不算泡泡'}</p>
        <Field label="內容" htmlFor="x-text" hint="也可以在畫布上雙擊直接打字。">
          <Textarea
            id="x-text"
            data-xf="text"
            rows={5}
            placeholder={props.todo ? '例：補 ablation 實驗' : '例：這一段要強調 cold-start 的動機'}
            defaultValue={props.text}
          />
        </Field>
        <Field label="樣式">
          <div className="seg">
            <button data-xk="note" className={!props.todo ? 'on' : ''}>文字</button>
            <button data-xk="todo" className={props.todo ? 'on' : ''}>待辦</button>
          </div>
        </Field>
        {props.todo && (
          <Checkbox data-xdone="" defaultChecked={props.done} label="已完成" />
        )}
        <Field label="字級">
          <div className="seg">
            {props.sizes.map(([k, v]) => (
              <button key={k} data-xs={k} className={props.size === k ? 'on' : ''}>{v}</button>
            ))}
          </div>
        </Field>
        <Field label="底色">
          <div className="swatches">
            {props.colors.map((c, i) => {
              const style: CSSProperties = {
                background: i ? c.bg : '#fff',
                borderColor: i ? c.bd : 'var(--ln2)',
                ...(i ? {} : { backgroundImage: 'linear-gradient(135deg,transparent 45%,#cfc7ba 45%,#cfc7ba 55%,transparent 55%)' }),
              };
              return (
                <button
                  key={i}
                  data-xc={i}
                  className={props.color === i ? 'on' : ''}
                  style={style}
                  aria-label={c.n}
                  title={c.n}
                />
              );
            })}
          </div>
        </Field>
        <Checkbox
          data-xai=""
          defaultChecked={props.ai}
          label="給 AI 寫作時參考"
          description="勾選後，這段文字會以「作者註記」放進匯出的寫作指令。"
        />
        <div className="blk row">
          <button className="danger" data-act="del">刪除{props.todo ? '待辦' : '文字'}</button>
        </div>
      </div>
    );
  }

  if (props.mode === 'refCard') {
    return (
      <div key={'r:' + props.id}>
        <h3>{props.title}</h3>
        <p className="sub mono">{props.keyLabel}</p>
        <p className="hint">{props.metaLine}</p>
        {props.note && <p style={{ fontSize: 14 }}>{props.note}</p>}
        <div className="blk">
          <div className="rh">
            在這個區塊支持的地方<span className="hint">{props.targets.length} 處</span>
          </div>
          <ul className="issues">
            {props.targets.map((t, idx) => (
              <li key={idx}>
                <button data-go={`${t.k}:${t.id}`}>
                  <span className="dot ok" />
                  {t.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <p className="hint" style={{ marginTop: 12 }}>
          拖曳卡片右側的圓點到泡泡或連線標籤上，可以再掛到別的地方。點一條細線後按 Delete 可以取消那一處引用。
        </p>
        <div className="blk row">
          {props.local && (
            props.hasPdf ? (
              <button className="pri" data-act="rread">閱讀論文</button>
            ) : (
              <button data-act="ratt">附上 PDF</button>
            )
          )}
          <button data-act="redit">在文獻庫編輯</button>
          {props.hasCustomPos && <button className="ghost" data-act="rauto">回到自動位置</button>}
        </div>
      </div>
    );
  }

  if (props.mode === 'refLink') {
    return (
      <div key={'l:' + props.id}>
        <h3>文獻引用</h3>
        <div className="fromto">
          <span className="pill draft mono">{props.refKey}</span>
          支持
          <span className="pill draft">{props.targetName}</span>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>{props.refTitle}</p>
        <div className="blk row">
          <button data-go={`${props.targetKind}:${props.targetId}`}>
            選取被支持的{props.targetKind === 'n' ? '泡泡' : '連線'}
          </button>
          <button className="danger" data-act="del">取消這個引用</button>
        </div>
      </div>
    );
  }

  if (props.mode === 'node') {
    return (
      <div key={'n:' + props.id + ':' + props.typeKey}>
        <h3>{props.title || '未命名泡泡'}</h3>
        <p className="sub">
          {props.typeName}
          {props.frameTitle ? ' · 區塊：' + props.frameTitle : ''}
        </p>
        <Field label="種類" htmlFor="f-type">
          <Select id="f-type" data-f="type" defaultValue={props.typeKey}>
            {props.types.map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="名稱" htmlFor="f-title">
          <Input id="f-title" data-f="title" defaultValue={props.title} placeholder="例：Time Filtering" />
        </Field>
        <Field label="內容描述" htmlFor="f-desc">
          <Textarea id="f-desc" data-f="desc" rows={3} placeholder={props.descPlaceholder} defaultValue={props.desc} />
        </Field>
        <Field label={props.detailLabel} htmlFor="f-det">
          <Textarea id="f-det" data-f="detail" rows={2} placeholder={props.detailPlaceholder} defaultValue={props.detail} />
        </Field>
        <Field label="公式（LaTeX，可留空）" htmlFor="f-fx">
          <Textarea
            id="f-fx"
            mono
            data-f="formula"
            rows={2}
            placeholder="例：\mathcal{L} = -\log \frac{\exp(s_{pos})}{\sum_j \exp(s_j)}"
            defaultValue={props.formula}
          />
        </Field>
        {props.typeKey === 'output' && (
          <Field label="對應圖表" htmlFor="f-fig">
            <Input id="f-fig" data-f="figure" defaultValue={props.figure} placeholder="例：Table 2、Figure 3" />
          </Field>
        )}
        <RationaleBlock data={props.rationale} />
        <RefsBlock data={props.refs} />
        <div className="blk row">
          <button className="danger" data-act="del">刪除泡泡</button>
        </div>
      </div>
    );
  }

  if (props.mode === 'edge') {
    return (
      <div key={'e:' + props.id}>
        <h3>連線</h3>
        <div className="fromto">
          <span className="pill draft">{props.fromTitle}</span>→
          <span className="pill draft">{props.toTitle}</span>
        </div>
        <Field label="連線種類" htmlFor="f-kind">
          <Select id="f-kind" data-f="kind" defaultValue={props.kind}>
            <option value="flow">流程（實線）</option>
            <option value="data">資料流（虛線）</option>
          </Select>
        </Field>
        <Field label="流過去的是什麼" htmlFor="f-lab">
          <Input id="f-lab" data-f="label" defaultValue={props.label} placeholder="例：過濾後的互動紀錄" />
        </Field>
        <RationaleBlock data={props.rationale} />
        <RefsBlock data={props.refs} />
        <div className="blk row">
          <button className="danger" data-act="del">刪除連線</button>
        </div>
      </div>
    );
  }

  if (props.mode === 'frame') {
    return (
      <div key={'f:' + props.id}>
        <h3>{props.title || '未命名區塊'}</h3>
        <p className="sub">區塊 · 內含 {props.kidsCount} 個泡泡</p>
        <Field label="區塊名稱（階段）" htmlFor="f-ft">
          <Input id="f-ft" data-ff="title" defaultValue={props.title} placeholder="例：Preference Extraction" />
        </Field>
        <Field label="顏色">
          <div className="swatches">
            {props.colors.map((c, i) => (
              <button
                key={i}
                data-fc={i}
                className={props.color === i ? 'on' : ''}
                style={{ background: c.bg, borderColor: c.bd }}
                aria-label={c.n}
              />
            ))}
          </div>
        </Field>
        <p className="hint" style={{ marginTop: 14 }}>
          拖曳區塊左上角的名稱可以整塊移動（裡面的泡泡會一起移動），右下角可以調整大小。匯出時泡泡會標上所屬階段。
        </p>
        <div className="blk row">
          <button data-act="find">請 Claude 為這個區塊找文獻</button>
          <button className="danger" data-act="del">刪除區塊（泡泡保留）</button>
        </div>
      </div>
    );
  }

  return (
    <div key={'tab:' + props.tabId}>
      <h3>這個頁籤</h3>
      <p className="sub">點選泡泡、連線或區塊名稱可以編輯細節</p>
      <div className="grid2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
        <Field label="章節" htmlFor="t-sec">
          <Input id="t-sec" data-t="sec" defaultValue={props.sec} placeholder="3.1" />
        </Field>
        <Field label="頁籤名稱" htmlFor="t-name">
          <Input id="t-name" data-t="name" defaultValue={props.name} />
        </Field>
      </div>
      <Field label="這一節要寫什麼" htmlFor="t-goal">
        <Textarea
          id="t-goal"
          data-g="1"
          rows={3}
          placeholder="例：說明資料集與前處理，讓讀者能重現實驗"
          defaultValue={props.goal}
        />
      </Field>
      <Field label="這一節的進度">
        <div className="seg">
          {props.statuses.map(([k, v]) => (
            <button key={k} data-tst={k} className={props.status === k ? 'on' : ''}>{v}</button>
          ))}
        </div>
      </Field>
      {props.todoTotal > 0 && (
        <p className="hint" style={{ margin: '8px 0 0' }}>
          這個頁籤的待辦：還有 {props.todoOpen} 項，完成 {props.todoDone} 項。
        </p>
      )}
      <div className="blk">
        <div className="rh">
          尚未被引用的文獻<span className="hint">{props.uncitedRefs.length + props.uncitedMore} 篇</span>
        </div>
        {props.uncitedRefs.length > 0 ? (
          <>
            <ul className="issues">
              {props.uncitedRefs.map(r => (
                <li key={r.id}>
                  <button data-unref={r.id}>
                    <span className="dot draft" />
                    <span className="uref">
                      <span className="mono">{r.key}</span>
                      <span>{r.title}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {props.uncitedMore > 0 && <p className="hint">還有 {props.uncitedMore} 篇</p>}
            <p className="hint">選取泡泡或連線後，在右側「參考文獻」的下拉選單就能掛上。</p>
            <div className="row"><button data-act="find">請 Claude 為這個頁籤找文獻</button></div>
          </>
        ) : (
          <>
            <p className="hint">
              {props.totalRefsCount > 0 ? '文獻庫裡每一篇都至少被引用了一次。' : '文獻庫還是空的。'}
            </p>
            <div className="row"><button data-act="find">請 Claude 為這個頁籤找文獻</button></div>
          </>
        )}
      </div>
      <div className="blk">
        <div className="rh">
          健康檢查<span className="hint">{props.nodesCount} 泡泡 · {props.edgesCount} 連線</span>
        </div>
        {props.issues.length > 0 ? (
          <>
            <ul className="issues">
              {props.issues.map((i, idx) => (
                <li key={idx}>
                  <button data-go={`${i.k}:${i.id}`}>
                    <span className={'dot ' + i.s} />
                    {i.m}
                  </button>
                </li>
              ))}
            </ul>
            {props.issuesMore > 0 && <p className="hint">還有 {props.issuesMore} 項</p>}
          </>
        ) : (
          <p className="hint">
            {props.nodesCount > 0 ? '全部泡泡和連線都有確認過的理由，可以匯出了。' : '還沒有泡泡。'}
          </p>
        )}
      </div>
      <div className="blk">
        <div className="rh">頁籤操作</div>
        <div className="row">
          <button data-act="tl">← 左移</button>
          <button data-act="tr">右移 →</button>
          <button className="danger" data-act="tdel">刪除頁籤</button>
        </div>
      </div>
      <div className="blk hint">
        從泡泡右側的圓點拖曳到另一個泡泡，就會建立連線。<br />
        選取後按 <kbd>Delete</kbd> 刪除，<kbd>Ctrl</kbd>+<kbd>Z</kbd> 復原，<kbd>Esc</kbd> 取消選取。
      </div>
    </div>
  );
}

export function mountInspector(container: HTMLElement) {
  const root: Root = createRoot(container);
  return (props: InspectorProps) => {
    flushSync(() => {
      root.render(<InspectorView {...props} />);
    });
  };
}
