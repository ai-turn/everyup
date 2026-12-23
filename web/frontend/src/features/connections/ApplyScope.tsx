import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * 연결 대화 상자의 적용 범위. 접힌 줄에 `적용 범위`와 짧은 요약만 보이고, 문장(그리고 흐름마다 덧붙는 안내 `children`)은 펼쳐야 보인다.
 * 모든 연결 대화 상자에서 본문 첫 줄 같은 자리에 둔다(DESIGN.md §9.17). 모양은 폼의 접힘 영역(`고급`, §6)과 같다.
 */
export function ApplyScope({ scope, children }: { scope: { summary: string; detail: string }; children?: ReactNode }) {
  return (
    <details className="group">
      <summary className="-mx-3 flex min-h-11 cursor-pointer list-none items-center gap-x-2 rounded-md px-3 py-1 type-label text-text transition-colors hover:bg-hover-fill active:bg-surface-active sm:min-h-9 [&::-webkit-details-marker]:hidden">
        <span className="shrink-0">적용 범위</span>
        <span className="min-w-0 type-caption text-text-muted">{scope.summary.split(' · ').map((part, index) => <span key={part}>{index > 0 && ' · '}<span className="inline-block">{part}</span></span>)}</span>
        <ChevronDown className="ml-auto shrink-0 text-text-faint transition-transform group-open:rotate-180" />
      </summary>
      {/* 펼친 문장은 선택지 설명과 같은 캡션 단계다: 본문(13px)이면 하위 안내가 위 선택지 설명(12px)보다 먼저 읽혔다(2026-12-19). */}
      <div className="space-y-label pt-1 type-caption-stack text-text-muted">
        <p>{scope.detail}</p>
        {children}
      </div>
    </details>
  );
}
