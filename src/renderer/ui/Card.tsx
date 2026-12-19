import type { HTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type CardPadding = 'sm' | 'md' | 'lg';
export type CardElement = 'article' | 'div' | 'section';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: CardElement;
  padding?: CardPadding;
  interactive?: boolean;
  highlighted?: boolean;
  dashed?: boolean;
}

export function Card({
  as = 'article',
  padding = 'md',
  interactive = false,
  highlighted = false,
  dashed = false,
  className,
  ...rest
}: CardProps) {
  const cls = cx(
    'ds-card',
    padding === 'sm' && 'ds-card--pad-sm',
    padding === 'lg' && 'ds-card--pad-lg',
    interactive && 'ds-card--interactive',
    highlighted && 'ds-card--highlighted',
    dashed && 'ds-card--dashed',
    className,
  );

  if (as === 'div') return <div className={cls} {...rest} />;
  if (as === 'section') return <section className={cls} {...rest} />;
  return <article className={cls} {...rest} />;
}
