import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="-mx-3 flex w-fit min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 type-control text-text transition-colors hover:bg-hover-fill active:bg-surface-active sm:min-h-9 [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown className="shrink-0 text-text-faint transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}
