import type { HTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type BadgeTone =
  | 'neutral'
  | 'outline'
  | 'accent'
  | 'accent-solid'
  | 'info'
  | 'success'
  | 'warn'
  | 'danger'
  | 'mauve'
  | 'dark';

export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
}

export function Badge({
  tone = 'neutral',
  size = 'sm',
  className,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cx(
        'ds-badge',
        `ds-badge--${tone}`,
        size === 'md' && 'ds-badge--md',
        className,
      )}
      {...rest}
    />
  );
}
