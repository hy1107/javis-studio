import { flushSync } from 'react-dom'
import { useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

export function mountSaveStatus(element: HTMLElement) {
  let state = { text: element.textContent, tone: '' }
  const listeners = new Set<() => void>()
  function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  function SaveStatus() {
    const { text, tone } = useSyncExternalStore(subscribe, () => state)
    return <span id="stat" className={'stat ' + tone} role="status">{text}</span>
  }
  const root = createRoot(element)
  flushSync(() => root.render(<SaveStatus />))
  return (text: string, tone = '') => {
    state = { text, tone }
    listeners.forEach(listener => listener())
  }
}
