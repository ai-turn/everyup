/*
 * 차트에 겹친 표시(기준선·알림 규칙선·장애 띠·배포선·지난주 선·수집 공백)의 이름표 자리 — 순수 계산이라 단위 테스트로 지킨다.
 * 범례 칩 대신 표시 바로 위에 이름을 단다(2026-12-18 데스크톱 점검 P). 자리는 플롯 픽셀 좌표(왼쪽 위가 0,0)다.
 */

/** 이름표 글자색. 선·띠의 색과 같은 뜻이다(심각=crit, 경고·확인 필요=attn, 주인공 선=strong, 나머지=muted). */
export type LabelTone = 'crit' | 'attn' | 'strong' | 'muted';

/** 가로선(기준선·알림 규칙선) 이름표. `y`는 데이터 값이다. */
export interface LineLabel { id: string; y: number; text: string; tone: LabelTone }
/** 시각에 붙는 이름표 — 띠(`x2`가 있으면 띠 안 위쪽), 세로선(선 꼭대기 가운데), 공백. 플롯 맨 위 줄에 놓이고, `bottom`은 맨 아래 줄의 선 오른쪽이다(재시작). */
export interface SpanLabel { id: string; x1: number; x2?: number; text: string; tone: LabelTone; band?: boolean; bottom?: boolean;
  /** 플롯 위 여백 줄에 둔다(메트릭 큰 그래프의 재시작·장애). 겹치면 띠가 남고 세로선의 이름표를 뺀다. */ above?: boolean; to?: string; hint?: string }
/**
 * 선 하나의 이름표(지난주, 수신·송신) — 선 끝(안 되면 시작)에 단다. `swatch`는 글자 앞에 그 선의 색·파선을 그린 견본이다:
 * 120px 작은 차트에서는 이름표가 다른 선 옆에 놓이기도 해서, 선 모양으로 짝을 맞춘다. 끝 값은 `text`에 붙인다(`수신 3.20`).
 */
export interface EndLabel { id: string; text: string; points: Point[]; tone?: LabelTone; swatch?: { color: string; dash?: string }; collapsedCount?: number;
  /** 평균과 최대처럼 짝인 두 선. 이름표를 같은 쪽 끝에 모아 하나는 선 위, 하나는 선 아래에 둔다. */ side?: 'above' | 'below' }
export type Point = [t: number, value: number | null | undefined];

export interface Box { left: number; top: number; width: number }
export interface Placed<T> extends Box { label: T }

export const LABEL_H = 20;
const PAD = 2;
/** 끝 이름표 견본의 폭 + 글자와의 간격(px). */
export const SWATCH_W = 16;

