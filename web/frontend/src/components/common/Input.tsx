// 폼 입력의 단일 소스.
// 이전엔 클래스 문자열이 10종이라 radius 3종(md/lg/xl) · 세로패딩 5종(1.5~3.5) ·
// 배경 4종 · 포커스 링 5종이 화면마다 뒤섞여 있었다.
//
// 바탕·경계·포커스(경계 + 후광)는 index.css의 `field` 유틸리티 하나가 정한다 — 컴포넌트마다 다시 쓰지 않는다.
// 검증 실패·주의는 aria-invalid·data-warn으로 표시하면 `field`가 경계와 후광을 crit·attn으로 바꾼다.

import type { ComponentPropsWithRef } from 'react';
import { Tooltip } from './Tooltip';

/** 폼 필드 공통 셸 — Input·Select가 나란히 놓였을 때 밑변이 맞아야 한다.
 *
 * Button과 같은 이유로 **높이를 고정**한다(py 조합 금지): `<select>`는 line-height를
 * `normal`로 강제해 `leading-*`이 먹지 않아, py 기반으로 맞추면 input보다 2px 낮게 렌더된다.
 * 높이가 자유로워야 하는 textarea는 이 셸에 자기 py를 덧붙여 쓴다.
 *
 * 실제 입력(input·textarea)은 sm 미만에서 `max-sm:text-base`(16px)를 덧붙인다. iOS Safari는 16px 미만
 * 입력에 포커스하면 화면을 확대한다. 셸에 넣지 않는 이유: Select 트리거는 버튼이라 확대와 무관하고,
 * 호출부가 넘기는 `text-xs`를 sm 이상에서 덮어쓰게 된다. */
export const FIELD_SHELL = 'field w-full rounded-control px-3 text-sm text-text';

// 터치 화면(sm 미만)에서 44px — Button md와 같은 규칙이라 나란히 놓여도 밑변이 맞는다.
export const FIELD_HEIGHT = 'h-11 sm:h-10';

const BASE = `${FIELD_SHELL} ${FIELD_HEIGHT} max-sm:text-base placeholder:text-text-faint disabled:text-text-faint disabled:cursor-not-allowed`;

interface InputProps extends ComponentPropsWithRef<'input'> {
  /** 검증 실패 — 보더를 붉게 하고 aria-invalid를 세운다. */
  invalid?: boolean;
  /** 제출은 막지 않는 주의 상태(예: 원격에서 안 통할 주소) — 앰버 보더. */
  warn?: boolean;
  /** 토큰·URL·경로처럼 등폭이 필요한 값. 맞춤법 검사도 끈다. */
  mono?: boolean;
}

// 경계 색은 className으로 넘기지 않는다 — `field`가 상태(aria-invalid·data-warn)로 고른다.
export function Input({ invalid = false, warn = false, mono = false, className = '', title, ...props }: InputProps) {
  return (
    <Tooltip content={title}><input
      aria-invalid={invalid || undefined}
      data-warn={(warn && !invalid) || undefined}
      // 등폭 값(토큰·URL·호스트·경로)은 단어가 아니라 맞춤법 밑줄이 틀린 곳처럼 보인다. 호출부가 넘기면 그 값이 이긴다.
      spellCheck={mono ? false : undefined}
      className={`${BASE} ${mono ? 'font-mono' : ''} ${className}`}
      {...props}
    /></Tooltip>
  );
}
