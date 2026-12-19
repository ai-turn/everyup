import type { AlertRule, AuditActorOption, AuditChange, AuditEvent, AuditKind } from '../../services/api';
import { thresholdUnit, type RuleMetric } from '../alerts/alertRuleModel';
import { ruleCategory } from '../alerts/ruleDisplay';
import { formatFullDateTime } from '../../utils/incidentFormat';
import { intervalLabel, retentionLabel } from '../settings/retentionLabel';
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
  incident: '장애 확인',
};

export const AUDIT_PERIODS = [
  { value: '24h', label: '24시간' },
  { value: '7d', label: '7일' },
  { value: '30d', label: '30일' },
  { value: '90d', label: '90일' },
] as const;

export const AUDIT_RETENTION_DAYS = [30, 90, 180, 365] as const;

/** 행의 `누가`. 로그인 실패의 주체는 입력한 아이디일 뿐이라 흐리게 보인다(faint). */
export function auditActor(e: AuditEvent): { name: string; faint: boolean; sub?: string } {
  switch (e.actorKind) {
    case 'token': return { name: `토큰 ${e.username}`, faint: false, sub: e.ownerName ? `만든 사람 ${e.ownerName}` : undefined };
    case 'system': return { name: '시스템', faint: true };
    case 'anonymous': return { name: e.username || '-', faint: true };
    default: return { name: e.username || '-', faint: false };
  }
}

/** 행의 `무엇을`: `{대상 종류} <b>{대상}</b> {동사}` + 괄호 안 보충. tone `crit`은 실패·잠금처럼 눈에 띄어야 하는 줄. */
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
  'auth.login.locked': ['계정', '잠금'],
  'auth.password.change': ['', '비밀번호 변경'],
  'auth.invite.accept': ['', '초대 수락'],
  'auth.reset.accept': ['', '재설정 링크로 비밀번호 설정'],
  'auth.setup': ['', '초기 설정'],
  'auth.reset': ['', '계정 초기화'],
  'user.invite': ['사용자', '초대'],
  'user.invite.cancel': ['사용자', '초대 취소'],
  'user.role': ['사용자', '역할 변경'],
  'user.disable': ['사용자', '비활성화'],
  'user.enable': ['사용자', '다시 활성화'],
  'user.delete': ['사용자', '삭제'],
  'user.link.invite': ['사용자', '초대 링크 다시 만듦'],
  'user.link.reset': ['사용자', '비밀번호 재설정 링크 만듦'],
  'token.create': ['API 토큰', '만듦'],
  'token.rename': ['API 토큰', '이름 변경'],
  'token.revoke': ['API 토큰', '폐기'],
  'token.expire': ['API 토큰', '만료'],
  'token.rejected': ['API 토큰', '요청 거부'],
  'alert_rule.create': ['알림 규칙', '추가'],
  'alert_rule.update': ['알림 규칙', '수정'],
  'alert_rule.delete': ['알림 규칙', '삭제'],
  'alert_rule.enable': ['알림 규칙', '켬'],
  'alert_rule.disable': ['알림 규칙', '끔'],
  'channel.create': ['알림 채널', '추가'],
  'channel.update': ['알림 채널', '수정'],
  'channel.delete': ['알림 채널', '삭제'],
  'channel.enable': ['알림 채널', '켬'],
  'channel.disable': ['알림 채널', '끔'],
  'channel.test': ['알림 채널', '테스트 발송'],
  'monitor.create': ['업타임 모니터', '추가'],
  'monitor.update': ['업타임 모니터', '수정'],
  'monitor.delete': ['업타임 모니터', '삭제'],
  'monitor.pause': ['업타임 모니터', '일시정지'],
  'monitor.resume': ['업타임 모니터', '재개'],
  'monitor.move': ['업타임 모니터', '다른 서버로 옮김'],
  'server.create': ['서버', '추가'],
  'server.update': ['서버', '수정'],
  'server.delete': ['서버', '삭제'],
  'server.merge': ['서버', '다른 서버에 합침'],
  'collector.create': ['Docker Collector', '추가'],
  'collector.join': ['Docker Collector', '연결됨'],
  'collector.disconnect': ['Docker Collector', '해제'],
  'app.create': ['앱', '연결'],
  'app.update': ['앱', '수정'],
  // 앱 삭제 기록이다. 신호 하나만 끊는 `연결 해제`는 app.update(신호가 줄어듦)로 남는다(describeAudit).
  'app.delete': ['앱', '삭제'],
  'otel.create': ['인프라 리소스', '연결'],
  'otel.update': ['인프라 리소스', '수정'],
  'otel.delete': ['인프라 리소스', '삭제'],
  'settings.update': ['환경 설정', '변경'],
  'maintenance.create': ['점검 시간', '추가'],
  'maintenance.update': ['점검 시간', '수정'],
  'maintenance.delete': ['점검 시간', '삭제'],
  // 공개 상태 페이지(v1.5.0)는 삭제했다(migrateV76). 그때 남은 감사 기록을 읽을 수 있게 이름만 둔다.
  'status_page.create': ['상태 페이지', '만듦'],
  'status_page.update': ['상태 페이지', '수정'],
  'status_page.delete': ['상태 페이지', '삭제'],
  'status_page.publish': ['상태 페이지', '공개'],
  'status_page.unpublish': ['상태 페이지', '비공개로 바꿈'],
  'audit.export': ['감사 로그', 'CSV 내보내기'],
  'incident.ack': ['장애', '확인'],
  'incident.unack': ['장애', '확인 해제'],
};

