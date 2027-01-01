import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../services/api';
import { auditFieldLabel, auditTerms, describeAudit, formatAuditValue } from './auditDisplay';
import codes from './auditCodes.json';
import notes from './auditNotes.json';

// 서버가 감사 로그에 남길 수 있는 모든 동작·항목·값(auditCodes.json)이 화면의 말로 읽히는지 본다. 목록은 서버 코드에서 뽑고
// Go 테스트(TestAuditCodesMatchTheCode)가 코드와 같은지 지킨다. 그래서 서버에 새 항목을 더하면 둘 중 하나가 실패한다.
// 실패하면 auditDisplay.ts에 번역을 더한다. 번역이 필요 없는 값일 때만 아래 예외에 적는다.

interface Field { kind: string; secret?: boolean; values?: string[] }
const fields = Object.entries(codes.fields as Record<string, Field>);
const event = (over: Partial<AuditEvent>): AuditEvent => ({ id: 1, actorKind: 'user', userId: 1, username: 'a', kind: 'auth', action: 'auth.login', createdAt: '2026-12-02T02:00:00Z', ...over });
const korean = /[가-힣]/;

/** 화면도 같은 글자를 쓰는 값: 제품 이름과, 어디서나 소문자 영어인 로그 레벨(DESIGN.md §1.5). */
const SAME_ON_SCREEN = new Set(['type:ntfy', ...['error', 'warn', 'info', 'debug', 'trace'].map((level) => `logLevelFilter:${level}`)]);
/** 단위가 없는 숫자, 또는 규칙을 알아야 단위를 아는 숫자(formatRuleValue). */
const PLAIN_NUMBER = new Set(['port', 'expectedStatus', 'threshold', 'duration']);
/** 사람이 적은 글자나 화면도 그대로 쓰는 값(주소, 시각, 시간대, HTTP 메서드). */
const FREE_TEXT = new Set(['name', 'description', 'message', 'metricName', 'metricUnit', 'url', 'method', 'keyword', 'cronExpression', 'startTime', 'endTime', 'timezone', 'username', 'mergedInto', 'q', 'tags', 'apiExcludePaths', 'version', 'place', 'address', 'container']);
/** 코드인데 목록이 없는 값의 보기. */
const SAMPLES: Record<string, unknown> = {
  period: '7d', kind: 'auth', actor: 'user:1', 'retention.metrics': '1y', 'retention.logs': '3d', 'retention.systemMetrics': '3d', weekdays: [0], expiresAt: '2026-12-02T02:00:00Z', inviteExpiresAt: '2026-12-02T02:00:00Z',
  serverId: 'id_1', serviceId: 'id_1', agentId: 'id_1', serviceKey: 'id_1', serverIds: ['id_1'], monitorIds: ['id_1'], channelIds: ['id_1'],
};
const lookup = { names: new Map([['id_1', '이름']]), actors: [{ value: 'user:1', kind: 'user' as const, name: '이서연' }] };

describe('everything the server can record', () => {
  it.each(codes.actions)('%s has a sentence', (action) => {
    expect(describeAudit(event({ action })).verb).toMatch(korean);
  });

  it.each(codes.reasons)('the reason %s is explained', (reason) => {
    const metadata = JSON.stringify({ reason });
    const notes = ['auth.login.failed', 'token.rejected'].map((action) => describeAudit(event({ action, metadata })).note);
    const note = notes.find((text) => text && auditTerms(text).every((term) => term.parts?.includes(`"reason":"${reason}"`)));
    expect(note).toMatch(korean);
  });

  // 서버가 CSV의 `비고` 열을 만든다(auditNote). Go 테스트(TestAuditCSV_NoteAndTokenOwner)가 같은 파일로 같은 말인지 본다.
  it.each(notes)('the CSV note of $action says what the screen says: $note', ({ action, metadata, note }) => {
    expect(describeAudit(event({ action, metadata: metadata && JSON.stringify(metadata) })).note ?? '').toBe(note);
  });
  it('has a CSV note case for every reason', () => {
    expect(new Set(notes.map((n) => n.metadata?.reason).filter(Boolean))).toEqual(new Set(codes.reasons));
  });

  it.each(fields)('%s has a name', (field) => {
    expect(auditFieldLabel(field)).toMatch(field === 'url' || field === 'apiKey' ? /^(URL|API Key)$/ : korean);
    expect(auditTerms(auditFieldLabel(field)).every((term) => term.fields?.includes(field))).toBe(true);
  });

  it.each(fields.filter(([, f]) => !f.secret))('%s values read as on the screen', (field, { kind, values }) => {
    if (values) {
      for (const code of values) {
        const text = formatAuditValue(field, kind === 'list' ? [code] : code);
        if (SAME_ON_SCREEN.has(`${field}:${code}`)) continue;
        expect(text, `${field}: ${code}`).not.toBe(code);
        const stored = kind === 'list' ? `"${code}"` : `"after":"${code}"`;
        expect(auditTerms(text).every((term) => term.parts?.includes(stored)), `search ${text}`).toBe(true);
      }
    } else if (kind === 'number') {
      if (!PLAIN_NUMBER.has(field)) expect(formatAuditValue(field, 7)).not.toBe('7');
    } else if (kind === 'string' || kind === 'list' || kind === 'object') {
      if (FREE_TEXT.has(field)) return;
      expect(SAMPLES, `${field}: add its codes to auditDisplay.ts, or list it as free text here`).toHaveProperty([field]);
      const sample = SAMPLES[field];
      expect(formatAuditValue(field, sample, lookup)).not.toBe(String(sample));
    }
  });
});
