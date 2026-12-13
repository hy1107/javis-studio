import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

export interface JournalEvidence {
  title: string;
  doi?: string;
  year?: string | number;
}

export interface JournalItem {
  name: string;
  abbr?: string;
  publisher?: string;
  issn?: string;
  index?: string;
  quartile?: string;
  jif?: string | number;
  jifYear?: string | number;
  verified?: boolean;
  scopeFit?: string;
  reviewTime?: string;
  oa?: string;
  apc?: string;
  limits?: string;
  refStyle?: string;
  notes?: string;
  homepage?: string;
  source?: string;
  evidence?: JournalEvidence[];
}

export interface SubmitViewProps {
  note: string;
  targetName: string;
  targetCitedCount: number;
  hasClaude: boolean;
  updatedWhen: string;
  journals: JournalItem[];
  citedCounts: number[];
  safeURL: (u?: string) => string;
  mjlURL: (j: JournalItem) => string;
}

export function SubmitView({
  note,
  targetName,
  targetCitedCount,
  hasClaude,
  updatedWhen,
  journals,
  citedCounts,
  safeURL,
  mjlURL,
}: SubmitViewProps) {
  return (
    <div className="sw2">
      <div className="shh">
        <h1>投稿</h1>
        <span className="hint">依這個專案的內容推薦 SSCI／SCIE 期刊，再找目標期刊裡值得引用的相關文章。</span>
      </div>

      {targetName && (
        <div
          className="warnbox"
          style={{ background: '#eef4ef', color: '#3f5a48', borderColor: '#bcd3c2' }}
        >
          目標期刊：<b>{targetName}</b>　你的文獻庫目前引用這本期刊 <b>{targetCitedCount}</b> 篇。
          按「找這本期刊的相關文章」，Claude 會找值得引用的文章，並建議放在哪個泡泡。
        </div>
      )}

      <div className="shadd" style={{ paddingTop: 14 }}>
        <label htmlFor="sNote" style={{ marginTop: 0 }}>偏好（可留空）</label>
        <textarea
          id="sNote"
          rows={2}
          placeholder="例：希望審稿快一點、偏好 Q1、可以接受開放取用的版面費"
          defaultValue={note}
        />
        <div className="row" style={{ marginTop: 10 }}>
          <button className="pri" id="sGo" disabled={!hasClaude}>
            {journals.length > 0 ? '重新推薦期刊' : '請 Claude 推薦期刊'}
          </button>
          <button id="sCopy">複製請求，貼給 Claude</button>
          <button id="sPaste">貼上 Claude 結果</button>
        </div>
        <p className="hint" style={{ margin: '8px 0 0' }}>
          {hasClaude
            ? 'Claude Code 會讀這個專案的架構和文獻庫，上網查證每本期刊的收錄、分區與範圍，通常要 2–5 分鐘。'
            : '沒有找到 Claude Code，可以用「複製請求」貼給 claude.ai，再把回覆貼回來。'}
          收錄狀態與 JCR 分區請以 Clarivate 為準，每本期刊都有確認連結。
        </p>
      </div>

      {journals.length > 0 && (
        <>
          <div className="subsec">
            推薦的期刊（{journals.length}）
            {updatedWhen && (
              <span className="hint" style={{ font: "400 12px 'Noto Sans TC'", marginLeft: 8 }}>
                {updatedWhen}
              </span>
            )}
          </div>
          {journals.map((j, i) => {
            const isTarget = targetName === j.name;
            const cites = citedCounts[i] || 0;
            const metaLine = [j.publisher, j.issn ? 'ISSN ' + j.issn : ''].filter(Boolean).join(' · ');
            const details: Array<[string, string | undefined]> = [
              ['審稿時間', j.reviewTime],
              ['出版模式', j.oa],
              ['版面費', j.apc],
              ['格式限制', j.limits],
              ['引用格式', j.refStyle],
              ['備註', j.notes],
            ];
            const homepage = safeURL(j.homepage);
            const source = safeURL(j.source);

            return (
              <article key={j.name + '-' + i} className={'jcard' + (isTarget ? ' tgt' : '')}>
                <h3>
                  {j.name}
                  {j.abbr && (
                    <span className="hint" style={{ font: "400 14px 'Noto Sans TC'" }}>
                      {j.abbr}
                    </span>
                  )}
                  {isTarget && <span className="jbadge tg">目標期刊</span>}
                </h3>
                <div className="jm">{metaLine}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {j.index && <span className="jbadge ix">{j.index}</span>}
                  {j.quartile && (
                    <span className={'jbadge' + (/q1/i.test(j.quartile) ? ' q1' : '')}>
                      {j.quartile}
                    </span>
                  )}
                  {j.jif && (
                    <span className="jbadge">
                      IF {j.jif}{j.jifYear ? `（${j.jifYear}）` : ''}
                    </span>
                  )}
                  {j.verified === false && <span className="jbadge uv">部分資料待確認</span>}
                  {cites > 0 && <span className="jbadge">你已引用 {cites} 篇</span>}
                </div>
                {j.scopeFit && <p style={{ fontSize: 14, margin: '10px 0 0' }}>{j.scopeFit}</p>}
                <dl className="jgrid">
                  {details.filter(([, v]) => Boolean(v)).map(([k, v]) => (
                    <span key={k} style={{ display: 'contents' }}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </span>
                  ))}
                </dl>
                {(j.evidence || []).length > 0 && (
                  <>
                    <div className="hint" style={{ marginTop: 8 }}>近年相關論文：</div>
                    <ul>
                      {(j.evidence || []).map((e, idx) => {
                        const doiUrl = safeURL(e.doi);
                        return (
                          <li key={idx}>
                            {doiUrl ? (
                              <a href={doiUrl} target="_blank" rel="noopener">{e.title}</a>
                            ) : (
                              e.title
                            )}
                            {e.year ? `（${e.year}）` : ''}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                <div className="row" style={{ marginTop: 12 }}>
                  {isTarget ? (
                    <>
                      <button className="pri" data-jart={i}>找這本期刊的相關文章</button>
                      <button className="ghost" data-junset="1">取消目標</button>
                    </>
                  ) : (
                    <button className="pri" data-jset={i}>設為目標期刊</button>
                  )}
                  {homepage && (
                    <a className="hint" href={homepage} target="_blank" rel="noopener" style={{ alignSelf: 'center' }}>
                      期刊官網
                    </a>
                  )}
                  <a className="hint" href={mjlURL(j)} target="_blank" rel="noopener" style={{ alignSelf: 'center' }}>
                    到 Clarivate 確認收錄
                  </a>
                  {source && (
                    <a className="hint" href={source} target="_blank" rel="noopener" style={{ alignSelf: 'center' }}>
                      分區資料來源
                    </a>
                  )}
                  <span style={{ flex: 1 }} />
                  <button className="ghost" data-jdel={i}>移除</button>
                </div>
              </article>
            );
          })}
        </>
      )}
    </div>
  );
}

export function createSubmitRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: SubmitViewProps | null) => {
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
      activeRoot?.render(<SubmitView {...props} />);
    });
  };
}
