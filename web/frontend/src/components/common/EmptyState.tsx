import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button, ButtonLink } from './Button';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** `to`면 링크(ButtonLink) — 다른 화면으로 가는 액션은 `<a href>`여야 한다. */
  action?: { label: string; onClick: () => void } | { label: string; to: string };
  /** Action slot for triggers that own their own state (e.g. a dialog opener). */
  children?: ReactNode;
  /** 제목의 단계. 페이지에서 h1 다음에 바로 오면 h2를 넘긴다. 화면 전체가 이 안내이면 h1이다. */
  headingLevel?: 'h1' | 'h2' | 'h3';
}

export function EmptyState({ icon: Icon, title, description, action, children, headingLevel: Heading = 'h3' }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4">
      <div className="w-20 h-20 rounded-full bg-surface-hover flex items-center justify-center mb-6">
        <Icon size={24} className="text-text-faint" />
      </div>
      <Heading className="type-section-title text-text mb-2 text-center">
        {title}
      </Heading>
      {description && (
        <p className="type-body text-text-muted text-center max-w-md mb-6">
          {description}
        </p>
      )}
      {/* 빈 상태의 버튼은 다시 시도·필터 해제 같은 복구이거나 머리말 주 버튼과 같은 동작이라 보조 버튼이다(한 화면에 채운 버튼 하나).
          빈 상태가 화면의 유일한 진행 동작이면 children으로 주 버튼을 넘긴다. */}
      {action ? (
        'to' in action
          ? <ButtonLink to={action.to} variant="secondary">{action.label}</ButtonLink>
          : <Button onClick={action.onClick} variant="secondary">{action.label}</Button>
      ) : children}
    </div>
  );
}
