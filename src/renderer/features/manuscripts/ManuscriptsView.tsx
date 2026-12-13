import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionHeader,
  SegmentedControl,
  Select,
  type BadgeTone,
} from '../../ui/index.ts';

const STAGE_TONE: Record<string, BadgeTone> = {
  sent: 'info',
  back: 'accent',
  revised: 'success',
  submit: 'mauve',
};

export interface MsSlide {
  id: string;
  u: string;
  t?: string;
  date?: string;
}

export interface MsDoc {
  id: string;
  title: string;
}

export interface MsVersion {
  id: string;
  doc: string;
  no: number;
  name?: string;
  stage: string;
  date?: string;
  scope?: string;
  file?: { name?: string; size?: number; ext?: string } | null;
  link?: string;
  rev?: { ins: number; del: number; cmt: number; authors?: string[] } | null;
  note?: string;
  ai?: string;
  done?: string[];
  at?: number;
}

export interface MsMeeting {
  id: string;
  doc: string;
  date?: string;
  mode?: string;
  scope?: string;
  ver?: string;
  slide?: string;
  notes?: string;
  at?: number;
}

export interface MsTodo {
  id: string;
  doc: string;
  mid?: string;
  vid?: string;
  src?: string;
  author?: string;
  text: string;
  sec?: string;
  st: string;
  due?: string;
  doneIn?: string;
  reply?: string;
  at?: number;
}

export interface ManuscriptsViewProps {
  loading?: boolean;
  isDesktop: boolean;
  slides: MsSlide[];
  docs: MsDoc[];
  activeDocId: string | null;
  versions: MsVersion[];
  meetings: MsMeeting[];
  todos: MsTodo[];
  todoFilter: 'open' | 'all';
  stageLabels: Record<string, string>;
  meetingLabels: Record<string, string>;
  todoStatusLabels: Record<string, string>;
  formatBytes: (n: number) => string;
  formatVersionName: (v: MsVersion) => string;
  formatMarkdown: (text: string) => string;
  formatDue: (due: string) => { label: string; late: boolean };
}

