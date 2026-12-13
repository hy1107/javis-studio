import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export interface EmptyStateProps {
  variant?: 'boxed' | 'inline';
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function EmptyState({
  variant = 'inline',
  title,
  description,
  actions,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cx(
        'ds-empty',
        variant === 'boxed' ? 'hempty ds-empty--boxed' : 'ds-empty--inline',
        className,
      )}
    >
      {title && <h2 className="ds-empty__title">{title}</h2>}
      {description && <p className="ds-empty__desc">{description}</p>}
      {actions && <div className="act ds-empty__actions">{actions}</div>}
    </div>
  );
}
