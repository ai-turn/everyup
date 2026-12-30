import type { AlertRule } from '../../services/api';
import type { ChannelHealth } from './useAlertsData';
import { tabIssue } from '../servers/tabIssue';

export function channelTabIssue(channels: { id: string }[], health: ChannelHealth | undefined, healthFailed: boolean) {
  // 발송 현황을 한 번도 받지 못했으면 실패가 없는 것이 아니라 모르는 것이다.
  if (!health) return healthFailed && channels.length > 0 ? tabIssue('warn', '발송 현황 확인 불가') : undefined;
  const failed = channels.filter(channel => (health[channel.id]?.failedCount ?? 0) > 0).length;
  return failed > 0 ? tabIssue('warn', `발송 실패 채널 ${failed}개`) : undefined;
}

export function ruleTabIssue(rules: AlertRule[]) {
  const firing = rules.filter(rule => rule.isEnabled && rule.firingSince);
  if (firing.length === 0) return undefined;
  return tabIssue(firing.some(rule => rule.severity === 'critical') ? 'error' : 'warn', `발동 중 규칙 ${firing.length}개`);
}
