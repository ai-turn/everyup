import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type MetricQueryResult, type OtelMetricHealth, type OtelMetricName } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { metricIdentity } from './metricPresentation';
import type { MetricWindow } from './useMetricQuery';
import type { MetricRead, MetricSource } from './useMetricRead';

export interface TargetHealth { health: OtelMetricHealth | null; loading: boolean; error: string | null; retry: () => void }
interface HealthSnapshot { source: string; health: OtelMetricHealth | null; loading: boolean; error: string | null }
interface PointsSnapshot { window: MetricWindow; data: MetricQueryResult | null; error: string | null; pending: boolean }

const GATHER_MS = 50;
/** 격자 차트의 플롯은 가장 넓을 때도 700px쯤이라 2px마다 한 칸이면 충분하다. */
const GRID_SAMPLES = 360;
const nextTicket = (tickets: Record<string, number>, key: string) => (tickets[key] = (tickets[key] ?? 0) + 1);
const sourceKey = (source: MetricSource) => JSON.stringify(source);
export const readKey = (targetId: string, meta: OtelMetricName) => `${targetId}|${metricIdentity(meta)}`;

async function fetchHealth(source: MetricSource) {
  return source.kind === 'agent' ? api.getAgentServiceMetricHealth(source.agentId, source.serviceKey) : api.getObservedServiceMetricHealth(source.observedServiceId);
}
async function fetchPoints(source: MetricSource, meta: OtelMetricName, window: MetricWindow, signal: AbortSignal) {
  const params = { name: meta.metricName, type: meta.metricType, unit: meta.unit ?? '', from: window.from, to: window.to, samples: GRID_SAMPLES };
  return source.kind === 'direct'
    ? api.queryObservedServiceMetric(source.observedServiceId, params, signal)
    : api.queryAgentServiceMetric(source.agentId, source.serviceKey, params, signal);
}

/**
 * 보드의 데이터 — 대상마다 메트릭 health, 메트릭마다 격자 차트의 원본 표본. 판정(metricStatus)은 보드가 이 값으로 계산하고,
 * 차트와 상태 한 줄이 같은 판정을 읽는다. 이전에는 차트가 자기 표본으로 판정해 effect로 보드에 올렸다.
 * 새로고침 중이거나 기간을 바꾸는 동안에는 이전 표본을 그 표본의 창으로 그대로 보인다. 새 기간의 조회가 실패하면 버린다.
 * `wanted`가 거절한 메트릭은 표본을 읽지 않는다(전체 보기의 컨테이너 CPU·메모리는 사용량 목록 하나로 받는다).
 */
