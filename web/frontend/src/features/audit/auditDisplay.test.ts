import { describe, expect, it } from 'vitest';
import type { AlertRule, AuditEvent } from '../../services/api';
import { auditActor, auditPeriods, auditTerms, describeAudit, formatAuditValue, formatRuleValue, hasAuditDetails, ruleAt } from './auditDisplay';

const base: AuditEvent = { id: 1, actorKind: 'user', userId: 1, username: '김민준', kind: 'alert', action: 'alert_rule.update', createdAt: '2026-12-02T02:00:00Z' };

describe('auditActor', () => {
  it('names tokens and the system, and fades identifiers nobody proved', () => {
    expect(auditActor(base)).toEqual({ name: '김민준', faint: false });
    expect(auditActor({ ...base, actorKind: 'token', username: 'ci-deploy', ownerName: '김민준' })).toEqual({ name: '토큰 ci-deploy', faint: false, sub: '만든 사람 김민준' });
    expect(auditActor({ ...base, actorKind: 'system', username: '' })).toEqual({ name: '시스템', faint: true });
    expect(auditActor({ ...base, actorKind: 'anonymous', username: 'root' })).toEqual({ name: 'root', faint: true });
  });
});

describe('describeAudit', () => {
  it('reads as subject, target, verb', () => {
    expect(describeAudit({ ...base, target: '결제 API p95' })).toEqual({ subject: '알림 규칙', target: '결제 API p95', verb: '수정' });
  });

  it('explains a failed login without naming who it was', () => {
    const s = describeAudit({ ...base, kind: 'auth', action: 'auth.login.failed', actorKind: 'anonymous', metadata: '{"reason":"password","attempt":3}' });
    expect(s).toMatchObject({ verb: '로그인 실패', note: '비밀번호 불일치, 3회째', tone: 'crit' });
    expect(describeAudit({ ...base, action: 'auth.login.failed', metadata: '{"reason":"unknown_account"}' }).note).toBe('없는 계정');
  });

  it('puts the invite role and method in the note', () => {
    const s = describeAudit({ ...base, action: 'user.invite', target: '정도윤', changes: [{ field: 'role', after: 'viewer' }, { field: 'inviteMethod', after: 'link' }] });
    expect(s.note).toBe('읽기 전용, 초대 링크');
  });

  it('names the one changed setting', () => {
    const s = describeAudit({ ...base, kind: 'settings', action: 'settings.update', target: '환경 설정', changes: [{ field: 'retention.auditDays', before: 90, after: 30 }] });
    expect(s).toMatchObject({ subject: '환경 설정', target: '감사 로그 보존 기간', verb: '변경' });
    const failures = [{ field: 'alerts.changedRules', before: null, after: 7 }, { field: 'alerts.consecutiveFailures', before: 3, after: 2 }];
    expect(describeAudit({ ...base, action: 'settings.update', target: '환경 설정', changes: failures }).target).toBe('업타임 장애로 기록할 연속 실패');
    // 여럿을 함께 바꾸면 대상이 종류와 같은 말이라 한 번만 쓴다(`환경 설정 환경 설정 변경`이었다).
    const many = [{ field: 'retention.logs', before: '7d', after: '3d' }, { field: 'retention.auditDays', before: 90, after: 30 }];
    expect(describeAudit({ ...base, action: 'settings.update', target: '환경 설정', changes: many }).target).toBeUndefined();
  });

  it('shows body views by trace and unwired writes as the request', () => {
    expect(describeAudit({ ...base, kind: 'body', action: 'trace.body.view', traceId: '4f2a9c1e7b3d8a20', metadata: '{"capturedBodyEvents":2}' }))
      .toMatchObject({ subject: '트레이스', target: '4f2a9c1e7b3d', mono: true, verb: '요청·응답 바디 열람', note: '2건' });
    expect(describeAudit({ ...base, kind: 'monitor', action: 'api.post', target: '/same-host-dismissals' }))
      .toMatchObject({ subject: 'POST', target: '/same-host-dismissals', mono: true, note: '상세 기록 없음' });
  });

  it('says what a token was made with, and folds repeated rejections', () => {
    expect(describeAudit({ ...base, kind: 'token', action: 'token.create', target: 'grafana', changes: [{ field: 'scope', after: 'read' }, { field: 'expiresAt', after: null }] }))
      .toMatchObject({ subject: 'API 토큰', target: 'grafana', verb: '추가', note: '읽기, 만료 없음' });
    expect(describeAudit({ ...base, kind: 'token', action: 'token.rejected', target: 'ci', metadata: '{"reason":"revoked","count":42}' }))
      .toMatchObject({ verb: '요청 거부', note: '폐기된 토큰, 1시간 안에 42회', tone: 'crit' });
  });

  it('tells deleting an app from unlinking one of its signals', () => {
    expect(describeAudit({ ...base, kind: 'monitor', action: 'app.delete', target: 'checkout' })).toMatchObject({ subject: '앱', verb: '삭제' });
    const unlink = describeAudit({ ...base, kind: 'monitor', action: 'app.update', target: 'checkout', changes: [{ field: 'signals', before: ['logs', 'traces'], after: ['logs'] }] });
    expect(unlink).toMatchObject({ subject: '앱', verb: '연결 해제' });
    expect(unlink.note).toBeTruthy();
    expect(describeAudit({ ...base, kind: 'monitor', action: 'app.update', changes: [{ field: 'name', before: 'a', after: 'b' }] }).verb).toBe('수정');
  });

  it("reads the lock length from the record, not from today's setting", () => {
    expect(describeAudit({ ...base, kind: 'auth', action: 'auth.login.locked', metadata: '{"minutes":30}' })).toMatchObject({ verb: '잠금', note: '30분', tone: 'crit' });
  });

  it('falls back to the action for one it does not know', () => {
    expect(describeAudit({ ...base, action: 'future.thing' }).verb).toBe('future.thing');
  });
});

