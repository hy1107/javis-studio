import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Badge, Button, Callout, Card, Field, SectionHeader, Textarea } from '../../ui/index.ts';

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
      <SectionHeader
        level="page"
        title="投稿"
        description="依這個專案的內容推薦 SSCI／SCIE 期刊，再找目標期刊裡值得引用的相關文章。"
      />

      {targetName && (
        <Callout tone="success" style={{ marginBottom: 14 }}>
          目標期刊：<b>{targetName}</b>　你的文獻庫目前引用這本期刊 <b>{targetCitedCount}</b> 篇。
          按「找這本期刊的相關文章」，Claude 會找值得引用的文章，並建議放在哪個泡泡。
        </Callout>
      )}

      <div className="shadd" style={{ paddingTop: 14 }}>
        <Field label="偏好（可留空）" htmlFor="sNote" compact>
          <Textarea
            id="sNote"
            rows={2}
            placeholder="例：希望審稿快一點、偏好 Q1、可以接受開放取用的版面費"
            defaultValue={note}
          />
        </Field>
        <div className="row" style={{ marginTop: 10 }}>
          <Button variant="primary" id="sGo" disabled={!hasClaude}>
            {journals.length > 0 ? '重新推薦期刊' : '請 Claude 推薦期刊'}
          </Button>
          <Button id="sCopy">複製請求，貼給 Claude</Button>
          <Button id="sPaste">貼上 Claude 結果</Button>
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
              <Card
                key={j.name + '-' + i}
                className={'jcard' + (isTarget ? ' tgt' : '')}
                highlighted={isTarget}
              >
                <h3>
                  {j.name}
                  {j.abbr && (
                    <span className="hint" style={{ font: "400 14px 'Noto Sans TC'" }}>
                      {j.abbr}
                    </span>
                  )}
                  {isTarget && <Badge tone="accent-solid">目標期刊</Badge>}
                </h3>
                <div className="jm">{metaLine}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {j.index && <Badge tone="info">{j.index}</Badge>}
                  {j.quartile && (
                    <Badge tone={/q1/i.test(j.quartile) ? 'success' : 'outline'}>
                      {j.quartile}
                    </Badge>
                  )}
                  {j.jif && (
                    <Badge tone="outline">
                      IF {j.jif}{j.jifYear ? `（${j.jifYear}）` : ''}
                    </Badge>
                  )}
                  {j.verified === false && <Badge tone="warn">部分資料待確認</Badge>}
                  {cites > 0 && <Badge tone="outline">你已引用 {cites} 篇</Badge>}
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
                      <Button variant="primary" size="sm" data-jart={i}>找這本期刊的相關文章</Button>
                      <Button variant="ghost" size="sm" data-junset="1">取消目標</Button>
                    </>
                  ) : (
                    <Button variant="primary" size="sm" data-jset={i}>設為目標期刊</Button>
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
                  <Button variant="ghost" size="sm" data-jdel={i}>移除</Button>
                </div>
              </Card>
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
