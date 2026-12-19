import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Badge, Button, EmptyState, Input, ProgressBar, SegmentedControl, Select } from '../../ui/index.ts';

export interface TeachingTermOption {
  id: string;
  name: string;
}

export interface TeachingSchoolBadge {
  color: string;
  name: string;
  statusText: string;
}

export interface TeachingCourseSummary {
  id: string;
  name: string;
  schoolColor: string;
  subtitle: string;
  done: number;
  total: number;
}

export interface TeachingUpcomingEvent {
  id: string;
  dateLabel: string;
  dowLabel: string;
  title: string;
  meta: string;
}

export interface TeachingMaterialRow {
  id: string;
  kind: 'file' | 'link';
  icon: string;
  title: string;
  url?: string;
  meta: string;
  tags: string[];
  note?: string;
}

export interface TeachingCourseDetailProps {
  id: string;
  name: string;
  kind: string;
  schoolColor: string;
  metaLine1: string;
  metaLine2: string;
  syllabus?: string;
  activeTab: 'w' | 'm';
  matsCount: number;
  scheduleTableHtml: string;
  materials: {
    totalCount: number;
    unassignedCount: number;
    weekOptions: Array<{ key: string; label: string; count: number }>;
    weekFilter: string;
    query: string;
    rows: TeachingMaterialRow[];
  };
}

export interface TeachingViewProps {
  loading: boolean;
  terms: TeachingTermOption[];
  activeTerm: TeachingTermOption | null;
  courseDetail: TeachingCourseDetailProps | null;
  overview: {
    weekRangeText: string;
    isCurrentWeek: boolean;
    schoolBadges: TeachingSchoolBadge[];
    weekCount: number;
    weekCardsHtml: string;
    gridHtml: string;
    courses: TeachingCourseSummary[];
    upcomingEvents: TeachingUpcomingEvent[];
  } | null;
}

