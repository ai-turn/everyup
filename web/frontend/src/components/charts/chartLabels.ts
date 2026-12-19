/*
 * 차트에 겹친 표시(기준선·알림 규칙선·장애 띠·배포선·지난주 선·수집 공백)의 이름표 자리 — 순수 계산이라 단위 테스트로 지킨다.
 * 범례 칩 대신 표시 바로 위에 이름을 단다(2026-12-18 데스크톱 점검 P). 자리는 플롯 픽셀 좌표(왼쪽 위가 0,0)다.
 */

/** 이름표 글자색. 선·띠의 색과 같은 뜻이다(심각=crit, 경고·확인 필요=attn, 나머지=muted). */
export type LabelTone = 'crit' | 'attn' | 'muted';

/** 가로선(기준선·알림 규칙선) 이름표. `y`는 데이터 값이다. */
export interface LineLabel { id: string; y: number; text: string; tone: LabelTone }
/** 시각에 붙는 이름표 — 띠(`x2`가 있으면 띠 안 위쪽), 세로선(선 꼭대기 가운데), 공백. 플롯 맨 위 줄에 놓인다. */
export interface SpanLabel { id: string; x1: number; x2?: number; text: string; tone: LabelTone; band?: boolean; to?: string; hint?: string }
/** 선 하나의 이름표(지난주, 수신·송신) — 선 끝(안 되면 시작)에 단다. */
export interface EndLabel { id: string; text: string; points: Point[]; tone?: LabelTone }
export type Point = [t: number, value: number | null | undefined];

export interface Box { left: number; top: number; width: number }
export interface Placed<T> extends Box { label: T }

export const LABEL_H = 20;
const PAD = 2;

// ponytail: 글자 폭은 어림한다(한글 12px 500 ≈ 11.5px, 그 밖 ≈ 7px, 좌우 여백 8px). 넉넉히 잡아 실제보다 좁아 겹치는 일은 없다.
// 폭이 자주 어긋나면 canvas measureText로 바꾼다.
export function textWidth(text: string) {
  let w = 8;
  for (const ch of text) w += /[ㄱ-힝]/.test(ch) ? 11.5 : ch === ' ' ? 3.5 : 7;
  return Math.ceil(w);
}

interface Frame { width: number; height: number; x: [number, number]; y: [number, number] }

const px = (f: Frame, t: number) => ((t - f.x[0]) / (f.x[1] - f.x[0] || 1)) * f.width;
const py = (f: Frame, v: number) => f.height - ((v - f.y[0]) / (f.y[1] - f.y[0] || 1)) * f.height;

const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width + PAD && b.left < a.left + a.width + PAD && a.top < b.top + LABEL_H + PAD && b.top < a.top + LABEL_H + PAD;

/** 곡선(픽셀 꺾은선)이 상자를 지나는가. 선분을 2px 간격으로 찍어 본다. */
function hitsCurve(box: Box, curves: [number, number][][]) {
  const [l, r, t, b] = [box.left - PAD, box.left + box.width + PAD, box.top - PAD, box.top + LABEL_H + PAD];
  const inside = (x: number, y: number) => x >= l && x <= r && y >= t && y <= b;
  return curves.some((line) => line.some(([x, y], i) => {
    if (inside(x, y)) return true;
    const prev = line[i - 1];
    if (!prev || Math.max(prev[0], x) < l || Math.min(prev[0], x) > r) return false;
    const steps = Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / 2);
    for (let s = 1; s < steps; s++) if (inside(prev[0] + ((x - prev[0]) * s) / steps, prev[1] + ((y - prev[1]) * s) / steps)) return true;
    return false;
  }));
}

/** 채운 영역(쌓은 막대처럼 곡선 아래가 다 찬 것)이 상자 아래쪽에 닿는가. 상자 폭을 2px 간격으로 찍어 그 자리의 윗선과 견준다. */
function hitsArea(box: Box, areas: [number, number][][]) {
  const bottom = box.top + LABEL_H + PAD;
  return areas.some((run) => {
    for (let x = box.left - PAD; x <= box.left + box.width + PAD; x += 2) {
      const i = run.findIndex(([px]) => px >= x);
      if (i < 0) continue;
      const [x1, y1] = run[i];
      const [x0, y0] = run[i - 1] ?? run[i];
      const top = x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      if (i > 0 || x1 === x) { if (bottom > top) return true; }
    }
    return false;
  });
}

/** 데이터 점 → 픽셀 꺾은선. 값이 없는 점에서 선을 끊는다(차트가 그리는 것과 같다). */
function toPixels(f: Frame, points: Point[]) {
  const runs: [number, number][][] = [[]];
  for (const [t, v] of points) {
    if (v === null || v === undefined || !Number.isFinite(v)) { if (runs[runs.length - 1].length) runs.push([]); continue; }
    runs[runs.length - 1].push([px(f, t), py(f, v)]);
  }
  return runs.filter((run) => run.length > 0);
}

/**
 * 모든 이름표의 자리. 시각 이름표(띠·세로선·공백)를 먼저 맨 위 줄에 놓고(겹치면 다음 줄), 그다음 가로선 이름표,
 * 마지막으로 선 끝 이름표를 놓는다. 가로선 이름표의 기본 자리는 선 오른쪽 끝 위다. 곡선이나 다른 선·이름표를 덮으면
 * 선 아래 → 왼쪽 끝 위·아래 → 가운데 쪽 순으로 옮긴다. 모두 무언가를 덮으면 가장 덜 해로운 자리에 둔다(`cost`).
 */
