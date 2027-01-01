import type { DiskForecast, SystemInfo, SystemMetricsHistory } from '../services/api';
import type { GaugeData, ChartData, Resource } from '../types/infra';
import { tierStyle } from '../components/charts/chartTheme';
import { isPast, windowOf, type GlobalTimeRange } from '../components/common/timeRange';

// 그래프마다 첫 선은 강조색이고, 네트워크의 송신은 1단 회색 파선이다(DESIGN.md §1.6).
const LINE = tierStyle('lead').color;
const NET_OUT = tierStyle(1);

// --- SystemInfo → Resource[] (legacy, kept for backward compatibility) ---
export function systemInfoToResources(info: SystemInfo): Resource[] {
  const maxUsage = Math.max(info.cpu.usage, info.memory.usage, info.disk.usage);
  const status: Resource['status'] =
    maxUsage >= 90 ? 'critical' : maxUsage >= 80 ? 'warning' : 'healthy';

  return [
    {
      id: 'local',
      name: info.hostname,
      type: 'server',
      status,
      cluster: 'Local',
      ip: info.ip,
    },
  ];
}

// --- SystemInfo → GaugeData[] ---
// Network gauge uses a 125 MB/s baseline (1 Gbps link) to map throughput → %.
const NETWORK_FULL_SCALE_MBPS = 125;

/** GB 값을 읽는 단위로(`27.1 GB`, 1024 GB부터 `2.0 TB`). 숫자와 단위 사이는 줄이 갈리지 않는 공백이다. */
export function formatGigabytes(gb: number): string {
  return gb >= 1024 ? `${(gb / 1024).toFixed(1)}\u00a0TB` : `${gb.toFixed(1)}\u00a0GB`;
}

/** `코어 8개`. Collector 경로는 코어 수를 모른다(0) — 그때는 빈 글자다. */
export const formatCores = (cores: number) => cores > 0 ? `코어 ${cores}개` : '';

// Collector가 퍼센트만 보내면 용량(total)이 0이다 — "0 GB / 0 GB"보다 비워 두는 편이 맞다.
export function formatCapacity({ used, total }: { used: number; total: number }) {
  return total > 0 ? `${formatGigabytes(used)} / ${formatGigabytes(total)}` : '';
}

export function systemInfoToGauges(info: SystemInfo, history?: SystemMetricsHistory): GaugeData[] {
  const pts = history?.points ?? [];
  const gauges: GaugeData[] = [
    {
      label: 'CPU',
      percentage: info.cpu.usage,
      // Collector 경로는 코어 수를 모른다(0).
      subtitle: formatCores(info.cpu.cores),
      spark: pts.map((p) => p.cpu),
    },
    {
      label: '메모리',
      percentage: info.memory.usage,
      subtitle: formatCapacity(info.memory),
    },
    {
      label: '디스크',
      percentage: info.disk.usage,
      subtitle: formatCapacity(info.disk),
    },
  ];

  const netIn = info.network?.in ?? null;
  const netOut = info.network?.out ?? null;
  if (netIn === null || netOut === null) return gauges;
  const total = netIn + netOut;
  const { value, unit } = formatThroughput(total);

  gauges.push({
    label: '네트워크',
    percentage: Math.max(0, Math.min(100, Math.round((total / NETWORK_FULL_SCALE_MBPS) * 100))),
    // 두 줄이다: 한 줄이면 휴대폰의 반 칸(137px)에서 `송신 1.4…`로 잘렸다.
    subtitle: `수신 ${throughputText(netIn)}
송신 ${throughputText(netOut)}`,
    displayValue: value,
    displayUnit: unit,
    spark: pts.map((p) => (p.netIn ?? 0) + (p.netOut ?? 0)),
  });

  return gauges;
}

// formatThroughput formats a MB/s value into the largest sensible unit.
export function formatThroughput(mbPerSec: number): { value: string; unit: string } {
  if (!Number.isFinite(mbPerSec) || mbPerSec < 0) return { value: '0', unit: 'KB/s' };
  if (mbPerSec >= 1024) return { value: (mbPerSec / 1024).toFixed(2), unit: 'GB/s' };
  if (mbPerSec >= 1) return { value: mbPerSec.toFixed(2), unit: 'MB/s' };
  return { value: (mbPerSec * 1024).toFixed(0), unit: 'KB/s' };
}

const throughputText = (mbPerSec: number) => { const { value, unit } = formatThroughput(mbPerSec); return `${value}\u00a0${unit}`; };

const oneDecimal = (value: number) => Math.round(value * 10) / 10;

function caption(...parts: (string | { text: string; warning?: boolean; code?: string } | undefined | null)[]) {
  return parts.flatMap(part => typeof part === 'string' ? (part ? [{ text: part }] : []) : part ?? []);
}

