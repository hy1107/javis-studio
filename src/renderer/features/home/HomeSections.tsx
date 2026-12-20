import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Badge, Button, Card, Icon, Input, ProgressBar, SectionHeader, Select, type BadgeTone } from '../../ui/index.ts';

const PAPER_STATUS_TONE: Record<string, BadgeTone> = {
  reading: 'accent',
  read: 'success',
};

const BOOK_SHELF_TONE: Record<string, BadgeTone> = {
  reading: 'accent',
  done: 'success',
};

export interface HomePaperItem {
  pid: string;
  rid: string;
  title?: string;
  key?: string;
  authors?: string;
  year?: string;
  venue?: string;
  project?: string;
  inbox?: boolean;
  status: string;
  pages?: number;
  addedAt?: number;
  openedAt?: number;
  thumb?: boolean;
  trans: { state?: string; target?: number; targetDone?: number };
}

export interface HomeBookItem {
  rid: string;
  hasPdf?: boolean;
  title?: string;
  authors?: string;
  year?: string;
  publisher?: string;
  pages?: number;
  lastPage?: number;
  addedAt?: number;
  openedAt?: number;
  thumb?: boolean;
  book?: {
    shelf?: string;
    lists?: string[];
    chapters?: Array<{ id: string }>;
    done?: Record<string, boolean>;
  };
}

export interface HomeSkillItem {
  id: string;
  name: string;
  content: string;
  updatedAt?: number;
  usedBy: string[];
  bodyLength: number;
}

export interface HomeSectionsProps {
  papers: {
    all: HomePaperItem[];
    filtered: HomePaperItem[];
    projects: Array<[string, string]>;
    query: string;
    projectFilter: string;
    statusFilter: string;
    sort: string;
    group: string;
    collapsed: string[];
    deleting?: string;
    statusLabels: Record<string, string>;
    transLabel: (item: HomePaperItem) => string;
    truncate: (text: string, max: number) => string;
  };
  books: {
    booksProjectId: string;
    all: HomeBookItem[];
    filtered: HomeBookItem[];
    lists: string[];
    query: string;
    listFilter: string;
    statusFilter: string;
    shelfLabels: Record<string, string>;
    weeklyMinutes: number;
    streakDays: number;
    dueCount: number;
    totalCards: number;
    dueByBook: Record<string, number>;
    progressOf: (book: HomeBookItem) => { pc: number; txt: string };
    truncate: (text: string, max: number) => string;
  };
  skills: {
    items: HomeSkillItem[];
    formatWhen: (ts?: number) => string;
  };
}

export interface HomePaperGroup {
  key: string;
  label: string;
  items: HomePaperItem[];
}

const STATUS_ORDER = ['reading', 'unread', 'read'];

/** 把論文依專案、閱讀狀態或年份分組；組內維持傳進來的排序。 */
export function groupHomePapers(
  items: HomePaperItem[],
  mode: string,
  statusLabels: Record<string, string>,
): HomePaperGroup[] {
  if (mode === 'none') return [{ key: 'all', label: '', items }];
  const map = new Map<string, HomePaperGroup>();
  for (const x of items) {
    let key: string;
    let label: string;
    if (mode === 'status') {
      key = 's:' + (x.status || 'unread');
      label = statusLabels[x.status] || '未讀';
    } else if (mode === 'year') {
      const y = String(x.year || '').match(/\d{4}/)?.[0] || '';
      key = 'y:' + (y || 'none');
      label = y || '沒有年份';
    } else {
      key = x.inbox ? 'p:inbox' : 'p:' + x.pid;
      label = x.inbox ? '未分專案' : (x.project || '未命名專案');
    }
    const g = map.get(key) || { key, label, items: [] };
    g.items.push(x);
    map.set(key, g);
  }
  const groups = [...map.values()];
  if (mode === 'status') {
    groups.sort((a, b) => STATUS_ORDER.indexOf(a.key.slice(2)) - STATUS_ORDER.indexOf(b.key.slice(2)));
  } else if (mode === 'year') {
    groups.sort((a, b) => (b.key === 'y:none' ? -1 : a.key === 'y:none' ? 1 : b.key.localeCompare(a.key)));
  } else {
    groups.sort((a, b) =>
      a.key === 'p:inbox' ? 1 : b.key === 'p:inbox' ? -1 : a.label.localeCompare(b.label, 'zh-Hant'));
  }
  return groups;
}

