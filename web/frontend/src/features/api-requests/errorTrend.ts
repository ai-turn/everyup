import { useEffect, useRef, useState } from 'react';
import type { ApiRequestStatBucket, ApiRequestStats } from '../../services/api';
import { fillBuckets } from '../../components/charts/chartTheme';
import type { RecentRequests } from './recentRequestStatus';
import { fewRequestsText, MIN_RATE_REQUESTS, RECENT_MINUTES } from './requestInsights';

// 서버 개요 `API 오류율 · 10분` 카드의 6시간 추세. 한 구간이 카드와 같은 10분이다.
const STEP = RECENT_MINUTES * 60_000;
export const TREND_MS = 6 * 3_600_000;

/** 다 찬 구간만 조회하는 창. 양 끝이 10분 단위 시각이라 10분에 한 번만 바뀌고, 덜 찬 지금 구간은 들어가지 않는다. */
export function trendQuery(now: number) {
  const to = Math.floor(now / STEP) * STEP;
  return { from: new Date(to - TREND_MS).toISOString(), to: new Date(to).toISOString(), bucketMins: RECENT_MINUTES };
}

const ratePct = (errors: number, count: number) => Math.round((errors / count) * 1000) / 10;

/**
 * 카드의 값과 같은 단위의 점들. 점의 시각은 구간의 끝이다: 카드의 값도 `그때까지의 10분`이라 마지막 점이 카드의 값이다.
 * - 오류율: 요청이 `MIN_RATE_REQUESTS`건보다 적은 구간은 다음 구간과 합쳐 그 수를 채운 뒤 점 하나로 그린다. 3건 중 1건 실패가 33%로 솟지 않고,
 *   요청이 적은 앱의 선이 토막 나지도 않는다.
 * - 건수(카드가 `API 오류 · 10분`일 때): 서버가 주지 않은 구간은 0건이다. 연결하기 전(`since`)은 0건이 아니라 모르는 것이라 그리지 않는다.
 */
export function errorTrend(buckets: ApiRequestStatBucket[], { recent, judged, at }: Extract<RecentRequests, { state: 'ready' }>, since = 0) {
  const full = buckets.map((bucket) => ({ t: Date.parse(bucket.time), count: bucket.count, errors: bucket.errorCount })).filter(({ t }) => t + STEP <= at);
  const few = recent.count > 0 && fewRequestsText(recent.count, recent.errorCount) !== null;
  const points: { t: number; v: number }[] = [];
  if (few) {
    const from = Math.max(at - TREND_MS, since);
    for (const { t, errors } of fillBuckets(full, [from, at - STEP], STEP, (t) => ({ t, count: 0, errors: 0 }))) points.push({ t: t + STEP, v: errors });
    points.push({ t: at, v: recent.errorCount });
  } else {
    let count = 0, errors = 0;
    for (const bucket of full) {
      count += bucket.count;
      errors += bucket.errors;
      if (count < MIN_RATE_REQUESTS) continue;
      points.push({ t: bucket.t + STEP, v: ratePct(errors, count) });
      count = errors = 0;
    }
    if (judged.errorRate !== null) points.push({ t: at, v: judged.errorRate });
  }
  return { few, points };
}

export interface TrendSource { id: string; fetch: (params: ReturnType<typeof trendQuery>) => Promise<ApiRequestStats> }

/**
 * 고른 출처의 구간. `refreshKey`가 올라도 10분 단위 창이 그대로면 다시 조회하지 않는다. 요청이 너무 많아 서버가 세지 못했으면(`truncated`) `buckets`가 null이다.
 */
export function useTrendBuckets(source: TrendSource | undefined, refreshKey: number) {
  const [data, setData] = useState<{ id: string; buckets: ApiRequestStatBucket[] | null }>();
  const [failed, setFailed] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const loaded = useRef('');
  useEffect(() => {
    if (!source) return;
    const query = trendQuery(Date.now());
    const key = `${source.id}|${query.to}`;
    if (loaded.current === key) return;
    let alive = true;
    source.fetch(query).then(({ buckets, truncated }) => {
      if (!alive) return;
      loaded.current = key;
      setData({ id: source.id, buckets: truncated ? null : buckets });
      setFailed(undefined);
    }, () => { if (alive) setFailed(source.id); });
    return () => { alive = false; };
  }, [source, refreshKey, attempt]);
  return {
    buckets: data && data.id === source?.id ? data.buckets : undefined,
    failed: failed !== undefined && failed === source?.id,
    retry: () => setAttempt((value) => value + 1),
  };
}
