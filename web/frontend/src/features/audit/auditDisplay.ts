import type { AlertRule, AuditActorOption, AuditChange, AuditEvent, AuditKind, AuditQuery, AuditTerm } from '../../services/api';
import { metricDisplayUnit } from '../../components/charts/chartTheme';
import { isOutageMetric, METRIC_LABELS, thresholdUnit, type RuleMetric } from '../alerts/alertRuleModel';
import { categoryLabel, LOG_LEVEL_NAMES, OPERATOR_WORDS, ruleCategory } from '../alerts/ruleDisplay';
import { CHANNEL_TYPES } from '../alerts/channelSchema';
import { getChannelName } from '../alerts/utils/channelMeta';
import { SEVERITY_LABELS } from '../alerts/utils/severityLabel';
import { MONITOR_TYPE_LABEL } from '../uptime/monitorKind';
import { formatDuration, formatFullDateTime, withUnit } from '../../utils/incidentFormat';
import { retentionDays, retentionLabel } from '../settings/retentionLabel';
import { signalLabel, signalList } from '../telemetry/signals';

export const AUDIT_PATH = '/settings/audit';

/** `종류` 거르기와 CSV의 kind. 순서가 거르기 목록의 순서다. */
export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  auth: '로그인·계정',
  user: '사용자',
  token: 'API 토큰',
  alert: '알림 규칙·채널',
  monitor: '모니터·서버',
  settings: '환경 설정',
  body: '바디 열람',
  incident: '확인 처리',
};

export const AUDIT_PERIODS = [
  { value: '24h', label: '24시간' },
  { value: '7d', label: '7일' },
  { value: '30d', label: '30일' },
  { value: '90d', label: '90일' },
  { value: '180d', label: '180일' },
  { value: '365d', label: '1년' },
] as const satisfies { value: AuditQuery['period']; label: string }[];

export const AUDIT_RETENTION_DAYS = [30, 90, 180, 365] as const;

/** 기간 선택지: 보관하는 날까지만. 보존 기간을 모르면(조회 전·실패) 모두 보인다. 주소로 연 지금 기간은 보존 기간보다 길어도 남긴다. */
export function auditPeriods(retained: number | null, current: AuditQuery['period']) {
  return AUDIT_PERIODS.filter((p) => p.value === '24h' || p.value === current || retained === null || retentionDays(p.value) <= retained);
}

/** 행의 `사용자`. 로그인 실패의 주체는 입력한 아이디일 뿐이라 흐리게 보인다(faint). */
export function auditActor(e: AuditEvent): { name: string; faint: boolean; sub?: string } {
  switch (e.actorKind) {
    case 'token': return { name: `토큰 ${e.username}`, faint: false, sub: e.ownerName ? `만든 사람 ${e.ownerName}` : undefined };
    case 'system': return { name: '시스템', faint: true };
    case 'anonymous': return { name: e.username || '-', faint: true };
    default: return { name: e.username || '-', faint: false };
  }
}

/** 행의 `동작`: `{대상 종류} <b>{대상}</b> {동사}` + 괄호 안 보충. tone `crit`은 실패·잠금처럼 눈에 띄어야 하는 줄. */
export interface AuditSentence {
  subject?: string;
  target?: string;
  /** 대상이 trace ID처럼 고정폭이어야 할 때 */
  mono?: boolean;
  verb: string;
  note?: string;
  tone?: 'crit';
}

