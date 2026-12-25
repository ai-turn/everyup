import { metricDisplayUnit } from '../../components/charts/chartTheme';
import { metricTitle } from '../metrics/metricPresentation';
// 규칙 목록(데스크톱 표·카드, 모바일 카드)이 같이 쓰는 표시 규칙.
import { useEffect, useState } from 'react';
import type { AlertTarget } from './alertTarget';
import { DOT } from '../../utils/wordBreaks';
import type { StatusTone } from '../../components/common';
import { api, type AlertRule, type NotificationStats, type AgentServiceFlat, type ConnectedAgent, type InfrastructureResource, type ObservedService, type Server, type UptimeMonitor } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';

/** 규칙 대상의 이름을 찾는 목록들. 업타임 규칙의 serviceId는 업타임 모니터일 수 있다. */
export interface TargetNames {
  agentServices: AgentServiceFlat[];
  agents: ConnectedAgent[];
  directServices: ObservedService[];
  infrastructureResources: InfrastructureResource[];
  uptimeMonitors: UptimeMonitor[];
  /** 대상의 이름 앞에 붙일 서버 이름. Docker 서버도 들어 있다(ADR 0012). */
  servers: Server[];
  /** 모든 목록을 받았는가. 하나라도 실패하면 이름이 없어도 지워졌다고 단정하지 않는다. */
  complete: boolean;
}

const EMPTY_NAMES: TargetNames = { agentServices: [], agents: [], directServices: [], infrastructureResources: [], uptimeMonitors: [], servers: [], complete: false };

/** 대상 이름 목록을 규칙 조회와 따로 받는다. 이름 하나가 실패해도 규칙 목록은 그대로 보인다(A-05). */
export function useTargetNames(): TargetNames {
  const [names, setNames] = useState<TargetNames>(EMPTY_NAMES);
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      api.getAllAgentServicesFlat(),
      api.getAgents(),
      api.getObservedServices(),
      api.getInfrastructureResources(),
      api.getUptimeMonitors(),
      api.getServers({ includeDocker: true }),
    ]).then(([agentServices, agents, directServices, infrastructureResources, uptimeMonitors, servers]) => {
      if (!active) return;
      const rows = <T,>(result: PromiseSettledResult<T[] | null | undefined>): T[] => result.status === 'fulfilled' ? result.value ?? [] : [];
      setNames({
        agentServices: rows(agentServices),
        agents: rows(agents),
        directServices: rows(directServices),
        infrastructureResources: rows(infrastructureResources),
        uptimeMonitors: rows(uptimeMonitors),
        servers: rows(servers),
        // 서버 이름은 대상이 있는지와 관계없다. 서버 목록만 실패하면 이름 앞의 서버가 빠질 뿐이다.
        complete: [agentServices, agents, directServices, infrastructureResources, uptimeMonitors].every(result => result.status === 'fulfilled'),
      });
    });
    return () => { active = false; };
  }, []);
  return names;
}

/**
 * 서버의 대상(모니터, 앱, 인프라 리소스)의 라벨: `서버 이름 / 대상 이름`. 서버를 찾지 못하면 대상 이름만 쓴다.
 * 대상 이름이 서버 이름과 같으면(Docker 호스트의 인프라처럼) 서버 이름만 쓴다(개요와 같다).
 */
export function directTargetLabel(target: { name: string; serverId?: string }, servers: Server[]): string {
  const server = servers.find(row => row.id === target.serverId);
  return server && server.name !== target.name ? `${server.name} / ${target.name}` : target.name;
}

/**
 * 컨테이너(Docker 서비스)의 라벨: `서버 이름 / 컨테이너 이름`. 서버는 Docker Collector가 속한 서버다(ADR 0012).
 * 서버를 찾지 못하면 Docker Collector 이름을 쓴다(만들 때 서버와 같은 이름이다).
 */
export function containerLabel(service: AgentServiceFlat, agents: ConnectedAgent[], servers: Server[]): string {
  const serverId = agents.find(agent => agent.id === service.agentId)?.serverId || service.agentId;
  return `${servers.find(row => row.id === serverId)?.name ?? service.agentName} / ${service.name}`;
}

