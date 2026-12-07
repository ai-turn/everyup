import type { StatusTone } from '../../components/common/statusTone';
import type { AgentServiceFlat } from '../../services/api';
import { dockerUptimeState } from '../../utils/operationalStatus';
import { metricTitle } from '../metrics/metricPresentation';

// 컨테이너 값의 표기와 정렬. 서버 개요의 컨테이너 요약, 컨테이너 탭, 컨테이너 화면이 같은 표기를 쓴다.

const TONE: Record<ReturnType<typeof dockerUptimeState>, StatusTone> = { down: 'error', stale: 'warn', waiting: 'idle', paused: 'idle', up: 'healthy' };
/** 컨테이너의 상태. 컨테이너 상태 표시(DockerUptimeStatus)와 같은 판정이다: 응답 없음은 장애, 수집이 끊기면 확인 필요, 첫 결과 전·일시정지는 대기. */
export const containerTone = (container: AgentServiceFlat): StatusTone => TONE[dockerUptimeState(container)];

const STATE_TEXT: Record<StatusTone, [string, string]> = {
  error: ['응답 없음', 'text-crit-text'], warn: ['확인 필요', 'text-attn-text'], healthy: ['실행 중', 'text-text-muted'], idle: ['대기', 'text-text-faint'],
};
/** 표의 상태 열 글자와 색(DESIGN.md §4.7 개요의 컨테이너 표). 모양은 이름 앞의 StatusShape가 맡는다. 서버 개요와 컨테이너 탭이 같은 낱말이다. */
export const containerStateText = (container: AgentServiceFlat): [string, string] => STATE_TEXT[containerTone(container)];

const ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };
/** 볼 것이 먼저: 장애, 확인 필요, 대기, 정상. 같으면 이름순. */
export const byContainerState = (a: AgentServiceFlat, b: AgentServiceFlat) =>
  ORDER[containerTone(a)] - ORDER[containerTone(b)] || a.name.localeCompare(b.name);

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000, ms: 1, us: 0.001, 'µs': 0.001, 'μs': 0.001, ns: 0.000001 };

/**
 * Collector가 보낸 응답 시간(Go 기간 문자열 `12.345ms`, `1.2s`)을 정수 ms로(`12ms`). Docker 상태 체크는 응답을 재지 않아
 * 값이 없거나 옛 Collector의 `0s`다: 없는 값이다(`0ms`로 읽히지 않게).
 */
export function containerLatency(container: Pick<AgentServiceFlat, 'lastLatency' | 'checkType'>): string | undefined {
  const raw = container.lastLatency?.trim();
  if (!raw || container.checkType === 'docker') return undefined;
  let ms = 0;
  let matched = '';
  for (const [part, value, unit] of raw.matchAll(/(\d+(?:\.\d+)?)(ms|us|µs|μs|ns|h|m|s)/g)) {
    ms += Number(value) * UNIT_MS[unit];
    matched += part;
  }
  if (matched !== raw || ms <= 0) return undefined;
  return ms < 1 ? '1ms 미만' : `${Math.round(ms).toLocaleString()}ms`;
}

/** `-`의 뜻(DESIGN.md §2.8). */
export const NO_LATENCY = (container: Pick<AgentServiceFlat, 'checkType'>) =>
  container.checkType === 'docker' ? '컨테이너 상태만 확인하는 체크라 응답 시간이 없습니다' : '아직 받은 응답 시간이 없습니다';
export const NO_STATUS_CODE = '상태 코드는 HTTP 체크에만 있습니다';
export const NO_METRIC = '이 컨테이너에서 받은 메트릭이 없습니다';

/** 상태 코드는 HTTP 체크에만 있다. TCP·Docker 체크는 0을 보내므로 값이 없는 것으로 쓴다. */
export const containerStatusCode = (container: AgentServiceFlat) => container.lastStatus || undefined;

/** 대표 메트릭 값: OTel 바이트("By")는 KB/MB/GB, 그 밖에는 반올림한 수와 단위. */
export function formatMetricValue(v: number, unit?: string): string {
  if (unit === 'By') {
    const abs = Math.abs(v);
    if (abs >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(1)}GB`;
    if (abs >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)}MB`;
    if (abs >= 1024) return `${(v / 1024).toFixed(1)}KB`;
    return `${Math.round(v)}B`;
  }
  const r = Math.round(v * 100) / 100;
  return unit && unit !== '1' ? `${r}${unit}` : String(r);
}

/** 아는 지표는 표시 이름(메트릭 탭과 같다), 모르는 지표는 점 이름의 끝 두 마디("jvm.memory.used" → "memory.used"). */
export const metricLabel = (name: string) => {
  const title = metricTitle({ metricName: name });
  return title !== name ? title : name.split('.').slice(-2).join('.');
};
