import type { ReactNode } from 'react';
import { Skeleton } from '../skeleton';
import { LevelBlock } from './LevelBlock';
import type { LevelMark } from './levelMarks';
import {
  CHART_HEIGHT, ChartTheme, TooltipIndicator, TooltipPayloadItem, chartCardClass, formatMetricValue, formatTimeLabel,
} from './chartTheme';
import { unitGap } from '../../utils/incidentFormat';

/**
 * 차트 카드 표준 틀 (DESIGN.md §4.2) — 왼쪽 제목 + 단위, 오른쪽 칸 하나(요약 · 상태 · 범례 칩 ·
 * 기간 선택 중 하나), 그 아래 본문. 메뉴마다 제목 크기 · 여백 · 헤더 배치가 달랐던 것을 여기서 고정한다.
 */
export function ChartCard({
  title,
  unit,
  description,
  right,
  titleClassName = '',
  wrapTitle = false,
  as: Heading = 'h3',
  className = '',
  alignRows = false,
  compactHeader = false,
  rightOnTitleRow = false,
  bare = false,
  id,
  children,
}: {
  /** 없으면 제목 줄을 그리지 않는다(대화 상자 머리가 이미 제목인 상세 보기). */
  title?: ReactNode;
  unit?: string;
  /** 제목 아래 한 줄 설명(코어 수, 용량, 원본 메트릭 이름). 제목 줄 → 설명 4px(intra)이고 머리에 속한다. */
  description?: ReactNode;
  right?: ReactNode;
  /** 메트릭 이름처럼 식별자인 제목만 — `font-mono text-sm`. */
  titleClassName?: string;
  /** Expanded metric identifiers need to remain fully readable on narrow screens. */
  wrapTitle?: boolean;
  as?: 'h2' | 'h3';
  className?: string;
  /**
   * 격자에 나란히 놓인 카드끼리 머리와 본문 줄을 맞춘다(부모가 `grid`, 행 간격 16px). 머리 높이가 다른 카드(설명 줄이 없는 네트워크)가
   * 한 줄에 놓여도 플롯의 위 선이 같다. 카드는 부모의 행 두 칸을 subgrid로 쓴다.
   */
  alignRows?: boolean;
  /** 수치만 있는 머리는 조작용 40px 줄 대신 24px 줄을 쓴다. 좁은 화면에서도 플롯을 먼저 읽게 한다. */
  compactHeader?: boolean;
  /** 오른쪽 칸이 작은 아이콘 조작(상세 보기·고정)이면 좁은 카드에서도 제목 줄에 남고, 설명은 늘 그 아래 줄이다. */
  rightOnTitleRow?: boolean;
  /** 테두리·바탕·안쪽 여백 없이 내용만 — 이미 틀이 있는 대화 상자 안(테두리와 여백이 겹쳤다). */
  bare?: boolean;
  /** 다른 자리에서 이 카드로 옮겨 올 때의 기준(인프라 상태 줄의 `메모리 72.8%` → 메모리 차트). */
  id?: string;
  children: ReactNode;
}) {
  return (
    // 머리 → 본문 16px(heading)은 카드가 갖는다(두 자식의 gap, DESIGN.md §3.7 부모가 간격을 정한다).
    // 좁은 폭(320px)에서는 16px 여백이다. 24px이면 플롯이 223px로 줄었다. 머리의 배치는 화면이 아니라 카드 폭(@container)을 따른다.
    // 폭 기준(@container)은 카드가 아니라 머리와 본문 칸이 갖는다: 컨테이너는 레이아웃을 격리해 subgrid를 끈다.
    // 카드에 두었을 때 alignRows가 동작하지 않아, 설명 줄이 없는 네트워크 카드의 플롯이 옆 카드보다 11px 높았다.
    // 같은 줄 카드는 높이가 같다(DESIGN.md §4.2): 격자 칸을 채운다(h-full, alignRows는 subgrid 두 칸). 범례·표는 플롯 아래에 붙고 남는 높이는 카드 맨 아래가 갖는다.
    <section id={id} tabIndex={id ? -1 : undefined} data-layout-card={bare ? undefined : ''} className={`scroll-mt-5 ${bare ? '' : `p-4 sm:p-6 ${chartCardClass}`} ${alignRows ? 'row-span-2 grid grid-rows-subgrid gap-y-heading' : `flex h-full flex-col ${compactHeader ? 'gap-label sm:gap-heading' : 'gap-heading'}`} ${className}`}>
      {/* 제목 줄은 오른쪽 조작(기간 선택 40px)이 있든 없든, 좁은 폭에서 오른쪽 값이 다음 줄로 내려가든 40px 한 높이다.
          제목이 그 줄의 세로 가운데에 서서 나란히 놓인 차트 카드의 제목 선이 같다(DESIGN.md §4.2). 이전에는
          items-baseline min-h-6이라 조작이 있는 카드만 제목이 8px 내려갔다. */}
      {/* 설명은 머리의 둘째 줄이다(제목 줄 → 설명 4px). 카드가 좁으면(@md 미만) 오른쪽 값은 설명 아래 줄로 간다:
          제목 → 요약 → 기준선 이름표로 지그재그로 읽히지 않고, 제목과 그 설명이 붙어 있다. */}
      {/* 행을 맞추는 카드(alignRows)는 머리 줄이 행 높이를 따라 설명 줄이 없는 카드의 머리→본문이 16px보다 길다(의도). */}
      <div className={`@container flex flex-wrap items-center justify-between gap-x-4 gap-y-intra ${alignRows ? 'self-start' : ''}`}>
        {title !== undefined && <div className={`flex ${compactHeader ? 'min-h-6' : 'min-h-10'} min-w-0 items-center ${rightOnTitleRow ? 'flex-1' : ''}`}>
          <div className={`flex min-w-0 items-baseline gap-2 ${wrapTitle ? 'flex-wrap' : ''}`}>
            <Heading className={`${wrapTitle ? 'break-all' : 'truncate'} type-card-title text-text ${titleClassName}`}>{title}</Heading>
            {unit && <span className="shrink-0 type-caption text-text-faint">{unit}</span>}
          </div>
        </div>}
        {/* 문서 순서는 제목 → 설명 → 오른쪽 값이다. 넓으면 설명이 순서상 맨 뒤(@md:order-last)로 가 오른쪽 값이 제목 줄에 선다.
            제목이 없으면 설명이 첫 줄이고 오른쪽 값이 그 옆이다. */}
        {description && <div className={`type-caption-stack text-text-muted ${title === undefined ? 'min-w-0 flex-1' : `basis-full ${rightOnTitleRow ? 'order-last' : '@md:order-last'}`}`}>{description}</div>}
        {right && <div className={rightOnTitleRow ? 'shrink-0' : `min-w-0 ${description ? 'basis-full @md:basis-auto' : ''}`}>{right}</div>}
      </div>
      <div className="@container min-w-0">{children}</div>
    </section>
  );
}

