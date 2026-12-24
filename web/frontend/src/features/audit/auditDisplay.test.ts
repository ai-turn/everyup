import { describe, expect, it } from 'vitest';
import type { AlertRule, AuditEvent } from '../../services/api';
import { auditActor, auditPeriods, auditSummary, auditTerms, describeAudit, formatAuditValue, hasAuditDetails, ruleUnits, withRuleUnit } from './auditDisplay';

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
  });

  it('shows body views by trace and unwired writes as the request', () => {
    expect(describeAudit({ ...base, kind: 'body', action: 'trace.body.view', traceId: '4f2a9c1e7b3d8a20', metadata: '{"capturedBodyEvents":2}' }))
      .toMatchObject({ subject: '트레이스', target: '4f2a9c1e7b3d', mono: true, verb: '캡처된 바디 열람', note: '2건' });
    expect(describeAudit({ ...base, kind: 'monitor', action: 'api.post', target: '/same-host-dismissals' }))
      .toMatchObject({ subject: 'POST', target: '/same-host-dismissals', mono: true, note: '변경 상세 없음' });
  });

  it('says what a token was made with, and folds repeated rejections', () => {
    expect(describeAudit({ ...base, kind: 'token', action: 'token.create', target: 'grafana', changes: [{ field: 'scope', after: 'read' }, { field: 'expiresAt', after: null }] }))
      .toMatchObject({ subject: 'API 토큰', target: 'grafana', verb: '만듦', note: '읽기, 만료 없음' });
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
    expect(actions('캡처된 바디 열람')).toEqual(['trace.body.view']);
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
    expect(formatAuditValue('isEnabled', true)).toBe('켬');
    expect(formatAuditValue('role', 'viewer')).toBe('읽기 전용');
    expect(formatAuditValue('retention.logs', '7d')).toBe('7일');
    expect(formatAuditValue('retention.auditDays', 365)).toBe('365일');
    expect(formatAuditValue('system.collectInterval', 60)).toBe('1분');
    expect(formatAuditValue('weekdays', [1, 3])).toBe('월, 수');
    expect(formatAuditValue('entries', [{ name: 'API' }, { name: 'Web' }])).toBe('API, Web');
    expect(formatAuditValue('config', '(바뀜)')).toBe('(바뀜)');
    expect(formatAuditValue('interval', 90)).toBe('1분 30초');
    expect(formatAuditValue('timeout', 10)).toBe('10초');
    expect(formatAuditValue('actor', 'user:2', [{ value: 'user:2', kind: 'user', name: '이서연' }])).toBe('이서연');
    expect(formatAuditValue('actor', 'user:9')).toBe('user:9');
  });
});

describe('summary and details', () => {
  it('counts failed logins', () => {
    const failed = { ...base, action: 'auth.login.failed' };
    expect(auditSummary([base, failed, failed], 3)).toBe('지난 24시간 3건, 로그인 실패 2건');
    // 받은 건(3)이 전체(17)보다 적으면 센 실패 수는 최소값이다.
    expect(auditSummary([base, failed, failed], 17)).toBe('지난 24시간 17건, 로그인 실패 2건 이상');
    expect(auditSummary([base], 1)).toBe('지난 24시간 1건');
  });
  it('expands only rows with changes', () => {
    expect(hasAuditDetails(base)).toBe(false);
    expect(hasAuditDetails({ ...base, changes: [{ field: 'name', before: 'a', after: 'b' }] })).toBe(true);
  });
});

describe('rule units', () => {
  const rule = (over: Partial<AlertRule>) => ({ type: 'request', metric: 'latency_p95', isSystem: false, ...over }) as AlertRule;
  it('reads threshold and duration in the rule form units', () => {
    const p95 = ruleUnits(rule({}));
    expect(withRuleUnit('threshold', '800', p95)).toBe('800 ms');
    expect(withRuleUnit('duration', '5', p95)).toBe('5분');
    expect(withRuleUnit('threshold', '85', ruleUnits(rule({ type: 'resource', metric: 'cpu' })))).toBe('85%');
    expect(withRuleUnit('duration', '3', ruleUnits(rule({ type: 'service', metric: 'http_status' })))).toBe('3회');
  });
  it('leaves values bare without a rule, and never units a dash', () => {
    expect(withRuleUnit('threshold', '800', undefined)).toBe('800');
    expect(withRuleUnit('threshold', '-', ruleUnits(rule({})))).toBe('-');
    expect(withRuleUnit('name', 'x', ruleUnits(rule({})))).toBe('x');
  });
});
