import type { ReactNode } from 'react';
import { Truncate } from './Tooltip';

/**
 * 수치 타일의 글자(라벨 → 값 → 보조). 라벨 → 값 4px(DESIGN.md §3.7 V1), 값은 type-kpi다. 타일 자체의 안쪽은
 * 호출부가 p-4(16px)로 둔다. 이전에는 알림 발송 요약·API 요청 타일이 각자 gap-0.5(2px)로 만들어 라벨과 값이 붙어 있었다.
 * 보조 줄은 고정폭 숫자다: 30초마다 바뀌는 `최근 1시간 49건`이 갱신 때 흔들리지 않는다.
 */
export function Stat({ label, value, detail, chart, labelTone = 'muted' }: {
  /** 문자열이면 좁은 칸에서 말줄임하고 잘렸을 때만 힌트를 단다. 노드(링크 등)는 자르지 않는다: 자르는 상자가 링크의 포커스 링을 잘랐다. */
  label: ReactNode;
  /** 값. 상태색이나 옆에 붙는 조작이 필요하면 노드로 넘긴다(크기·굵기는 type-kpi를 물려받는다). 숫자와 단위는 줄을 바꾸지 않는다. */
  value: ReactNode;
  detail?: ReactNode;
  /** 값 바로 오른쪽의 작은 그림(개요의 시간별 막대). 바닥을 값의 글자 기준선에 맞춘다. */
  chart?: ReactNode;
  labelTone?: 'muted' | 'secondary';
}) {
  const labelClass = `type-caption ${labelTone === 'secondary' ? 'text-text' : 'text-text-muted'}`;
  const valueText = <span className="flex items-baseline gap-2 whitespace-nowrap type-kpi text-text">{value}</span>;
  return (
    <span className="flex min-w-0 flex-col items-start gap-intra">
      {typeof label === 'string' ? <Truncate text={label} className={`max-w-full ${labelClass}`} /> : <span className={labelClass}>{label}</span>}
      {chart
        // 좁은 칸(휴대폰의 2×2 요약 띠)에서는 그림이 값 아래 줄로 내려간다. 넘치면 옆 칸을 덮었다.
        ? <span data-gap="intra" className="flex flex-wrap items-baseline gap-x-tile gap-y-1">{valueText}{chart}</span>
        : <span data-gap="intra" className="flex items-baseline gap-2 whitespace-nowrap type-kpi text-text">{value}</span>}
      {detail != null && <span className="type-caption tabular-nums text-text-muted">{detail}</span>}
    </span>
  );
}