export function HomePapersSection({ data }: { data: HomeSectionsProps['papers'] }) {
  const {
    all, filtered, projects, query, projectFilter, statusFilter, sort, group, collapsed, deleting,
    statusLabels, transLabel, truncate,
  } = data;
  const groups = groupHomePapers(filtered, group, statusLabels);
  const closed = new Set(collapsed);
  const hasInbox = all.some(x => x.inbox);

  function renderRow(x: HomePaperItem) {
    const t = x.trans || {};
    const target = t.target || 0;
    const pc = target && t.state !== 'none' ? Math.round(((t.targetDone || 0) / target) * 100) : 0;
    const metaText = [truncate(x.authors || '', 60), x.year, x.venue].filter(Boolean).join(' · ');
    const thumbSrc = x.thumb
      ? `/api/projects/${encodeURIComponent(x.pid)}/papers/${encodeURIComponent(x.rid)}/thumb`
      : undefined;
    return (
      <div key={x.pid + '|' + x.rid} className="hpr" tabIndex={0} data-hp={x.pid + '|' + x.rid}>
        <img className="th" alt="" data-thumb={x.pid + '|' + x.rid} src={thumbSrc} />
        <div>
          <h3>{x.title || x.key || '未命名論文'}</h3>
          <div className="mt">
            {metaText}
            <span
              className={'pchip' + (x.inbox ? ' ib' : '')}
              data-hproj={x.pid}
              title={x.inbox ? '還沒放進專案' : '打開這個專案的論文頁'}
            >
              {x.inbox ? '未分專案' : (
                <>
                  <Icon name="folder" size={13} />
                  {x.project}
                </>
              )}
            </span>
          </div>
        </div>
        <div className="rt">
          <Badge tone={PAPER_STATUS_TONE[x.status] ?? 'outline'} className={'rstat ' + x.status}>
            {statusLabels[x.status] || '未讀'}
          </Badge>
          <ProgressBar value={pc} style={{ width: 140 }} />
          <small>{transLabel(x)}</small>
          <Button
            variant="ghost"
            size="sm"
            className={'danger hpdel' + (deleting === x.pid + '|' + x.rid ? ' sure' : '')}
            data-hpdel={x.pid + '|' + x.rid}
            title="刪除這篇論文（PDF、譯文、劃線和筆記一起移除）"
          >
            {deleting === x.pid + '|' + x.rid ? '確定刪除？' : '刪除'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="hsec2">
      <SectionHeader
        level="section"
        title="全部論文"
        count={`${all.length} 篇`}
        actions={
          all.length > 0 && (
            <>
              <Input id="hpQ" type="search" inputSize="sm" placeholder="搜尋標題、作者、key" defaultValue={query} />
              <Select id="hpProj" selectSize="sm" autoWidth aria-label="專案" defaultValue={projectFilter}>
                <option value="all">所有專案</option>
                {hasInbox && <option value="inbox">未分專案</option>}
                {projects.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </Select>
              <Select id="hpSt" selectSize="sm" autoWidth aria-label="閱讀狀態" defaultValue={statusFilter}>
                <option value="all">全部狀態</option>
                <option value="unread">未讀</option>
                <option value="reading">閱讀中</option>
                <option value="read">已讀</option>
              </Select>
              <Select id="hpSort" selectSize="sm" autoWidth aria-label="排序" defaultValue={sort}>
                <option value="opened">最近打開</option>
                <option value="added">最近加入</option>
                <option value="year">年份（新到舊）</option>
                <option value="title">標題</option>
              </Select>
              <Select id="hpGroup" selectSize="sm" autoWidth aria-label="分組" defaultValue={group}>
                <option value="project">依專案分組</option>
                <option value="status">依閱讀狀態分組</option>
                <option value="year">依年份分組</option>
                <option value="none">不分組</option>
              </Select>
            </>
          )
        }
      />
      {all.length === 0 ? (
        <p className="hint">
          還沒有論文。按「＋ 加入論文」，可以放進某個專案，或先放在「未分專案」收集研究素材；也可以直接把 PDF 拖進視窗。
        </p>
      ) : filtered.length === 0 ? (
        <p className="hint">沒有符合的論文。</p>
      ) : (
        groups.map(g => {
          const open = group === 'none' || !closed.has(g.key);
          const rows = open ? g.items.map(renderRow) : null;
          if (group === 'none') return <div key={g.key}>{rows}</div>;
          return (
            <section key={g.key} className={'hpg' + (open ? ' open' : '')}>
              <button type="button" className="hpgh" data-hpg={g.key} aria-expanded={open}>
                <span className="car" aria-hidden="true">{open ? '▾' : '▸'}</span>
                <span className="lb">{g.label}</span>
                <span className="n">{g.items.length} 篇</span>
              </button>
              {rows}
            </section>
          );
        })
      )}
    </div>
  );
}

export function HomeBooksSection({ data }: { data: HomeSectionsProps['books'] }) {
  const {
    booksProjectId, all, filtered, lists, query, listFilter, statusFilter,
    shelfLabels, weeklyMinutes, streakDays, dueCount, totalCards, dueByBook, progressOf, truncate,
  } = data;

  return (
    <div className="hsec2" id="bkSec">
      <SectionHeader
        level="section"
        title="書櫃"
        count={`${all.length} 本`}
        actions={
          <>
            {all.length > 0 && (
              <>
                <Input id="bkQ" type="search" inputSize="sm" placeholder="搜尋書名、作者" defaultValue={query} />
                {lists.length > 0 && (
                  <Select id="bkList" selectSize="sm" autoWidth aria-label="書單" defaultValue={listFilter}>
                    <option value="all">所有書單</option>
                    {lists.map(l => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </Select>
                )}
                <Select id="bkSt" selectSize="sm" autoWidth aria-label="狀態" defaultValue={statusFilter}>
                  <option value="all">全部狀態</option>
                  <option value="want">想讀</option>
                  <option value="reading">在讀</option>
                  <option value="done">讀完</option>
                </Select>
              </>
            )}
            <Button variant="primary" size="sm" id="bkAdd">＋ 加入書</Button>
            <input type="file" id="bkFile" accept="application/pdf,.pdf" multiple hidden />
          </>
        }
      />
      {all.length === 0 ? (
        <p className="hint">
          還沒有書。按「＋ 加入書」選 PDF 電子書，或把 PDF 拖到這裡。加入時只會讀出書名和章節目錄，不會翻譯，也不會用到 Claude 額度。
        </p>
      ) : (
        <>
          <div className="bkstat">
            <div><b>{weeklyMinutes}</b><span>本週閱讀（分鐘）</span></div>
            <div><b>{streakDays}</b><span>連續學習天數</span></div>
            <div><b>{dueCount}</b><span>今天要複習的概念卡</span></div>
            <div className="act">
              <Button variant="primary" id="bkRev" disabled={!dueCount}>開始複習</Button>
              {totalCards > 0 && <Button id="bkRevAll">全部卡片（{totalCards}）</Button>}
              <Button id="bkClips">素材夾</Button>
            </div>
          </div>
          <div className="bkgrid">
            {filtered.length === 0 ? (
              <p className="hint">沒有符合的書。</p>
            ) : (
              filtered.map(b => {
                const prog = progressOf(b);
                const sh = b.book?.shelf || 'want';
                const due = dueByBook[b.rid] || 0;
                const thumbSrc = b.thumb && b.hasPdf
                  ? `/api/projects/${booksProjectId}/papers/${encodeURIComponent(b.rid)}/thumb`
                  : undefined;
                return (
                  <Card as="div" key={b.rid} className="bkcard" interactive tabIndex={0} data-book={b.rid}>
                    <img
                      className="cv"
                      alt=""
                      data-thumb={b.hasPdf ? `${booksProjectId}|${b.rid}` : undefined}
                      src={thumbSrc}
                    />
                    <div className="bi">
                      <h3>{b.title || '未命名的書'}</h3>
                      <div className="au">{[truncate(b.authors || '', 50), b.year].filter(Boolean).join(' · ')}</div>
                      <div className="tags">
                        <Badge tone={BOOK_SHELF_TONE[sh] ?? 'outline'} className={'bshelf s-' + sh}>
                          {shelfLabels[sh] || sh}
                        </Badge>
                        {(b.book?.lists || []).map(l => (
                          <Badge key={l} tone="neutral">{l}</Badge>
                        ))}
                      </div>
                      <ProgressBar value={prog.pc} label={prog.txt} />
                      {due > 0 && <div className="due">{due} 張概念卡待複習</div>}
                      {!b.hasPdf && <div className="due">這台電腦上沒有這本書的 PDF，點一下重新選擇檔案</div>}
                    </div>
                    <Button variant="ghost" size="icon" className="bkm" data-bkmenu={b.rid} aria-label="更多動作" title="更多動作">⋯</Button>
                  </Card>
                );
              })
            )}
          </div>
        </>
      )}
      <p className="msg" id="bkMsg" />
    </div>
  );
}

export function HomeSkillsSection({ data }: { data: HomeSectionsProps['skills'] }) {
  const { items, formatWhen } = data;
  return (
    <div className="hsec2">
      <SectionHeader
        level="section"
        title="寫作 Skill"
        count={`${items.length} 個・所有專案共用`}
        actions={
          <>
            <Button variant="ghost" size="sm" id="hsNew">＋ 新增</Button>
            <label className="btnlike" htmlFor="hsFile">上傳 .md／.skill／.zip</label>
            <input id="hsFile" type="file" accept=".md,.markdown,.txt,.skill,.zip" multiple style={{ display: 'none' }} />
          </>
        }
      />
      {items.length === 0 ? (
        <p className="hint">
          還沒有寫作 Skill。上傳你的 SKILL.md（或整個 .skill 壓縮檔），或直接新增一份寫作規則；之後在專案的「匯出 → 寫作指令」或「專案資訊」選用，它會附在給 LLM 的寫作指令裡。
        </p>
      ) : (
        items.map(s => (
          <div key={s.id} className="nprow">
            <span className="n">
              <b>{s.name}</b>
              <span className="hint">
                {'　'}
                {s.bodyLength.toLocaleString()} 字・{formatWhen(s.updatedAt)}更新
                {s.usedBy.length > 0 ? '・用在：' + s.usedBy.join('、') : ''}
              </span>
            </span>
            <Button size="sm" data-hse={s.id}>編輯</Button>
            <Button variant="danger" size="sm" className="ghost" data-hsd={s.id}>刪除</Button>
          </div>
        ))
      )}
    </div>
  );
}

export function HomeSections(props: HomeSectionsProps) {
  return (
    <>
      <HomePapersSection data={props.papers} />
      <HomeBooksSection data={props.books} />
      <HomeSkillsSection data={props.skills} />
    </>
  );
}

export function createHomeSectionsRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: HomeSectionsProps | null) => {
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
      activeRoot?.render(<HomeSections {...props} />);
    });
  };
}
