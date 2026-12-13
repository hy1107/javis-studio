import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'

interface Tab { id: string; name?: string; sec?: string; status?: string }
interface Props {
  meta: { tabs: Tab[]; inbox?: boolean; idea?: boolean; submit?: {target?: string} }
  current: string
  view: string
  local: boolean
  count: number
  statuses: Record<string, string>
}

function Icon({ paths, size = 15 }: { paths: string[]; size?: number }) {
  return <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={size === 12 ? 2.2 : 1.8} strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">{paths.map(d => <path key={d} d={d} />)}</svg>
}

export function ProjectTabs({ meta, current, view, local, count, statuses }: Props) {
  const { tabs, idea, inbox } = meta
  const journal = meta.submit?.target
  const papers = <button className={'tab papt' + (inbox || view === 'papers' ? ' on' : '')}
    data-tab="@papers" title="加入論文 PDF、翻譯、閱讀">
    <Icon paths={['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z','M14 3v5h5','M9 13h6M9 17h4']} />
    論文{count > 0 && <span className="pc2">{count}</span>}
  </button>
  if (inbox) return papers
  return <>
    {idea ? <button className="tab papt" data-tab="@idea">‹ 回到點子</button> : local && <>
      {papers}
      <button className={'tab papt' + (view === 'submit' ? ' on' : '')} data-tab="@submit"
        title={journal ? '目標期刊：' + journal : '推薦投稿期刊、找該期刊的相關文章'}>
        <Icon paths={['M22 2 11 13','M22 2 15 22l-4-9-9-4z']} />投稿</button>
      <button className={'tab papt' + (view === 'ms' ? ' on' : '')} data-tab="@ms"
        title="正在寫的論文：版本、老師的修訂、討論紀錄">
        <Icon paths={['M12 20h9','M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z']} />稿件</button>
    </>}
    {(local || idea) && <span className="tsep" />}
    <div className="tscroll" id="tscroll">{tabs.map(tab => {
      const name = tab.name || '未命名'
      const status = tab.status && statuses[tab.status] ? tab.status : 'plan'
      return <button key={tab.id} className={'tab' + (view === 'canvas' && current === tab.id ? ' on' : '')}
        data-tab={tab.id} title={idea ? undefined : [tab.sec, tab.name].filter(Boolean).join(' ') + '（點兩下可以改名）'}>
        {!idea && tab.sec && <b>{tab.sec}</b>}<span className="tname">{name}</span>
        {!idea && <span className={'ts ' + status} title={statuses[status]} />}
        {!idea && tabs.length > 1 && <span className="tclose" data-tclose={tab.id} role="button"
          tabIndex={-1} aria-label={'刪除頁籤 ' + name} title="刪除這個頁籤">×</span>}
      </button>
    })}</div>
    {!idea && <div className="tright">
      <button className="tab" data-tab="+" aria-label="新增頁籤">＋ 新頁籤</button>
      {tabs.length > 3 && <button className="tab tall" id="tabAll" title="所有頁籤"
        aria-label={'所有頁籤（' + tabs.length + '）'}>{tabs.length}<Icon size={12} paths={['M6 9l6 6 6-6']} /></button>}
    </div>}
  </>
}

export function mountTabs(container: HTMLElement) {
  const root = createRoot(container)
  // The scroll handler measures the active tab immediately after rendering.
  return (props: Props | null) => flushSync(() => root.render(props && <ProjectTabs {...props} />))
}
