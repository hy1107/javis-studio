import type { HTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type ProgressTone = 'ok' | 'warn' | 'accent' | 'info';

export interface ProgressSegment {
  value: number;
  tone?: ProgressTone;
  className?: string;
}

export interface ProgressBarProps extends HTMLAttributes<HTMLDivElement> {
  /** Single-segment percentage (0–100) */
  value?: number;
  /** Multi-segment percentages (overrides value when provided) */
  segments?: ProgressSegment[];
  tone?: ProgressTone;
  size?: 'sm' | 'md';
  label?: string;
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

export function ProgressBar({
  value = 0,
  segments,
  tone = 'ok',
  size = 'sm',
  label,
  className,
  ...rest
}: ProgressBarProps) {
  const list: ProgressSegment[] = segments ?? [{ value, tone }];

  return (
    <div
      className={cx('ds-progress', size === 'md' && 'ds-progress--md', className)}
      {...rest}
    >
      <span className="ds-progress__track">
        {list.map((seg, idx) => (
          <i
            key={idx}
            className={cx(
              'ds-progress__fill',
              `ds-progress__fill--${seg.tone ?? 'ok'}`,
              seg.className,
            )}
            style={{ width: `${clampPct(seg.value)}%` }}
          />
        ))}
      </span>
      {label !== undefined && <span className="ds-progress__label">{label}</span>}
    </div>
  );
}