const FAIL_REASON: Record<string, string> = {
  unknown_account: '없는 계정',
  locked: '잠긴 계정',
  disabled: '비활성 계정',
};

function meta(e: AuditEvent): Record<string, unknown> {
  if (!e.metadata) return {};
  try { return JSON.parse(e.metadata) as Record<string, unknown>; } catch { return {}; }
}

const changed = (e: AuditEvent, field: string) => e.changes?.find((c) => c.field === field);

export function describeAudit(e: AuditEvent): AuditSentence {
  const m = meta(e);
  if (e.action === 'trace.body.view') {
    const n = m.capturedBodyEvents;
    return { subject: '트레이스', target: (e.traceId ?? '').slice(0, 12), mono: true, verb: '캡처된 바디 열람', note: typeof n === 'number' ? `${n}건` : undefined };
  }
  if (e.action === 'auth.login.failed') {
    const note = m.reason === 'password'
      ? `비밀번호 불일치${typeof m.attempt === 'number' ? `, ${m.attempt}회째` : ''}`
      : FAIL_REASON[String(m.reason)];
    return { verb: '로그인 실패', note, tone: 'crit' };
  }
  if (e.action.startsWith('api.')) {
    // 핸들러가 직접 남기지 않은 쓰기(누락 방지 기록): 요청 그대로 보인다. `변경 상세 없음`은 기록을 빠뜨린
    // 핸들러를 찾는 표시다(DESIGN.md §4.12).
    return { subject: e.action.slice(4).toUpperCase(), target: e.target, mono: true, verb: '', note: '변경 상세 없음' };
  }
  const [subject, verb] = VERBS[e.action] ?? ['', e.action];
  const s: AuditSentence = { subject: subject || undefined, target: e.target || undefined, verb };
  if (e.action === 'auth.login.locked') {
    s.tone = 'crit';
    // 잠금 시간은 서버가 metadata.minutes로 남긴다(handlers/auth.go). 값이 바뀌어도 옛 기록이 옛 시간을 말한다.
    if (typeof m.minutes === 'number') s.note = `${m.minutes}분`;
  }
  if (e.action === 'auth.setup') s.note = '관리자 계정 만듦';
  if (e.action === 'collector.create') s.note = '연결 코드 발급';
  if (e.action === 'auth.password.change' && m.logoutOthers) s.note = '다른 곳에서 모두 로그아웃';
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
  if (e.action === 'token.revoke' && changed(e, 'reason')?.after === 'owner_disabled') s.note = '만든 사람이 비활성화·삭제됨';
  if (e.action === 'token.rejected') {
    s.note = [m.reason === 'expired' ? '만료된 토큰' : '폐기된 토큰', typeof m.count === 'number' && m.count > 1 && `1시간 안에 ${m.count}회`].filter(Boolean).join(', ');
    s.tone = 'crit';
  }
  if (e.action === 'user.invite') {
    const role = changed(e, 'role')?.after;
    const how = changed(e, 'inviteMethod')?.after;
    s.note = [role && formatAuditValue('role', role), how && formatAuditValue('inviteMethod', how)].filter(Boolean).join(', ') || undefined;
  }
  // 환경 설정은 바뀐 칸 하나면 그 칸 이름이 대상이다(`환경 설정 로그 보존 기간 변경`).
  if (e.action === 'settings.update' && e.changes?.length === 1) s.target = auditFieldLabel(e.changes[0].field);
  return s;
}

