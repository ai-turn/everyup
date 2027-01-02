import type { AlertRule, NotificationHistory } from '../../services/api';
import { withRange } from '../../components/common/timeRange';
import { incidentRange } from '../incidents/incidentRange';
import { alertTargetPath } from './alertTarget';
import { ruleCategory, ruleOfAlert, type TargetNames } from './ruleDisplay';

type Sent = Pick<NotificationHistory, 'ruleId' | 'hostId' | 'serviceId' | 'serviceName' | 'incidentId' | 'createdAt'>;

/**
 * 이 발송의 대상 하나로 좁힌 규칙. 대상을 찾지 못하면 undefined다.
 * 로그·API 요청·메트릭 알림의 이력에는 컨테이너 키가 없다(메트릭은 ID도 없다, manager.go). 그때는 서비스 이름으로 찾고,
 * 같은 이름이 둘이면 어느 쪽인지 모르므로 고르지 않는다.
 */
export function sentRule(rule: AlertRule, sent: Sent, names: TargetNames): AlertRule | undefined {
  if (rule.isSystem || rule.serviceId || (rule.agentId && rule.serviceKey)) return rule;
  if (rule.metric !== 'otel_metric' && rule.type !== 'log' && rule.type !== 'request') return rule.agentId ? rule : ruleOfAlert(rule, sent);
  const { serviceId: id, serviceName: name } = sent;
  const apps = rule.agentId ? [] : names.directServices.filter((app) => id ? app.id === id : app.name === name);
  const containers = names.agentServices.filter((row) => row.name === name && (!rule.agentId || row.agentId === rule.agentId)
    && (!id || id === row.agentId || id === `${row.agentId}:${name}`));
  if (apps.length + containers.length !== 1) return rule.agentId ? rule : undefined;
  return apps.length ? { ...rule, serviceId: apps[0].id } : { ...rule, agentId: containers[0].agentId, serviceKey: containers[0].key };
}

/**
 * 발송 이력의 행이 가는 곳(DESIGN.md §4.5 발송 기록 행). `row`는 장애 화면이고, 장애가 없는 알림은 대상이 알린 시각을 연 화면이다.
 * `target`은 대상 이름의 링크다. 행과 같은 곳이면 두지 않는다. 규칙이나 대상이 지워졌으면 갈 곳이 없다.
 */
export function deliveryPaths(sent: Sent, rules: AlertRule[], names: TargetNames, now: number): { row: string | null; target: string | null } {
  const rule = rules.find((item) => item.id === sent.ruleId);
  const scoped = rule && sentRule(rule, sent, names);
  let target = scoped ? alertTargetPath(scoped, names) : null;
  if (target && scoped) {
    if (ruleCategory(scoped) === 'metric' && scoped.metricName) {
      const metric = new URLSearchParams({ metric: scoped.metricName });
      if (scoped.metricUnit) metric.set('metricUnit', scoped.metricUnit);
      target += `&${metric}`;
    }
    target = withRange(target, incidentRange(sent.createdAt, now));
  }
  return sent.incidentId ? { row: `/incidents/${encodeURIComponent(sent.incidentId)}`, target } : { row: target, target: null };
}
