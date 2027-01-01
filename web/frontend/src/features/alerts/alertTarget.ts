import type { AlertMetric, AlertRule } from '../../services/api';
import type { AlertRuleFormInitial } from './components/AlertRuleForm';
import { appPath, databasePath, monitorPath, serverPath, type AppTab } from '../servers/serverPaths';
import { containerPath } from '../docker/dockerPaths';
import { ruleCategory, type TargetNames } from './ruleDisplay';

export type AlertTarget =
  // 앱. 규칙은 앱과 모니터를 모두 serviceId로 가리키지만, 전체 대상 규칙은 둘에 다르게 적용된다(ruleAppliesTo).
  | { kind: 'direct'; serviceId: string }
  | { kind: 'monitor'; serviceId: string }
  | { kind: 'agent'; agentId: string; serviceKey: string }
  // 인프라 규칙은 리소스 id를 agentId에 담고 serviceKey를 비운다 (AlertRuleForm 인프라 대상 셀렉트).
  | { kind: 'infrastructure'; resourceId: string };

export function parseAlertTarget(params: URLSearchParams): AlertTarget | null {
  const kind = params.get('target');
  if ((kind === 'direct' || kind === 'monitor') && params.get('serviceId')) {
    return { kind, serviceId: params.get('serviceId')! };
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
  if (target.kind === 'direct' || target.kind === 'monitor') params.set('serviceId', target.serviceId);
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
  if (rule.metric === 'db_attention') {
    const db = names.databases.find((row) => row.id === rule.serviceId);
    if (db) return databasePath(db.serverId, db.id);
    return !rule.serviceId && names.servers.some((row) => row.id === rule.agentId) ? serverPath(rule.agentId!, 'databases') : null;
  }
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

/** 대상 필터가 걸린 목록에서 `추가`할 때 폼에 넘길 대상(A-09). 직접 연결 서비스의 유형은 폼이 서비스 신호를 보고 고른다. */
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

/** 이 대상 하나를 겨눈 규칙인가. 전체 대상 규칙은 들어가지 않는다(차트 기준선, 대상과 함께 지워질 규칙의 수). */
export function matchesAlertTarget(rule: AlertRule, target: AlertTarget): boolean {
  if (rule.metric === 'db_attention') return false; // agentId가 서버의 ID다
  if (target.kind === 'direct' || target.kind === 'monitor') return rule.serviceId === target.serviceId;
  if (target.kind === 'infrastructure') return rule.agentId === target.resourceId && !rule.serviceKey;
  return rule.agentId === target.agentId && rule.serviceKey === target.serviceKey;
}

/**
 * 백엔드가 이 대상에 평가하는 규칙인가. 대상을 겨눈 규칙에 전체 대상 규칙과 Docker 서버 전체를 보는 규칙을 더한다.
 * 범위는 `repository_alert_rule.go`의 GetEnabled… 조회와 같아야 한다. 켜졌는지는 보지 않는다.
 */
export function ruleAppliesTo(rule: AlertRule, target: AlertTarget): boolean {
  if (rule.isSystem) return false;
  if (matchesAlertTarget(rule, target)) return true;
  const category = ruleCategory(rule);
  if (target.kind === 'agent' && rule.agentId === target.agentId && !rule.serviceKey) return category === 'request' || category === 'log' || category === 'metric';
  if (rule.serviceId || rule.agentId) return false;
  if (target.kind === 'infrastructure') return category === 'resource' && rule.metric !== 'db_attention';
  // API 요청 규칙은 대상이 있어야 평가한다.
  if (category === 'log' || category === 'metric') return target.kind !== 'monitor';
  if (category !== 'endpoint') return false;
  // 업타임 규칙은 모니터와 컨테이너에만 적용된다. 컨테이너에는 인증서가 없고, 모니터에는 컨테이너 장애가 없다.
  return target.kind === 'monitor' ? rule.metric !== 'container_down' : target.kind === 'agent' && rule.metric !== 'cert_days_left';
}

/** 이 업타임 모니터의 장애(실패한 체크)를 알리는 규칙인가. 켜졌는지는 보지 않는다. */
export const coversOutage = (rule: AlertRule, monitorId: string): boolean =>
  rule.type === 'service' && rule.metric === 'http_status' && !rule.agentId && (!rule.serviceId || rule.serviceId === monitorId);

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
