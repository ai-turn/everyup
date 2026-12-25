import { describe, expect, it } from 'vitest';
import type { NotificationHistory } from '../../services/api';
import { alertStatus, groupDeliveries } from './groupDeliveries';

const channels = [{ id: 'telegram' }, { id: 'discord' }, { id: 'slack' }, { id: 'email' }];
let id = 100;
const row = (channelId: string, ms: number, over: Partial<NotificationHistory> = {}): NotificationHistory => ({
  id: id--, channelId, channelName: channelId, channelType: 'slack', alertType: 'resource', ruleId: 'cpu', message: 'CPU 91%', status: 'sent', retryCount: 0,
  createdAt: new Date(Date.parse('2026-12-26T00:00:10Z') + ms).toISOString(), ...over,
});
const shape = (rows: NotificationHistory[]) => groupDeliveries(rows, channels).map((alert) => [alert.message, alert.deliveries.map((sent) => sent.channelId)]);

describe('groupDeliveries', () => {
  it('puts one alert sent to four channels on one row, in the order of the channel list', () => {
    expect(shape([row('slack', 3), row('email', 2), row('telegram', 1), row('discord', 0)]))
      .toEqual([['CPU 91%', ['telegram', 'discord', 'slack', 'email']]]);
  });

  it('separates two alerts whose rows arrive interleaved', () => {
    const disk = { ruleId: 'disk', message: '디스크 95%' };
    expect(shape([row('slack', 3), row('telegram', 2, disk), row('telegram', 1), row('slack', 0, disk)]))
      .toEqual([['CPU 91%', ['telegram', 'slack']], ['디스크 95%', ['telegram', 'slack']]]);
  });

  it('starts another alert when the same message goes out again right after', () => {
    expect(shape([row('slack', 2001), row('telegram', 2000), row('telegram', 1), row('slack', 0)]))
      .toEqual([['CPU 91%', ['telegram', 'slack']], ['CPU 91%', ['telegram', 'slack']]]);
    // 앞 알림의 한 채널만 이 쪽에 있어도 시각이 가까운 쪽에 붙는다.
    expect(shape([row('slack', 2000), row('slack', 1), row('telegram', 0)])).toEqual([['CPU 91%', ['slack']], ['CPU 91%', ['telegram', 'slack']]]);
    expect(groupDeliveries([row('slack', 5001), row('telegram', 0)], channels)).toHaveLength(2);
  });

  it.each([{ note: '반복 2/6' }, { incidentId: '12' }, { severity: 'critical' }, { hostId: 'h2' }, { serviceName: 'api' }])('keeps alerts that differ in %o apart', (over) => {
    expect(groupDeliveries([row('slack', 1), row('telegram', 0, over)], channels)).toHaveLength(2);
  });

  it('puts deleted channels last', () => {
    expect(shape([row('gone', 1), row('email', 0)])).toEqual([['CPU 91%', ['email', 'gone']]]);
  });
});

describe('alertStatus', () => {
  const of = (...statuses: NotificationHistory['status'][]) => alertStatus(statuses.map((status) => row('slack', 0, { status })));
  it('says 일부 실패 when only one channel failed, with the tone of 실패', () => {
    expect(of('sent', 'failed', 'sent')).toEqual({ tone: 'error', label: '일부 실패' });
    expect(of('failed', 'failed')).toEqual({ tone: 'error', label: '실패' });
    expect(of('sent', 'sent').label).toBe('성공');
  });
  it('stays 대기 while a channel is still sending', () => {
    expect(of('failed', 'pending', 'sent')).toEqual({ tone: 'idle', label: '대기' });
  });
});
