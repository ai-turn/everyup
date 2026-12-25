import { expect, it } from 'vitest';
import { describeAudit } from '../features/audit/auditDisplay';
import type { AuditPage } from '../services/api';
import { auditMock } from './audit';

it('exports the same note the screen shows, and who made the token', () => {
  const { events } = auditMock('/audit?period=30d') as AuditPage;
  const rows = (auditMock('/audit/export?period=30d') as string).split('\n').slice(1);
  expect(rows).toHaveLength(events.length);
  events.forEach((e, i) => expect(rows[i]).toMatch(new RegExp(`,"${e.metadata ? describeAudit(e).note : ''}","${e.ownerName ?? ''}"$`)));
});
