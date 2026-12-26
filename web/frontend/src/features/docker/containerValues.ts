import type { StatusTone } from '../../components/common/statusTone';
import type { AgentEvent, AgentIncident, AgentServiceFlat } from '../../services/api';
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
 * HTTP·TCP로 체크하는 컨테이너는 재시작 반복이 아니면 `응답 없음`이다.
 */
export function containerOutage({ checkType, lastError }: Pick<AgentServiceFlat, 'checkType' | 'lastError'>): { label: string; reason?: string } {
  const reason = lastError || undefined;
  const loop = reason?.match(/^컨테이너가 재시작을 반복합니다\((.+)\)$/);
  if (loop) return { label: '재시작 반복', reason: loop[1] };
  if (checkType !== 'docker') return { label: '응답 없음', reason };
  if (/^(Exited|Dead)/.test(reason ?? '')) return { label: '종료됨', reason };
  return { label: reason?.endsWith('(unhealthy)') ? 'healthcheck 실패' : '비정상', reason };
}

/** 장애의 원인 한 줄: `응답 없음: payment gateway timeout`. */
export function outageCause(container: Pick<AgentServiceFlat, 'checkType' | 'lastError'>): string {
  const { label, reason } = containerOutage(container);
  return reason ? `${label}: ${reason}` : label;
}

/**
 * 이벤트(새것부터)에서 진행 중인 장애의 `장애 시작`을 뺀다: 시각과 원인을 장애 카드가 말한다. 마지막 상태 변화가 시작 기록이고 지난 장애가 끝난 뒤의 것이면
 * 이번 장애의 시작이다. 기록의 시각은 Collector가 체크한 때, 장애의 시작은 서버에 보낸 때라 서로 달라 시각이 같은지로 찾지 않는다.
 */
export function withoutOngoingStart(events: AgentEvent[], incidents: AgentIncident[]): AgentEvent[] {
  if (!incidents.some((incident) => incident.active)) return events;
  const lastEnd = Math.max(0, ...incidents.map((incident) => Date.parse(incident.endedAt ?? '') || 0));
  const last = events.find((event) => event.type === 'alert_sent' || event.type === 'recovery_sent');
  return last?.type === 'alert_sent' && Date.parse(last.time) > lastEnd ? events.filter((event) => event !== last) : events;
}

/**
 * 컨테이너가 다시 뜬 기록(`deploy`)의 이름: 이미지가 바뀌었으면 `배포`, 그대로면 `재시작`. 같은 태그로 다시 받은 이미지는 기록만으로 가릴 수 없어 `재시작`이다.
 * 차트의 이름표·값 상자와 이벤트 목록이 함께 쓴다.
 */
export function deployEvent({ message = '', metadata }: Pick<AgentEvent, 'message' | 'metadata'>): { label: '배포' | '재시작'; detail: string } {
  const previous = metadata?.previousImage;
  return typeof previous === 'string' && previous && previous !== message
    ? { label: '배포', detail: `${previous} → ${message}` }
    : { label: '재시작', detail: message };
}

/**
 * Collector의 기록(`agent.go`의 auditEvent)을 일어난 일로 읽은 이름과 까닭. `alert_sent`·`recovery_sent`는 Collector가 상태 변화를 적은 것이고
 * 알림은 Web이 따로 보내므로 `알림`이라 부르지 않는다. 서버는 이 둘과 `deploy`만 준다. 영어 문장은 까닭만 꺼내 `containerOutage`의 말로 쓴다.
 */
export function containerEvent({ type, targetKey, message = '', metadata }: Pick<AgentEvent, 'type' | 'targetKey' | 'message' | 'metadata'>): { label: string; detail?: string } {
  if (type === 'recovery_sent') return { label: '복구' };
  if (type === 'deploy') return { label: deployEvent({ message, metadata }).label, detail: message };
  // 컨테이너가 아니라 호스트다(EVERYUP_HOST_*_PERCENT를 정한 Collector만).
  if (targetKey === 'host:metrics') {
    const over = [...message.matchAll(/host (cpu|memory|disk) ([\d.]+%) >= ([\d.]+%)/g)];
    return { label: '기준 초과', detail: over.map(([, metric, value, limit]) => `${HOST_METRIC[metric]} ${value}(기준 ${limit})`).join(', ') };
  }
  // Docker의 `2 seconds ago`는 기록할 때의 시각이라 뺀다: 이벤트 줄에는 제 시각이 있고, 다섯 시간 뒤에도 `2 seconds ago`로 읽혔다.
  const state = message.match(/ is down \((.*)\)$/)?.[1].replace(/ (?:Less than a|About an?|\d+) \w+ ago/, '');
  const lastError = state ?? message.match(/ failed: (.*)$/s)?.[1] ?? message.match(/ returned status (\d+) in /)?.[1].replace(/^/, 'HTTP ');
  return { label: '장애 시작', detail: outageCause({ checkType: state === undefined ? 'http' : 'docker', lastError }) };
}
const HOST_METRIC: Record<string, string> = { cpu: 'CPU', memory: '메모리', disk: '디스크' };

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
  container.checkType === 'docker' ? '컨테이너 상태만 확인하는 체크라 응답 시간이 없습니다' : '아직 측정된 응답 시간이 없습니다';
export const NO_STATUS_CODE = '상태 코드는 HTTP 체크에만 있습니다';
export const NO_METRIC = '이 컨테이너에서 수집된 메트릭이 없습니다';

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

/** 상태별 개수(`장애 1 · 실행 중 2`). 총수는 서버 머리말이 말한다. */
export function containerCounts(containers: AgentServiceFlat[]): string {
  const counts = containers.reduce((result, container) => {
    result[containerTone(container)]++;
    return result;
  }, { error: 0, warn: 0, idle: 0, healthy: 0 });
  return [
    counts.error && `장애 ${counts.error}`,
    counts.warn && `확인 필요 ${counts.warn}`,
    counts.idle && `대기 ${counts.idle}`,
    counts.healthy && `실행 중 ${counts.healthy}`,
  ].filter(Boolean).join(' · ');
}