const VERBS: Record<string, [subject: string, verb: string]> = {
  'auth.login': ['', '로그인'],
  'auth.login.failed': ['', '로그인 실패'],
  'auth.login.locked': ['계정', '잠금'],
  'auth.password.change': ['', '비밀번호 변경'],
  'auth.invite.accept': ['', '초대 수락'],
  'auth.reset.accept': ['', '재설정 링크로 비밀번호 설정'],
  'auth.setup': ['', '초기 설정'],
  'auth.reset': ['', '모든 계정 삭제'],
  'user.invite': ['사용자', '초대'],
  'user.invite.cancel': ['사용자', '초대 취소'],
  'user.role': ['사용자', '역할 변경'],
  'user.disable': ['사용자', '비활성화'],
  'user.enable': ['사용자', '다시 활성화'],
  'user.delete': ['사용자', '삭제'],
  'user.link.invite': ['사용자', '초대 링크 재발급'],
  'user.link.reset': ['사용자', '비밀번호 재설정 링크 발급'],
  'token.create': ['API 토큰', '추가'],
  'token.rename': ['API 토큰', '이름 변경'],
  'token.revoke': ['API 토큰', '폐기'],
  'token.expire': ['API 토큰', '만료'],
  'token.rejected': ['API 토큰', '요청 거부'],
  'alert_rule.create': ['알림 규칙', '추가'],
  'alert_rule.update': ['알림 규칙', '수정'],
  'alert_rule.delete': ['알림 규칙', '삭제'],
  'alert_rule.enable': ['알림 규칙', '켜짐'],
  'alert_rule.disable': ['알림 규칙', '꺼짐'],
  'channel.create': ['알림 채널', '추가'],
  'channel.update': ['알림 채널', '수정'],
  'channel.delete': ['알림 채널', '삭제'],
  'channel.enable': ['알림 채널', '켜짐'],
  'channel.disable': ['알림 채널', '꺼짐'],
  'channel.test': ['알림 채널', '테스트 발송'],
  'monitor.create': ['업타임 모니터', '추가'],
  'monitor.update': ['업타임 모니터', '수정'],
  'monitor.delete': ['업타임 모니터', '삭제'],
  'monitor.pause': ['업타임 모니터', '일시정지'],
  'monitor.resume': ['업타임 모니터', '재개'],
  'monitor.move': ['업타임 모니터', '다른 서버로 이동'],
  'server.create': ['서버', '추가'],
  'server.update': ['서버', '수정'],
  'server.delete': ['서버', '삭제'],
  'server.merge': ['서버', '다른 서버에 병합'],
  'collector.create': ['Docker Collector', '추가'],
  'collector.join': ['Docker Collector', '연결됨'],
  'collector.disconnect': ['Docker Collector', '연결 해제'],
  'app.create': ['앱', '연결'],
  'app.update': ['앱', '수정'],
  // 앱 삭제 기록이다. 신호 하나만 끊는 `연결 해제`는 app.update(신호가 줄어듦)로 남는다(describeAudit).
  'app.delete': ['앱', '삭제'],
  'otel.create': ['인프라', '연결'],
  'otel.update': ['인프라', '수정'],
  'otel.delete': ['인프라', '삭제'],
  'settings.update': ['환경 설정', '변경'],
  'version.create': ['버전', '직접 입력'],
  'version.update': ['버전', '수정'],
  'version.delete': ['버전', '삭제'],
  'db.create': ['DB', '추가'],
  'db.update': ['DB', '수정'],
  'db.delete': ['DB', '삭제'],
  'maintenance.create': ['점검 시간', '추가'],
  'maintenance.update': ['점검 시간', '수정'],
  'maintenance.end': ['점검 시간', '즉시 종료'],
  'maintenance.delete': ['점검 시간', '삭제'],
  // 공개 상태 페이지(v1.5.0)는 삭제했다(migrateV76). 그때 남은 감사 기록을 읽을 수 있게 이름만 둔다.
  'status_page.create': ['상태 페이지', '추가'],
  'status_page.update': ['상태 페이지', '수정'],
  'status_page.delete': ['상태 페이지', '삭제'],
  'status_page.publish': ['상태 페이지', '공개'],
  'status_page.unpublish': ['상태 페이지', '비공개 전환'],
  'audit.export': ['감사 로그', 'CSV 내보내기'],
  'incident.ack': ['장애', '확인 처리'],
  'incident.unack': ['장애', '확인 처리 취소'],
  'trace.body.view': ['트레이스', '요청·응답 바디 열람'],
};

const FAIL_REASON: Record<string, string> = {
  unknown_account: '없는 계정',
  locked: '잠긴 계정',
  disabled: '비활성 계정',
  password: '비밀번호 불일치',
};

function meta(e: AuditEvent): Record<string, unknown> {
  if (!e.metadata) return {};
  try { return JSON.parse(e.metadata) as Record<string, unknown>; } catch { return {}; }
}

