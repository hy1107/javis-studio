import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

export interface CanvasBubbleItem {
  id: string;
  typeKey: string;
  typeName: string;
  title: string;
  detail?: string;
  figure?: string;
  statusKey: string;
  statusLabel: string;
  hasFormula: boolean;
  refCount: number;
  selected: boolean;
  x: number;
  y: number;
  w?: number;
}

export interface CanvasNodesProps {
  nodes: CanvasBubbleItem[];
}

export function CanvasNodes({ nodes }: CanvasNodesProps) {
  return (
    <>
      {nodes.map(n => {
        const style: CSSProperties = {
          left: n.x,
          top: n.y,
          ...(n.w ? { width: n.w } : {}),
        };
        return (
          <div
            key={n.id}
            className={`bub t-${n.typeKey}${n.selected ? ' sel' : ''}`}
            data-id={n.id}
            tabIndex={0}
            style={style}
          >
            <div className="bt">{n.typeName}</div>
            <div className="bn">{n.title || '未命名'}</div>
            {n.detail && <div className="bd">{n.detail}</div>}
            {n.figure && <span className="bf">{n.figure}</span>}
            <div className="bm">
              <span className={'dot ' + n.statusKey} />
              {n.statusLabel}
              {n.hasFormula ? ' · 公式' : ''}
              {n.refCount > 0 ? ` · 文獻 ${n.refCount}` : ''}
            </div>
            <div className="port" title="拖到另一個泡泡來連線" />
            <span className="bw" data-bw="" aria-label="調整寬度" title="拖曳調整寬度" />
          </div>
        );
      })}
    </>
  );
}

export function mountCanvasNodes(container: HTMLElement) {
  const root: Root = createRoot(container);
  return (props: CanvasNodesProps | null) => {
    flushSync(() => {
      root.render(props ? <CanvasNodes {...props} /> : null);
    });
  };
}
