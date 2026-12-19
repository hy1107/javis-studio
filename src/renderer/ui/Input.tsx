import type { InputHTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type InputSize = 'md' | 'sm';
export type InputVariant = 'default' | 'underline';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  inputSize?: InputSize;
  variant?: InputVariant;
  mono?: boolean;
  invalid?: boolean;
}

export function Input({
  inputSize = 'md',
  variant = 'default',
  mono = false,
  invalid = false,
  className,
  ...rest
}: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cx(
        'ds-input',
        inputSize === 'sm' && 'ds-input--sm',
        variant === 'underline' && 'ds-input--underline',
        mono && 'mono ds-input--mono',
        className,
      )}
      {...rest}
    />
  );
}
