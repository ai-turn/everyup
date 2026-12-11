import type { CSSProperties } from 'react';

/*
 * 로그 레벨·요청 상태를 그리는 표지의 문법 하나(DESIGN §1.5). 색만으로 레벨을 가르지 않는다(WCAG 1.4.1):
 * 오류 = 진한 채움, 경고 = 테두리(속 빔), info(성공 요청) = 옅은 채움 + 윗변 1px, debug·trace = 빗금 + 윗변 1px.
 * info는 평소 로그의 대부분이라 조용해야 한다: 같은 색을 TINT_ALPHA로 옅게 칠한다. 바탕과의 3:1 경계는 원색 윗변이 맡는다.
 * 빗금 방향이 레벨마다 달라(debug `\`, trace `|`) 강제 색상 모드에서 색이 모두 같아져도 갈린다.
 * 막대·스파크라인·상태 코드 띠·범례 견본이 모두 이 정의로 그린다. recharts를 import하지 않는다(목록 화면도 쓴다).
 */

export interface LevelMark {
  shape: 'fill' | 'outline' | 'tint' | 'hatch';
  /** CSS 색. 그림은 currentColor로 칠하고, 이 값은 그 color다(툴팁 점에도 쓴다). */
  color: string;
  /** 빗금 각도(도). 0은 세로줄 */
  angle?: number;
}

export const LEVEL_MARK: Record<'error' | 'warn' | 'info' | 'debug' | 'trace', LevelMark> = {
  error: { shape: 'fill', color: 'var(--crit)' },
  warn: { shape: 'outline', color: 'var(--attn)' },
  info: { shape: 'tint', color: 'var(--chart-1)' },
  debug: { shape: 'hatch', color: 'var(--chart-4)', angle: -45 },
  // chart-5: Latte·Gruvbox·Solarized는 wait과 chart-4(debug)가 같은 값이라 나란한 두 막대가 갈리지 않았다.
  trace: { shape: 'hatch', color: 'var(--chart-5)', angle: 0 },
};

/**
 * 강제 색상 모드: 브라우저가 지우지 않게 직접 칠한다. 상태(오류·경고)는 index.css의 상태 채움처럼 원래 색,
 * 옅은 채움·빗금은 차트 색이라 글자색(CanvasText)이다. 인라인 color를 이기려고 `!`를 붙인다.
 */
export function markProps(mark: LevelMark): { className: string; style: CSSProperties } {
  return {
    className: `forced-color-adjust-none ${mark.shape === 'tint' || mark.shape === 'hatch' ? 'forced-colors:text-[CanvasText]!' : ''}`,
    style: { color: mark.color },
  };
}

/** 옅은 채움의 불투명도. scripts/check-theme-contrast.mjs가 이 줄을 읽어 바탕 위 틴트를 잰다. */
export const TINT_ALPHA = 0.35;

export const safeId = (id: string) => id.replace(/[^\w-]/g, '');

/** 빗금 패턴. 4px 주기에 1.5px 줄. */
export function hatchPattern(id: string, mark: LevelMark) {
  return (
    <pattern key={id} id={id} {...markProps(mark)} width={4} height={4} patternUnits="userSpaceOnUse" patternTransform={`rotate(${mark.angle ?? 45})`}>
      <rect width={1.5} height={4} fill="currentColor" />
    </pattern>
  );
}

/** `levelPatterns`가 만든 패턴의 id. prefix는 차트마다 다른 값(useId)이다. */
export const levelPatternId = (prefix: string, key: string) => `${safeId(prefix)}-${key}`;

/** recharts 차트 안에 `{levelPatterns(prefix, marks)}`로 펼친다(차트는 직계 자식만 읽는다). */
export function levelPatterns(prefix: string, marks: Record<string, LevelMark>) {
  return <defs>{Object.entries(marks).map(([key, mark]) => mark.shape === 'hatch' && hatchPattern(levelPatternId(prefix, key), mark))}</defs>;
}

/** 픽셀 좌표의 한 칸. tint·hatch는 윗변 1px을 원색으로 긋는다. hatch는 `patternId`(levelPatterns의 id)가 있어야 한다. 2px 아래 칸은 모양이 서지 않아 채운다. */
export function levelRect({ mark, x, y, width, height, patternId }: { mark: LevelMark; x: number; y: number; width: number; height: number; patternId?: string }) {
  if (!(width > 0 && height > 0)) return null;
  const props = markProps(mark);
  if (mark.shape === 'outline' && width > 2 && height > 2) {
    return <rect {...props} x={x + 0.5} y={y + 0.5} width={width - 1} height={height - 1} fill="none" stroke="currentColor" strokeWidth={1} />;
  }
  if (mark.shape === 'tint' || (mark.shape === 'hatch' && patternId)) {
    return (
      <g {...props}>
        {mark.shape === 'tint'
          ? <rect x={x} y={y} width={width} height={height} fill="currentColor" fillOpacity={TINT_ALPHA} />
          : <rect x={x} y={y} width={width} height={height} fill={`url(#${patternId})`} />}
        <rect x={x} y={y} width={width} height={Math.min(1, height)} fill="currentColor" />
      </g>
    );
  }
  return <rect {...props} x={x} y={y} width={width} height={height} fill="currentColor" />;
}

/**
 * recharts `<Bar shape>`. 쌓인 칸마다 윗변 1px을 비워 맞닿은 두 칸 사이에 틈을 둔다(어느 테마·강제 색상에서도 바탕이 보인다).
 * 예전의 바탕색 테두리(stroke=surface)는 경고의 테두리와 겹쳐 쓸 수 없다.
 */
export function levelBarShape(mark: LevelMark, patternId?: string) {
  return ({ x = 0, y = 0, width = 0, height = 0 }: { x?: number; y?: number; width?: number; height?: number }) => {
    const gap = height > 1 ? 1 : 0;
    return levelRect({ mark, x, y: y + gap, width, height: height - gap, patternId }) ?? <g />;
  };
}
