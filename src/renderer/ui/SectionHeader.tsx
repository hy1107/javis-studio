import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type SectionHeaderLevel = 'page' | 'section' | 'sub';

export interface SectionHeaderProps {
  level?: SectionHeaderLevel;
  title: ReactNode;
  count?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function SectionHeader({
  level = 'section',
  title,
  count,
  description,
  actions,
  className,
}: SectionHeaderProps) {
  const Heading = level === 'page' ? 'h1' : level === 'section' ? 'h2' : 'h3';
  const legacyClass = level === 'page' ? 'shh' : level === 'section' ? 'hh2' : 'subsec';

  return (
    <div
      className={cx(
        legacyClass,
        'ds-section-header',
        `ds-section-header--${level}`,
        className,
      )}
    >
      <Heading>{title}</Heading>
      {count !== undefined && count !== null && (
        <span className="cnt ds-section-header__count">{count}</span>
      )}
      {description && <span className="hint ds-section-header__desc">{description}</span>}
      {actions && <div className="ds-section-header__actions">{actions}</div>}
    </div>
  );
}