/** 서버 화면 쪽 대상(앱, 모니터)을 ID로 찾아 라벨을 만든다. */
function directName(id: string, names: TargetNames): string | undefined {
  const target = names.directServices.find(service => service.id === id) ?? names.uptimeMonitors.find(monitor => monitor.id === id);
  return target && directTargetLabel(target, names.servers);
}

// Docker 호스트의 리소스도 그 Docker 서버에 속한다(ADR 0012). 이름이 서버와 같아 서버 이름만 남는다.
function infrastructureName(id: string, names: TargetNames): string | undefined {
  const resource = names.infrastructureResources.find(row => row.id === id);
  return resource && directTargetLabel(resource, names.servers);
}

/** 규칙 대상의 표시. 이름을 찾지 못하면 `missingId`에 내부 ID를 둔다 — 화면은 설명 뒤에 흐린 글자로 붙인다. */
export interface TargetParts {
  label: string;
  missingId?: string;
}

// 이름을 찾지 못하면 지워진 대상이다. 이름 목록을 다 받지 못했을 때는 지워졌는지 모르므로 그렇게 말한다.
// 내부 ID만 맨 글자로 보이면 무엇인지 읽히지 않았다(UI/UX 점검 A2).
function missingTarget(id: string, names: TargetNames): TargetParts {
  return { label: names.complete ? '삭제된 대상' : '이름을 불러오지 못한 대상', missingId: id };
}

const found = (label: string | undefined): TargetParts | undefined => label === undefined ? undefined : { label };

/** 검색·정렬·툴팁처럼 글자 하나가 필요한 자리의 대상 이름. ID는 괄호로 붙인다. */
export function joinTargetParts({ label, missingId }: TargetParts): string {
  return missingId ? `${label} (${missingId})` : label;
}

export function targetLabel(rule: AlertRule, names: TargetNames): string {
  return joinTargetParts(targetParts(rule, names));
}

export function targetParts(rule: AlertRule, names: TargetNames): TargetParts {
  const { agentServices, agents } = names;
  // 시스템 규칙(EveryUp 시작 알림)은 인프라가 아니라 EveryUp 자신을 본다.
  if (rule.isSystem) return { label: 'EveryUp' };
  if (rule.type === 'service' || rule.type === 'log' || rule.type === 'request') {
    if (rule.serviceId) return found(directName(rule.serviceId, names)) ?? missingTarget(rule.serviceId, names);
    if (rule.agentId && rule.serviceKey) {
      const svc = agentServices.find(s => s.agentId === rule.agentId && s.key === rule.serviceKey);
      return svc ? { label: containerLabel(svc, agents, names.servers) } : missingTarget(rule.serviceKey, names);
    }
    // Request rules can also watch a whole Docker environment (API-created).
    if (rule.type === 'request' && rule.agentId) return found(agents.find(a => a.id === rule.agentId)?.name) ?? missingTarget(rule.agentId, names);
    return { label: rule.type === 'log' ? '로그를 보내는 모든 대상' : rule.metric === 'otel_metric' ? '모든 대상' : rule.metric === 'container_down' ? '모든 컨테이너' : '전체 업타임 대상' };
  }
  if (rule.agentId) return found(infrastructureName(rule.agentId, names) ?? agents.find(a => a.id === rule.agentId)?.name) ?? missingTarget(rule.agentId, names);
  return { label: rule.metric === 'no_report' ? '모든 서버' : '전체 인프라' };
}

/** 대상을 정하지 않은 규칙이 보낸 알림의 실제 대상 하나로 좁힌 규칙. 규칙에 대상이 있거나 응답에 ID가 없으면 undefined다. */
export function ruleOfAlert(rule: AlertRule, sent: { hostId?: string; serviceId?: string }): AlertRule | undefined {
  if (rule.isSystem || rule.serviceId || rule.agentId) return undefined;
  if (sent.hostId) return { ...rule, agentId: sent.hostId };
  if (!sent.serviceId) return undefined;
  // 컨테이너의 ID는 `Docker Collector ID/컨테이너 키`다(백엔드 EvaluateAgent).
  const cut = sent.serviceId.indexOf('/');
  return cut < 0 ? { ...rule, serviceId: sent.serviceId } : { ...rule, agentId: sent.serviceId.slice(0, cut), serviceKey: sent.serviceId.slice(cut + 1) };
}

