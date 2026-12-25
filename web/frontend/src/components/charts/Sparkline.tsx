import { lazy, Suspense } from 'react';

const SparklineChart = lazy(() => import('./SparklineChart'));

/** 시간축이 있는 추세(서버 개요의 지표 카드). 같은 `window`를 주면 카드끼리 같은 시각이 같은 자리다. */
export interface SparkTrend {
  /** `v2`는 둘째 선(파선, 네트워크 송신)이다. 값이 없는 점에서 선이 끊긴다. */
  points: { t: number; v?: number | null; v2?: number | null }[];
  window: [number, number];
  /** 세로축은 0부터 이 값까지다. */
  yMax: number;
  /** 넘은 적이 있을 때만 긋는 기준선. 넘은 부분의 선은 `attn`이다. */
  base?: { value: number; label: string };
}

export type SparklineProps = { values: (number | null)[]; trend?: undefined } | { trend: SparkTrend; values?: undefined };

/** 추세 자리의 높이. 불러오는 중과 그릴 것이 없을 때도 같은 자리를 비워 둔다. */
export const TREND_HEIGHT = 'h-16';

/**
 * 축 없는 추세선. `values`는 값만 있고 시각이 없는 표 칸(32px)이라 시간 위치가 중요한 자리에는 쓰지 않는다. `trend`는 시간축에 놓는다(64px).
 * null은 값이 없는 칸이라 선이 끊긴다. 장식이라 화면 낭독기에는 숨긴다: 뜻은 부르는 쪽이 글로 쓴다.
 */
export function Sparkline(props: SparklineProps) {
  // 자리를 먼저 잡아 두어 차트가 도착해도 행 높이가 흔들리지 않는다.
  return (
    <Suspense fallback={<div className={`${props.trend ? TREND_HEIGHT : 'h-8'} w-full`} aria-hidden="true" />}>
      <SparklineChart {...props} />
    </Suspense>
  );
}
