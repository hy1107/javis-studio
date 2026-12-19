import type { SelectHTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type SelectSize = 'md' | 'sm';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  selectSize?: SelectSize;
  autoWidth?: boolean;
  invalid?: boolean;
  options?: SelectOption[];
}

export function Select({
  selectSize = 'md',
  autoWidth = false,
  invalid = false,
  options,
  children,
  className,
  ...rest
}: SelectProps) {
  return (
    <select
      aria-invalid={invalid || undefined}
      className={cx(
        'ds-select',
        selectSize === 'sm' && 'ds-select--sm',
        autoWidth && 'ds-select--auto',
        className,
      )}
      {...rest}
    >
      {options
        ? options.map(opt => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))
        : children}
    </select>
  );
}
