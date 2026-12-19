import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Button, SectionHeader } from '../../ui/index.ts';

export interface WeekChipItem {
  key: string;
  kind: 'event' | 'course' | 'due';
  id: string;
  label: string;
  text: string;
  title?: string;
  color?: string;
}

export interface WeekStripProps {
  rangeText: string;
  isCurrentWeek: boolean;
  isDashboard: boolean;
  collapsed: boolean;
  chips: WeekChipItem[];
  gridHtml: string;
}

export function WeekStripView({
  rangeText,
  isCurrentWeek,
  isDashboard,
  collapsed,
  chips,
  gridHtml,
}: WeekStripProps) {
  const isHidden = collapsed && !isDashboard;
  return (
    <div className="hw hdash">
      <div className={'wks' + (isHidden ? ' off' : '')}>
        <SectionHeader
          level="section"
          title="本週行程"
          count={rangeText}
          actions={
            <>
              <Button variant="ghost" size="sm" data-wk="-" aria-label="上一週">‹</Button>
              {!isCurrentWeek && <Button variant="ghost" size="sm" data-wk="0">本週</Button>}
              <Button variant="ghost" size="sm" data-wk="+" aria-label="下一週">›</Button>
              {!isDashboard && (
                <Button variant="ghost" size="sm" data-wk="t">{collapsed ? '展開' : '收合'}</Button>
              )}
            </>
          }
        />
        {!isHidden && (
          <>
            {chips.length > 0 && (
              <div className="wkchips">
                <span className="hint">截止與沒排時間的：</span>
                {chips.map(chip => {
                  const style = chip.color ? ({ '--sc': chip.color } as CSSProperties) : undefined;
                  if (chip.kind === 'due') {
                    return (
                      <button
                        key={chip.key}
                        className="wki due"
                        data-wkd={chip.id}
                        title={chip.title}
                      >
                        <b>{chip.label}</b>
                        {chip.text}
                      </button>
                    );
                  }
                  return (
                    <button
                      key={chip.key}
                      className={'wki' + (chip.kind === 'event' ? ' ev' : '')}
                      data-tev={chip.kind === 'event' ? chip.id : undefined}
                      data-tcourse={chip.kind === 'course' ? chip.id : undefined}
                      style={style}
                    >
                      <b>{chip.label}</b>
                      {chip.text}
                    </button>
                  );
                })}
              </div>
            )}
            {gridHtml && <div dangerouslySetInnerHTML={{ __html: gridHtml }} />}
          </>
        )}
      </div>
    </div>
  );
}

export function createWeekStripRenderer() {
  let activeContainer: HTMLElement | null = null;
  let activeRoot: Root | null = null;
  return (container: HTMLElement | null, props: WeekStripProps | null) => {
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
      activeRoot?.render(<WeekStripView {...props} />);
    });
  };
}
