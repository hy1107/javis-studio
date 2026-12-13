import type { ButtonHTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm' | 'xs' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  default: '',
  primary: 'pri ds-btn--primary',
  ghost: 'ghost ds-btn--ghost',
  danger: 'danger ds-btn--danger',
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  md: '',
  sm: 'ds-btn--sm',
  xs: 'ds-btn--xs',
  icon: 'ds-btn--icon',
};

export function Button({
  variant = 'default',
  size = 'md',
  active = false,
  type = 'button',
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('ds-btn', VARIANT_CLASS[variant], SIZE_CLASS[size], active && 'on', className)}
      {...rest}
    />
  );
}
