import { createRoot } from 'react-dom/client';
import { Button } from '../../ui/index.ts';

interface ToolbarProps {
  types: Record<string, { name: string }>;
  canUndo: boolean;
  showRefs: boolean;
}

export function CanvasToolbar({ types, canUndo, showRefs }: ToolbarProps) {
  return (
    <>
      {Object.entries(types).map(([key, type]) => (
        <Button key={key} size="sm" className={'t-' + key} data-add={key}>
          <span className="sw" />{type.name}
        </Button>
      ))}
      <Button size="sm" data-tool="frame" title="用區塊把泡泡分成階段">＋ 區塊</Button>
      <Button size="sm" data-tool="note" title="在畫布上放一段文字（註解、說明）">＋ 文字</Button>
      <Button size="sm" data-tool="todo" title="放一個可以打勾的待辦事項">＋ 待辦</Button>
      <span className="sep" />
      <Button size="sm" data-tool="undo" disabled={!canUndo} title="Ctrl+Z">復原</Button>
      <Button size="sm" data-tool="layout" title="依流程順序自動排列">自動排列</Button>
      <Button size="sm" data-tool="refs" aria-pressed={showRefs} title="在畫布上顯示文獻卡片與細線">
        {showRefs ? '隱藏文獻' : '顯示文獻'}
      </Button>
      <Button size="sm" data-tool="img" title="把這個頁籤存成 PNG 或 SVG 圖片">匯出圖片</Button>
    </>
  );
}

// Keep the existing #tools click delegate while canvas actions move out of index.html.
export function mountToolbar(container: HTMLElement) {
  const root = createRoot(container);
  return (props: ToolbarProps | null) => root.render(props && <CanvasToolbar {...props} />);
}
export { mountTabs } from '../projects/ProjectTabs';
export { mountSaveStatus } from '../projects/SaveStatus';
export { createHomeProjectGridRenderer, createHomeTrashRenderer } from '../home/ProjectGrid';
export { createHomeSectionsRenderer } from '../home/HomeSections';
export { createIdeasBoardRenderer, createIdeaDetailRenderer } from '../ideas/IdeasView';
export { createManuscriptsRenderer } from '../manuscripts/ManuscriptsView';
export { createSubmitRenderer } from '../submit/SubmitView';
export { createWeekStripRenderer } from '../teaching/WeekStripView';
export { createPaperShelfRenderer } from '../papers/PaperShelfView';
export { createTeachingRenderer } from '../teaching/TeachingView';
export { mountCanvasNodes } from './CanvasNodesView';
export { mountInspector } from './InspectorView';
export { createReaderProgressRenderer, createReaderSideRenderer } from '../reader/ReaderSideView';
export { createDesignSystemRenderer } from '../design-system/DesignSystemView';