const changed = (e: AuditEvent, field: string) => e.changes?.find((c) => c.field === field);

export function describeAudit(e: AuditEvent): AuditSentence {
  const m = meta(e);
  const [subject, verb] = VERBS[e.action] ?? ['', e.action];
  if (e.action === 'trace.body.view') {
    const n = m.capturedBodyEvents;
    return { subject, target: (e.traceId ?? '').slice(0, 12), mono: true, verb, note: typeof n === 'number' ? `${n}건` : undefined };
  }
  if (e.action === 'auth.login.failed') {
    const attempt = m.reason === 'password' && typeof m.attempt === 'number' ? `, ${m.attempt}회째` : '';
    const reason = FAIL_REASON[String(m.reason)];
    return { verb, note: reason && `${reason}${attempt}`, tone: 'crit' };
  }
  if (e.action.startsWith('api.')) {
    // 핸들러가 직접 남기지 않은 쓰기(누락 방지 기록): 요청 그대로 보인다. `상세 기록 없음`은 기록을 빠뜨린
    // 핸들러를 찾는 표시다(DESIGN.md §4.12).
    return { subject: e.action.slice(4).toUpperCase(), target: e.target, mono: true, verb: '', note: '상세 기록 없음' };
  }
  const s: AuditSentence = { subject: subject || undefined, target: e.target || undefined, verb };
  if (e.action === 'auth.login.locked') {
    s.tone = 'crit';
    // 잠금 시간은 서버가 metadata.minutes로 남긴다(handlers/auth.go). 값이 바뀌어도 옛 기록이 옛 시간을 말한다.
    if (typeof m.minutes === 'number') s.note = `${m.minutes}분`;
  }
  if (ACTION_NOTE[e.action]) s.note = ACTION_NOTE[e.action];
  if (e.action === 'auth.password.change' && m.logoutOthers) s.note = '다른 모든 기기에서 로그아웃';
  // 앱의 신호 하나를 끊으면 앱은 남고 신호 목록만 줄어든다. 화면에서 고른 말(`연결 해제`)과 끊은 신호로 읽는다.
  if (e.action === 'app.update') {
    const signals = changed(e, 'signals');
    const before = new Set(Array.isArray(signals?.before) ? signals.before.map(String) : []);
    const after = new Set(Array.isArray(signals?.after) ? signals.after.map(String) : []);
    const removed = [...before].filter((x) => !after.has(x));
    if (removed.length > 0 && [...after].every((x) => before.has(x))) { s.verb = '연결 해제'; s.note = removed.map(signalLabel).join(', '); }
  }
  if (e.action === 'audit.export') { s.note = e.target; s.target = undefined; }
  if (e.action === 'token.create') {
    const scope = changed(e, 'scope')?.after;
    s.note = [scope && formatAuditValue('scope', scope), formatAuditValue('expiresAt', changed(e, 'expiresAt')?.after)].filter(Boolean).join(', ');
  }
  if (e.action === 'token.revoke' && changed(e, 'reason')?.after === 'owner_disabled') s.note = '만든 계정이 비활성화·삭제됨';
  if (e.action === 'token.rejected') {
    s.note = [m.reason === 'expired' ? '만료된 토큰' : '폐기된 토큰', typeof m.count === 'number' && m.count > 1 && `1시간 안에 ${m.count}회`].filter(Boolean).join(', ');
    s.tone = 'crit';
  }
  if (e.action === 'user.invite') {
    const role = changed(e, 'role')?.after;
    const how = changed(e, 'inviteMethod')?.after;
    s.note = [role && formatAuditValue('role', role), how && formatAuditValue('inviteMethod', how)].filter(Boolean).join(', ') || undefined;
  }
  // 환경 설정은 바뀐 칸 하나면 그 칸 이름이 대상이다(`환경 설정 로그 보존 기간 변경`). 함께 바뀐 규칙 수는 칸으로 세지 않는다.
  if (e.action === 'settings.update') {
    const fields = e.changes?.filter((c) => c.field !== 'alerts.changedRules') ?? [];
    s.target = fields.length === 1 ? auditFieldLabel(fields[0].field) : undefined;
  }
  return s;
}

