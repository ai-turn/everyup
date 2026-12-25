import type { StatusTone } from '../../components/common/statusTone';
import type { AgentServiceFlat } from '../../services/api';
import { dockerUptimeState } from '../../utils/operationalStatus';
import { metricDisplayUnit, metricValueFormatter } from '../../components/charts/chartTheme';
import { withUnit } from '../../utils/incidentFormat';
import { metricTitle } from '../metrics/metricPresentation';

// 컨테이너 값의 표기와 정렬. 서버 개요의 컨테이너 요약, 컨테이너 탭, 컨테이너 화면이 같은 표기를 쓴다.

const TONE: Record<ReturnType<typeof dockerUptimeState>, StatusTone> = { down: 'error', stale: 'warn', waiting: 'idle', paused: 'idle', up: 'healthy' };
/** 컨테이너의 상태. 컨테이너 상태 표시(DockerUptimeStatus)와 같은 판정이다: 응답 없음은 장애, 수집이 끊기면 확인 필요, 첫 결과 전·일시정지는 대기. */
export const containerTone = (container: AgentServiceFlat): StatusTone => TONE[dockerUptimeState(container)];

const ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };
/** 볼 것이 먼저: 장애, 확인 필요, 대기, 정상. 같으면 이름순. */
export const byContainerState = (a: AgentServiceFlat, b: AgentServiceFlat) =>
  ORDER[containerTone(a)] - ORDER[containerTone(b)] || a.name.localeCompare(b.name);

/**
 * 장애의 이름과 까닭. 이름은 알림 문장(백엔드 `uptimeSentence`)과 문서(notifications.md)가 부르는 말과 같다. 재시작 반복의 문장은 이름과 겹치는 앞부분을 뺀다.
 * HTTP·TCP로 체크하는 컨테이너는 `응답 없음`이다.
 */
export function containerOutage({ checkType, lastError }: Pick<AgentServiceFlat, 'checkType' | 'lastError'>): { label: string; reason?: string } {
  const reason = lastError || undefined;
  if (checkType !== 'docker') return { label: '응답 없음', reason };
  const loop = reason?.match(/^컨테이너가 재시작을 반복합니다\((.+)\)$/);
  if (loop) return { label: '재시작 반복', reason: loop[1] };
  if (/^(Exited|Dead)/.test(reason ?? '')) return { label: '멈춤', reason };
  return { label: reason?.endsWith('(unhealthy)') ? '상태 확인 실패' : '비정상', reason };
}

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
  return ms < 1 ? `${withUnit('1', 'ms')} 미만` : withUnit(Math.round(ms).toLocaleString(), 'ms');
}

/** `-`의 뜻(DESIGN.md §2.8). */
export const NO_LATENCY = (container: Pick<AgentServiceFlat, 'checkType'>) =>
  container.checkType === 'docker' ? '컨테이너 상태만 확인하는 체크라 응답 시간이 없습니다' : '아직 받은 응답 시간이 없습니다';
export const NO_STATUS_CODE = '상태 코드는 HTTP 체크에만 있습니다';
export const NO_METRIC = '이 컨테이너에서 받은 메트릭이 없습니다';

/** 상태 코드는 HTTP 체크에만 있다. TCP·Docker 체크는 0을 보내므로 값이 없는 것으로 쓴다. */
export const containerStatusCode = (container: AgentServiceFlat) => container.lastStatus || undefined;

/** 대표 메트릭 값: 차트와 같은 표시 단위(`metricDisplayUnit`)와 자릿수(`metricValueFormatter`)로 쓴다(`20건`, `512 MiB`, `39%`). OTel 주석 `{message}`를 그대로 내보이지 않는다. */
export function formatMetricValue(v: number, unit = ''): string {
  const display = metricDisplayUnit(unit, Math.abs(v));
  const scaled = v * display.factor;
  return withUnit(metricValueFormatter([scaled])(scaled), display.unit);
}

/** 메트릭 탭 카드 제목과 같은 표시 이름이다(사전에 없는 이름도 metricTitle이 읽을 수 있는 형태로 바꾼다). */
export const metricLabel = (name: string) => metricTitle({ metricName: name });

export function containerCounts(containers: AgentServiceFlat[]): string {
  const counts = containers.reduce((result, container) => {
    result[containerTone(container)]++;
    return result;
  }, { error: 0, warn: 0, idle: 0, healthy: 0 });
  return [`${containers.length}개`,
    counts.error && `장애 ${counts.error}`,
    counts.warn && `확인 필요 ${counts.warn}`,
    counts.idle && `대기 ${counts.idle}`,
    counts.healthy && `실행 중 ${counts.healthy}`,
  ].filter(Boolean).join(' · ');
}