/** 대상 필터 줄의 이름. */
export function alertTargetName(target: AlertTarget, names: TargetNames): string {
  if (target.kind === 'direct') {
    return directName(target.serviceId, names) ?? joinTargetParts(missingTarget(target.serviceId, names));
  }
  if (target.kind === 'infrastructure') {
    return infrastructureName(target.resourceId, names) ?? joinTargetParts(missingTarget(target.resourceId, names));
  }
  const service = names.agentServices.find(item => item.agentId === target.agentId && item.key === target.serviceKey);
  return service ? containerLabel(service, names.agents, names.servers) : joinTargetParts(missingTarget(target.serviceKey, names));
}

// ─── 조건 문구 ──────────────────────────────────────────────────────────────

export const SEVERITY_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2 };

const ENDPOINT_METRICS = new Set(['http_status', 'response_time', 'cert_days_left']);

const OPERATOR_SYMBOLS: Record<string, string> = {
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  eq: '=',
};

export type CategoryKey = 'all' | 'endpoint' | 'request' | 'log' | 'metric' | 'resource' | 'system';

export function ruleCategory(rule: AlertRule): Exclude<CategoryKey, 'all'> {
  if (rule.isSystem) return 'system';
  // 메트릭 규칙은 type이 service지만 업타임이 아니다 — metric으로 가른다.
  if (rule.metric === 'otel_metric') return 'metric';
  if (rule.type === 'service') return 'endpoint';
  if (rule.type === 'request') return 'request';
  if (rule.type === 'log') return 'log';
  return 'resource';
}

const CATEGORY_LABELS: Record<Exclude<CategoryKey, 'all'>, string> = {
  endpoint: '업타임',
  request: 'API 요청',
  log: '로그',
  metric: '메트릭',
  resource: '인프라',
  system: '시스템',
};

const METRIC_LABELS: Record<string, string> = {
  cpu: 'CPU',
  memory: '메모리',
  disk: '디스크',
  status_change: '상태 변경',
  http_status: 'HTTP 상태',
  response_time: '응답 시간',
  cert_days_left: '인증서 남은 기간',
  log_level: '로그 레벨',
  api_status_code: 'API 상태',
  error_rate: '오류율',
  latency_p95: '응답 시간 p95',
  latency_p99: '응답 시간 p99',
  no_report: '보고 끊김',
  container_down: '컨테이너 중지',
};

// 연산자별 서술어. 없는 연산자는 기호 표기로 폴백한다.
export const OPERATOR_WORDS: Record<string, string> = {
  gt: '초과',
  gte: '이상',
  lt: '미만',
  lte: '이하',
  eq: '같음',
};

/** 시스템 규칙의 보조 줄. 데스크톱 표·카드와 모바일이 같은 말을 쓴다(alerts#50). */
export const SYSTEM_RULE_HINT = '메시지와 채널만 바꿀 수 있습니다';

export function categoryLabel(category: Exclude<CategoryKey, 'all'>): string {
  return CATEGORY_LABELS[category];
}

/** 규칙 유형 칩(DESIGN.md §4.1 FilterChips). 데스크톱 표와 모바일 목록이 같은 순서·개수를 쓴다. 0건인 유형도 자리를 지킨다. */
export const RULE_CATEGORIES = Object.keys(CATEGORY_LABELS) as Exclude<CategoryKey, 'all'>[];
export type RuleStatus = 'firing' | 'quiet' | 'off';
export const ruleStatus = (rule: AlertRule): RuleStatus => !rule.isEnabled ? 'off' : rule.firingSince ? 'firing' : 'quiet';
export const ruleStatusOptions = (rules: AlertRule[]) => ([
  // 행·탭과 같은 판정이다: 심각 규칙이 발동했을 때만 장애 모양이고, 경고뿐이면 확인 필요다(DESIGN.md §4.13).
  { value: 'firing', label: '발동 중', tone: rules.some((rule) => ruleStatus(rule) === 'firing' && rule.severity === 'critical') ? 'error' : 'warn' },
  { value: 'quiet', label: '조용함', tone: 'healthy' },
  { value: 'off', label: '꺼짐', tone: 'idle' },
] as const).map((option) => ({ ...option, count: rules.filter((rule) => ruleStatus(rule) === option.value).length }));

