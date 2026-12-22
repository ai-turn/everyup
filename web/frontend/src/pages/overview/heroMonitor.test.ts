import { describe, expect, it } from 'vitest';
import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';
import { averageLatency, pickCompares, pickHero, stackLabels } from './heroMonitor';

const monitor = (id: string, extra: Partial<UptimeMonitor> = {}) =>
  ({ id, name: id, isActive: true, status: 'healthy', ...extra }) as UptimeMonitor;
const incident = (startedAt: string) => ({ active: true, startedAt }) as UptimeMonitor['activeIncident'];
const point = (latencyMs: number, total = 10, uptimePct = 100) => ({ time: '', latencyMs, total, uptimePct }) as ServiceHistoryPoint;

describe('개요 주인공 차트의 대상', () => {
  it('진행 중 장애가 있으면 가장 오래된 장애의 모니터다', () => {
    const hero = pickHero([
      monitor('a', { uptime90d: 90 }),
      monitor('b', { status: 'unhealthy', activeIncident: incident('2026-12-22T10:05:00Z') }),
      monitor('c', { status: 'unhealthy', activeIncident: incident('2026-12-22T10:01:00Z') }),
    ]);
    expect(hero?.id).toBe('c');
  });

  it('장애가 없으면 90일 업타임이 가장 낮고, 동률이면 응답이 느린 모니터다. 일시정지는 고르지 않는다', () => {
    expect(pickHero([
      monitor('a', { uptime90d: 99.9, responseTime: 100 }),
      monitor('b', { uptime90d: 99.5, responseTime: 100 }),
      monitor('c', { uptime90d: 99.5, responseTime: 300 }),
      monitor('p', { uptime90d: 50, isActive: false }),
    ])?.id).toBe('c');
    expect(pickHero([monitor('p', { isActive: false })])).toBeUndefined();
  });

  it('평균은 성공한 체크 수로 가중하고, 성공이 없는 버킷은 빼며, 비교 선은 평균이 큰 순으로 셋까지다', () => {
    expect(averageLatency([point(100, 10, 100), point(400, 10, 50), point(9999, 10, 0)])).toBe(200);
    expect(averageLatency([point(0, 0, 0)])).toBeUndefined();
    const monitors = ['h', 'a', 'b', 'c', 'd', 'e'].map((id) => monitor(id));
    const buckets = { h: [point(900)], a: [point(10)], b: [point(40)], c: [point(30)], d: [point(20)] };
    expect(pickCompares(monitors, 'h', buckets).map(({ id }) => id)).toEqual(['b', 'c', 'd']);
  });
});

describe('stackLabels', () => {
  it('keeps labels at their line ends when apart', () => {
    expect(stackLabels([10, 100], 200, 20)).toEqual([10, 100]);
  });
  it('pushes close labels apart in value order and keeps input order', () => {
    expect(stackLabels([105, 100, 98], 200, 20)).toEqual([142, 120, 98]);
  });
  it('pushes labels back up from the bottom', () => {
    expect(stackLabels([190, 195], 200, 20)).toEqual([158, 180]);
  });
});
