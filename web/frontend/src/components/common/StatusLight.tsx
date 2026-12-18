// 대상의 상태를 나타내는 시각 프리미티브 — 모양 + 라벨. DESIGN.md §5.1.
// G안(2026-11-29)부터 점이 아니라 모양이다: 장애 네모, 확인 필요 세모, 정상 동그라미, 대기 점선 동그라미(StatusShape).
//
// 틴트 배경을 가진 배지가 아니다. Adobe Spectrum이 두 컴포넌트를 가르는 기준을 따랐다:
// status light = "condition of an entity"(점 + 라벨), badge = "color-categorized
// metadata"(단색 채움). 대상의 정상/장애는 전자다.
//
// 라벨은 상태색으로 칠하지 않는다 — Spectrum의 "Do not change the text color to
// match the dot." 색을 지닌 요소를 점 하나로 줄여야 모니터링 목록에서 색이 흩어지지
// 않고, 라벨은 본문 대비를 그대로 유지한다.
//
// 점은 인접 라벨이 이미 상태를 말하므로 장식이다(aria-hidden). 라벨 없이 점만 쓰는
// 자리는 §5.2를 따라 role="img" + aria-label이 필요하다.

import { StatusShape } from './StatusShape';
import type { StatusMark, StatusTone } from './statusTone';

export type { StatusMark, StatusTone };

interface StatusLightProps {
  tone: StatusTone;
  /** 대기·정상 칸 안의 다른 사정(일시정지·점검·회복). StatusShape가 모양을 바꾼다. */
  mark?: StatusMark;
  label: string;
  /**
   * 머리말(서버 상세, 대상 상세)의 진행 중인 장애만 쓴다(DESIGN.md §5.1, 소유자 결정 3: 앱의 펄스는 이것 하나다).
   * 2초씩 두 번 깜빡이고 멈춘다: 5초 넘게 깜빡이면 멈출 방법을 줘야 한다(WCAG 2.2.2). prefers-reduced-motion에서는
   * 전역 규칙이 정지시킨다(§8).
   */
  pulse?: boolean;
}

export function StatusLight({ tone, mark, label, pulse }: StatusLightProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 type-caption text-text">
      <span aria-hidden="true" className={`inline-flex ${pulse ? 'animate-status-pulse' : ''}`}><StatusShape tone={tone} mark={mark} size={8} /></span>
      {label}
    </span>
  );
}