describe('auditPeriods', () => {
  const values = (days: number | null, current: '7d' | '365d' = '7d') => auditPeriods(days, current).map((p) => p.value);
  it('offers periods up to what is kept', () => {
    expect(values(30)).toEqual(['24h', '7d', '30d']);
    expect(values(90)).toEqual(['24h', '7d', '30d', '90d']);
    expect(values(365)).toEqual(['24h', '7d', '30d', '90d', '180d', '365d']);
  });
  it('offers all when retention is unknown, and keeps a bookmarked longer one', () => {
    expect(values(null)).toHaveLength(6);
    expect(values(30, '365d')).toEqual(['24h', '7d', '30d', '365d']);
  });
});

describe('auditTerms', () => {
  const actions = (q: string) => {
    const lists = auditTerms(q).map((t) => t.actions ?? []);
    return lists.reduce((all, list) => all.filter((a) => list.includes(a)));
  };
  it('turns the words on the screen into the codes the server stores', () => {
    expect(actions('로그인 실패')).toEqual(['auth.login.failed']);
    expect(actions('API 토큰 폐기')).toEqual(['token.revoke']);
    expect(actions('요청·응답 바디 열람')).toEqual(['trace.body.view']);
    expect(auditTerms('시스템')[0].actors).toEqual(['system']);
    expect(auditTerms('임계값')[0].fields).toEqual(['threshold']);
    expect(auditTerms('없는 계정').map((t) => t.parts)).toEqual([['"reason":"unknown_account"'], expect.arrayContaining(['"reason":"unknown_account"'])]);
  });
  it('sends an unknown word as plain text, and keeps the address short', () => {
    expect(auditTerms(' ci-deploy ')).toEqual([{ q: 'ci-deploy' }]);
    expect(auditTerms('')).toEqual([]);
    expect(auditTerms('a b c d e f g').map((t) => t.q)).toEqual(['a', 'b', 'c', 'd', 'e f g']);
    // nginx의 기본 머리글 버퍼(8KB)에 들어간다. `이`·`시`처럼 흔한 글자를 이어 써도.
    expect(encodeURIComponent(JSON.stringify(auditTerms('알림 시 이 상 만'))).length).toBeLessThan(6000);
  });
  // 새 동작을 더하면 문장과 검색이 함께 움직인다: 화면이 보이는 모든 동사는 그 동작을 찾는다.
  it('finds every action by its own sentence', () => {
    for (const action of ['alert_rule.enable', 'incident.unack', 'maintenance.create', 'auth.login.locked', 'user.link.reset', 'audit.export', 'collector.join']) {
      const s = describeAudit({ ...base, action });
      expect(actions([s.subject, s.verb].filter(Boolean).join(' ')), action).toContain(action);
    }
  });
});

describe('formatAuditValue', () => {
  it('uses the product words and - for nothing', () => {
    expect(formatAuditValue('threshold', null)).toBe('-');
    expect(formatAuditValue('isEnabled', true)).toBe('켜짐');
    expect(formatAuditValue('role', 'viewer')).toBe('읽기 전용');
    expect(formatAuditValue('retention.logs', '7d')).toBe('7일');
    expect(formatAuditValue('retention.auditDays', 365)).toBe('365일');
    expect(formatAuditValue('system.collectInterval', 60)).toBe('1분');
    expect(formatAuditValue('weekdays', [1, 3])).toBe('월, 수');
    expect(formatAuditValue('entries', [{ name: 'API' }, { name: 'Web' }])).toBe('API, Web');
    expect(formatAuditValue('config', '(바뀜)')).toBe('(바뀜)');
    // 같은 90초를 두 줄에서 `90초`와 `1분 30초`로 읽었다.
    expect(formatAuditValue('interval', 90)).toBe('1분 30초');
    expect(formatAuditValue('system.collectInterval', 90)).toBe('1분 30초');
    expect(formatAuditValue('timeout', 90_000)).toBe('1분 30초');
    // 밀리초로 저장된다. 초로 읽어 5초가 `83분 20초`로 보였다.
    expect(formatAuditValue('timeout', 5000)).toBe('5초');
    expect(formatAuditValue('timeout', 2550)).toBe('2.55초');
    expect(formatAuditValue('actor', 'user:2', { actors: [{ value: 'user:2', kind: 'user', name: '이서연' }] })).toBe('이서연');
    expect(formatAuditValue('actor', 'user:9')).toBe('user:9');
  });
});