function MaterialsSection({ data }: { data: TeachingCourseDetailProps['materials'] }) {
  const { totalCount, unassignedCount, weekOptions, weekFilter, query, rows } = data;
  return (
    <div className="tmz" data-mdrop="1">
      <div className="tmtool">
        <Button variant="primary" data-t="mat-file">＋ 上傳檔案</Button>
        <input type="file" id="tmFile" multiple hidden />
        <Button data-t="mat-link">＋ 加連結</Button>
        <span className="hint">PDF、Word、簡報、網頁、論文、YouTube 都可以；檔案也能直接拖進來</span>
        <span style={{ flex: 1 }} />
        <Select id="tmF" selectSize="sm" autoWidth aria-label="篩選週次" defaultValue={weekFilter}>
          <option value="">全部（{totalCount}）</option>
          <option value="_none">還沒指定週次（{unassignedCount}）</option>
          {weekOptions.map(opt => (
            <option key={opt.key} value={opt.key}>{opt.label}（{opt.count}）</option>
          ))}
        </Select>
        <Input id="tmQ" type="search" inputSize="sm" placeholder="搜尋標題、筆記、標籤" defaultValue={query} />
      </div>
      <div className="tml">
        {rows.length === 0 ? (
          <p className="hint tmempty">
            {totalCount > 0 ? '沒有符合的資料。' : '還沒有教材。上傳檔案、貼連結，或把檔案拖到這裡。'}
          </p>
        ) : (
          rows.map(m => (
            <div key={m.id} className="tmr" data-mid={m.id}>
              <span className="tmi" aria-hidden="true">{m.icon}</span>
              <div className="tmb">
                {m.kind === 'link' ? (
                  <a href={m.url} target="_blank" rel="noopener" className="tmt">{m.title}</a>
                ) : (
                  <button className="tmt lnk" data-mopen="1">{m.title}</button>
                )}
                <div className="hint">{m.meta}</div>
                {m.tags.length > 0 && (
                  <div className="idm">
                    {m.tags.map((tag, idx) => (
                      <Badge key={idx} tone="neutral" className="idt">{tag}</Badge>
                    ))}
                  </div>
                )}
                {m.note && <div className="tmn">{m.note}</div>}
              </div>
              <div className="tma">
                {m.kind === 'file' && <Button variant="ghost" size="sm" data-mdl="1">下載</Button>}
                <Button variant="ghost" size="sm" data-medit="1">編輯</Button>
                <Button variant="danger" size="sm" className="ghost" data-mdel="1">刪除</Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function CourseDetailSection({ course: c }: { course: TeachingCourseDetailProps }) {
  return (
    <div className="hw">
      <div className="tcv">
        <Button variant="ghost" data-t="back">‹ 回到教學</Button>
        <div className="tch">
          <h1>
            <span className="sdot" style={{ background: c.schoolColor }} />
            {c.name}
          </h1>
          <div className="tmeta">{c.metaLine1}</div>
          <div className="tmeta">
            {c.metaLine2}
            {c.syllabus && (
              <>
                ・<a href={c.syllabus} target="_blank" rel="noopener">課程大綱 ↗</a>
              </>
            )}
          </div>
          <div className="row">
            <Button data-t="course-edit">編輯課程</Button>
            <Button data-t="course-copy">複製到其他學期</Button>
            <Button data-t="course-exp">匯出進度表</Button>
            <Button data-t="course-nlm">NotebookLM</Button>
            <span style={{ flex: 1 }} />
            <Button variant="danger" className="ghost" data-t="course-del">刪除課程</Button>
          </div>
        </div>
        <SegmentedControl
          className="tctab"
          ariaLabel="課程檢視切換"
          value={c.activeTab}
          options={[
            {
              value: 'w',
              label: c.kind === 'adhoc' ? '上課紀錄' : '每週進度',
              dataAttrs: { 'data-t': 'ctab-w' },
            },
            {
              value: 'm',
              label: `教材與參考資料（${c.matsCount}）`,
              dataAttrs: { 'data-t': 'ctab-m' },
            },
          ]}
        />
        {c.activeTab === 'm' ? (
          <MaterialsSection data={c.materials} />
        ) : (
          <div className="ttw" dangerouslySetInnerHTML={{ __html: c.scheduleTableHtml }} />
        )}
      </div>
    </div>
  );
}

export function TeachingView({ loading, terms, activeTerm, courseDetail, overview }: TeachingViewProps) {
  if (loading) {
    return (
      <div className="hw">
        <EmptyState variant="boxed" title="載入中…" />
      </div>
    );
  }

  if (courseDetail) {
    return <CourseDetailSection course={courseDetail} />;
  }

  const header = (
    <div className="hh">
      <h1>教學</h1>
      {terms.length > 0 && (
        <>
          <Select id="tTerm" selectSize="sm" autoWidth aria-label="學期" defaultValue={activeTerm?.id || ''}>
            {terms.map(x => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
            <option value="__new">＋ 新增學期…</option>
          </Select>
          <button
            className="ghost ticon"
            data-t="term-edit"
            title="改學期名稱、刪除學期"
            aria-label="改學期名稱、刪除學期"
          >
            ✎
          </button>
        </>
      )}
      <span style={{ flex: 1 }} />
      {activeTerm && (
        <>
          <Button variant="ghost" data-t="ics" title="匯入 Google 日曆或 Apple 行事曆">匯出行事曆</Button>
          <Button data-t="ev-new" title="演講、會議等一次性的行程">＋ 新增行程</Button>
          <Button variant="primary" data-t="course-new">＋ 新增課程</Button>
        </>
      )}
    </div>
  );

  if (!activeTerm || !overview) {
    return (
      <div className="hw">
        {header}
        <EmptyState
          variant="boxed"
          title="先建立一個學期"
          description="學期就像一個資料夾，只要取名字（例如 115-2）。各校的開學日、週數在新增課程時再填。"
          actions={<Button variant="primary" data-t="term-new">建立學期</Button>}
        />
      </div>
    );
  }

  return (
    <div className="hw tw">
      {header}
      <div className="twk">
        <button data-t="wk-" aria-label="上一週">‹</button>
        <b>{overview.weekRangeText}</b>
        <button data-t="wk+" aria-label="下一週">›</button>
        {!overview.isCurrentWeek && <button className="ghost" data-t="wk0">回到本週</button>}
        {overview.schoolBadges.length > 0 && (
          <div className="twcs">
            {overview.schoolBadges.map((sc, idx) => (
              <span key={idx} className="twc">
                <i className="sdot" style={{ background: sc.color }} />
                {sc.name}{'　'}{sc.statusText}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="tlay">
        <div>
          <div className="tsec">
            <h3>這週的行程（{overview.weekCount}）</h3>
            {overview.weekCardsHtml ? (
              <div dangerouslySetInnerHTML={{ __html: overview.weekCardsHtml }} />
            ) : (
              <p className="hint">這週沒有課，也沒有其他行程。</p>
            )}
          </div>
          <div className="tsec">
            <h3>行程表</h3>
            <div dangerouslySetInnerHTML={{ __html: overview.gridHtml }} />
          </div>
        </div>

        <aside className="tside">
          <div className="tsec">
            <h3>{activeTerm.name} 的課程（{overview.courses.length}）</h3>
            {overview.courses.length === 0 ? (
              <p className="hint">還沒有課程。按「＋ 新增課程」。</p>
            ) : (
              overview.courses.map(c => {
                const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
                return (
                  <button key={c.id} className="tcl" data-topen={c.id}>
                    <span className="sdot" style={{ background: c.schoolColor }} />
                    <span className="tclb">
                      <b>{c.name}</b>
                      <span className="hint">{c.subtitle}</span>
                      <ProgressBar value={pct} label={`${c.done}／${c.total}`} />
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {overview.upcomingEvents.length > 0 && (
            <div className="tsec">
              <h3>接下來的行程</h3>
              {overview.upcomingEvents.map(e => (
                <button key={e.id} className="tcl" data-tev={e.id}>
                  <span className="tevd">
                    <b>{e.dateLabel}</b>
                    <span>{e.dowLabel}</span>
                  </span>
                  <span className="tclb">
                    <b>{e.title}</b>
                    <span className="hint">{e.meta}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export function createTeachingRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: TeachingViewProps | null) => {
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
      activeRoot?.render(<TeachingView {...props} />);
    });
  };
}