const FIELD_LABEL: Record<string, string> = {
  name: '이름', description: '설명', threshold: '임계값', duration: '지속 시간', operator: '비교', severity: '심각도',
  cooldown: '재알림 간격', message: '메시지', isEnabled: '켬', channelIds: '알림 채널', metric: '지표', metricName: '메트릭 이름',
  type: '종류', url: 'URL', port: '포트', method: 'HTTP 메서드', headers: '헤더', body: '요청 본문', interval: '확인 주기', timeout: '제한 시간',
  expectedStatus: '기대 상태 코드', keyword: '키워드', keywordMode: '키워드 조건', isActive: '확인 중', serverId: '서버',
  tags: '태그', gracePeriod: '유예 시간', scheduleType: '일정 방식', cronExpression: 'Cron 식', config: '채널 설정',
  username: '이메일', role: '역할', inviteMethod: '초대 방식', inviteExpiresAt: '초대 만료', mergedInto: '합친 서버',
  timezone: '시간대', repeat: '반복', startsAt: '시작', endsAt: '끝', weekdays: '요일', startTime: '시작 시각', endTime: '끝 시각',
  suppressAlerts: '알림 멈춤', serverIds: '서버', monitorIds: '모니터', signals: '신호',
  // v1.5.0의 상태 페이지 감사 기록(위 status_page.*)과 점검 시간의 옛 `showOnStatusPage` 변경을 읽기 위한 이름이다.
  published: '공개', slug: '주소', theme: '테마', entries: '모니터', hasLogo: '로고',
  showUptime: '업타임 표시', showIncidents: '장애 표시', showMaintenance: '점검 시간 표시', showResponseTime: '응답 시간 표시',
  showOnStatusPage: '상태 페이지에 표시',
  'retention.metrics': '메트릭 보존 기간', 'retention.logs': '로그 보존 기간', 'retention.auditDays': '감사 로그 보존 기간',
  'system.collectInterval': '수집 주기', 'alerts.consecutiveFailures': '연속 실패 횟수',
  period: '기간', kind: '종류', actor: '누가', q: '검색', scope: '범위', expiresAt: '만료', reason: '사유',
};

export function auditFieldLabel(field: string): string {
  return FIELD_LABEL[field] ?? field;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 초 단위 값(확인 주기, 제한 시간, 유예 시간): `30초`, `5분`, `1분 30초`. 단위 없는 숫자로 보이던 것을 화면의 단위로 읽는다. */
function secondsLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m === 0 ? `${s}초` : s === 0 ? `${m}분` : `${m}분 ${s}초`;
}
const SECONDS_FIELDS = new Set(['interval', 'timeout', 'gracePeriod']);

/**
 * 이전·이후 칸의 값. 없으면 `-`(DESIGN.md §2.8), 비밀값은 서버가 이미 `(바뀜)`으로 바꿔 보낸다.
 * `actors`(목록 응답의 누가 선택지)가 있으면 CSV 내보내기 거르기의 `user:2` 같은 내부 값을 이름으로 읽는다.
 */