// ponytail: 글자 폭은 어림한다(한글 12px 500 ≈ 11.5px, 그 밖 8px, 좌우 여백 8px). 고정폭 숫자가 든 p95도 잘리지 않도록 여유를 둔다.
// 폭이 자주 어긋나면 canvas measureText로 바꾼다.
export function textWidth(text: string) {
  let w = 8;
  for (const ch of text) w += /[ㄱ-힝]/.test(ch) ? 11.5 : ch === ' ' || ch === '·' ? 3.5 : 8;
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

/** 쌓은 막대가 상자 아래쪽에 닿는가. 막대는 점을 가운데 두고 구간의 절반씩 양옆으로 선다. */
function hitsArea(box: Box, areas: [number, number][][]) {
  const bottom = box.top + LABEL_H + PAD;
  return areas.some((run) => {
    const half = run.length > 1 ? (run[1][0] - run[0][0]) / 2 : 0;
    return run.some(([x, y]) => x + half > box.left - PAD && x - half < box.left + box.width + PAD && bottom > y);
  });
}

/** 꺾은선이 x에서 지나는 높이. 끝에서 12px 안이면 끝 높이(시리즈마다 마지막 표본이 몇 초씩 어긋난다), 더 멀면 undefined. */
function yAt(run: [number, number][], x: number) {
  for (let i = 1; i < run.length; i++) {
    const [x0, y0] = run[i - 1];
    const [x1, y1] = run[i];
    if (x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  const end = [run[0], run[run.length - 1]].find((point) => point && Math.abs(point[0] - x) <= 12);
  return end?.[1];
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
  // 곡선의 마지막 20%(가장 최근)를 덮으면 한 번 더 무겁다: 지금 값이 가려지는 것이 지난 구간보다 해롭다.
  const covers = (box: Box) => hitsCurve(box, curves) || hitsArea(box, areas);
  const recent = curves.map((run) => run.filter(([x]) => x >= width * 0.8));
  const cost = (box: Box, own?: string) =>
    (placed.some((other) => overlaps(box, other)) ? 100 : 0)
    + (covers(box) ? 10 : 0)
    + (hitsCurve(box, recent) ? 10 : 0)
    + (lineYs.some((line) => line.id !== own && line.y > box.top - PAD && line.y < box.top + LABEL_H + PAD) ? 1 : 0);
  const pick = (candidates: Box[], own?: string) => {
    const fitting = candidates.filter(fits);
    if (!fitting.length) return candidates[0];
    const costs = fitting.map((box) => cost(box, own));
    return fitting[costs.indexOf(Math.min(...costs))];
  };

  const done: Placed<SpanLabel>[] = [];
  for (const label of (frame.spans ?? []).filter((span) => span.above).sort((a, b) => Number(Boolean(b.band)) - Number(Boolean(a.band)) || a.x1 - b.x1)) {
    const w = Math.min(textWidth(label.text), width);
    const box = { left: Math.max(0, Math.min(width - w, px(frame, label.x1))), top: -(frame.overflowTop ?? 0), width: w, label };
    if (placed.some((other) => overlaps(box, other))) continue;
    placed.push(box);
    done.push(box);
  }
  const above = [...done];
  const spans = (frame.spans ?? []).filter((span) => !span.above).sort((a, b) => a.x1 - b.x1).flatMap((label) => {
    const w = Math.min(textWidth(label.text), width);
    const a = px(frame, label.x1);
    const b = px(frame, label.x2 ?? label.x1);
    if (label.bottom) {
      const item = { left: a + PAD + w > width ? a - w - PAD : a + PAD, top: height - LABEL_H - PAD, width: w, label };
      if (placed.some((other) => overlaps(item, other))) return [];
      placed.push(item);
      done.push(item);
      return [item];
    }
    // 플롯 안의 장애 띠 이름표는 띠 경계에 걸치지 않는다: 띠에 들어가면 안쪽 왼 끝, 띠가 더 좁으면 바깥 양쪽 중 덜 덮는 쪽이고 카드 바탕을 깐다.
    // 어림 폭(textWidth)은 실제보다 10%쯤 넓다. 띠에 들어가는지는 그만큼 줄여 본다. 플롯 위 줄(ChartSpanRow, height 0)은 띠와 겹치지 않아 아래 규칙 그대로다.
    const tight = Math.ceil(w * 0.9);
    const band = label.band && height > 0;
    const inside = band && b - a >= tight + 2 * PAD;
    const outside = band && !inside ? [b + PAD, a - tight - PAD].map((left) => ({ left, top: PAD, width: tight })).filter(fits) : [];
    // 띠·공백은 시작점에서 안쪽으로, 오른쪽 끝에 붙은 띠(진행 중 장애)는 끝에 맞춘다. 세로선은 선 가운데다.
    const left = label.x2 === undefined ? a - w / 2 : a + w + PAD > width ? b - w - PAD : a + PAD;
    const box = inside ? { left: a + PAD, top: PAD, width: Math.min(w, b - a - 2 * PAD) }
      : outside.length ? { ...pick(outside) }
        : { left: Math.max(0, Math.min(width - w, left)), top: PAD, width: w };
    // 같은 이름이 붙어 있으면(몇 분 간격의 배포 둘) 하나만 단다. 다른 이름이면 다음 줄로 내린다.
    if (done.some((other) => other.label.text === label.text && overlaps(box, other))) return [];
    while (placed.some((other) => overlaps(box, other))) box.top += LABEL_H + PAD;
    // 띠 안의 이름표는 바탕이 없어 기준선과 데이터 선이 글자를 지나간다. 둘 다 피하는 첫 자리로 내리고, 없으면 기준선만 피한다(그것도 없으면 그대로 둔다).
    if (inside) {
      const onLine = (top: number) => lineYs.some((line) => line.y > top - PAD && line.y < top + LABEL_H + PAD);
      const crossed = (top: number) => onLine(top) || hitsCurve({ ...box, top }, curves) || placed.some((other) => overlaps({ ...box, top }, other));
      const clear = (blocked: (top: number) => boolean) => {
        for (let top = box.top; top + LABEL_H <= height; top += PAD) if (!blocked(top)) return top;
      };
      box.top = clear(crossed) ?? clear(onLine) ?? box.top;
    }
    const item = { ...box, label: outside.length ? { ...label, band: false } : label };
    placed.push(item);
    done.push(item);
    return [item];
  });

  // 짝인 두 이름표는 기준선의 이름표보다 먼저 오른쪽 끝에 놓는다. 그래서 겹치면 기준선의 이름표가 왼쪽 끝으로 간다.
  // 글자 폭 안에서 선이 가장 높은 곳의 위, 가장 낮은 곳의 아래라 자기 선을 덮지 않는다.
  const pairs = (frame.ends ?? []).flatMap((label) => {
    const run = label.side ? toPixels(frame, label.points).flat() : [];
    return run.length ? [{ label, run }] : [];
  });
  const pairAt = (right: boolean): Placed<EndLabel>[] => pairs.map(({ label, run }) => {
    const w = Math.min(textWidth(label.text) + (label.swatch ? SWATCH_W : 0), width);
    const left = Math.max(0, Math.min(width - w, right ? run[run.length - 1][0] - w : run[0][0]));
    const ys = [yAt(run, left), yAt(run, left + w), ...run.filter(([x]) => x >= left && x <= left + w).map(([, y]) => y)].filter((y) => y !== undefined);
    // 기준선이 글자를 지나가면 선에서 조금씩 멀어지며 피한다.
    const boxes = [0, 6, 12, 18, 24].map((lift) => ({ left, width: w, label, top: Math.max(-(frame.overflowTop ?? 0), Math.min(height - LABEL_H,
      label.side === 'above' ? Math.min(...ys) - LABEL_H - 3 - lift : Math.max(...ys) + 3 + lift)) }));
    return boxes.reduce((best, box) => cost(box) < cost(best) ? box : best);
  });
  const total = (boxes: Box[]) => boxes.reduce((sum, box) => sum + cost(box), 0);
  const [atEnd, atStart] = [pairAt(true), pairAt(false)];
  const paired = total(atStart) < total(atEnd) ? atStart : atEnd;
  placed.push(...paired);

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

  const endAnchor = (label: EndLabel) => {
    const run = toPixels(frame, label.points).flat();
    if (!run.length) return null;
    const w = Math.min(textWidth(label.text) + (label.swatch ? SWATCH_W : 0), width);
    const [ex, ey] = run[run.length - 1];
    const [sx, sy] = run[0];
    // 다른 선: 그려진 곡선 중 이 이름표의 선이 아닌 것. 호출부는 자기 선에 `curves`와 같은 배열을 넘긴다.
    const others = frame.curves.filter((points) => points !== label.points).flatMap((points) => toPixels(frame, points));
    // 이름표의 세로 가운데가 자기 선 끝보다 다른 선에 더 가까우면 그 선의 이름으로 읽힌다(120px 네트워크 카드의 `송신`이 수신 실선 끝에 붙었다).
    // 두 선이 그 자리에서 거의 겹치면(바닥의 p50·p95) 어느 쪽이 가까운지 따지지 않는다. 가까운 자리는 선을 덮는 자리뿐이다.
    const ownNearest = (box: Box, x: number, y: number) => {
      const mid = box.top + LABEL_H / 2;
      return others.every((other) => { const oy = yAt(other, x); return oy === undefined || Math.abs(oy - y) <= 2 * PAD || Math.abs(mid - y) <= Math.abs(mid - oy); });
    };
    // 끝 위·아래, 시작 위·아래, 그래도 덮으면 한 칸씩 더 위(막대가 선 바로 아래까지 찬 요청 추이).
    const candidates = [0, 10, 20].flatMap((lift) => [
      { at: [ex, ey], box: { left: ex - w, top: ey - LABEL_H - 3 - lift, width: w } }, ...(lift ? [] : [{ at: [ex, ey], box: { left: ex - w, top: ey + 3, width: w } }]),
      { at: [sx, sy], box: { left: sx, top: sy - LABEL_H - 3 - lift, width: w } }, ...(lift ? [] : [{ at: [sx, sy], box: { left: sx, top: sy + 3, width: w } }]),
    ]).map(({ at, box: b }) => ({ at, box: { ...b, left: Math.max(0, Math.min(width - w, b.left)) } }));
    const [endAbove, , startAbove] = candidates;
    return { label, candidates, edges: [endAbove, startAbove], ownNearest, ey };
  };

  // 아래 이름표부터 위로 가며 놓을 수 있는 가장 낮은 자리를 잡아 둔 뒤, 위에서부터 자리를 고른다. 선과 막대를 덮지 않는 자리가 먼저다.
  // 먼저 고른 이름표가 아래 이름표의 자리를 빼앗지 않는다. 모두 놓을 수 없으면 undefined다.
  const placeEnds = (labels: EndLabel[]): Placed<EndLabel>[] | undefined => {
    const anchors = labels.flatMap((label) => {
      const anchor = endAnchor(label);
      return anchor ? [anchor] : [];
    }).sort((a, b) => a.ey - b.ey);
    const gap = LABEL_H + PAD;
    const topLimit = -(frame.overflowTop ?? 0);
    const free = (box: Box) => fits(box) && !placed.some((other) => overlaps(box, other));
    const atTop = ({ edges }: typeof anchors[number], top: number) =>
      edges.map(({ at, box }) => ({ at, box: { ...box, top } }))
        .filter(({ box }) => free(box));
    const reserve = (clear: boolean) => {
      const tops = new Map<string, number>();
      let ceiling = height - LABEL_H;
      for (const anchor of [...anchors].reverse()) {
        while (ceiling >= topLimit && !atTop(anchor, ceiling).some(({ box }) => !clear || !covers(box))) ceiling--;
        if (ceiling < topLimit) return undefined;
        tops.set(anchor.label.id, ceiling);
        ceiling -= gap;
      }
      return tops;
    };
    const stacked = anchors.length > 1;
    const latest = (stacked ? reserve(true) : undefined) ?? reserve(false);
    if (!latest) return undefined;

    let floor = topLimit;
    return anchors.map(anchor => {
      const { label, candidates, ownNearest } = anchor;
      const maxTop = latest.get(label.id)!;
      const available = candidates.filter(({ box }) => box.top >= floor && box.top <= maxTop && free(box));
      if (!available.length) {
        // 선 끝에서 가장 가까운 높이부터 한 칸씩 멀어지며 찾는다.
        const desired = Math.max(Math.ceil(floor), Math.min(maxTop, Math.round(candidates[0].box.top)));
        for (let offset = 0; !available.length && offset <= maxTop - floor; offset++) {
          if (desired - offset >= floor) available.push(...atTop(anchor, desired - offset));
          if (offset > 0 && desired + offset <= maxTop) available.push(...atTop(anchor, desired + offset));
        }
        if (!available.length) available.push(...atTop(anchor, maxTop));
      }
      // 선 옆 자리가 모두 곡선이나 막대를 덮으면 세 줄 안에서, 이름표가 여럿이면 잡아 둔 자리에서도 덮지 않는 자리를 더 찾는다.
      if (available.every(({ box }) => covers(box))) {
        for (const base of [candidates[0], candidates[2]]) for (let offset = PAD; offset <= 3 * gap; offset += PAD) for (const top of [base.box.top + offset, base.box.top - offset]) {
          if (top >= floor && top <= maxTop) available.push(...atTop(anchor, top).filter(({ box }) => !covers(box)));
        }
        if (stacked) available.push(...atTop(anchor, maxTop).filter(({ box }) => !covers(box)));
      }
      const own = available.filter(({ at: [x, y], box }) => ownNearest(box, x, y));
      const box = pick((own.length ? own : available).map(({ box }) => box));
      floor = box.top + gap;
      return { ...box, label };
    });
  };

  // 호출부는 우선순위가 높은 것부터 넘긴다. 위아래 순서와는 별개다: `미만` 규칙에서는 낮은 값이 먼저다.
  // 하나뿐인 이름표는 합칠 것이 없으므로 `그 밖 1개`로 바꾸지 않는다.
  const endLabels = (frame.ends ?? []).filter((label) => !label.side);
  const named = endLabels.filter(label => !label.collapsedCount);
  const remainder = endLabels.find(label => label.collapsedCount);
  let ends = placeEnds(endLabels);
  for (let count = named.length - 1; !ends && endLabels.length > 1 && count >= 0; count--) {
    const collapsedCount = (remainder?.collapsedCount ?? 0) + named.length - count;
    const summary = { ...(remainder ?? named[count]), id: 'remainder', text: `외 ${collapsedCount}개`, swatch: remainder?.swatch, collapsedCount };
    ends = placeEnds([...named.slice(0, count), summary]);
  }

  return { spans: [...above, ...spans], lines, ends: [...paired, ...(ends ?? [])], rows: Math.max(1, ...spans.map((s) => Math.round((s.top - PAD) / (LABEL_H + PAD)) + 1)) };
}