/**
 * 방향키로 고른 시점의 값(`useChartKeyboard`). 차트 묶음(`relative`) 위 오른쪽에 툴팁처럼 겹쳐 띄운다.
 * 아래에 자리를 늘 두면 x축 이름 아래 28px 빈 띠가 남았고, 고를 때 자리를 만들면 아래 카드가 밀렸다.
 * 고르기 전에는 화면에서만 숨긴다(라이브 영역은 유지).
 */
export function ChartKeyboardReadout({ children, srOnly = false }: { children?: ReactNode; srOnly?: boolean }) {
  return (
    // srOnly: 동시 커서(TimeReadout)가 같은 값을 화면에 띄우는 차트는 낭독만 한다 — 상자가 둘 겹치지 않게.
    <p aria-live="polite" className={children && !srOnly
      ? 'pointer-events-none absolute top-0 right-2 max-w-[calc(100%-3.5rem)] rounded-lg border border-border bg-surface px-2 py-1 type-caption tabular-nums text-text-muted shadow-lg'
      : 'sr-only'}>
      {children}
    </p>
  );
}

/** 빈 상태 — 차트와 같은 높이, 문구 하나. */
export function ChartEmpty({ height = CHART_HEIGHT }: { height?: number }) {
  return (
    <div className="flex items-center justify-center rounded-lg bg-surface-hover type-body text-text-muted" style={{ height }}>
      이 기간에 데이터 없음
    </div>
  );
}

