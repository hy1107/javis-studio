import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

export interface ShelfPaperCard {
  id: string;
  title: string;
  key?: string;
  authors?: string;
  year?: string;
  statusHtml: string;
  categories: string[];
  progressPct: number;
  transLabel: string;
}

export interface ShelfNoPdfItem {
  id: string;
  title: string;
  meta: string;
}

export interface PaperShelfProps {
  inbox: boolean;
  totalWithPdf: number;
  counts: { unread: number; reading: number; read: number };
  activeFilter: string;
  catBarHtml: string;
  cards: ShelfPaperCard[];
  synthListHtml: string;
  noPdfItems: ShelfNoPdfItem[];
}

export function PaperShelfView({
  inbox,
  totalWithPdf,
  counts,
  activeFilter,
  catBarHtml,
  cards,
  synthListHtml,
  noPdfItems,
}: PaperShelfProps) {
  const filters: Array<[string, string, number]> = [
    ['all', '全部', totalWithPdf],
    ['unread', '未讀', counts.unread],
    ['reading', '閱讀中', counts.reading],
    ['read', '已讀', counts.read],
  ];

  return (
    <div className="sw2">
      <div className="shh">
        <h1>{inbox ? '未分專案' : '論文'}</h1>
        <span className="hint">
          {inbox
            ? '還沒決定放進哪個專案的論文。之後可以按每篇的「移到…」放進專案。'
            : '加入 PDF 後會在背景翻譯成繁體中文，可以劃線、寫筆記、問 AI。'}
        </span>
        <button id="clipBtn" title="從論文截取的圖表">素材夾</button>
      </div>

      <div className="shadd" id="shelfAdd" />

      {totalWithPdf > 0 && catBarHtml && (
        <div dangerouslySetInnerHTML={{ __html: catBarHtml }} />
      )}

      {totalWithPdf > 0 ? (
        <>
          <div className="seg">
            {filters.map(([k, label, n]) => (
              <button key={k} data-sf={k} className={activeFilter === k ? 'on' : ''}>
                {label}（{n}）
              </button>
            ))}
          </div>
          <div className="ppgrid">
            {cards.length === 0 ? (
              <p className="hint">沒有符合的論文。</p>
            ) : (
              cards.map(c => (
                <article
                  key={c.id}
                  className="pp"
                  tabIndex={0}
                  data-read={c.id}
                  aria-label={'閱讀 ' + (c.title || c.key || '')}
                >
                  <h3>{c.title || c.key}</h3>
                  <div className="au">
                    {[c.key, c.authors, c.year].filter(Boolean).join(' · ')}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span dangerouslySetInnerHTML={{ __html: c.statusHtml }} />
                    {c.categories.map((cat, idx) => (
                      <span key={idx} className="ctag">{cat}</span>
                    ))}
                  </div>
                  <div className="pr">
                    <span className="bar"><i style={{ width: `${c.progressPct}%` }} /></span>
                    <span>{c.transLabel}</span>
                  </div>
                  <div className="row">
                    <button className="pri" data-read={c.id}>閱讀</button>
                    <button className="ghost" data-catbtn={c.id}>分類</button>
                    <button className="ghost" data-cite-btn={c.id}>複製引用</button>
                    <button className="ghost" data-move={c.id}>移到…</button>
                  </div>
                </article>
              ))
            )}
          </div>
        </>
      ) : (
        <p className="hint">還沒有論文。把 PDF 拖到上面的框裡就可以開始。</p>
      )}

      {synthListHtml && <div dangerouslySetInnerHTML={{ __html: synthListHtml }} />}

      {noPdfItems.length > 0 && (
        <div className="nopdf">
          <h3>文獻庫裡還沒附 PDF 的文獻（{noPdfItems.length}）</h3>
          {noPdfItems.map(r => (
            <div key={r.id} className="nprow">
              <span className="n">
                {r.title}
                <span className="hint">{'　'}{r.meta}</span>
              </span>
              <button data-attach={r.id}>附上 PDF</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function createPaperShelfRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: PaperShelfProps | null) => {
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
      activeRoot?.render(<PaperShelfView {...props} />);
    });
  };
}
