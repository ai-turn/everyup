import type { AuditActorOption, AuditEvent, AuditPage, AuditTerm } from '../services/api';

// 데모의 감사 로그. 데모 사용자(src/mocks/users.ts)가 한 일처럼 보이는 고정 기록이다. 데모에서 바꾼 것은 여기에 쌓이지 않는다.
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const admin = { actorKind: 'user', userId: 1, username: '데모 관리자' } as const;
const seoyeon = { actorKind: 'user', userId: 2, username: '이서연' } as const;
const jiho = { actorKind: 'user', userId: 3, username: '박지호' } as const;

// 서버처럼 최신 기록이 먼저다(배열 뒤 sort). 손으로 적은 순서가 어긋나 데모 목록의 시각이 뒤섞였다.
const EVENTS: AuditEvent[] = [
  { id: 14, ...admin, kind: 'alert', action: 'alert_rule.update', target: 'API p99 latency', targetId: 'api-p99', ip: '10.0.4.21', createdAt: ago(18),
    changes: [{ field: 'duration', before: 10, after: 5 }, { field: 'threshold', before: 1000, after: 800 }] },
  { id: 13, ...admin, kind: 'user', action: 'user.invite', target: '정도윤', targetId: '5', ip: '10.0.4.21', createdAt: ago(20),
    changes: [{ field: 'inviteExpiresAt', after: ago(-72 * 60 + 20) }, { field: 'inviteMethod', after: 'link' }, { field: 'role', after: 'viewer' }, { field: 'username', after: 'doyun@demo.everyup.dev' }] },
  { id: 12, ...jiho, kind: 'incident', action: 'incident.ack', target: '결제 API', ip: '211.34.8.102', createdAt: ago(39) },
  { id: 11, actorKind: 'token', userId: 1, username: 'ci-deploy', ownerName: '데모 관리자', kind: 'settings', action: 'maintenance.create', target: 'DB 엔진 업그레이드', ip: '10.0.4.21', createdAt: ago(115) },
  { id: 10, ...seoyeon, kind: 'body', action: 'trace.body.view', traceId: '4f2a9c1e7b3d8a20', metadata: '{"capturedBodyEvents":2}', ip: '10.0.4.8', createdAt: ago(122) },
  { id: 9, ...seoyeon, kind: 'auth', action: 'auth.login', ip: '10.0.4.8', createdAt: ago(168) },
  { id: 8, actorKind: 'anonymous', userId: 0, username: 'admin@demo.everyup.dev', kind: 'auth', action: 'auth.login.failed', target: '데모 관리자', targetId: '1', metadata: '{"reason":"password","attempt":3}', ip: '185.220.101.4', createdAt: ago(586) },
  { id: 7, actorKind: 'anonymous', userId: 0, username: 'root', kind: 'auth', action: 'auth.login.failed', metadata: '{"reason":"unknown_account"}', ip: '185.220.101.4', createdAt: ago(588) },
  { id: 6, ...seoyeon, kind: 'settings', action: 'settings.update', target: '환경 설정', ip: '10.0.4.8', createdAt: ago(60 * 17 + 10),
    changes: [{ field: 'retention.logs', before: '7d', after: '3d' }] },
  { id: 5, ...admin, kind: 'monitor', action: 'monitor.pause', target: 'Storefront', ip: '10.0.4.21', createdAt: ago(60 * 20),
    changes: [{ field: 'isActive', before: true, after: false }] },
  { id: 4, ...admin, kind: 'alert', action: 'channel.update', target: 'Slack #ops', ip: '10.0.4.21', createdAt: ago(60 * 40),
    changes: [{ field: 'config', after: '(바뀜)' }, { field: 'name', before: 'Slack', after: 'Slack #ops' }] },
  { id: 3, actorKind: 'system', userId: 0, username: '', kind: 'monitor', action: 'collector.join', target: 'edge-host-01', ip: '10.0.7.3', createdAt: ago(60 * 52) },
  { id: 15, actorKind: 'token', userId: 1, username: 'old-cron', ownerName: '데모 관리자', kind: 'token', action: 'token.rejected', target: 'old-cron', metadata: '{"reason":"revoked","count":12}', ip: '10.0.9.14', createdAt: ago(60 * 26) },
  { id: 16, ...admin, kind: 'token', action: 'token.create', target: 'grafana-readonly', ip: '10.0.4.21', createdAt: ago(60 * 27),
    changes: [{ field: 'scope', after: 'read' }, { field: 'expiresAt', after: null }] },
  { id: 2, ...admin, kind: 'settings', action: 'maintenance.update', target: '주간 재시작', targetId: 'maintenance_mock_weekly', ip: '10.0.4.21', createdAt: ago(60 * 24 * 3),
    changes: [{ field: 'repeat', before: 'once', after: 'weekly' }, { field: 'serverIds', before: null, after: ['server_mock_batch_host_01'] }, { field: 'suppressAlerts', before: false, after: true }, { field: 'weekdays', before: null, after: [0] }] },
  { id: 1, ...admin, kind: 'alert', action: 'channel.delete', target: 'Slack #old-alerts', ip: '10.0.4.21', createdAt: ago(60 * 24 * 12) },
];
/** CSV의 `비고`(기록 번호별). 화면 코드에서 가져오지 않는다: e2e가 Node에서 이 파일을 읽어 Vite의 env가 없다. 화면과 같은 말인지는 audit.test.ts가 본다. */
const NOTES: Record<number, string> = { 7: '없는 계정', 8: '비밀번호 불일치, 3회째', 10: '2건', 15: '폐기된 토큰, 1시간 안에 12회' };
EVENTS.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const PERIOD_MINUTES: Record<string, number> = { '24h': 60 * 24, '7d': 60 * 24 * 7, '30d': 60 * 24 * 30, '90d': 60 * 24 * 90, '180d': 60 * 24 * 180, '365d': 60 * 24 * 365 };

