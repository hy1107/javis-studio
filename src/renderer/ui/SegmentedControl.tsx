import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  title?: string;
  disabled?: boolean;
  /** Optional custom data-* attributes for compatibility with DOM event delegation */
  dataAttrs?: Record<string, string>;
}

export interface SegmentedControlProps<T extends string = string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange?: (value: T) => void;
  variant?: 'buttons' | 'pill';
  size?: 'md' | 'sm';
  ariaLabel?: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'buttons',
  size = 'md',
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cx(
        'seg ds-seg',
        variant === 'pill' && 'ds-seg--pill',
        size === 'sm' && 'ds-seg--sm',
        className,
      )}
    >
      {options.map(opt => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            className={cx('ds-seg__item', isActive && 'on')}
            aria-pressed={isActive}
            title={opt.title}
            disabled={opt.disabled}
            onClick={onChange ? () => onChange(opt.value) : undefined}
            {...(opt.dataAttrs || {})}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