function swapText(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

/**
 * 곧 가득 찰 디스크의 한마디: `약 5시간 뒤 가득 참(시간당 2.4 GB 증가)`. 차트가 그 디스크의 것이면 이름과 사용률은 바로 옆에 있으므로 뺀다.
 * 시간은 알림의 제목과 같게 읽힌다(web/backend internal/alerter/plain.go hoursAhead).
 */
export function diskForecastText({ mount, percent, bytesPerHour, hoursLeft }: DiskForecast, shownMount = ''): string {
  const when = hoursLeft < 1 ? '1시간 안에' : hoursLeft < 48 ? `약 ${Math.round(hoursLeft)}시간 뒤` : `약 ${Math.round(hoursLeft / 24)}일 뒤`;
  const gb = bytesPerHour / 1024 ** 3;
  const rate = gb < 1 ? `${Math.max(1, Math.round(gb * 1024))}\u00a0MB` : `${gb.toFixed(1)}\u00a0GB`;
  return `${mount && mount !== shownMount ? `${mount} ${percent.toFixed(1)}%, ` : ''}${when} 가득 참(시간당 ${rate} 증가)`;
}

// --- SystemMetricsHistory → ChartData[] ---
/** 지난 시간이면 지금 값을 끝에 붙이지 않고, 제목 아래 줄에는 변하지 않는 것(코어 수, 전체 용량)만 둔다. */
export function historyToCharts(history: SystemMetricsHistory, currentInfo?: SystemInfo | null, range: GlobalTimeRange = history.range, now = Date.now()): ChartData[] {
  const points = history.points ?? [];
  if (points.length === 0 && !currentInfo) return [];
  const past = isPast(range);
  const long = points.some((p) => p.max);

  // 네트워크는 1 MB/s를 넘지 않으면 KB/s로 그린다. MB/s 소수 둘째 자리로 반올림하면 한가한 호스트의 수 KB/s가 0이 되어 선이 바닥에 붙었다.
  const netMax = Math.max(0, ...points.flatMap((p) => [p.netIn || 0, p.netOut || 0]), ...(past ? [] : [currentInfo?.network?.in ?? 0, currentInfo?.network?.out ?? 0]));
  const kb = netMax < 1;
  const net = (mbPerSec?: number | null) => mbPerSec == null ? undefined : kb ? oneDecimal(mbPerSec * 1024) : Math.round(mbPerSec * 100) / 100;
  // 소수 한 자리 — 목록(67.4%)과 차트의 "현재"가 같은 값으로 읽혀야 한다.
  const row = (t: number, cpu: number, mem: number, disk: number, netIn?: number | null, netOut?: number | null) =>
    ({ t, cpu: oneDecimal(cpu), memUsage: oneDecimal(mem), diskUsage: oneDecimal(disk), netIn: net(netIn), netOut: net(netOut) });
  const peaks = (cpu: number, mem: number, disk: number) => long ? { cpuMax: oneDecimal(cpu), memUsageMax: oneDecimal(mem), diskUsageMax: oneDecimal(disk) } : {};
  const data: ChartData['data'] = points.map((p) => ({ ...row(new Date(p.timestamp).getTime(), p.cpu, p.memUsage, p.diskUsage, p.netIn, p.netOut),
    ...peaks(p.max?.cpu ?? p.cpu, p.max?.memUsage ?? p.memUsage, p.max?.diskUsage ?? p.diskUsage) }));

  // 지금 값을 끝에 붙여 차트의 "현재"가 목록과 같게 한다. 마지막 표본과 값이 같으면 붙이지 않는다:
  // 방향키로 시점을 옮길 때 같은 값을 두 번 읽었다. 긴 기간의 점은 평균이라 지금 값을 이으면 끝이 솟는다: 따로 넘긴다.
  let latestValues: ChartData['now'];
  if (currentInfo && !past) {
    const { cpu, memory, disk } = currentInfo;
    const current = row(now, cpu.usage, memory.usage, disk.usage, currentInfo.network?.in, currentInfo.network?.out);
    const last = data[data.length - 1];
    const same = last && (['cpu', 'memUsage', 'diskUsage', 'netIn', 'netOut'] as const).every((key) => last[key] === current[key]);
    if (long) latestValues = current;
    else if (!same) data.push(current);
  }
  // 차트의 시간 창은 이 데이터를 조회한 기간이다. 기간을 바꾸는 중에 옛 데이터를 새 기간의 축에 늘어놓지 않는다.
  const window = windowOf(range, now);
  const step = (history.stepSeconds ?? 0) * 1000;
  const { cpu: cpuTotal, memUsage: memTotal, diskUsage: diskTotal, netIn: inTotal, netOut: outTotal } = history.summary ?? {};
  const netSummary = (total?: { avg: number; max: number } | null) => total ? { avg: net(total.avg) ?? 0, max: net(total.max) ?? 0 } : undefined;
  const summary = { cpu: cpuTotal ?? undefined, memUsage: memTotal ?? undefined, diskUsage: diskTotal ?? undefined, netIn: netSummary(inTotal), netOut: netSummary(outTotal) };
  const shared = { window, step, range, summary, now: latestValues };
  // 긴 기간은 파란 선이 평균, 회색 점선이 최대다. 이름은 선 끝에 붙는다.
  const usageSeries = (key: string): Pick<ChartData, 'series' | 'maxKey'> => long
    ? { series: [{ key, label: '평균', color: LINE }, { key: `${key}Max`, label: '최대', color: NET_OUT.color, dash: NET_OUT.dash }], maxKey: `${key}Max` }
    : { series: [{ key, label: '사용률', color: LINE }] };

  const latest = points[points.length - 1];
  const counter = (key: 'netErrors' | 'netDrops', label: string) => {
    const counts = points.flatMap(point => point[key] ?? []);
    if (!counts.length) return undefined;
    const total = counts.reduce((sum, count) => sum + count, 0);
    return { text: `${label} ${total.toLocaleString()}`, warning: total > 0 && !past };
  };

  const previousSwap = points.slice(0, -1).find(point => point.swapUsed !== undefined)?.swapUsed;

  // Windows는 디스크가 드라이브 문자(`C:`)이고, 스왑이 페이지 파일이다.
  const windows = /^[A-Z]:/.test(latest?.diskMount ?? '');

  // 알린 디스크의 차트. 가장 많이 찬 디스크와 다를 수 있어 용량(그 디스크의 것)은 함께 두지 않는다.
  const disk = history.disk?.points.length ? history.disk : undefined;
  const mount = disk?.mount || latest?.diskMount;

  const capacity = (size: { used: number; total: number }) => !past ? formatCapacity(size) : size.total > 0 ? `전체 ${formatGigabytes(size.total)}` : '';

  // 세 사용률 차트는 같은 %라서 알림 규칙 임계선을 그대로 긋는다(InfraTrends).
  return [
    {
      title: 'CPU',
      unit: '%',
      yMax: 100,
      // Collector 경로는 코어 수를 모른다(0) — 빈 칸 대신 줄을 뺀다.
      caption: caption(currentInfo && formatCores(currentInfo.cpu.cores) || undefined, past || latest?.loadAverage === undefined ? undefined : {
        text: `load ${latest.loadAverage.toFixed(2)}`, warning: Boolean(currentInfo?.cpu.cores && latest.loadAverage >= currentInfo.cpu.cores),
      }),
      ...shared,
      data,
      ...usageSeries('cpu'),
    },
    {
      title: '메모리',
      unit: '%',
      yMax: 100,
      caption: caption(currentInfo && capacity(currentInfo.memory) || undefined, past || latest?.swapUsed === undefined ? undefined : {
        text: `${windows ? '페이지 파일' : '스왑'} ${swapText(latest.swapUsed)}`, warning: previousSwap !== undefined && latest.swapUsed > previousSwap,
      }),
      ...shared,
      data,
      ...usageSeries('memUsage'),
    },
    {
      title: '디스크',
      unit: '%',
      yMax: 100,
      caption: caption(
        mount ? { text: windows ? '드라이브' : '마운트', code: mount } : undefined,
        !disk && currentInfo && capacity(currentInfo.disk) || undefined,
        ...(past ? [] : history.diskForecasts ?? []).map((forecast) => ({ text: diskForecastText(forecast, mount), warning: true })),
      ),
      ...shared,
      // 한 디스크만 물었으면 그 디스크의 값이다. 요약은 가장 많이 찬 디스크의 것이라 점에서 구한다.
      ...(disk && { summary: undefined }),
      data: disk ? disk.points.map((p) => ({ t: new Date(p.timestamp).getTime(), diskUsage: oneDecimal(p.usage), ...(long && { diskUsageMax: oneDecimal(p.max ?? p.usage) }) })) : data,
      ...usageSeries('diskUsage'),
    },
    {
      title: '네트워크',
      unit: kb ? 'KB/s' : 'MB/s',
      caption: caption(counter('netErrors', '오류'), counter('netDrops', '드롭')),
      ...shared,
      data,
      // 송신은 명도만이 아니라 선 모양(파선)으로도 수신과 가른다. 선 끝 이름표 견본도 같은 선이다.
      series: [
        { key: 'netIn', label: '수신', color: LINE },
        { key: 'netOut', label: '송신', color: NET_OUT.color, dash: NET_OUT.dash },
      ],
    },
  ];
}