const FIELD_LABEL: Record<string, string> = {
  name: '이름', description: '설명', threshold: '임계값', duration: '지속 시간', operator: '연산자', severity: '심각도',
  cooldown: '쿨다운', repeatInterval: '반복 알림 주기', repeatMax: '반복 알림 최대 횟수', message: '알림 메시지', isEnabled: '상태', isSystem: '시스템 규칙',
  channelIds: '알림 채널', metric: '지표', metricName: '메트릭 이름', metricUnit: '메트릭 단위',
  agentId: '대상 서버', serviceKey: '대상 컨테이너', serviceId: '대상 앱·모니터',
  type: '종류', url: 'URL', port: '포트', method: 'HTTP 메서드', headers: '헤더', body: '요청 바디', interval: '체크 주기', timeout: '타임아웃',
  expectedStatus: '성공 상태 코드', keyword: '키워드', keywordMode: '키워드 조건', keywordCaseSensitive: '대소문자 구분', isActive: '모니터링', serverId: '서버',
  version: '버전', place: '쓰는 곳', address: '주소', container: '컨테이너', tags: '태그', gracePeriod: '유예 시간', scheduleType: '일정 방식', cronExpression: 'Cron 식', config: '채널 설정',
  apiKey: 'API Key', pushToken: '하트비트 URL', logLevelFilter: '로그 수집 레벨', apiExcludePaths: 'API 요청 제외 경로', adapter: '연결 방식', setup: '연결 방법',
  cpuUsage: 'CPU 사용률', memoryUsage: '메모리 사용률', diskUsage: '디스크 사용률',
  username: '로그인 ID', role: '역할', inviteMethod: '초대 방식', inviteExpiresAt: '초대 만료', mergedInto: '합친 서버',
  timezone: '시간대', repeat: '반복', startsAt: '시작', endsAt: '종료', weekdays: '요일', startTime: '시작 시각', endTime: '종료 시각',
  suppressAlerts: '점검 중 알림 끄기', serverIds: '서버', monitorIds: '업타임 모니터', signals: '수집 데이터',
  // v1.5.0의 상태 페이지 감사 기록(위 status_page.*)과 점검 시간의 옛 `showOnStatusPage` 변경을 읽기 위한 이름이다.
  published: '공개', slug: '주소', theme: '테마', entries: '모니터', hasLogo: '로고',
  showUptime: '업타임 표시', showIncidents: '장애 표시', showMaintenance: '점검 시간 표시', showResponseTime: '응답 시간 표시',
  showOnStatusPage: '상태 페이지에 표시',
  'retention.metrics': '업타임 체크 기록 보존 기간', 'retention.logs': '로그 보존 기간', 'retention.apiRequestsDays': 'API 요청 보존 기간',
  'retention.spansDays': '트레이스 보존 기간', 'retention.otelMetricsDays': '메트릭 보존 기간', 'retention.systemMetrics': '인프라 기록 보존 기간', 'retention.auditDays': '감사 로그 보존 기간',
  'system.collectInterval': 'EveryUp이 설치된 서버의 CPU·메모리 수집 주기', 'alerts.consecutiveFailures': '업타임 장애로 기록할 연속 실패',
  'alerts.changedRules': '함께 바뀐 알림 규칙', 'alerts.ackNotify': '확인 처리한 사람을 채널에 알리기',
  period: '기간', kind: '종류', actor: '사용자', q: '검색', scope: '권한', expiresAt: '만료', reason: '사유',
};

export function auditFieldLabel(field: string): string {
  return FIELD_LABEL[field] ?? field;
}

/**
 * 정해진 값의 화면 이름. 서버는 코드로 저장하고(옛 기록도 같다) 여기서 읽는다. 여기 없는 값은 저장된 그대로 보인다.
 * 서버가 남길 수 있는 항목과 값의 목록은 `auditCodes.json`이고, 서버 코드와 어긋나거나 번역이 빠지면 테스트가 실패한다.
 */
