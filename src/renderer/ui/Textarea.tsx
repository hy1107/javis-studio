import type { TextareaHTMLAttributes } from 'react';
import { cx } from './cx.ts';

export type TextareaSize = 'md' | 'sm';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  textareaSize?: TextareaSize;
  mono?: boolean;
  invalid?: boolean;
}

export function Textarea({
  textareaSize = 'md',
  mono = false,
  invalid = false,
  className,
  ...rest
}: TextareaProps) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cx(
        'ds-textarea',
        textareaSize === 'sm' && 'ds-textarea--sm',
        mono && 'mono ds-textarea--mono',
        className,
      )}
      {...rest}
    />
  );
}