export const categoryChipOptions = (rules: AlertRule[]) => RULE_CATEGORIES.map((value) => ({
  value, label: CATEGORY_LABELS[value], count: rules.filter((rule) => ruleCategory(rule) === value).length,
}));

/**
 * 규칙 목록의 기본 순서(DESIGN.md §4.5 알림 규칙 표): 발동 중 → 최근에 발동한 것 → 심각도 → 증상(업타임·API 요청) → 원인(로그·메트릭·인프라) → 이름.
 * 유형 순서는 `CATEGORY_LABELS`의 키 순서가 곧 증상 → 원인이다. 데스크톱 표·카드와 모바일 목록이 같이 쓴다.
 */
export function compareRuleStatus(a: AlertRule, b: AlertRule): number {
  const recent = (rule: AlertRule) => Date.parse((rule.isEnabled ? rule.firingSince : undefined) ?? rule.lastTriggeredAt ?? '') || 0;
  const firing = (rule: AlertRule) => Number(ruleStatus(rule) === 'firing');
  return firing(b) - firing(a)
    || recent(b) - recent(a)
    || compareRuleSeverity(a, b)
    || a.name.localeCompare(b.name);
}

/** 심각도 순, 같은 심각도 안에서는 증상 규칙이 먼저다(심각도 정렬의 동점 기준). */
export function compareRuleSeverity(a: AlertRule, b: AlertRule): number {
  return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || RULE_CATEGORIES.indexOf(ruleCategory(a)) - RULE_CATEGORIES.indexOf(ruleCategory(b));
}

function metricLabel(metric: string): string {
  return METRIC_LABELS[metric] ?? metric;
}

function thresholdValue(rule: AlertRule): string {
  const unit = rule.metric === 'cert_days_left' ? '일' : rule.metric === 'response_time' || rule.metric === 'latency_p95' || rule.metric === 'latency_p99' ? 'ms' : ENDPOINT_METRICS.has(rule.metric) || rule.metric === 'log_level' || rule.metric === 'api_status_code' ? '' : '%';
  return withUnit(String(rule.threshold), unit);
}

// 로그 레벨은 숫자로 저장된다(0 trace … 4 error). 화면에는 이름으로 쓴다(A-18). 이름은 로그 행·필터와 같은 소문자다
// (DESIGN §1.5, 2026-12-20). 규칙 목록·폼의 선택지·미리보기 문장이 이 목록 하나를 쓴다. 저장 값(숫자)은 그대로다.
export const LOG_LEVEL_NAMES = ['trace', 'debug', 'info', 'warn', 'error'];

function conditionExpr(rule: AlertRule): string {
  if (rule.metric === 'log_level') {
    const level = LOG_LEVEL_NAMES[rule.threshold] ?? String(rule.threshold);
    return rule.operator === 'eq' ? `${level} 로그` : `${level} ${OPERATOR_WORDS[rule.operator] ?? rule.operator}`;
  }
  const metric = metricLabel(rule.metric);
  // 끊겼는지, 멈췄는지만 보는 지표라 견주는 값이 없다.
  if (rule.metric === 'no_report' || rule.metric === 'container_down') return metric;
  const value = thresholdValue(rule);
  const word = OPERATOR_WORDS[rule.operator];
  if (word) return `${metric} ${value} ${word}`;
  return `${metric} ${OPERATOR_SYMBOLS[rule.operator] ?? rule.operator} ${value}`;
}

function formatMinutes(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) {
    return `${minutes / 60}시간`;
  }
  return `${minutes}분`;
}

function formatSeconds(seconds: number): string {
  if (seconds >= 3600 && seconds % 3600 === 0) {
    return `${seconds / 3600}시간`;
  }
  if (seconds >= 60 && seconds % 60 === 0) {
    return `${seconds / 60}분`;
  }
  return `${seconds}초`;
}

