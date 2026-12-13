import type { HTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type CalloutTone = 'warn' | 'success' | 'info' | 'danger';

export interface CalloutProps extends HTMLAttributes<HTMLDivElement> {
  tone?: CalloutTone;
}

export function Callout({ tone = 'warn', className, ...rest }: CalloutProps) {
  return (
    <div
      className={cx('ds-callout', `ds-callout--${tone}`, className)}
      {...rest}
    />
  );
}