export function formatAuditValue(field: string, value: unknown, actors?: AuditActorOption[]): string {
  if (field === 'expiresAt' && (value === null || value === undefined)) return '만료 없음';
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? '켬' : '끔';
  if (field === 'role') return value === 'admin' ? '관리자' : value === 'viewer' ? '읽기 전용' : String(value);
  if (field === 'inviteMethod') return value === 'password' ? '임시 비밀번호' : '초대 링크';
  if (field === 'scope') return value === 'write' ? '읽기·쓰기' : value === 'read' ? '읽기' : String(value);
  if (field === 'reason' && value === 'owner_disabled') return '만든 사람이 비활성화·삭제됨';
  if (field === 'retention.auditDays' && typeof value === 'number') return `${value}일`;
  if ((field === 'retention.metrics' || field === 'retention.logs') && typeof value === 'string') return retentionLabel(value);
  if (field === 'system.collectInterval' && typeof value === 'number') return intervalLabel(value);
  if (field === 'alerts.consecutiveFailures' && typeof value === 'number') return `${value}회`;
  if (field === 'period') return AUDIT_PERIODS.find((p) => p.value === value)?.label ?? String(value);
  if (field === 'kind') return AUDIT_KIND_LABEL[value as AuditKind] ?? String(value);
  if (field === 'actor') {
    const a = actors?.find((option) => option.value === value);
    if (a) return a.kind === 'token' ? `토큰 ${a.name}` : a.kind === 'system' ? '시스템' : a.name;
    return String(value);
  }
  if (SECONDS_FIELDS.has(field) && typeof value === 'number') return secondsLabel(value);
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
 * 알림 규칙의 임계값·지속 시간 단위. 감사 기록은 바뀐 칸만 가져 지표를 모르므로, 화면이 규칙을 찾아 넘긴다.
 * 단위가 없으면 `5 → 3`, `800 → 500`만 보여 무엇을 바꾼 것인지 읽히지 않았다(2026-12 디자인 점검). 지속 시간은 규칙 폼과 같이
 * 업타임이면 연속 체크 횟수, 그 밖에는 분이다.
 */
export interface RuleUnits { threshold: string; duration: string }

export function ruleUnits(rule: AlertRule): RuleUnits {
  const category = ruleCategory(rule);
  return {
    threshold: category === 'system' ? '' : thresholdUnit(category, rule.metric as RuleMetric),
    duration: category === 'endpoint' ? '회' : '분',
  };
}

/** 바뀐 칸 값에 규칙 단위를 붙인다. `ms`는 띄어 쓰고(`500 ms`) `%`·`분`·`회`·`일`은 붙여 쓴다. */
export function withRuleUnit(field: string, text: string, units?: RuleUnits): string {
  const unit = field === 'threshold' ? units?.threshold : field === 'duration' ? units?.duration : undefined;
  if (!unit || text === '-') return text;
  return unit === 'ms' ? `${text} ${unit}` : `${text}${unit}`;
}

/** 펼침이 있는 행: 바뀐 칸이 있을 때만. */
export const hasAuditDetails = (e: AuditEvent): e is AuditEvent & { changes: AuditChange[] } => (e.changes?.length ?? 0) > 0;

/** 환경 설정 홈의 요약 줄: `지난 24시간 17건, 로그인 실패 2건`. 받은 건이 전체보다 적으면 센 실패 수는 최소값이라 `이상`을 붙인다. */
export function auditSummary(events: AuditEvent[], total: number): string {
  const failed = events.filter((e) => e.action === 'auth.login.failed').length;
  return [`지난 24시간 ${total.toLocaleString()}건`, failed > 0 && `로그인 실패 ${failed.toLocaleString()}건${total > events.length ? ' 이상' : ''}`].filter(Boolean).join(', ');
}
