import type { NotificationChannel, NotificationHistory } from '../../services/api';
import { historyStatus } from './ruleDisplay';

/** 알림 하나. 필드는 가장 새 발송의 것이고, 채널마다의 발송은 `deliveries`에 채널 목록의 순서로 있다. */
export type SentAlert = NotificationHistory & { deliveries: NotificationHistory[] };

/** 백엔드는 채널마다 행을 하나씩, 보내기 직전의 시각으로 만든다(manager.go `sendToChannel`). 재시도로 늦게 끝나도 시각은 같다. */
const SAME_ALERT_MS = 5000;

const alertKey = (row: NotificationHistory) => JSON.stringify([
  row.ruleId, row.alertType, row.severity, row.hostId, row.hostName, row.serviceId, row.serviceName, row.message, row.note, row.incidentId,
].map((value) => value ?? ''));

/**
 * 발송 행을 알림 단위로 묶는다. 동시에 나간 두 알림은 행이 섞여 오므로 바로 옆이 아니라 받은 행 전체에서 짝을 찾는다.
 * 같은 채널이 또 나오면 다른 알림이고, 들어갈 곳이 둘이면 시각이 가까운 쪽이다. 묶음의 순서는 받은 순서다.
 * ponytail: 받은 쪽(25건) 안에서만 묶는다. 쪽 경계에 걸린 알림은 두 쪽에 나뉘어 나온다. 거슬리면 백엔드가 알림 ID를 남겨 알림 단위로 쪽을 나눈다.
 */
export function groupDeliveries(rows: NotificationHistory[], channels: Pick<NotificationChannel, 'id'>[]): SentAlert[] {
  const alerts: SentAlert[] = [];
  const byKey = new Map<string, SentAlert[]>();
  for (const row of rows) {
    const key = alertKey(row);
    const same = byKey.get(key) ?? [];
    const gap = (alert: SentAlert) => Math.abs(Date.parse(alert.createdAt) - Date.parse(row.createdAt));
    const [match] = same.filter((alert) => gap(alert) <= SAME_ALERT_MS && !alert.deliveries.some((sent) => sent.channelId === row.channelId))
      .sort((a, b) => gap(a) - gap(b));
    if (match) { match.deliveries.push(row); continue; }
    const alert = { ...row, deliveries: [row] };
    alerts.push(alert);
    byKey.set(key, [...same, alert]);
  }
  // 발송은 고루틴마다 따로라 채널의 순서가 보낼 때마다 다르다. 지운 채널은 맨 뒤다.
  const order = new Map(channels.map((channel, i) => [channel.id, i]));
  const rank = (row: NotificationHistory) => order.get(row.channelId) ?? channels.length;
  for (const alert of alerts) alert.deliveries.sort((a, b) => rank(a) - rank(b) || a.channelName.localeCompare(b.channelName, 'ko') || a.channelId.localeCompare(b.channelId));
  return alerts;
}

/** 알림 하나의 상태: 아직 보내는 채널이 있으면 그 상태, 모두 끝났으면 성공·실패·일부 실패. */
export function alertStatus(deliveries: NotificationHistory[]): ReturnType<typeof historyStatus> {
  const unfinished = deliveries.find(({ status }) => status !== 'sent' && status !== 'failed');
  if (unfinished) return historyStatus(unfinished.status);
  const failed = deliveries.filter(({ status }) => status === 'failed').length;
  if (failed === 0) return historyStatus('sent');
  return failed === deliveries.length ? historyStatus('failed') : { ...historyStatus('failed'), label: '일부 실패' };
}
