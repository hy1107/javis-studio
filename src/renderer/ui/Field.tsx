import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx.ts';

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  compact?: boolean;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  compact = false,
  className,
  children,
  ...rest
}: FieldProps) {
  return (
    <div className={cx('ds-field', compact && 'ds-field--compact', className)} {...rest}>
      {label && (
        <label className="ds-field__label" htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="ds-field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <p className="ds-field__error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="ds-field__hint">{hint}</p>
      ) : null}
    </div>
  );
}
