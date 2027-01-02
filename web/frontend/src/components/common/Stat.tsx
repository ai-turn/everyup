import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CARD_LINK } from './cardLink';
import { StatusLight, type StatusTone } from './StatusLight';
import { Truncate } from './Tooltip';
import { unitGap } from '../../utils/incidentFormat';

/**
 * 두 글자 이하 단위(`%`, `건`, `회`, `ms`)는 16/400, 그보다 긴 단위(`MB/s`, `일 남음`)는 12/400이다(DESIGN.md §2.2, 2026-12-22 그전 18/500).
 * 간격은 앱 전체 규칙(unitGap)이다: `%`·한글 단위는 붙이고(`8일 남음`) 영문 단위는 4px 띄운다(`87 ms`, `3.20 MB/s`).
 */
const statUnitClass = (unit: string) => `${unitGap(unit)} ${unit.trim().length <= 2 ? 'text-base font-normal tracking-normal' : 'type-caption'} text-text-faint`;

/**
 * 수치 타일의 글자(라벨 → 값 → 보조). 라벨 13/500 `text-muted`(type-card-title) → 값 4px(DESIGN.md §3.7 V1), 값은 type-kpi(28/500)이고
 * 단위는 `unit`이 길이로 크기를 정한다(`statUnitClass`). 수치 카드는 `StatCard`가 감싼다(카드 면, 안쪽 20px). 2026-12-18까지 서버 개요는 `%`를 12/400, 개요는 18/500,
 * 인프라 게이지는 13/400으로 각자 그렸다. 보조 줄은 고정폭 숫자다: 30초마다 바뀌는 `최근 1시간 49건`이 갱신 때 흔들리지 않는다.
 */
export function Stat({ label, status, value, unit, detail, chart, labelTone = 'muted', list = false, rows = false, className = '' }: {
  /** 문자열이면 좁은 칸에서 말줄임하고 잘렸을 때만 힌트를 단다. 노드(링크 등)는 자르지 않는다: 자르는 상자가 링크의 포커스 링을 잘랐다. */
  label: ReactNode;
  /**
   * 라벨 옆 상태 표시(`▲ 확인 필요`, `■ 장애`). 색만이 아니라 모양과 낱말로 말한다(DESIGN.md §5.1). 값의 색은 바꾸지 않는다:
   * 90일 업타임은 장애 중에도 나쁜 값이 아니다. 좁으면 라벨 아래 줄로 내려간다.
   */
  status?: { tone: StatusTone; label: string };
  /** 값. 상태색이나 옆에 붙는 조작이 필요하면 노드로 넘긴다(크기·굵기는 type-kpi를 물려받는다). 숫자와 단위는 줄을 바꾸지 않는다. */
  value: ReactNode;
  /** 값 뒤의 단위. 값이 `-`처럼 숫자가 아니면 넘기지 않는다. */
  unit?: string;
  detail?: ReactNode;
  /** 값 바로 오른쪽의 작은 그림. 업타임 띠에만 쓴다(DESIGN.md §2.2). 바닥을 값의 글자 기준선에 맞춘다. */
  chart?: ReactNode;
  labelTone?: 'muted' | 'secondary';
  /** `<dl>` 안의 한 항목으로 그린다(라벨 dt, 값·보조 dd). */
  list?: boolean;
  /** 부모 격자의 행 셋(라벨·값·보조)을 subgrid로 쓴다. 라벨이 두 줄인 카드가 있어도 같은 줄 카드의 값 높이가 같다. */
  rows?: boolean;
  /** 뿌리 요소에 덧붙일 클래스(목록 안의 칸 여백). */
  className?: string;
}) {
  const Root = list ? 'div' : 'span';
  const Term = list ? 'dt' : 'span';
  const Desc = list ? 'dd' : 'span';
  const labelClass = `type-card-title ${labelTone === 'secondary' ? 'text-text' : 'text-text-muted'}`;
  // 값과 단위는 한 덩어리(`99.80%`)다. 값 줄의 gap-2는 값과 옆 조작 사이의 간격이다.
  const figure = unit ? <span className="whitespace-nowrap">{value}<span className={statUnitClass(unit)}>{unit}</span></span> : value;
  const valueText = <span className="flex items-baseline gap-2 whitespace-nowrap type-kpi text-text">{figure}</span>;
  return (
    <Root className={`min-w-0 ${rows ? 'row-span-3 grid grid-rows-subgrid gap-y-intra' : 'flex flex-col items-start gap-intra'} ${className}`}>
      {/* 목록 항목의 라벨은 자르지 않고 줄을 바꾼다(`24시간 업타임`처럼 짧다). */}
      {status
        ? <Term className={`flex flex-wrap items-center gap-x-2 gap-y-intra ${labelClass}`}>{label}<StatusLight tone={status.tone} label={status.label} /></Term>
        : typeof label === 'string' && !list ? <Truncate text={label} className={`max-w-full ${labelClass}`} /> : <Term className={labelClass}>{label}</Term>}
      {chart
        // 좁은 칸(휴대폰의 2×2 요약 띠)에서는 그림이 값 아래 줄로 내려간다. 넘치면 옆 칸을 덮었다.
        ? <Desc className="flex flex-wrap items-baseline gap-x-tile gap-y-1">{valueText}{chart}</Desc>
        : <Desc className="flex items-baseline gap-2 whitespace-nowrap type-kpi text-text">{figure}</Desc>}
      {detail != null && <Desc className="type-caption-stack tabular-nums text-text-faint">{detail}</Desc>}
    </Root>
  );
}

/**
 * 수치 카드: 수치 하나가 카드 하나다(DESIGN.md §3.1, 2026-12-22). 카드 면(surface-card, 반경 16) + 안쪽 20px(sm 미만 16px) + `Stat`.
 * 카드 사이 간격(gap-tile 16px)과 열 수는 늘어놓는 쪽(`MetricStrip` 등)이 정한다. 같은 줄의 카드는 부모(grid·flex)의 늘이기로 높이가 같다.
 * `to`를 주면 카드 하나가 링크 하나다. 이름은 라벨이고 hover는 다른 카드와 같다(card-interactive, §3.6).
 */
export function StatCard({ className = '', to, label, ...stat }: Parameters<typeof Stat>[0] & { to?: string }) {
  return (
    <div data-layout-card className={`surface-card min-w-0 p-4 sm:p-5 ${to ? 'card-interactive relative' : ''} ${className}`}>
      <Stat {...stat} label={to ? <Link to={to} className={CARD_LINK}>{label}</Link> : label} />
    </div>
  );
}