const VALUE_LABEL: Record<string, Record<string, string>> = {
  role: { admin: '관리자', viewer: '읽기 전용' },
  inviteMethod: { link: '초대 링크', password: '임시 비밀번호' },
  scope: { read: '읽기', write: '읽기·쓰기' },
  reason: { owner_disabled: '만든 계정이 비활성화·삭제됨' },
  repeat: { once: '한 번', weekly: '매주' },
  severity: SEVERITY_LABELS,
  operator: OPERATOR_WORDS,
  metric: { ...METRIC_LABELS, status_change: '상태 변경' },
  type: {
    ...MONITOR_TYPE_LABEL, ...Object.fromEntries(CHANNEL_TYPES.map((type) => [type, getChannelName(type)])),
    log: categoryLabel('log'), service: categoryLabel('endpoint'), request: categoryLabel('request'), resource: categoryLabel('resource'), system: categoryLabel('system'),
  },
  keywordMode: { contains: '포함', absent: '미포함' },
  scheduleType: { interval: '일정 간격', cron: 'Cron 식' },
  adapter: { 'everyup-agent': 'Docker Collector', 'otel-collector': 'OpenTelemetry Collector' },
  setup: { 'server-logs': '로그 파일 · 시스템 로그', auto: '자동 수집', node: 'Node.js', python: 'Python', java: 'Java', dotnet: '.NET', go: 'Go' },
  // 상태 페이지(v1.5.0)의 옛 기록
  theme: { visitor: '방문자 설정', light: '라이트', 'dark': '다크' },
};

// 문장의 보충과 바뀐 값처럼 동작 코드만으로는 알 수 없는 화면 문구. 서버 기록의 JSON 조각으로 찾는다.
const PART_TEXT: [text: string, part: string][] = [
  ...Object.entries(FAIL_REASON).map(([reason, text]): [string, string] => [text, `"reason":"${reason}"`]),
  ['만료된 토큰', '"reason":"expired"'],
  ['폐기된 토큰', '"reason":"revoked"'],
  ['다른 모든 기기에서 로그아웃', '"logoutOthers":true'],
  ['만료 없음', '"field":"expiresAt","before":null,"after":null'],
  ...['logs', 'traces', 'metrics'].map((signal): [string, string] => [signalLabel(signal), `"${signal}"`]),
  ...Object.values(VALUE_LABEL).flatMap((labels) => Object.entries(labels).flatMap(([code, text]): [string, string][] => [[text, `"before":"${code}"`], [text, `"after":"${code}"`]])),
];
const ACTION_NOTE: Record<string, string> = { 'auth.setup': '관리자 계정 추가', 'collector.create': '연결 코드 발급' };
const ACTION_TEXT: [text: string, action: string][] = [
  ...Object.entries(VERBS).map(([action, words]): [string, string] => [[...words, ACTION_NOTE[action]].join(' '), action]),
  ...['post', 'put', 'patch', 'delete'].map((method): [string, string] => [`${method} 상세 기록 없음`, `api.${method}`]),
];
// `신호`만 줄어든 앱 수정은 화면에서 `연결 해제`로 읽힌다(describeAudit).
const FIELD_TEXT = Object.entries(FIELD_LABEL).map(([field, label]): [string, string] => [field === 'signals' ? `${label} 연결 해제` : label, field]);
const ACTOR_TEXT: [text: string, actor: string][] = [['시스템', 'system'], ['토큰 만든 사람', 'token']];

/** 낱말이 이보다 많으면 나머지는 한 덩어리로 찾는다(주소 길이). */
const MAX_TERMS = 5;
/** 한 낱말이 가리키는 대상 이름의 상한. 그보다 흔한 낱말은 이름으로 좁힐 수 없다(주소 길이). */
const MAX_NAMED = 20;

/** 바뀐 값에 든 내부 ID → 화면의 이름(서버, 모니터, 앱, 채널). */
export type AuditNames = ReadonlyMap<string, string>;

/**
 * 검색어 → 서버 검색 조건. 화면은 `로그인 실패`라고 쓰지만 기록에는 `auth.login.failed`만 있어, 낱말마다 그 말이 가리키는
 * 코드를 함께 보낸다. 바뀐 값이 내부 ID인 대상은 `names`에서 이름으로 찾는다. 서버는 낱말이 원문(사용자, 대상, 바뀐 값, IP, trace ID)에 있거나 코드가 맞는 기록을 찾고, 낱말은 모두 맞아야 한다.
 */
