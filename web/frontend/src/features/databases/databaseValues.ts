import type { StatusTone } from '../../components/common/statusTone';
import type { Database, DatabaseAttention, DatabaseKind, DatabaseProblem, DatabaseStatus, FoundDatabase } from '../../services/api';
import { formatDuration } from '../../utils/incidentFormat';

export const KIND_NAME: Record<DatabaseKind, string> = {
  mysql: 'MySQL', mariadb: 'MariaDB', postgresql: 'PostgreSQL', sqlserver: 'SQL Server', redis: 'Redis', oracle: 'Oracle', mongodb: 'MongoDB', elasticsearch: 'Elasticsearch',
};
/** 연결 명령이 있는 종류. 더하면 `DB 추가`의 선택지와 찾은 DB에 나온다. */
export const CONNECTABLE: readonly DatabaseKind[] = ['postgresql', 'mysql', 'mariadb', 'sqlserver', 'oracle', 'mongodb', 'elasticsearch', 'redis'];
/** 이 서버에서 찾은 것 가운데 지금 연결할 수 있는 것. */
export const connectable = (found: FoundDatabase[]) => found.filter(({ kind }) => CONNECTABLE.includes(kind));
/** 컨테이너의 열쇠(`shop:db`)를 컨테이너 목록의 이름(`shop/db`)으로 쓴다. */
export const containerName = (key: string) => key.replace(':', '/');
/** 명령을 실행할 운영체제. 컨테이너의 DB에는 Docker Collector의 명령 하나뿐이다. 모르면 고른 것을 쓴다. */
export const osOf = (db: Pick<Database, 'container' | 'os'>, chosen: 'linux' | 'windows') => db.container ? 'linux' : db.os ?? chosen;
/** 시작 버튼과 창의 이름. */
export const ADD_DATABASE = 'DB 추가';
/** 명령과 연결 문자열에 들어가므로 서버(handlers/databases.go)와 같은 글자를 막는다. */
export const addressError = (address: string) => !address.trim() ? 'DB의 주소를 입력하세요.'
  : address.includes('://') || /[\s'"\\@?/]/.test(address.trim()) ? '호스트 이름이나 IP 주소만 입력하세요. 포트는 뒤에 붙입니다(예: 10.0.0.5:5432).' : undefined;
/** DB에 보내는 일의 이름. Redis는 명령, Elasticsearch는 작업이다. */
export const workNoun = (kind: DatabaseKind) => kind === 'redis' ? '명령' : kind === 'elasticsearch' ? '작업' : '쿼리';
/** `PostgreSQL 17.4`. 버전은 값을 받은 뒤에 안다. */
export const kindText = ({ kind, version }: Pick<DatabaseStatus, 'kind' | 'version'>) => [KIND_NAME[kind], version].filter(Boolean).join(' ');

/** 진행 중인 길이. 한 시간 안쪽은 초까지 쓴다(`3분 6초`): 방금 시작한 일의 크기를 가른다. */
export const elapsedText = (seconds: number) => formatDuration(Math.round(seconds), { exact: seconds < 3600 });

/** 컨테이너의 DB에 연결하지 못한 이유. Docker Collector가 알려 준다. */
const PROBLEM: Record<DatabaseProblem, string> = {
  password: '계정이나 비밀번호가 맞지 않음', unreachable: 'DB가 응답하지 않음', permission: '계정에 권한이 없음', stopped: '컨테이너가 중지됨',
  network: '컨테이너의 네트워크에 연결하지 못함', networkDenied: 'Docker 소켓 프록시에서 NETWORKS와 POST를 허용해야 함', other: '',
};

/** 확인 필요의 이유 한 마디. 서버 머리말, 서버 개요의 DB 목록, DB 탭이 같은 문장을 쓴다. */
export function attentionText({ reason, value = 0, limit = 0, count = 0, problem }: DatabaseAttention): string {
  switch (reason) {
    case 'connections': return `접속 수 ${value.toLocaleString()}개(한도 ${limit.toLocaleString()}개)`;
    case 'blocked': return `막힌 쿼리 ${count}개, ${formatDuration(Math.round(value))}째`;
    case 'replicationLag': return `복제 지연 ${elapsedText(value)}`;
    case 'replicationStopped': return '복제가 중단됨';
    case 'unreachable': return ['DB에 연결할 수 없음', problem && PROBLEM[problem]].filter(Boolean).join(': ');
    case 'collectorSilent': return '수집기가 응답하지 않음';
  }
}

export function databaseState(db: DatabaseStatus): { state: StatusTone; detail: string } {
  if (db.attention.length > 0) return { state: 'warn', detail: attentionText(db.attention[0]) };
  if (db.status === 'waiting') return { state: 'idle', detail: '수신 대기' };
  return db.status === 'stopped' ? { state: 'warn', detail: '수신 끊김' } : { state: 'healthy', detail: '정상' };
}

/** 처음에 열 DB의 순서: 확인이 필요한 것, 수집 중, 대기. 같으면 이름순이다. */
const ORDER: Record<StatusTone, number> = { error: 0, warn: 1, healthy: 2, idle: 3 };
export const byDatabaseState = (a: DatabaseStatus, b: DatabaseStatus) => ORDER[databaseState(a).state] - ORDER[databaseState(b).state] || a.name.localeCompare(b.name);

const fixed = (value: number, digits: number) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 밀리초 값(단위 없이). Redis의 명령은 0.008 ms라 작은 값은 유효 숫자 두 자리까지 쓴다. */
export const formatResponse = (ms: number) => ms >= 99.95 ? fixed(ms, 0) : ms >= 0.095 || ms === 0 ? fixed(ms, ms === 0 ? 0 : 1) : ms < 0.001 ? '<0.001' : String(Number(Math.max(ms, 0.001).toPrecision(ms < 0.01 ? 1 : 2)));
/** 초당 횟수. 1시간에 한 번 실행되는 쿼리도 0으로 보이지 않는다. */
export const formatRate = (rate: number) => rate >= 99.95 ? fixed(rate, 0) : rate >= 0.095 ? fixed(rate, 1) : rate === 0 ? '0' : rate < 0.01 ? '<0.01' : fixed(rate, 2);
export const formatCount = (count: number) => Math.round(count).toLocaleString('en-US');

const BYTES = ['B', 'KB', 'MB', 'GB', 'TB'];
/** 크기의 값과 단위(1024로 나눈다, 서버의 디스크·메모리와 같다). 999.95에서 다음 단위로 넘어간다. */
export function byteParts(bytes: number): { value: string; unit: string; factor: number } {
  let step = 0;
  while (step < BYTES.length - 1 && Math.abs(bytes) / 1024 ** step >= 999.95) step++;
  return { value: fixed(bytes / 1024 ** step, step === 0 ? 0 : 1), unit: BYTES[step], factor: 1 / 1024 ** step };
}
export const bytesText = (bytes: number) => { const { value, unit } = byteParts(bytes); return `${value}\u00a0${unit}`; };

/** 평소의 두 배 이상이면 높다. API 요청의 p95(judgeRecent)와 같은 기준이다. */
export const isHigh = (recent: number | undefined, baseline: number | undefined) => recent !== undefined && baseline !== undefined && baseline > 0 && recent >= 2 * baseline;
