import type { AgentServiceFlat, ContainerServiceUsage } from '../../services/api';
import type { ChartData } from '../../types/infra';
import { tierStyle } from '../../components/charts/chartTheme';
import { formatCores } from '../../utils/systemTransform';
import { isPast, windowOf, type GlobalTimeRange } from '../../components/common/timeRange';
import { withUnit } from '../../utils/incidentFormat';

// 컨테이너의 CPU와 메모리 표기. 컨테이너 탭의 열과 카드, 컨테이너 개요의 카드, 인프라 탭의 차트가 같은 글자를 쓴다.

export interface Figure { value: string; unit: string }
const MB = 1024 ** 2;
const GB = 1024 ** 3;

/** CPU는 서버의 모든 코어를 100%로 본 비율이다. 코어 수를 모르면(옛 Docker Collector) 쓴 코어 수다. */
export function cpuFigure(used: number, cores: number): Figure {
  if (cores > 0) return { value: (used / cores * 100).toFixed(1), unit: '%' };
  return { value: used.toFixed(used < 0.1 ? 2 : 1), unit: '코어' };
}

export function memoryFigure(bytes: number): Figure {
  if (Math.round(bytes / MB) >= 1024) return { value: (bytes / GB).toFixed(1), unit: 'GB' };
  return { value: (bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0), unit: 'MB' };
}

/** `1 GB`. 사람이 정한 값이라 `.0`을 붙이지 않는다. */
export function limitSize(limit: number) {
  const { value, unit } = memoryFigure(limit);
  return withUnit(value.replace(/\.0$/, ''), unit);
}
export const memoryLimitText = (limit: number) => `한도 ${limitSize(limit)}`;

/** 한도의 90%부터 값과 선이 `attn`이다. 컨테이너의 상태는 바꾸지 않는다. */
export const nearLimit = (bytes?: number | null, limit?: number) => Boolean(bytes && limit && bytes >= limit * 0.9);

export const cpuBasis = (cores: number) => cores > 0 ? `서버 전체(${formatCores(cores)}) 기준` : undefined;

/** 한도가 있으면 `한도 1 GB의 96%`, 없으면 `서버 메모리의 29%`. */
export function memoryBasis(bytes: number, limit: number | undefined, total: number): string | undefined {
  if (limit) return `${memoryLimitText(limit)}의 ${Math.round(bytes / limit * 100)}%`;
  return total > 0 ? `서버 메모리의 ${Math.round(bytes / total * 100)}%` : undefined;
}

export const UPDATE_COLLECTOR = 'Docker Collector를 업데이트하면 CPU와 메모리가 표시됩니다';
export const NO_RECENT_USAGE = '최근 10분 동안 받은 값이 없습니다';
export const NO_PAST_USAGE = '이 시간에 받은 값이 없습니다';

/** 최근 10분 안에 받은 마지막 값. 멈춘 컨테이너의 옛 값을 지금 값으로 쓰지 않는다. */
export const latest = (samples: ContainerServiceUsage['cpu'], now = Date.now()) => {
  const last = samples[samples.length - 1];
  return last && now - last[0] <= 600_000 ? last[1] : null;
};

/** 인프라 탭의 `이 컨테이너` 차트 둘. `marks`는 다시 뜬 시각이다. */
export function usageCharts(usage: ContainerServiceUsage, { cpuLimit, memoryLimit }: Pick<AgentServiceFlat, 'cpuLimit' | 'memoryLimit'>,
  marks: { t: number; label: string }[], range: GlobalTimeRange, now = Date.now()): ChartData[] {
  const { cores, memoryTotal } = usage;
  const past = isPast(range);
  const long = [...usage.cpu, ...usage.memory].some(([, , max]) => max !== undefined);
  const cpuScale = cores > 0 ? 100 / cores : 1;
  const gb = Math.max(memoryLimit ?? 0, ...usage.memory.map(([, bytes, max]) => max ?? bytes)) > GB;
  const memoryScale = gb ? GB : MB;
  // 두 차트가 같은 줄을 쓴다. 커서가 두 차트에서 같은 시각을 가리킨다.
  const rows = new Map<number, ChartData['data'][number]>();
  const put = (samples: ContainerServiceUsage['cpu'], key: string, scale: number) => samples.forEach(([t, value, max]) => rows.set(t, {
    ...(rows.get(t) ?? { t }), [key]: value * scale, ...(long && { [`${key}Max`]: (max ?? value) * scale }) } as ChartData['data'][number]));
  put(usage.cpu, 'containerCpu', cpuScale);
  put(usage.memory, 'containerMemory', 1 / memoryScale);
  const data = [...rows.values()].sort((a, b) => a.t - b.t);
  const scaled = (total: { avg: number; max: number } | null | undefined, scale: number) => total ? { avg: total.avg * scale, max: total.max * scale } : undefined;
  const shared = { window: windowOf(range, now), step: (usage.stepSeconds ?? 0) * 1000, range, data,
    summary: { containerCpu: scaled(usage.summary?.cpu, cpuScale), containerMemory: scaled(usage.summary?.memory, 1 / memoryScale) } };
  const color = tierStyle('lead').color;
  // 서버의 긴 기간 차트와 같다: 평균 실선, 최대 점선.
  const series = (key: string, label: string): Pick<ChartData, 'series' | 'maxKey'> => long
    ? { series: [{ key, label: '평균', color }, { key: `${key}Max`, label: '최대', color: tierStyle(1).color, dash: tierStyle(1).dash }], maxKey: `${key}Max` }
    : { series: [{ key, label, color }] };
  const text = (value?: string) => value ? [{ text: value }] : undefined;
  const memory = past ? null : latest(usage.memory, now);
  return [
    { title: 'CPU', unit: cores > 0 ? '%' : '코어', caption: text(cpuBasis(cores)), ...shared, ...series('containerCpu', '사용률'),
      container: {
        format: (value) => value.toFixed(cores > 0 || value >= 0.1 ? 1 : 2),
        limit: cpuLimit ? { value: cpuLimit * cpuScale, label: `한도 ${cpuLimit}코어` } : undefined, marks: [],
      } },
    { title: '메모리', unit: gb ? 'GB' : 'MB', ...shared, ...series('containerMemory', '사용량'),
      caption: text(memory === null ? memoryLimit && memoryLimitText(memoryLimit) || undefined : memoryBasis(memory, memoryLimit, memoryTotal)),
      container: {
        format: (value) => gb ? value.toFixed(1) : Math.round(value).toLocaleString('en-US'),
        limit: memoryLimit ? { value: memoryLimit / memoryScale, label: memoryLimitText(memoryLimit) } : undefined, marks,
      } },
  ];
}
