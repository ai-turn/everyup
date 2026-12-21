import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button, ButtonLink } from './Button';

interface EmptyStateProps {
  icon: LucideIcon;
  /** 데이터가 있는 목록에서 현재 탭이나 필터 결과가 비었을 때 쓴다. */
  compact?: boolean;
  title: string;
  description?: string;
  /** `to`면 링크(ButtonLink) — 다른 화면으로 가는 액션은 `<a href>`여야 한다. `icon`은 같은 동작의 다른 버튼과 맞출 때(＋ 추가). */
  action?: ({ onClick: () => void } | { to: string }) & { label: string; icon?: LucideIcon };
  /** Action slot for triggers that own their own state (e.g. a dialog opener). */
  children?: ReactNode;
  /** 제목의 단계. 페이지에서 h1 다음에 바로 오면 h2를 넘긴다. 화면 전체가 이 안내이면 h1이다. */
  headingLevel?: 'h1' | 'h2' | 'h3';
}

export function EmptyState({ icon: Icon, title, description, action, children, compact = false, headingLevel: Heading = 'h3' }: EmptyStateProps) {
  const ActionIcon = action?.icon;
  const actionLabel = action && <>{ActionIcon && <ActionIcon />}{action.label}</>;
  return (
    // 좁은 폭(md 미만)은 위아래 24px·아이콘 원 48px로 줄여, 휴대폰에서 버튼이 하단 내비 위에 보이게 한다(DESIGN.md §4.1 EmptyState).
    <div className={`flex flex-col items-center justify-center px-4 py-6 ${compact ? '' : 'md:py-16'}`}>
      {!compact && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-hover md:mb-6 md:h-20 md:w-20">
        <Icon size={24} className="text-text-faint" />
      </div>}
      {/* 제목의 무게는 단계를 따른다: h3은 그것을 담은 섹션 제목(h2)보다 가볍다(카드 제목). 제목 → 설명은 4px(intra). */}
      <Heading className={`${Heading === 'h3' ? 'type-card-title' : 'type-section-title'} text-text text-center`}>
        {title}
      </Heading>
      {description && (
        <p className="mt-intra type-body text-text-muted text-center max-w-md">
          {description}
        </p>
      )}
      {/* 빈 상태의 버튼은 다시 시도·필터 해제 같은 복구이거나 머리말 주 버튼과 같은 동작이라 보조 버튼이다(한 화면에 채운 버튼 하나).
          빈 상태가 화면의 유일한 진행 동작이면 children으로 주 버튼을 넘긴다. */}
      {(action || children) && <div className={`mt-4 flex justify-center ${compact ? '' : 'md:mt-6'}`}>{action ? (
        'to' in action
          ? <ButtonLink to={action.to} variant="secondary">{actionLabel}</ButtonLink>
          : <Button onClick={action.onClick} variant="secondary">{actionLabel}</Button>
      ) : children}</div>}
    </div>
  );
}
