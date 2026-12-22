import { environmentState } from '../services/environmentState';
import { SERVER_CAPABILITIES, type ServerCapability } from './serverPaths';
import { capabilityTargets, type ServerMetric, type ServerRow } from './serverStatus';

/**
 * 직접 연결한 대상이 있다: 업타임 모니터, 앱, OpenTelemetry Collector 인프라(Docker Collector의 호스트 지표는 빼고).
 * 서버 목록의 `직접 연결` 필터와 이름 아래 연결 줄이 같은 집합을 가리킨다.
 */
export const hasDirectTargets = ({ targets }: ServerRow) =>
  targets.monitors.length > 0 || targets.apps.length > 0 || Boolean(targets.infrastructure && targets.infrastructure.adapter !== 'everyup-agent');

/**
 * 서버 상세 머리말의 연결 줄: 연결 방식과 대상 수(G안 `Docker Collector · 컨테이너 6개`, `직접 연결 · 업타임 모니터 2개`).
 * 두 출처가 섞인 서버는 빠짐없이 쓴다(`직접 연결 · Docker Collector · 컨테이너 2개`): Docker만 쓰면 목록의 `직접 연결` 필터가
 * 고른 행에 직접 연결이 보이지 않았다. 순서는 직접 연결 → Docker Collector → 업타임 모니터 수다.
 */
export function connectionText(row: ServerRow): string {
  const { docker, containers, monitors } = row.targets;
  // 컨테이너 목록을 불러오지 못했으면 개수를 적지 않는다(0개로 읽히지 않게).
  const dockerText = docker && (environmentState(docker) === 'install' ? 'Docker Collector 설치 대기'
    : `Docker Collector${containers.length && !row.containersUnknown ? ` · 컨테이너 ${containers.length}개` : ''}`);
  const parts = [hasDirectTargets(row) ? '직접 연결' : null, dockerText, monitors.length ? `업타임 모니터 ${monitors.length}개` : null].filter(Boolean);
  return parts.join(' · ') || '연결한 대상 없음';
}

/**
 * 서버 목록의 이름 아래 한 줄: 연결 방식 → 미연결 기능(`컨테이너 3개 · 업타임 미연결`, `직접 연결 · 인프라·로그 미연결`).
 * 1440px 이름 칸(약 220px)에서 잘리지 않게 겹치는 말을 뺀다: 컨테이너는 Docker Collector만 모으므로 개수가 연결 방식을 말하고,
 * 업타임 모니터 수는 서버 상세 머리말(`connectionText`)이 말한다. 개수를 모르거나 0이면 `Docker Collector`라고 쓴다.
 */
export function connectionLine(row: ServerRow): string {
  const { docker, containers } = row.targets;
  const dockerText = docker && (environmentState(docker) === 'install' ? 'Docker Collector 설치 대기'
    : containers.length && !row.containersUnknown ? `컨테이너 ${containers.length}개` : 'Docker Collector');
  return [hasDirectTargets(row) ? '직접 연결' : null, dockerText, missingText(row)].filter(Boolean).join(' · ') || '연결한 대상 없음';
}

/** 수집 중인 기능(G안 마지막 열). 컨테이너가 먼저, 나머지는 기능 탭 순서다. Docker Collector를 설치하기 전에는 아직 아무것도 수집하지 않는다. */
export function collectedText(row: ServerRow): string {
  if (row.targets.docker && environmentState(row.targets.docker) === 'install' && !row.targets.monitors.length && !row.targets.apps.length) return '';
  const labels = [
    ...(row.containers !== null ? ['컨테이너'] : []),
    ...SERVER_CAPABILITIES.filter(({ key }) => row.capabilities[key] !== null).map(({ label }) => label),
  ];
  return labels.join(', ');
}

/** 표의 수치 열을 내는 기능. */
const COLUMN_SOURCES = new Set<ServerCapability>(['uptime', 'infrastructure', 'logs']);

/**
 * 이름 아래의 `인프라·로그 미연결`. 연결하지 않은 기능의 칸은 비워 두고 여기서 한 번만 말한다(칸마다 `연결 전` 상자를 두면 표가 상자로 덮였다).
 * 아무것도 수집하지 않는 서버와 Docker Collector 설치를 기다리는 서버는 연결 줄(`연결한 대상 없음`, `Docker Collector 설치 대기`)이 이미 말하므로 적지 않는다.
 * 목록을 불러오지 못해 연결 여부를 모르는 기능은 미연결이라고 하지 않는다.
 */
export function missingText(row: ServerRow): string {
  if (row.targets.docker && environmentState(row.targets.docker) === 'install') return '';
  // 탭 순서대로 이름을 쓴다.
  const missing = SERVER_CAPABILITIES.filter(({ key }) => COLUMN_SOURCES.has(key) && row.capabilities[key] === null && !row.unknownCapabilities.includes(key));
  if (missing.length === 0 || missing.length === COLUMN_SOURCES.size) return '';
  return `${missing.map(({ label }) => label).join('·')} 미연결`;
}

/**
 * 오류 로그 열이 세지 않는 로그만 있다: 로그는 Docker Collector가 모으고, 열은 직접 연결한 앱의 로그만 센다.
 * 값을 모르는 것(`-`)도 연결하지 않은 것(빈칸)도 아니라서 칸은 `집계 제외`다(DESIGN.md §2.8, §4.5 서버 목록).
 */
export function dockerLogsOnly(row: ServerRow): boolean {
  return row.errorLogs === undefined && !row.unavailable.includes('errorLogs') && row.capabilities.logs !== null
    && !(row.targets.docker && environmentState(row.targets.docker) === 'install')
    && capabilityTargets(row.targets, 'logs').length === 0;
}

/** `-`의 뜻(툴팁): 연결은 했지만 이 열에 셀 값이 아직 없다. */
export function emptyReason(row: ServerRow, metric: ServerMetric): string {
  if (metric === 'uptime') return '아직 체크 기록이 없습니다';
  if (row.targets.docker && environmentState(row.targets.docker) === 'install') return 'Docker Collector 설치 대기';
  if (metric === 'errorLogs') return '아직 받은 로그가 없습니다';
  return '아직 수집한 값이 없습니다';
}
