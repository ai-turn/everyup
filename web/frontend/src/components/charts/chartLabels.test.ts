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

test('nearby end labels leave a gap and follow the order of the end values', () => {
  const curves = [line(3.3, 3.3), line(3, 3), line(2.7, 2.7), line(2.3, 2.3)];
  const { ends } = placeLabels({
    ...frame, width: 250, y: [0, 4], curves,
    ends: [0, 2, 1, 3].map(i => ({ id: String(i), text: `worker-${i + 1}`, points: curves[i], swatch: { color: 'green' } })),
  });
  const ordered = ['0', '1', '2', '3'].map(id => ends.find(box => box.label.id === id)!);
  for (let i = 1; i < ordered.length; i++) {
    expect(ordered[i].top - ordered[i - 1].top).toBeGreaterThanOrEqual(LABEL_H + 2);
  }
});

test('a crowded plot merges the lowest priority labels into the existing remainder', () => {
  const curves = [line(1, 1), line(3, 3), line(2, 2), line(0.5, 0.5)];
  const { ends } = placeLabels({
    ...frame, height: LABEL_H * 2 + 2, curves,
    ends: [
      { id: 'priority', text: 'Lowest value is the priority', points: curves[0] },
      { id: 'other-high', text: 'High value', points: curves[1] },
      { id: 'other-low', text: 'Middle value', points: curves[2] },
      { id: 'rest', text: '그 밖 4개', points: curves[3], collapsedCount: 4 },
    ],
  });
  expect(ends.map(box => box.label.text)).toEqual(['Lowest value is the priority', '외 6개']);
});

test('an outage label sits fully inside its band or fully outside it', () => {
  const place = (x1: number, x2: number, curves: Point[][] = []) =>
    placeLabels({ ...frame, width: 600, curves, spans: [{ id: 'o', x1, x2, text: '업타임 장애 · 6분', tone: 'crit', band: true }] }).spans[0];
  const edge = (t: number) => t * 60;
  const wide = place(8, 10);
  expect(wide.left).toBeGreaterThanOrEqual(edge(8));
  expect(wide.left + wide.width).toBeLessThanOrEqual(edge(10));
  expect(wide.label.band).toBe(true);
  // 오른쪽 끝의 좁은 띠(진행 중 장애)는 왼쪽 바깥이고 카드 바탕을 깐다.
  const ongoing = place(9.5, 10);
  expect(ongoing.left + ongoing.width).toBeLessThanOrEqual(edge(9.5));
  expect(ongoing.label.band).toBe(false);
  // 가운데의 좁은 띠는 곡선을 덮지 않는 쪽이다.
  expect(place(5, 5.2).left).toBeGreaterThanOrEqual(edge(5.2));
  const left = place(5, 5.2, [[[5.3, 9.5], [7, 9.5]]]);
  expect(left.left + left.width).toBeLessThanOrEqual(edge(5));
});

test('an outage label inside its band moves below the data line, and stays put when no spot is clear', () => {
  const top = (curves: Point[][]) => placeLabels({ ...frame, width: 600, curves, spans: [{ id: 'o', x1: 7, x2: 10, text: '장애', tone: 'crit', band: true }] }).spans[0].top;
  // 띠 안에서 9.5까지 오른 선이 맨 위 줄을 지난다.
  const rising: Point[] = [[0, 7], [7, 7], [7.3, 9.5], [10, 9.5]];
  expect(top([])).toBe(2);
  expect(top([rising])).toBeGreaterThan(frame.height * 0.05);
  expect(top([rising])).toBeLessThan(frame.height / 2);
  // 위아래를 오가는 선이 띠를 다 채우면 옮기지 않는다.
  expect(top([Array.from({ length: 101 }, (_, i) => [i / 10, i % 2 ? 10 : 0])])).toBe(2);
});

/** 이름표 상자(위아래 2px 포함)가 평평한 선을 덮는가. */
const crosses = (box: { top: number }, y: number) => box.top - 2 < y && box.top + LABEL_H + 2 > y;

test('stacked end labels leave the lines uncovered when there is room above them', () => {
  // 요청 추이의 응답 시간 단: p50·p95·지난주가 바닥 가까이 나란히 가다 끝에서 갈라진다. `지난주`의 바탕이 p95 선의 첫 부분을 덮었다.
  const flat = (v: number, last: number): Point[] => Array.from({ length: 37 }, (_, i) => [(i * 10) / 36, i < 33 ? v : last]);
  const p50 = flat(0.8, 0.8), p95 = flat(1, 7), prev = flat(1, 1);
  const { ends } = placeLabels({ ...frame, width: 980, height: 82, curves: [p50, p95, prev], ends: [
    { id: 'p95', text: 'p95', points: p95 }, { id: 'p50', text: 'p50', points: p50 }, { id: 'prev', text: '지난주', points: prev },
  ] });
  expect(ends).toHaveLength(3);
  for (const box of ends) for (const v of [0.8, 1]) expect(crosses(box, 82 - (v / 10) * 82), box.label.text).toBe(false);
});

test('a last-week label moves above bars taller than last week', () => {
  // 지난주보다 요청이 많으면 선 옆 자리는 모두 막대 위다. 선만 보고 자리를 고르면 이름표 바탕이 막대를 가렸다.
  const bars: Point[] = Array.from({ length: 11 }, (_, i) => [i, i % 2 ? 4 : 5]);
  const prev = line(1, 1);
  const [{ left, top, width }] = placeLabels({ ...frame, curves: [prev], areas: [bars], ends: [{ id: 'prev', text: '지난주', points: prev }] }).ends;
  const covered = bars.some(([x, v]) => (x + 0.5) * 30 > left && (x - 0.5) * 30 < left + width && top + LABEL_H > 120 - (v ?? 0) * 12);
  expect(covered).toBe(false);
});

test('the average and the maximum share one end, and the threshold label moves to the other', () => {
  // 1년 CPU: 기준선(70)이 최대 선 바로 위라 오른쪽 끝에서 `최대`와 겹친다.
  const wave = (base: number): Point[] => Array.from({ length: 101 }, (_, i) => [i / 10, base + (i % 2 ? 0.4 : -0.4)]);
  const [avg, max] = [wave(3), wave(6)];
  const { ends, lines } = placeLabels({
    ...frame, width: 500, height: 180, curves: [avg, max], lines: [{ id: 'base', y: 7, text: '확인 필요 70%', tone: 'attn' }],
    ends: [{ id: 'avg', text: '평균', points: avg, side: 'below' }, { id: 'max', text: '최대', points: max, side: 'above' }],
  });
  const py = (v: number) => 180 - (v / 10) * 180;
  expect(ends.map((box) => box.left + box.width)).toEqual([500, 500]);
  expect(ends[0].top).toBeGreaterThan(py(2.6));
  expect(ends[1].top + LABEL_H).toBeLessThan(py(6.4));
  expect(lines[0].left).toBe(0);
});