/** 첫 로드 — 차트와 같은 높이라 데이터가 들어와도 카드가 움직이지 않는다. */
export function ChartSkeleton({ height = CHART_HEIGHT }: { height?: number }) {
  return <Skeleton className="w-full rounded-lg" height={`${height}px`} />;
}

/** 제목 줄 오른쪽 수치 목록 — `30일 99.98% · 90일 99.98%`처럼 이미 계산된 값. */
export function ChartStats({ items, period }: {
  items: { label: string; value: string; unit?: string }[];
  /** 수치가 무엇의 합계인지(`6시간 합계`). 수치보다 먼저 쓴다: 같은 화면의 다른 기간 수치(`최근 10분 · 오류율`)와 섞이지 않는다. */
  period?: string;
}) {
  return (
    // 카드가 좁아 설명 아래 줄로 내려가면(@md 미만) 왼쪽에서 시작한다. 넓으면 제목 줄의 오른쪽 끝이다.
    <dl className="flex flex-wrap items-baseline justify-start gap-x-4 gap-y-1 @md:justify-end">
      {period && <div><dt className="sr-only">기간</dt><dd className="type-label text-text">{period}</dd></div>}
      {items.map((item) => (
        <div key={item.label} className="flex items-baseline gap-1.5">
          <dt className="type-caption text-text-muted">{item.label}</dt>
          <dd className="type-label tabular-nums text-text">
            {item.value}
            {item.unit && <span className={`${unitGap(item.unit)} type-caption text-text-faint`}>{item.unit}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: TooltipPayloadItem[];
  unit: string;
  theme: ChartTheme;
  valueFormatter?: (value: number) => string;
  labelFormatter?: (label?: string | number) => ReactNode;
  /** 상자 맨 아래 안내 한 줄 — 예: 막대를 누르면 무엇이 되는지. */
  footer?: ReactNode;
  /** 동시 커서의 값 상자 — 여러 차트에 한꺼번에 뜨므로 작게(글자 12px, 최소 폭 없음). */
  compact?: boolean;
}

const finite = (values: number[]) => values.filter(Number.isFinite);
const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/**
 * 단일 시리즈 차트의 요약 — 카드 제목 줄 오른쪽에 `현재 105 · 평균 116 · 최대 149 ms`.
 * 시리즈가 하나면 제목이 곧 범례라, 차트 아래에 범례 표를 따로 두지 않는다.
 */
export function ChartSummary({
  values,
  unit,
  currentLabel = '현재',
  valueFormatter = formatMetricValue,
}: {
  values: number[];
  unit: string;
  /** null이면 현재 값을 빼고 평균·최대만 — 머리가 이미 현재 값을 크게 보이는 카드(메트릭 상세 보기). */
  currentLabel?: string | null;
  valueFormatter?: (value: number) => string;
}) {
  const v = finite(values);
  if (v.length === 0) return null;
  const items: [string, number][] = [...(currentLabel === null ? [] : [[currentLabel, v[v.length - 1]] as [string, number]]), ['평균', average(v)], ['최대', Math.max(...v)]];
  return <ChartStats items={items.map(([label, value]) => ({ label, value: valueFormatter(value), unit }))} />;
}

type SwatchSpec = { color?: string; dash?: string; indicator?: TooltipIndicator; mark?: LevelMark };

/** 견본 모양: `mark`면 막대, `indicator`가 있으면 그것, `dash` 키가 있으면 선(undefined)·파선, 그 밖은 점. */
function indicatorOf(item: SwatchSpec): TooltipIndicator {
  if (item.mark) return 'bar';
  if (item.indicator) return item.indicator;
  if ('dash' in item) return item.dash ? 'dashed' : 'line';
  return 'dot';
}

/**
 * 시리즈 견본 — 그림의 표지와 같은 모양이다(DESIGN.md §7 차트 값 상자): 막대는 막대 표지(LevelBlock), 선은 선, 파선은 파선, 점은 점.
 * 색만으로 시리즈를 가르지 않는다. 'none'은 그리지 않는다(합계 줄).
 */
export function SeriesSwatch(item: SwatchSpec) {
  const indicator = indicatorOf(item);
  if (indicator === 'none') return null;
  if (indicator === 'bar') return <LevelBlock mark={item.mark ?? { shape: 'fill', color: item.color ?? 'currentColor' }} className="size-2.5 shrink-0" />;
  if (indicator === 'dot') return <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />;
  return (
    <svg aria-hidden="true" width="14" height="2" className="shrink-0">
      <line x1="0" y1="1" x2="14" y2="1" stroke={item.color} strokeWidth="2" strokeDasharray={indicator === 'dashed' ? item.dash ?? '4 3' : undefined} />
    </svg>
  );
}

/**
 * 다중 시리즈 범례 겸 통계 — 차트 아래 왼쪽에 붙는 좁은 표. 카드 폭 전체로 펼치면 숫자가
 * 시리즈 이름에서 멀어져 눈이 행을 따라가지 못했다.
 */
export function ChartStatsLegend({
  series,
  unit,
  currentLabel = '현재',
  valueFormatter = formatMetricValue,
}: {
  series: { label: string; color: string; values: number[]; dash?: string }[];
  unit: string;
  currentLabel?: string;
  valueFormatter?: (value: number) => string;
}) {
  const rows = series
    .map((s) => ({ ...s, values: finite(s.values) }))
    .filter((s) => s.values.length > 0);
  if (rows.length === 0) return null;

  return (
    <table className="type-caption">
      <thead>
        <tr className="text-text-faint">
          <th className="py-0.5 pr-4 text-left font-normal"><span className="sr-only">시리즈</span></th>
          {[currentLabel, '최소', '최대', '평균'].map((label) => (
            <th key={label} className="pl-5 text-right font-normal">{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => {
          const stats: [string, number][] = [
            ['last', s.values[s.values.length - 1]],
            ['min', Math.min(...s.values)],
            ['max', Math.max(...s.values)],
            ['avg', average(s.values)],
          ];
          return (
            <tr key={s.label} className="text-text">
              <td className="py-0.5 pr-4">
                <span className="inline-flex items-center gap-1.5">
                  <SeriesSwatch color={s.color} {...('dash' in s ? { dash: s.dash } : {})} />
                  {s.label}
                </span>
              </td>
              {stats.map(([key, v]) => (
                <td key={key} className="pl-5 text-right tabular-nums text-text">
                  {valueFormatter(v)}
                  <span className={`${unitGap(unit)} text-text-faint`}>{unit}</span>
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 공용 칩 범례 — recharts <Legend> 대신 차트 위/카드 헤더에 렌더. */
/**
 * `shape: 'line'`은 세로 표시선(배포 등)의 범례다. 같은 색의 점이면 막대·선 계열과 구분되지 않는다.
 * `dash` 키가 있으면 선 견본이다(SVG strokeDasharray와 같은 값, undefined는 실선). 색만으로 시리즈를 가르지 않는다.
 * `mark`가 있으면 막대와 같은 레벨 표지(채움·테두리·옅은 채움·빗금, levelMarks) 견본이다.
 */
export function ChartLegend({ items, className = '' }: { items: ({ label: string; value?: string; shape?: 'line'; dash?: string } & ({ color: string; mark?: never } | { mark: LevelMark; color?: never }))[]; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {items.map((it) => (
        <span
          key={it.label}
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-surface-hover px-2 py-0.5 type-label-sm text-text-muted"
        >
          {/* dash: 같은 색 시리즈를 선 모양으로 가를 때(응답 시간 백분위) 견본도 그 선 모양이다. undefined는 실선. */}
          {it.mark || 'dash' in it ? <SeriesSwatch {...it} />
            : <span className={`shrink-0 rounded-full ${it.shape === 'line' ? 'h-3 w-0.5' : 'h-1.5 w-1.5'}`} style={{ backgroundColor: it.color }} />}
          <span className="min-w-0 break-all">{it.label}</span>
          {it.value && <span className="shrink-0 tabular-nums text-text">{it.value}</span>}
        </span>
      ))}
    </div>
  );
}

export function ChartTooltip({
  active,
  label,
  payload,
  unit,
  theme,
  valueFormatter = formatMetricValue,
  labelFormatter,
  footer,
  compact = false,
}: ChartTooltipProps) {
  if (!active || !payload?.length) return null;

  const seen = new Set<string>();
  const rows = payload.filter((item) => {
    // 채움 Area(tooltipType 'none')가 같은 dataKey의 이름 있는 Line보다 먼저 오면 `series_0` 같은 키가 이름으로 보인다.
    if (item.type === 'none') return false;
    const key = String(item.dataKey ?? item.name ?? '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <div
      // 상자는 내용만큼 넓어지고 20rem에서 멈춘다. 시리즈 이름은 한 줄이고 넘치면 말줄임이다: 줄바꿈을 허용하면 값 칸에 밀린 이름 칸이
      // 한 글자 폭까지 눌려 `/v1/orders`가 세로로 쪼개졌다(메트릭 보드의 좁은 카드).
      className={`max-w-80 rounded-lg border border-border bg-surface shadow-lg ${compact ? 'px-2 py-1.5 type-caption' : 'min-w-36 px-3 py-2 type-control'}`}
    >
      <p className={`${compact ? 'mb-1' : 'mb-2'} type-caption tabular-nums`} style={{ color: theme.tickColor }}>
        {labelFormatter ? labelFormatter(label) : typeof label === 'number' ? formatTimeLabel(label) : label}
      </p>
      {/* 항목은 label(위 시각)·indicator(견본)·name·value 네 부분이다(DESIGN.md §7 차트 값 상자). 견본은 14px 칸에 가운데 두어 이름의 시작이 맞고,
          견본이 없는 합계 줄(indicator 'none')은 칸 없이 왼쪽 끝에서 시작해 그 아래 분류의 머리로 읽힌다. */}
      <div className="space-y-intra">
        {rows.map((item) => (
          <div key={String(item.dataKey ?? item.name)} className={`flex items-center justify-between ${compact ? 'gap-3' : 'gap-5'} ${item.divider ? 'border-t border-border pt-1.5' : ''}`}>
            <span className="inline-flex min-w-0 items-center gap-2 text-text-muted">
              {indicatorOf(item) !== 'none' && <span className="inline-flex w-3.5 shrink-0 justify-center"><SeriesSwatch {...item} /></span>}
              <span className="min-w-0 truncate">{item.name}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap tabular-nums text-text">
              {valueFormatter(Number(item.value) || 0)}
              <span className={`${unitGap(item.unit ?? unit)} type-label-sm text-text-faint`}>{item.unit ?? unit}</span>
            </span>
          </div>
        ))}
      </div>
      {footer && <p className="mt-2 border-t border-border pt-1.5 type-caption text-text-faint">{footer}</p>}
    </div>
  );
}