export function placeLabels(frame: Frame & { curves: Point[][]; areas?: Point[][]; lines?: LineLabel[]; spans?: SpanLabel[]; ends?: EndLabel[]; overflowTop?: number }) {
  const { width, height } = frame;
  const curves = frame.curves.flatMap((points) => toPixels(frame, points));
  const areas = (frame.areas ?? []).flatMap((points) => toPixels(frame, points));
  const lineYs = (frame.lines ?? []).map((line) => ({ id: line.id, y: py(frame, line.y) }));
  const placed: Box[] = [];
  // 맨 위 이름표는 플롯 위 여백(overflowTop)까지 올라갈 수 있다. 맨 위 눈금 바로 아래의 선(100% 축의 80%)도 위에 이름을 단다.
  const fits = (box: Box) => box.top >= -(frame.overflowTop ?? 0) && box.top + LABEL_H <= height && box.left >= 0 && box.left + box.width <= width;
  // 덮는 것의 무게: 다른 이름표 > 곡선 > 다른 가로선(70%·80% 두 선이 가까운 작은 차트). 아무것도 덮지 않는 첫 후보, 없으면 가장 가벼운 후보다.
  const cost = (box: Box, own?: string) =>
    (placed.some((other) => overlaps(box, other)) ? 100 : 0)
    + (hitsCurve(box, curves) || hitsArea(box, areas) ? 10 : 0)
    + (lineYs.some((line) => line.id !== own && line.y > box.top - PAD && line.y < box.top + LABEL_H + PAD) ? 1 : 0);
  const pick = (candidates: Box[], own?: string) => {
    const fitting = candidates.filter(fits);
    if (!fitting.length) return candidates[0];
    const costs = fitting.map((box) => cost(box, own));
    return fitting[costs.indexOf(Math.min(...costs))];
  };

  const done: Placed<SpanLabel>[] = [];
  const spans = [...(frame.spans ?? [])].sort((a, b) => a.x1 - b.x1).flatMap((label) => {
    const w = Math.min(textWidth(label.text), width);
    const a = px(frame, label.x1);
    const b = px(frame, label.x2 ?? label.x1);
    // 띠·공백은 시작점에서 안쪽으로, 오른쪽 끝에 붙은 띠(진행 중 장애)는 끝에 맞춘다. 세로선은 선 가운데다.
    const left = label.x2 === undefined ? a - w / 2 : a + w + PAD > width ? b - w - PAD : a + PAD;
    const box = { left: Math.max(0, Math.min(width - w, left)), top: PAD, width: w };
    // 같은 이름이 붙어 있으면(몇 분 간격의 배포 둘) 하나만 단다. 다른 이름이면 다음 줄로 내린다.
    if (done.some((other) => other.label.text === label.text && overlaps(box, other))) return [];
    while (placed.some((other) => overlaps(box, other))) box.top += LABEL_H + PAD;
    const item = { ...box, label };
    placed.push(item);
    done.push(item);
    return [item];
  });

  const lines = (frame.lines ?? []).map((label) => {
    const w = Math.min(textWidth(label.text), width);
    const y = py(frame, label.y);
    const above = y - LABEL_H - 1;
    const below = y + 1;
    const xs = [width - w, 0, (width - w) / 2, (width - w) / 4, (3 * (width - w)) / 4];
    const candidates = xs.flatMap((left) => [{ left, top: above, width: w }, { left, top: below, width: w }]);
    // 시각 이름표(수집 공백 등)는 덮지 않는다. 비용으로만 따지면 모든 자리가 덮을 때 공백 이름표가 잘렸다(`수집 기록` 뒤가 가려짐).
    // 덮지 않는 자리가 없으면 기준선 이름표를 두고, 덮이는 시각 이름표를 빈 줄까지 내린다.
    const free = candidates.filter((box) => !done.some((span) => overlaps(box, span)));
    const box = { ...pick(free.length ? free : candidates, label.id) };
    for (const span of done) {
      if (!overlaps(box, span)) continue;
      while (overlaps(box, span) || placed.some((other) => other !== span && overlaps(span, other))) span.top += LABEL_H + PAD;
    }
    placed.push(box);
    return { ...box, label };
  });

  const ends = (frame.ends ?? []).flatMap((label) => {
    const run = toPixels(frame, label.points).flat();
    if (!run.length) return [];
    const w = Math.min(textWidth(label.text), width);
    const [ex, ey] = run[run.length - 1];
    const [sx, sy] = run[0];
    // 끝 위·아래, 시작 위·아래, 그래도 덮으면 한 칸씩 더 위(막대가 선 바로 아래까지 찬 요청 추이).
    const box = { ...pick([0, 10, 20].flatMap((lift) => [
      { left: ex - w, top: ey - LABEL_H - 3 - lift, width: w }, ...(lift ? [] : [{ left: ex - w, top: ey + 3, width: w }]),
      { left: sx, top: sy - LABEL_H - 3 - lift, width: w }, ...(lift ? [] : [{ left: sx, top: sy + 3, width: w }]),
    ]).map((b) => ({ ...b, left: Math.max(0, Math.min(width - w, b.left)) }))) };
    placed.push(box);
    return [{ ...box, label }];
  });

  return { spans, lines, ends, rows: Math.max(1, ...spans.map((s) => Math.round((s.top - PAD) / (LABEL_H + PAD)) + 1)) };
}
