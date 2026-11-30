import type { ComponentPropsWithRef } from 'react';
import { FIELD_SHELL } from './Input';

interface TextareaProps extends ComponentPropsWithRef<'textarea'> {
  invalid?: boolean;
  mono?: boolean;
}

// block: inline-block이면 글자 기준선 아래 여백이 붙어 입력 → 도움말이 4px이 아니라 10px이 된다(DESIGN.md §6 폼 리듬).
export function Textarea({ invalid = false, mono = false, className = '', ...props }: TextareaProps) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={`${FIELD_SHELL} block py-2.5 max-sm:text-base placeholder:text-text-faint ${mono ? 'font-mono' : ''} ${className}`}
      {...props}
    />
  );
}
