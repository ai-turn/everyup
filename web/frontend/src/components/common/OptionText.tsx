import type { ReactNode } from 'react';

/**
 * 체크박스·라디오·선택지 카드의 글자(제목 + 설명). 제목 → 설명 4px, 설명은 쌓이는 12px 줄이라 12/18이다
 * (DESIGN.md §6 폼 리듬). 이전에는 화면마다 손으로 만들어 제목과 설명이 0~2px로 붙어 있었다.
 */
export function OptionText({ title, description, descriptionId, truncate = false, disabled = false, descriptionSize = 'caption' }: {
  title: ReactNode;
  description?: ReactNode;
  descriptionId?: string;
  truncate?: boolean;
  /** 고를 수 없는 선택지. 제목은 비활성 글자(text-faint, DESIGN.md §4.1)이고, 설명은 그 이유라 muted로 읽히게 둔다. 줄에 opacity를 걸지 않는다. */
  disabled?: boolean;
  /** 설명이 문장으로 길면 body(13/20). */
  descriptionSize?: 'caption' | 'body';
}) {
  const wrap = truncate ? 'truncate' : 'break-words';
  return (
    <span className="min-w-0 flex-1">
      <span className={`block ${wrap} type-label ${disabled ? 'text-text-faint' : 'text-text'}`}>{title}</span>
      {description != null && description !== false && (
        <span id={descriptionId} data-gap="intra" className={`mt-intra block ${wrap} ${descriptionSize === 'caption' ? 'type-caption-stack' : 'type-body'} text-text-muted`}>{description}</span>
      )}
    </span>
  );
}