export function ManuscriptsView(props: ManuscriptsViewProps) {
  if (props.loading) {
    return (
      <div className="sw2">
        <p className="hint">載入中…</p>
      </div>
    );
  }

  const {
    isDesktop, slides, docs, activeDocId, versions, meetings, todos, todoFilter,
    stageLabels, meetingLabels, todoStatusLabels, formatBytes, formatVersionName,
    formatMarkdown, formatDue,
  } = props;

  const sortedSlides = [...slides].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const activeDoc = docs.find(x => x.id === activeDocId) || null;
  const versionById = new Map(versions.map(v => [v.id, v]));
  const slideById = new Map(slides.map(s => [s.id, s]));
  const meetingById = new Map(meetings.map(m => [m.id, m]));

  const header = (
    <SectionHeader
      level="page"
      title="稿件"
      description="正在寫的論文：每個版本、老師在 Word 裡的追蹤修訂、每次討論和要改的地方。"
    />
  );

  const slidesBar = (
    <div className="msslides">
      <span className="msslh">📊 進度簡報</span>
      {sortedSlides.length > 0 ? (
        sortedSlides.map(x => (
          <span key={x.id} className="mssl">
            <a href={x.u} target="_blank" rel="noopener" title={x.u}>{x.t || '簡報'}</a>
            {x.date && <span className="hint">{x.date}</span>}
            <button className="ghost" data-msl={x.id} aria-label="編輯">✎</button>
          </span>
        ))
      ) : (
        <span className="hint">把 Google 簡報的進度報告連結放這裡</span>
      )}
      <Button variant="ghost" size="xs" data-ms="sl-new">＋ 加入簡報連結</Button>
    </div>
  );

  if (!activeDoc) {
    return (
      <div className="sw2">
        {header}
        {slidesBar}
        <EmptyState
          variant="boxed"
          title="建立第一份稿件"
          description="例如「博士論文」「期刊投稿版」。之後每次交給老師、老師改回來、自己修訂完，都存一個版本。"
          actions={<Button variant="primary" data-ms="doc-new">建立稿件</Button>}
          className="mt-5"
        />
      </div>
    );
  }

  const docVersions = versions
    .filter(v => v.doc === activeDoc.id)
    .sort((a, b) => (a.no || 0) - (b.no || 0));
  const latestVersion = docVersions[docVersions.length - 1] || null;
  const docTodos = todos.filter(t => t.doc === activeDoc.id);
  const openTodos = docTodos.filter(t => t.st === 'todo' || t.st === 'doing');
  const docMeetings = meetings.filter(m => m.doc === activeDoc.id);

  type TimelineItem =
    | { kind: 'v'; date: string; at: number; v: MsVersion }
    | { kind: 'm'; date: string; at: number; m: MsMeeting };

  const timeline: TimelineItem[] = [
    ...docVersions.map(v => ({ kind: 'v' as const, date: v.date || '', at: v.at || 0, v })),
    ...docMeetings.map(m => ({ kind: 'm' as const, date: m.date || '', at: m.at || 0, m })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);

  const visibleTodos = docTodos
    .filter(t => todoFilter === 'all' || t.st === 'todo' || t.st === 'doing')
    .sort((a, b) => Number(a.st === 'done' || a.st === 'skip') - Number(b.st === 'done' || b.st === 'skip') || (b.at || 0) - (a.at || 0));

  const todoSource = (t: MsTodo) => {
    if (t.src === 'cmt') {
      const ver = t.vid ? versionById.get(t.vid) : undefined;
      return `${ver ? formatVersionName(ver) : ''} 批註${t.author ? `（${t.author}）` : ''}`;
    }
    if (t.mid) {
      const mtg = meetingById.get(t.mid);
      return `${mtg?.date || ''} 討論`;
    }
    return '自己加的';
  };

  return (
    <div className="sw2 msw">
      {header}
      {slidesBar}
      <div className="msdocs">
        {docs.map(x => (
          <button
            key={x.id}
            className={'mschip' + (x.id === activeDocId ? ' on' : '')}
            data-msdoc={x.id}
          >
            {x.title}
          </button>
        ))}
        <button className="ghost" data-ms="doc-new">＋ 新增稿件</button>
      </div>

      <div className="msbar">
        <div>
          <b>{activeDoc.title}</b>
          <span className="hint">
            {'　'}
            {latestVersion
              ? `最新 ${formatVersionName(latestVersion)}・${stageLabels[latestVersion.stage] || ''}・${latestVersion.date || ''}`
              : '還沒有版本'}
            ・待改 {openTodos.length} 項
          </span>
        </div>
        <span style={{ flex: 1 }} />
        <Button variant="ghost" data-ms="doc-edit">改名</Button>
        <Button data-ms="tbl" title="上次的意見、你怎麼改的，做成 Word 表格帶去討論">匯出修改對照表</Button>
        <Button data-ms="meet-new">＋ 討論紀錄</Button>
        <Button variant="primary" data-ms="ver-new">＋ 新增版本</Button>
      </div>

      <div className="msgrid">
        <div className="mstl">
          {timeline.length === 0 ? (
            <p className="hint">還沒有版本。按「＋ 新增版本」上傳你的 Word 檔，或貼 Google 文件連結。</p>
          ) : (
            timeline.map(item => {
              if (item.kind === 'v') {
                const v = item.v;
                const r = v.rev;
                return (
                  <Card key={'v-' + v.id} className="msv" padding="sm" data-vid={v.id}>
                    <div className="msvh">
                      <span className="msno">v{v.no}</span>
                      {v.name && <b>{v.name}</b>}
                      <Badge tone={STAGE_TONE[v.stage] ?? 'neutral'} className={'mst s-' + v.stage}>
                        {stageLabels[v.stage] || ''}
                      </Badge>
                      <span className="hint">{v.date || ''}・{v.scope || '全文'}</span>
                    </div>
                    {v.file && (
                      <div className="msf">
                        📄 {v.file.name || ''}
                        <span className="hint">{formatBytes(v.file.size || 0)}</span>
                        {isDesktop && (
                          <Button variant="ghost" size="sm" data-ms="open">
                            用 {v.file.ext === 'pdf' ? '預覽程式' : 'Word'} 打開
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" data-ms="dl">下載</Button>
                      </div>
                    )}
                    {v.link && (
                      <div className="msf">
                        🔗{' '}
                        <a href={v.link} target="_blank" rel="noopener">
                          {/docs\.google\.com\/document/.test(v.link) ? 'Google 文件' : '文件連結'} ↗
                        </a>
                      </div>
                    )}
                    {r && (r.ins || r.del || r.cmt) ? (
                      <div className="msrev">
                        <span>
                          追蹤修訂 <b>{r.ins + r.del}</b> 處（新增 {r.ins}・刪除 {r.del}）・批註 <b>{r.cmt}</b> 則
                          {(r.authors || []).length > 0 ? '・' + (r.authors || []).join('、') : ''}
                        </span>
                        <Button size="sm" data-ms="rev">看老師改了什麼</Button>
                      </div>
                    ) : null}
                    {v.note && <div className="msnote">{v.note}</div>}
                    {v.ai && (
                      <details className="msai">
                        <summary>Claude 整理的修改重點</summary>
                        <div dangerouslySetInnerHTML={{ __html: formatMarkdown(v.ai) }} />
                      </details>
                    )}
                    {(v.done || []).length > 0 && (
                      <div className="hint">這版處理了 {(v.done || []).length} 項待改</div>
                    )}
                    <div className="row msact">
                      {v.file?.ext === 'docx' && (
                        <Button variant="ghost" size="sm" data-ms="diff">和其他版本比對</Button>
                      )}
                      <Button variant="ghost" size="sm" data-ms="ver-edit">編輯</Button>
                      <span style={{ flex: 1 }} />
                      <Button variant="danger" size="sm" className="ghost" data-ms="ver-del">刪除</Button>
                    </div>
                  </Card>
                );
              }

              const m = item.m;
              const linkedTodos = todos.filter(t => t.mid === m.id);
              const linkedVer = m.ver ? versionById.get(m.ver) : undefined;
              const linkedSlide = m.slide ? slideById.get(m.slide) : undefined;
              const metaInfo = [
                m.mode ? meetingLabels[m.mode] : '',
                m.scope || '',
                linkedVer ? '討論 ' + formatVersionName(linkedVer) : '',
              ].filter(Boolean).join('・');

              return (
                <Card key={'m-' + m.id} className="msv msm" padding="sm" dashed data-mid={m.id}>
                  <div className="msvh">
                    <span className="msno m">討論</span>
                    <b>{m.date || ''}</b>
                    <span className="hint">{metaInfo}</span>
                  </div>
                  {linkedSlide && (
                    <div className="msf">
                      📊{' '}
                      <a href={linkedSlide.u} target="_blank" rel="noopener">
                        {linkedSlide.t || '簡報'} ↗
                      </a>
                    </div>
                  )}
                  {m.notes && <div className="msnote">{m.notes}</div>}
                  {linkedTodos.length > 0 && (
                    <ul className="msits">
                      {linkedTodos.map(t => (
                        <li key={t.id} className={'s-' + t.st}>
                          <Badge tone="neutral" className="tds">{todoStatusLabels[t.st] || t.st}</Badge>
                          {t.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="row msact">
                    <Button variant="ghost" size="sm" data-ms="meet-edit">編輯</Button>
                    <span style={{ flex: 1 }} />
                    <Button variant="danger" size="sm" className="ghost" data-ms="meet-del">刪除</Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <aside className="mstodo">
          <div className="mstodoh">
            <h3>待改清單</h3>
            <SegmentedControl
              size="sm"
              ariaLabel="待改清單篩選"
              value={todoFilter}
              options={[
                { value: 'open', label: `未完成 ${openTodos.length}`, dataAttrs: { 'data-mtf': 'open' } },
                { value: 'all', label: `全部 ${docTodos.length}`, dataAttrs: { 'data-mtf': 'all' } },
              ]}
            />
          </div>
          {visibleTodos.length === 0 ? (
            <p className="hint">{todoFilter === 'open' ? '沒有未完成的修改。' : '還沒有待改事項。'}</p>
          ) : (
            visibleTodos.map(t => {
              const showDue = Boolean(t.due && (t.st === 'todo' || t.st === 'doing'));
              const dueInfo = showDue && t.due ? formatDue(t.due) : null;
              const doneVer = t.doneIn ? versionById.get(t.doneIn) : undefined;
              return (
                <div key={t.id} className={'mtd s-' + t.st} data-tdid={t.id}>
                  <Select data-tdst="" selectSize="sm" aria-label="狀態" className={'s-' + t.st} defaultValue={t.st}>
                    {Object.entries(todoStatusLabels).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </Select>
                  <div className="mtdb" data-ms="td-edit" tabIndex={0}>
                    <div>{t.text}</div>
                    <div className="hint">
                      {dueInfo && (
                        <>
                          <b className={'mdue' + (dueInfo.late ? ' late' : '')}>{dueInfo.label} 前</b>・
                        </>
                      )}
                      {t.sec ? `${t.sec}・` : ''}
                      {todoSource(t)}
                      {doneVer ? `・${formatVersionName(doneVer)} 改好` : ''}
                    </div>
                    {t.reply && <div className="mtdr">↳ {t.reply}</div>}
                  </div>
                </div>
              );
            })
          )}
          <Button variant="ghost" size="sm" data-ms="td-new" style={{ marginTop: 8 }}>＋ 新增待改</Button>
        </aside>
      </div>
    </div>
  );
}

export function createManuscriptsRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: ManuscriptsViewProps | null) => {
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
      activeRoot?.render(<ManuscriptsView {...props} />);
    });
  };
}
