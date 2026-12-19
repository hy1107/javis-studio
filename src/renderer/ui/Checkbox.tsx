import type { InputHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx.ts';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: ReactNode;
  description?: ReactNode;
  compact?: boolean;
  wrapperClassName?: string;
}

export function Checkbox({
  label,
  description,
  compact = false,
  wrapperClassName,
  className,
  ...rest
}: CheckboxProps) {
  return (
    <label className={cx('chk ds-checkbox', compact && 'ds-checkbox--compact', wrapperClassName)}>
      <input type="checkbox" className={className} {...rest} />
      {(label || description) && (
        <span>
          {label}
          {description && <span className="ds-checkbox__desc">{description}</span>}
        </span>
      )}
    </label>
  );
}