function matches(e: AuditEvent, p: URLSearchParams): boolean {
  const since = Date.now() - (PERIOD_MINUTES[p.get('period') ?? '7d'] ?? PERIOD_MINUTES['7d']) * 60_000;
  if (new Date(e.createdAt).getTime() < since) return false;
  if (p.get('kind') && e.kind !== p.get('kind')) return false;
  const actor = p.get('actor');
  if (actor && actorValue(e) !== actor) return false;
  // 서버(database.AuditTerm)와 같은 규칙: 낱말마다 원문이나 코드 중 하나가 맞아야 한다.
  const changes = JSON.stringify((e.changes ?? []).map((c) => ({ field: c.field, before: c.before ?? null, after: c.after ?? null })));
  return (JSON.parse(p.get('terms') ?? '[]') as AuditTerm[]).every((t) =>
    [e.username, e.ownerName, e.target, e.ip, e.traceId, changes].some((v) => v?.toLowerCase().includes(t.q.toLowerCase()))
    || t.actions?.includes(e.action) || t.actors?.includes(e.actorKind)
    || t.fields?.some((f) => changes.includes(`"field":"${f}"`))
    || t.parts?.some((part) => changes.includes(part) || e.metadata?.includes(part)));
}

const actorValue = (e: AuditEvent) => e.actorKind === 'user' ? `user:${e.userId}` : e.actorKind === 'token' ? `token:${e.username}` : e.actorKind;

export function auditMock(endpoint: string): AuditPage | string | undefined {
  const [path, qs = ''] = endpoint.split('?');
  if (path !== '/audit' && path !== '/audit/export') return undefined;
  const params = new URLSearchParams(qs);
  const events = EVENTS.filter((e) => matches(e, params));
  if (path === '/audit/export') {
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = events.map((e) => [e.createdAt, e.actorKind, e.username, e.kind, e.action, e.target, e.targetId, e.changes ? JSON.stringify(e.changes) : '', e.ip, e.traceId,
      NOTES[e.id], e.ownerName].map(cell).join(','));
    return ['﻿시각,주체 유형,사용자,종류,동작,대상,대상 ID,변경,IP,Trace ID,비고,토큰을 만든 사람', ...rows].join('\n');
  }
  const actors = new Map<string, AuditActorOption>();
  for (const e of EVENTS.filter((ev) => matches(ev, new URLSearchParams({ period: params.get('period') ?? '7d' })))) {
    if (e.actorKind !== 'anonymous') actors.set(actorValue(e), { value: actorValue(e), kind: e.actorKind, name: e.username });
  }
  const limit = Number(params.get('limit') ?? 200);
  return { events: events.slice(0, limit), total: events.length, actors: [...actors.values()] };
}
