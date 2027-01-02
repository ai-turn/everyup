import { lazy, Suspense } from 'react';
import { lineDot, lineDots, tierStyle } from './chartTheme';
import type { IncidentSpan } from './incidentSpans';

const SparklineChart = lazy(() => import('./SparklineChart'));

/** 시간축이 있는 추세(서버 개요의 지표 카드). 같은 `window`를 주면 카드끼리 같은 시각이 같은 자리다. */
export interface SparkTrend {
  /** `v2`는 둘째 선(파선, 네트워크 송신)이다. 값이 없는 점에서 선이 끊긴다. */
  points: { t: number; v?: number | null; v2?: number | null; v3?: number | null }[];
  window: [number, number];
  /** 세로축은 0부터 이 값까지다. */
  yMax: number;
  /** 기준선(넘은 적이 있을 때만)이나 정해 둔 한도. 넘은 부분의 선은 `attn`이다. */
  base?: { value: number; label: string };
  /** 한도선, 재시작 세로선, 장애 띠(메트릭 탭의 작은 칸). */
  limit?: { value: number; attention: boolean };
  marks?: number[];
  outages?: IncidentSpan[];
  /** 위아래 선을 부르는 쪽이 그린 칸이다. 플롯이 칸을 꽉 채운다. */
  flush?: boolean;
}

export type SparklineProps = { values: (number | null)[]; small?: boolean; attention?: boolean; /** 세로축의 끝. 없으면 가장 큰 값이다. */ yMax?: number; trend?: undefined } | { trend: SparkTrend; values?: undefined };

/** 추세 자리의 높이. 불러오는 중과 그릴 것이 없을 때도 같은 자리를 비워 둔다. */
export const TREND_HEIGHT = 'h-16';

/**
 * 축 없는 추세선. `values`는 값만 있고 시각이 없는 표 칸(32px)이라 시간 위치가 중요한 자리에는 쓰지 않는다. `trend`는 시간축에 놓는다(64px).
 * null은 값이 없는 칸이라 선이 끊긴다. 장식이라 화면 낭독기에는 숨긴다: 뜻은 부르는 쪽이 글로 쓴다.
 */
export function Sparkline(props: SparklineProps) {
  if (!props.trend) return <ValueLine {...props} />;
  // 자리를 먼저 잡아 두어 차트가 도착해도 행 높이가 흔들리지 않는다.
  return (
    <Suspense fallback={<div className={`${TREND_HEIGHT} w-full`} aria-hidden="true" />}>
      <SparklineChart {...props.trend} />
    </Suspense>
  );
}

// 표 칸의 크기(128px 열에서 좌우 16px을 뺀 폭). 점이 끝에 걸려 잘리지 않게 오른쪽과 위아래를 비운다.
const CELL = { width: 96, height: 32, right: 3, y: 4 };
/** 값과 한 칸에 나란히 놓는 선(컨테이너 표의 CPU·메모리). */
const SMALL = { width: 80, height: 24, right: 3, y: 3 };

/** 표 칸의 추세선. 행마다 하나씩 200개까지 놓이므로 recharts를 쓰지 않는다: 표를 펼칠 때 1초 동안 화면이 멈췄다. */
function ValueLine({ values, small = false, attention = false, yMax = 0 }: { values: (number | null)[]; small?: boolean; attention?: boolean; yMax?: number }) {
  const { color: usual, width } = tierStyle(2);
  const color = attention ? 'var(--attn)' : usual;
  const cell = small ? SMALL : CELL;
  const max = Math.max(yMax, ...values.map((value) => value ?? 0)) || 1;
  const x = (i: number) => i / Math.max(1, values.length - 1) * (cell.width - cell.right);
  const y = (value: number) => cell.height - cell.y - value / max * (cell.height - 2 * cell.y);
  const line = values.map((value, i) => value === null ? '' : `${i > 0 && values[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)}`).join('');
  const dot = lineDot(color, values, { stub: true, last: true });
  return (
    <svg viewBox={`0 0 ${cell.width} ${cell.height}`} className={small ? 'h-6 w-20' : 'h-8 w-full'} aria-hidden="true">
      <path d={line} fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" />
      {lineDots(values).map((kind, index) => kind && dot({ cx: x(index), cy: y(values[index] ?? 0), index }))}
    </svg>
  );
}