describe('details', () => {
  it('expands only rows with changes', () => {
    expect(hasAuditDetails(base)).toBe(false);
    expect(hasAuditDetails({ ...base, changes: [{ field: 'name', before: 'a', after: 'b' }] })).toBe(true);
  });
});

describe('codes the server stores', () => {
  const names = new Map([['srv_1', 'edge-host-01'], ['ch_1', 'Slack #ops']]);
  it('reads them in the words of the screen', () => {
    expect(formatAuditValue('repeat', 'weekly')).toBe('매주');
    expect(formatAuditValue('operator', 'gte')).toBe('이상');
    expect(formatAuditValue('severity', 'critical')).toBe('심각');
    expect(formatAuditValue('metric', 'latency_p95')).toBe('응답 시간 p95');
    expect(formatAuditValue('cooldown', 300)).toBe('5분');
    expect(formatAuditValue('repeatInterval', 0)).toBe('꺼짐');
    expect(formatAuditValue('repeatMax', 0)).toBe('제한 없음');
    expect(formatAuditValue('serverIds', ['srv_1'], { names })).toBe('edge-host-01');
    expect(formatAuditValue('channelIds', null)).toBe('켜진 채널 전체');
  });
  it('keeps what it does not know as it was stored', () => {
    expect(formatAuditValue('repeat', 'monthly')).toBe('monthly');
    expect(formatAuditValue('inviteMethod', 'sso')).toBe('sso');
    expect(formatAuditValue('repeat', 'constructor')).toBe('constructor');
    expect(formatAuditValue('serverIds', ['srv_1', 'srv_gone'], { names })).toBe('edge-host-01, srv_gone');
    expect(formatAuditValue('futureField', 'x')).toBe('x');
  });
  it('finds a target by the name the screen shows for its ID', () => {
    expect(auditTerms('slack', names)[0].parts).toContain('"ch_1"');
    expect(auditTerms('edge-host', names)[0].parts).toEqual(['"srv_1"']);
  });
});

describe('formatRuleValue', () => {
  const rule = (over: Partial<AlertRule>) => ({ type: 'request', metric: 'latency_p95', isSystem: false, ...over }) as AlertRule;
  it('reads threshold and duration in the rule form units', () => {
    expect(formatRuleValue('threshold', 800, rule({}))).toBe('800\u00a0ms');
    expect(formatRuleValue('duration', 5, rule({}))).toBe('5분');
    expect(formatRuleValue('duration', 90, rule({}))).toBe('1시간 30분');
    expect(formatRuleValue('threshold', 85, rule({ type: 'resource', metric: 'cpu' }))).toBe('85%');
    expect(formatRuleValue('duration', 3, rule({ type: 'service', metric: 'http_status' }))).toBe('3회');
    // 체크 실패에는 연산자·임계값이 없다. 지표가 그대로인 옛 기록은 저장된 값을 보인다.
    expect(formatRuleValue('threshold', 400, rule({ type: 'service', metric: 'http_status' }), true)).toBe('-');
    expect(formatRuleValue('operator', 'gte', rule({ type: 'service', metric: 'http_status' }), true)).toBe('-');
    expect(formatRuleValue('threshold', 400, rule({ type: 'service', metric: 'http_status' }))).toBe('400');
    expect(formatRuleValue('threshold', 3, rule({ type: 'log', metric: 'log_level' }))).toBe('warn');
  });
  it('leaves the rest to formatAuditValue', () => {
    expect(formatRuleValue('threshold', 800, undefined)).toBeUndefined();
    expect(formatRuleValue('threshold', null, rule({}))).toBeUndefined();
    expect(formatRuleValue('cooldown', 300, rule({}))).toBeUndefined();
  });
  it('uses the metric each side had', () => {
    const changes = [{ field: 'metric', before: 'error_rate', after: 'latency_p95' }, { field: 'threshold', before: 5, after: 800 }];
    expect(formatRuleValue('threshold', 5, ruleAt(rule({}), changes, 'before'))).toBe('5%');
    expect(formatRuleValue('threshold', 800, ruleAt(rule({}), changes, 'after'))).toBe('800\u00a0ms');
  });
});
