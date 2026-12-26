import type { AlertRule, NotificationChannelHealth } from '../../services/api';
import { tabIssue } from '../servers/tabIssue';

export function channelTabIssue(channels: { id: string }[], health: Record<string, NotificationChannelHealth>) {
  const failed = channels.filter(channel => (health[channel.id]?.failedCount ?? 0) > 0).length;
  return failed > 0 ? tabIssue('warn', `발송 실패 채널 ${failed}개`) : undefined;
}

export function ruleTabIssue(rules: AlertRule[]) {
  const firing = rules.filter(rule => rule.isEnabled && rule.firingSince);
  if (firing.length === 0) return undefined;
  return tabIssue(firing.some(rule => rule.severity === 'critical') ? 'error' : 'warn', `발동 중 규칙 ${firing.length}개`);
}