export function useMetricBoardData(targets: { id: string; source: MetricSource }[], window: MetricWindow, refreshKey = 0, wanted: (targetId: string, meta: OtelMetricName) => boolean = () => true) {
  const [healths, setHealths] = useState<Record<string, HealthSnapshot>>({});
  const [points, setPoints] = useState<Record<string, PointsSnapshot>>({});
  // 대상·메트릭마다 마지막 요청만 반영한다(다시 시도와 새로고침이 겹쳐도 늦게 온 옛 응답이 덮지 않는다).
  const generation = useRef<Record<string, number>>({});

  const loadHealth = useCallback(async (id: string, source: MetricSource) => {
    const ticket = nextTicket(generation.current, `h:${id}`);
    const key = sourceKey(source);
    const latest = () => generation.current[`h:${id}`] === ticket;
    setHealths(old => ({ ...old, [id]: { source: key, health: old[id]?.source === key ? old[id].health : null, loading: true, error: null } }));
    try {
      const health = await fetchHealth(source);
      if (latest()) setHealths(old => ({ ...old, [id]: { source: key, health, loading: false, error: null } }));
    } catch (cause) {
      if (latest()) setHealths(old => ({ ...old, [id]: { ...old[id], loading: false, error: getErrorMessage(cause) } }));
    }
  }, []);

  const targetsKey = JSON.stringify(targets.map(t => [t.id, t.source]));
  // 읽을 대상이 늘면 새 대상만 묻는다.
  const asked = useRef<{ refreshKey: number; ids: Set<string> } | undefined>(undefined);
  useEffect(() => () => { asked.current = undefined; }, []);
  useEffect(() => {
    if (asked.current?.refreshKey !== refreshKey) asked.current = { refreshKey, ids: new Set() };
    const { ids } = asked.current;
    for (const [id, source] of JSON.parse(targetsKey) as [string, MetricSource][]) {
      if (ids.has(id)) continue;
      ids.add(id);
      void loadHealth(id, source);
    }
  }, [targetsKey, refreshKey, loadHealth]);

  // 표본은 메트릭 수만큼 따로 도착한다. 올 때마다 그리면 보드 전체를 수십 번 다시 그리므로 잠깐 모아 한 번에 반영한다.
  const arrived = useRef<{ timer?: number; rows: Record<string, (old: PointsSnapshot) => PointsSnapshot> }>({ rows: {} });
  const settle = useCallback((key: string, update: (old: PointsSnapshot) => PointsSnapshot) => {
    const queue = arrived.current;
    queue.rows[key] = update;
    queue.timer ??= globalThis.window.setTimeout(() => {
      const { rows } = queue;
      queue.rows = {};
      queue.timer = undefined;
      setPoints(old => ({ ...old, ...Object.fromEntries(Object.entries(rows).map(([id, apply]) => [id, apply(old[id])])) }));
    }, GATHER_MS);
  }, []);
  useEffect(() => {
    const queue = arrived.current;
    return () => { clearTimeout(queue.timer); queue.timer = undefined; };
  }, []);

  const loadPoints = useCallback(async (key: string, source: MetricSource, meta: OtelMetricName, at: MetricWindow, signal: AbortSignal) => {
    const ticket = nextTicket(generation.current, `p:${key}`);
    const latest = () => generation.current[`p:${key}`] === ticket;
    delete arrived.current.rows[key];
    setPoints(old => ({ ...old, [key]: { window: old[key]?.data && old[key].window.range !== at.range ? old[key].window : at, data: old[key]?.data ?? null, error: null, pending: true } }));
    try {
      const data = await fetchPoints(source, meta, at, signal);
      if (latest()) settle(key, () => ({ window: at, data, error: null, pending: false }));
    } catch (cause) {
      if (!signal.aborted && latest()) settle(key, old => ({ window: at, data: old.window.range === at.range ? old.data : null, error: getErrorMessage(cause), pending: false }));
    }
  }, [settle]);

  // 메트릭 목록이 같으면 health 새로고침이 표본을 다시 부르지 않는다. 기간·새로고침이 바뀔 때만 다시 읽는다.
  const plan = targets.flatMap(t => {
    const snap = healths[t.id];
    return snap?.health && snap.source === sourceKey(t.source)
      ? snap.health.metrics.filter(meta => wanted(t.id, meta)).map(meta => [readKey(t.id, meta), t.source, { metricName: meta.metricName, metricType: meta.metricType, unit: meta.unit }] as const) : [];
  });
  const planKey = JSON.stringify({ plan, from: window.from, to: window.to, range: window.range, refreshKey });
  // 대상의 메트릭 목록은 하나씩 도착한다. 같은 창에서 이미 읽은 메트릭은 다시 부르지 않고 새로 안 것만 읽는다.
  const batch = useRef<{ stamp: string; controller: AbortController; keys: Set<string> } | undefined>(undefined);
  useEffect(() => () => { batch.current?.controller.abort(); batch.current = undefined; }, []);
  useEffect(() => {
    const input = JSON.parse(planKey) as { plan: [string, MetricSource, OtelMetricName][]; from: string; to: string; range: MetricWindow['range']; refreshKey: number };
    const at = { from: input.from, to: input.to, range: input.range } as MetricWindow;
    const stamp = JSON.stringify([input.from, input.to, input.range, input.refreshKey]);
    if (batch.current?.stamp !== stamp) {
      batch.current?.controller.abort();
      batch.current = { stamp, controller: new AbortController(), keys: new Set() };
    }
    const { controller, keys } = batch.current;
    for (const [key, source, meta] of input.plan) {
      if (keys.has(key)) continue;
      keys.add(key);
      void loadPoints(key, source, meta, at, controller.signal);
    }
  }, [planKey, loadPoints]);

  const health = (target: { id: string; source: MetricSource }): TargetHealth => {
    const snap = healths[target.id];
    const fresh = snap?.source === sourceKey(target.source);
    return {
      health: fresh ? snap.health : null,
      loading: !fresh || snap.loading,
      error: fresh ? snap.error : null,
      retry: () => { void loadHealth(target.id, target.source); },
    };
  };
  /** 격자 차트의 읽기 결과. MetricChart가 직접 읽던 것(useMetricRead)과 같은 모양이다. */
  const read = (target: { id: string; source: MetricSource }, meta: OtelMetricName): MetricRead => {
    const key = readKey(target.id, meta);
    const snap = points[key];
    return {
      data: snap?.data ?? null,
      options: snap?.data ?? null,
      displayedWindow: snap?.data ? snap.window : window,
      error: snap?.error ?? null,
      quantiles: null, quantilesError: null, quantilesLoading: false,
      pending: snap?.pending ?? true,
      retry: () => { void loadPoints(key, target.source, meta, window, new AbortController().signal); },
    };
  };
  return { health, read };
}
