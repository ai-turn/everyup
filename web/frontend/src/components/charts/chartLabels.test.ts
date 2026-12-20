import { expect, test } from 'vitest';
import { LABEL_H, SWATCH_W, placeLabels, textWidth, type Point } from './chartLabels';

// 120px 네트워크 카드(2026-12-20 점검 03 P-2): 수신 실선이 송신 파선보다 약 20px 위에서 끝난다.
// `송신`의 끝 위 자리는 수신 선 바로 옆이라, 이름표만 보면 실선을 송신으로 읽었다.
const frame = { width: 300, height: 120, x: [0, 10] as [number, number], y: [0, 10] as [number, number] };
const line = (from: number, to: number): Point[] => Array.from({ length: 11 }, (_, t) => [t, from + ((to - from) * t) / 10]);

test('an end label never sits closer to another line than to its own', () => {
  // 송신 파선이 마지막 구간에 가파르게 오른다: 끝 아래·시작 위는 자기 선을 덮고, 덮지 않는 자리는 수신 실선 바로 위뿐이다.
  // 덮는 것만 따지면 그 자리(수신 선 옆)에 `송신`이 붙었다. 자기 선에 더 가까운 자리를 고른다.
  const received = line(6, 6.5);
  const sent: Point[] = [[9, 0.5], [10, 4.8]];
  const placed = placeLabels({ ...frame, curves: [received, sent], ends: [{ id: 'tx', text: '송신 4.80', points: sent, swatch: { color: 'green', dash: '6 3' } }] });
  const py = (v: number) => frame.height - (v / 10) * frame.height;
  const mid = placed.ends[0].top + LABEL_H / 2;
  expect(Math.abs(mid - py(4.8))).toBeLessThanOrEqual(Math.abs(mid - py(6.5)));
  // 견본 자리만큼 넓다.
  expect(placed.ends[0].width).toBe(textWidth('송신 4.80') + SWATCH_W);
});

test('when every spot covers the curve, a line label covers an older part rather than the newest', () => {
  // 곡선이 기준선(70%) 위아래를 오가 모든 후보가 곡선을 덮는다. 기본 자리(오른쪽 끝 위)는 가장 최근 구간이다.
  const curve: Point[] = Array.from({ length: 41 }, (_, i) => [i / 4, i % 2 ? 7.6 : 6.4]);
  const placed = placeLabels({ ...frame, curves: [curve], lines: [{ id: 'base', y: 7, text: '확인 필요 70%', tone: 'attn' }] });
  expect(placed.lines[0].left + placed.lines[0].width).toBeLessThanOrEqual(frame.width * 0.8);
});
