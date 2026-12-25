import type { AlertMetric, AlertRule } from '../../services/api';
import type { AlertRuleFormInitial } from './components/AlertRuleForm';
import { appPath, monitorPath, serverPath, type AppTab } from '../servers/serverPaths';
import { containerPath } from '../docker/dockerPaths';
import { ruleCategory, type TargetNames } from './ruleDisplay';

export type AlertTarget =
  | { kind: 'direct'; serviceId: string }
  | { kind: 'agent'; agentId: string; serviceKey: string }
  // 인프라 규칙은 리소스 id를 agentId에 담고 serviceKey를 비운다 (AlertRuleForm 인프라 대상 셀렉트).
  | { kind: 'infrastructure'; resourceId: string };

export function parseAlertTarget(params: URLSearchParams): AlertTarget | null {
  if (params.get('target') === 'direct' && params.get('serviceId')) {
    return { kind: 'direct', serviceId: params.get('serviceId')! };
  }
  if (params.get('target') === 'agent' && params.get('agentId') && params.get('serviceKey')) {
    return { kind: 'agent', agentId: params.get('agentId')!, serviceKey: params.get('serviceKey')! };
  }
  if (params.get('target') === 'infrastructure' && params.get('resourceId')) {
    return { kind: 'infrastructure', resourceId: params.get('resourceId')! };
  }
  return null;
}

export function alertRulesPath(target: AlertTarget): string {
  const params = new URLSearchParams({ tab: 'rules', target: target.kind });
  if (target.kind === 'direct') params.set('serviceId', target.serviceId);
  else if (target.kind === 'infrastructure') params.set('resourceId', target.resourceId);
  else {
    params.set('agentId', target.agentId);
    params.set('serviceKey', target.serviceKey);
  }
  return `/alerts?${params.toString()}`;
}

/** 규칙 유형마다 그 지표를 그리는 탭. 업타임은 모니터 페이지, 인프라는 서버 탭이라 따로 간다. */
const RULE_TAB: Partial<Record<ReturnType<typeof ruleCategory>, AppTab>> = { request: 'requests', metric: 'metrics', log: 'logs' };

/**
 * 규칙이 보는 차트로 가는 주소(`alertRulesPath`의 반대, DESIGN.md §4.5 알림 규칙 표). 업타임은 모니터, API 요청·메트릭·로그는
 * 앱(또는 컨테이너)의 그 탭, 인프라는 서버의 인프라 탭이다. 대상이 전체이거나 이름 목록에서 찾지 못하면(지워짐) null이다.
 */
export function alertTargetPath(rule: AlertRule, names: TargetNames): string | null {
  if (rule.isSystem) return null;
  const category = ruleCategory(rule);
  const tab = RULE_TAB[category];
  // Docker 서버는 Docker Collector와 ID가 같지만, 직접 연결 서버에 합친 Collector는 그 서버를 따른다(ADR 0012).
  const agentServer = (agentId: string) => names.agents.find((agent) => agent.id === agentId)?.serverId || agentId;
  if (category === 'resource') {
    if (!rule.agentId) return null;
    const resource = names.infrastructureResources.find((row) => row.id === rule.agentId);
    if (resource?.serverId) return serverPath(resource.serverId, 'infrastructure');
    return names.agents.some((agent) => agent.id === rule.agentId) ? serverPath(agentServer(rule.agentId), 'infrastructure') : null;
  }
  if (rule.serviceId) {
    const monitor = names.uptimeMonitors.find((row) => row.id === rule.serviceId);
    if (monitor?.serverId) return monitorPath(monitor.serverId, monitor.id);
    const app = names.directServices.find((row) => row.id === rule.serviceId);
    return app ? appPath(app.serverId, app.id, tab) : null;
  }
  if (rule.agentId && rule.serviceKey) {
    if (!names.agentServices.some((row) => row.agentId === rule.agentId && row.key === rule.serviceKey)) return null;
    return `${containerPath(agentServer(rule.agentId), rule.serviceKey)}${tab ? `?tab=${tab}` : ''}`;
  }
  // Docker 환경 전체를 보는 API 요청 규칙(API로만 만든다)은 그 서버의 API 요청 탭이다.
  if (rule.agentId && category === 'request' && names.agents.some((agent) => agent.id === rule.agentId)) return serverPath(agentServer(rule.agentId), 'api');
  return null;
}

/** 대상 필터가 걸린 목록에서 `추가`할 때 폼에 넘길 대상(A-09). 직접 연결 서비스의 카테고리는 폼이 서비스 신호를 보고 고른다. */
export function alertTargetInitial(target: AlertTarget | null): AlertRuleFormInitial {
  if (!target) return {};
  if (target.kind === 'infrastructure') return { ruleCategory: 'resource', agentId: target.resourceId };
  if (target.kind === 'agent') return { agentId: target.agentId, serviceKey: target.serviceKey };
  return { serviceId: target.serviceId };
}

/** 규칙 폼을 미리 채워 여는 링크. AlertsPage가 `new`·`metricName`을 읽어 폼을 연 뒤 URL에서 지운다. */
export function alertRuleNewPath(target: AlertTarget, initial: { category: 'metric'; metricName: string }): string {
  const params = new URLSearchParams(alertRulesPath(target).split('?')[1]);
  params.set('new', initial.category);
  params.set('metricName', initial.metricName);
  return `/alerts?${params.toString()}`;
}

export function matchesAlertTarget(rule: AlertRule, target: AlertTarget): boolean {
  if (target.kind === 'direct') return rule.serviceId === target.serviceId;
  if (target.kind === 'infrastructure') return rule.agentId === target.resourceId && !rule.serviceKey;
  return rule.agentId === target.agentId && rule.serviceKey === target.serviceKey;
}

/** 이 업타임 모니터의 장애(실패한 체크)를 알리는 규칙인가. 켜졌는지는 보지 않는다. 실패는 상태 코드 999로 판정한다(service_evaluator.go). */
export const coversOutage = (rule: AlertRule, monitorId: string): boolean =>
  rule.type === 'service' && rule.metric === 'http_status' && (rule.operator === 'gte' || rule.operator === 'gt')
  && !rule.agentId && (!rule.serviceId || rule.serviceId === monitorId);

/**
 * 대상의 차트에 기준선으로 그릴 켜진 규칙. 이 대상과 이 지표(메트릭 이름까지)를 겨눈 규칙만 고른다.
 * 대상이 없는 전체 규칙은 모든 차트에 출처 없이 같은 선을 그리므로 뺀다. includeGlobal은 전체 규칙으로도 판정하는 값(인증서 남은 날)에 쓴다.
 */
export function thresholdRules(rules: AlertRule[], target: AlertTarget, metrics: ReadonlySet<AlertMetric>, metricName?: string, includeGlobal = false): AlertRule[] {
  return rules.filter((rule) =>
    rule.isEnabled
    && metrics.has(rule.metric)
    && (metricName === undefined || rule.metricName === metricName)
    && (matchesAlertTarget(rule, target) || (includeGlobal && !rule.serviceId && !rule.agentId && !rule.serviceKey)));
}