export function auditTerms(query: string, names?: AuditNames): AuditTerm[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const terms = words.length > MAX_TERMS ? [...words.slice(0, MAX_TERMS - 1), words.slice(MAX_TERMS - 1).join(' ')] : words;
  return terms.map((q) => {
    const word = q.toLowerCase();
    const codes = (table: [string, string][]) => {
      const found = table.filter(([text]) => text.toLowerCase().includes(word)).map(([, code]) => code);
      return found.length > 0 ? found : undefined;
    };
    const named = [...names ?? []].filter(([, name]) => name.toLowerCase().includes(word)).slice(0, MAX_NAMED).map(([id]) => JSON.stringify(id));
    const parts = [...codes(PART_TEXT) ?? [], ...named];
    return { q, actions: codes(ACTION_TEXT), actors: codes(ACTOR_TEXT), fields: codes(FIELD_TEXT), parts: parts.length > 0 ? parts : undefined };
  });
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

const seconds = (v: number) => formatDuration(v, { exact: true });
/** 숫자 값의 단위. 모니터와 규칙 화면이 쓰는 단위다. 임계값·지속 시간의 단위는 규칙에 달려 있다(formatRuleValue). */
const NUMBER_LABEL: Record<string, (value: number) => string> = {
  interval: seconds,
  gracePeriod: (v) => v === 0 ? '없음' : seconds(v),
  cooldown: (v) => v === 0 ? '없음' : seconds(v),
  repeatInterval: (v) => v === 0 ? '꺼짐' : seconds(v),
  repeatMax: (v) => v === 0 ? '제한 없음' : `${v}회`,
  // 밀리초로 저장하고 화면은 초로 입력받는다(monitorDraft.ts).
  timeout: (v) => v % 1000 ? `${v / 1000}초` : seconds(v / 1000),
  cpuUsage: (v) => `${Math.round(v * 10) / 10}%`,
  memoryUsage: (v) => `${Math.round(v * 10) / 10}%`,
  diskUsage: (v) => `${Math.round(v * 10) / 10}%`,
  'retention.apiRequestsDays': (v) => `${v}일`,
  'retention.spansDays': (v) => `${v}일`,
  'retention.otelMetricsDays': (v) => `${v}일`,
  'retention.auditDays': (v) => `${v}일`,
  'system.collectInterval': seconds,
  'alerts.consecutiveFailures': (v) => `${v}회`,
  'alerts.changedRules': (v) => `${v}개`,
};
const NAMED_FIELDS = new Set(['serverId', 'serverIds', 'monitorIds', 'channelIds', 'agentId', 'serviceKey', 'serviceId']);

const hasOwn = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/**
 * 이전·이후 칸의 값. 없으면 `-`(DESIGN.md §2.8), 비밀값은 서버가 이미 `(바뀜)`으로 바꿔 보낸다.
 * `actors`(목록 응답의 사용자 선택지)가 있으면 CSV 내보내기 거르기의 `user:2` 같은 내부 값을, `names`가 있으면 대상의 내부 ID를
 * 이름으로 읽는다. 찾지 못한 값(지운 대상, 모르는 코드)은 저장된 그대로다.
 */
export function formatAuditValue(field: string, value: unknown, { actors, names }: { actors?: AuditActorOption[]; names?: AuditNames } = {}): string {
  if (value === null || value === undefined) {
    if (field === 'expiresAt') return '만료 없음';
    if (field === 'channelIds') return '켜진 채널 전체';
  }
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? '켜짐' : '꺼짐';
  const labels = VALUE_LABEL[field];
  if (labels && typeof value === 'string' && hasOwn(labels, value)) return labels[value];
  if (typeof value === 'number' && hasOwn(NUMBER_LABEL, field)) return NUMBER_LABEL[field](value);
  if (names && NAMED_FIELDS.has(field)) {
    const name = (id: unknown) => names.get(String(id)) ?? String(id);
    return Array.isArray(value) ? value.map(name).join(', ') || '-' : name(value);
  }
  if ((field === 'retention.metrics' || field === 'retention.logs' || field === 'retention.systemMetrics') && typeof value === 'string') return retentionLabel(value);
  if (field === 'period') return AUDIT_PERIODS.find((p) => p.value === value)?.label ?? String(value);
  if (field === 'kind') return AUDIT_KIND_LABEL[value as AuditKind] ?? String(value);
  if (field === 'actor') {
    const a = actors?.find((option) => option.value === value);
    if (a) return a.kind === 'token' ? `토큰 ${a.name}` : a.kind === 'system' ? '시스템' : a.name;
    return String(value);
  }
  if (field === 'signals' && Array.isArray(value)) return value.length === 0 ? '-' : signalList(value.map(String));
  if (field === 'weekdays' && Array.isArray(value)) return value.map((d) => WEEKDAY[Number(d)] ?? d).join(', ') || '-';
  if (Array.isArray(value)) {
    if (value.length === 0) return '-';
    if (value.every((v) => typeof v !== 'object')) return value.join(', ');
    const names = value.map((v) => (v as { name?: unknown }).name).filter((n): n is string => typeof n === 'string');
    return names.length === value.length ? names.join(', ') : `${value.length}개`;
  }
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string' && ISO_TIME.test(value)) return formatFullDateTime(value);
  return String(value);
}

/**
 * 알림 규칙의 임계값·지속 시간. 감사 기록은 바뀐 칸만 가져 지표를 모르므로, 화면이 규칙을 찾아 넘긴다. 단위가 없으면 `5 → 3`,
 * `800 → 500`만 보여 무엇을 바꾼 것인지 읽히지 않았다(2026-12 디자인 점검). 지속 시간은 규칙 폼과 같이 업타임이면 연속 체크 횟수,
 * 그 밖에는 분이고, 로그 레벨의 임계값은 레벨 이름이다. 규칙을 모르거나 다른 칸이면 undefined.
 */
export function formatRuleValue(field: string, value: unknown, rule: AlertRule | undefined, metricChanged = false): string | undefined {
  if (!rule || typeof value !== 'number' && field !== 'operator') return undefined;
  // 견줄 값이 없는 지표(체크 실패, 컨테이너 장애, 수신 끊김)의 연산자·임계값은 저장만 하고 판정에 쓰지 않는다. 지표를 바꾼 기록에서는 그쪽 값이 없는 것이고,
  // 값만 바꾼 옛 기록(HTTP 상태 400 → 500)은 저장된 그대로 보인다.
  if (metricChanged && (field === 'threshold' || field === 'operator') && isOutageMetric(rule.metric)) return '-';
  if (typeof value !== 'number') return undefined;
  const category = ruleCategory(rule);
  if (field === 'duration') return category === 'endpoint' ? `${value}회` : seconds(value * 60);
  if (field !== 'threshold' || category === 'system') return undefined;
  if (rule.metric === 'log_level') return LOG_LEVEL_NAMES[value];
  if (category === 'metric') {
    const { unit, factor } = metricDisplayUnit(rule.metricUnit ?? '', Math.abs(value));
    return withUnit((value * factor).toLocaleString('ko-KR', { maximumSignificantDigits: 15 }), unit);
  }
  return withUnit(String(value), thresholdUnit(category, rule.metric as RuleMetric));
}

/** 그 기록의 이전·이후 시점의 규칙: 지표를 함께 바꿨으면 이전 임계값은 이전 지표의 단위다(`80%` → `3000 ms`). */
export function ruleAt(rule: AlertRule | undefined, changes: AuditChange[], side: 'before' | 'after'): AlertRule | undefined {
  const past = changes.filter((c) => c.field === 'metric' || c.field === 'metricUnit').map((c) => [c.field, c[side] ?? undefined]);
  return rule && { ...rule, ...Object.fromEntries(past) };
}

/** 펼침이 있는 행: 바뀐 칸이 있을 때만. */
export const hasAuditDetails = (e: AuditEvent): e is AuditEvent & { changes: AuditChange[] } => (e.changes?.length ?? 0) > 0;