export function evaluationSummary(rule: AlertRule): string {
  if (rule.metric === 'otel_metric') {
    return [rule.metricName, '메트릭을 수신할 때마다 평가', '같은 시리즈는 일정 시간에 한 번만 발송'].filter(Boolean).join(DOT);
  }
  if (rule.type === 'service') {
    return '체크할 때마다 평가';
  }
  if (rule.type === 'log') {
    return 'API 요청·로그를 수신할 때마다 평가';
  }
  if (rule.type === 'request') {
    return `최근 ${formatMinutes(rule.duration)} 구간을 1분마다 평가${DOT}${formatSeconds(rule.cooldown)} 쿨다운`;
  }
  if (rule.isSystem) {
    return '시스템에서 자동 평가';
  }
  if (rule.metric === 'no_report') {
    return `${formatMinutes(rule.duration)} 동안 보고가 없으면 한 번 발송`;
  }
  return `${formatMinutes(rule.duration)} 동안 지속${DOT}${formatSeconds(rule.cooldown)} 쿨다운`;
}

export function compactTrigger(rule: AlertRule): string {
  if (rule.isSystem) {
    return '시스템에서 자동 평가';
  }
  if (rule.metric === 'otel_metric') {
    const name = rule.metricName ? metricTitle({ metricName: rule.metricName }, rule.metricName) : '메트릭';
    const { unit, factor } = metricDisplayUnit(rule.metricUnit ?? '', Math.abs(rule.threshold));
    const value = (rule.threshold * factor).toLocaleString('ko-KR', { maximumSignificantDigits: 15 });
    return `${name} ${OPERATOR_SYMBOLS[rule.operator] ?? rule.operator} ${withUnit(value, unit)}${DOT}수신 즉시`;
  }
  if (rule.type === 'log') {
    return `${conditionExpr(rule)}${DOT}수신 즉시`;
  }
  if (rule.type === 'request') {
    return `${conditionExpr(rule)}${DOT}최근 ${formatMinutes(rule.duration)}`;
  }
  if (rule.type === 'service') {
    return `${conditionExpr(rule)}${DOT}${rule.duration}회 연속`;
  }
  return `${conditionExpr(rule)}${DOT}${formatMinutes(rule.duration)} 지속`;
}

/**
 * 탭의 개수는 화면에 숫자로 그리지 않고 접근 가능한 이름에만 담는다(DESIGN.md §4.6): 탭 옆 숫자가 오류 건수로 읽힌다.
 * 조회에 실패한 탭은 0개가 아니라 확인 불가다(H5). 읽는 중에는 아무것도 붙이지 않는다.
 */
export function tabCountDetail(count: number | undefined, failed: boolean): string | undefined {
  if (failed) return ', 확인 불가';
  return count === undefined ? undefined : `, ${count.toLocaleString('ko-KR')}개`;
}

// ─── 발송 이력 ──────────────────────────────────────────────────────────────

// 발송 상태는 StatusLight로 보인다. 라벨은 상태색으로 칠하지 않는다(DESIGN §5.1).
// 대기는 아직 보내지 않은 것이지 문제가 아니라 확인 필요(warn)가 아니라 대기 모양이다(§5.1, alerts#10).
const HISTORY_STATUS: Record<string, { tone: StatusTone; label: string }> = {
  // 요약 칸(`성공 (7일)`)과 같은 말이다. `발송`이면 같은 29건이 두 이름으로 보였다.
  sent: { tone: 'healthy', label: '성공' },
  failed: { tone: 'error', label: '실패' },
  pending: { tone: 'idle', label: '대기' },
};

export function historyStatus(status: string): { tone: StatusTone; label: string } {
  return HISTORY_STATUS[status] ?? { tone: 'idle', label: status };
}

// 7일 발송 요약 수치. 성공률의 상태(95% 이상 정상, 80% 이상 확인 필요, 그 아래 장애)는 수치 옆 상태 모양과 글자색이 말한다.
// 예전에는 이름 없는 48px 막대의 색이 말했고 뜻은 툴팁에만 있었다(2026-12-18).
// 보낸 것이 없으면 성공률은 없다(null): 0%는 "모두 실패"로 읽힌다(alerts#20).
export function summarize(stats: NotificationStats | null) {
  const totalSent = stats?.totalSent ?? 0;
  const totalFailed = stats?.totalFailed ?? 0;
  const successRate = stats && totalSent + totalFailed > 0 ? Math.round(stats.successRate) : null;
  const rateTone: StatusTone | null = successRate == null ? null
    : successRate >= 95 ? 'healthy'
    : successRate >= 80 ? 'warn'
    : 'error';
  return { totalSent, totalFailed, successRate, rateTone };
}
