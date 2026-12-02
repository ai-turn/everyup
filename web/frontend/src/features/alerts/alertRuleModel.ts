// 알림 규칙 폼의 값과 규칙(검증, 권장값, 저장 형태, 미리보기 문장). 화면이 없는 순수 함수만 둔다.
import { z } from 'zod';
import type { AlertRule, NotificationChannel, TelemetrySignal } from '../../services/api';
import { SEVERITY_LABELS } from './utils/severityLabel';
import { containerLabel, directTargetLabel, type TargetNames } from './ruleDisplay';

export const ruleSchema = z.object({
    name: z.string().trim().min(1, '규칙 이름을 입력하세요'),
    ruleCategory: z.enum(['resource', 'endpoint', 'request', 'log', 'metric']),
    metric: z.enum(['cpu', 'memory', 'disk', 'http_status', 'response_time', 'cert_days_left', 'log_level', 'api_status_code', 'otel_metric', 'error_rate', 'latency_p95', 'latency_p99']),
    metricName: z.string().optional(),
    agentId: z.string().optional(),
    serviceKey: z.string().optional(),
    serviceId: z.string().optional(),
    operator: z.enum(['gt', 'gte', 'lt', 'lte', 'eq']),
    // 빈 칸은 valueAsNumber가 NaN으로 넘긴다. 숫자가 아니면 이 메시지가 나온다.
    threshold: z.number({ error: '임계값을 입력하세요' }).min(0, '0 이상으로 입력하세요'),
    duration: z.number({ error: '1~60 사이로 입력하세요' }).min(1, '1~60 사이로 입력하세요').max(60, '1~60 사이로 입력하세요'),
    severity: z.enum(['critical', 'warning', 'info']),
    // 0은 '쿨다운 없음'이 아니다: 서버는 새 규칙의 0 이하를 기본값 300초로 바꾸고(models.ToAlertRule), 평가기는 0이면 매 평가마다 다시 보낸다.
    cooldown: z.number({ error: '1~86400 사이로 입력하세요' }).min(1, '1~86400 사이로 입력하세요').max(86400, '1~86400 사이로 입력하세요'),
    channelIds: z.array(z.string()),
    // 반복 알림(업타임 규칙만): 확인될 때까지 repeatEvery분/시간마다, 최대 repeatMax회(0이면 복구될 때까지).
    repeatOn: z.boolean(),
    repeatEvery: z.number({ error: '1 이상으로 입력하세요' }).int('정수로 입력하세요').min(1, '1 이상으로 입력하세요'),
    repeatUnit: z.enum(['min', 'hour']),
    repeatMax: z.number({ error: '0~100 사이로 입력하세요' }).int('정수로 입력하세요').min(0, '0~100 사이로 입력하세요').max(100, '0~100 사이로 입력하세요'),
})
    // 교차 필드 검사는 다른 칸이 틀려도 함께 돌린다(when). 그래야 첫 제출에서 모든 인라인 오류가 한 번에 보인다.
    .refine(data => data.ruleCategory !== 'metric' || !!data.metricName?.trim(), { path: ['metricName'], message: '메트릭 이름을 입력하세요', when: () => true })
    // A window over every service at once would let one noisy service hide another.
    .refine(data => data.ruleCategory !== 'request' || !!data.serviceKey || !!data.serviceId, { path: ['serviceKey'], message: '대상을 선택하세요', when: () => true })
    // 서버와 같은 범위: 1분~24시간(models.RepeatError).
    .refine(data => !data.repeatOn || data.ruleCategory !== 'endpoint' || repeatIntervalSec(data) <= 86400, { path: ['repeatEvery'], message: '24시간 이하로 입력하세요', when: () => true });

/** 반복 주기(초). 꺼져 있으면 0. */
export function repeatIntervalSec(data: { repeatOn: boolean; repeatEvery: number; repeatUnit: 'min' | 'hour' }): number {
    return data.repeatOn ? data.repeatEvery * (data.repeatUnit === 'hour' ? 3600 : 60) : 0;
}

export type RuleFormValues = z.infer<typeof ruleSchema>;
export type RuleCategory = RuleFormValues['ruleCategory'];
export type RuleMetric = RuleFormValues['metric'];

/** 새 규칙 폼의 초기값. 대상 필터 목록의 `추가`와 메트릭 단독 보기의 `알림 추가`가 같은 통로로 넘긴다. */
export type AlertRuleFormInitial = Partial<Pick<RuleFormValues, 'ruleCategory' | 'metricName' | 'agentId' | 'serviceKey' | 'serviceId'>>;

export const CATEGORY_METRIC: Record<RuleCategory, RuleMetric> = {
    endpoint: 'http_status', request: 'error_rate', log: 'log_level', metric: 'otel_metric', resource: 'cpu',
};

/** 카테고리마다 고를 수 있는 지표. 메트릭 카테고리는 이름을 직접 입력한다. */
export const CATEGORY_METRIC_CHOICES: Record<Exclude<RuleCategory, 'metric'>, readonly RuleMetric[]> = {
    log: ['log_level', 'api_status_code'],
    request: ['error_rate', 'latency_p95', 'latency_p99'],
    endpoint: ['http_status', 'response_time', 'cert_days_left'],
    resource: ['cpu', 'memory', 'disk'],
};

export const METRIC_LABELS: Record<RuleMetric, string> = {
    cpu: 'CPU', memory: '메모리', disk: '디스크', http_status: 'HTTP 상태', response_time: '응답 시간', cert_days_left: '인증서 남은 기간', log_level: '로그 레벨',
    api_status_code: 'API 상태 코드', otel_metric: '메트릭', error_rate: '오류율', latency_p95: '응답 시간 p95', latency_p99: '응답 시간 p99',
};

/** 대상을 고르지 않았을 때 규칙이 보는 범위. 대상이 필수인 API 요청은 없다. */
export const ALL_TARGETS_LABEL: Record<Exclude<RuleCategory, 'request'>, string> = {
    log: '로그를 보내는 모든 대상', metric: '모든 대상', endpoint: '전체 업타임 대상', resource: '전체 인프라',
};

/** 서비스 대상(업타임·API 요청·로그·메트릭)인가. 인프라는 리소스를 agentId에 담는다. */
export const isServiceCategory = (category: RuleCategory) => category !== 'resource';

// 직접 연결 서비스는 그 신호를 받는 경우에만 대상 목록에 나온다.
export function directSignalFor(category: RuleCategory, metric: RuleMetric): TelemetrySignal | null {
    if (category === 'metric') return 'metrics';
    if (category === 'log') return metric === 'api_status_code' ? 'traces' : 'logs';
    if (category === 'request') return 'traces';
    return null;
}

/** 대상만 넘어온 새 규칙은 그 서비스가 받는 신호로 카테고리를 고른다. */
export function categoryForSignals(signals: readonly TelemetrySignal[]): RuleCategory {
    return signals.includes('metrics') ? 'metric' : signals.includes('traces') ? 'request' : 'log';
}

// 지표별 권장 조건. 문제가 생겼을 때 참이 되는 조건만 둔다. 평소에 참인 "정상" 조건은 늘 발동하므로 두지 않는다(A-08).
export function recommendedValues(metric: RuleMetric): { operator: RuleFormValues['operator']; threshold: number; duration?: number } {
    if (metric === 'http_status') return { operator: 'gte', threshold: 400 };
    if (metric === 'response_time') return { operator: 'gt', threshold: 3000 };
    if (metric === 'cert_days_left') return { operator: 'lte', threshold: 14 };
    if (metric === 'log_level') return { operator: 'gte', threshold: 3 };
    if (metric === 'api_status_code') return { operator: 'gte', threshold: 500 };
    // 메트릭은 공통 기본값이 없다. 임계값을 비워 두고 사용자가 정하게 한다(빈 칸이면 NaN이라 검증에 걸린다).
    if (metric === 'otel_metric') return { operator: 'gt', threshold: NaN };
    if (metric === 'error_rate') return { operator: 'gt', threshold: 5, duration: 5 };
    if (metric === 'latency_p95') return { operator: 'gt', threshold: 1000, duration: 5 };
    if (metric === 'latency_p99') return { operator: 'gt', threshold: 2000, duration: 5 };
    return { operator: 'gt', threshold: 80, duration: 3 };
}

export function initialFormValues(initial?: AlertRuleFormInitial): RuleFormValues {
    const ruleCategory = initial?.ruleCategory ?? 'endpoint';
    const metric = CATEGORY_METRIC[ruleCategory];
    const preset = recommendedValues(metric);
    return {
        name: '', ruleCategory, metric, metricName: '', agentId: '', serviceKey: '', serviceId: '',
        operator: preset.operator, threshold: preset.threshold, duration: preset.duration ?? 1,
        severity: 'warning', cooldown: 300, channelIds: [],
        repeatOn: false, repeatEvery: 10, repeatUnit: 'min', repeatMax: 6,
        ...initial,
    };
}

/** 저장된 규칙을 폼 값으로. 메트릭 규칙은 type이 service지만 업타임이 아니다. */
export function ruleToFormValues(rule: AlertRule): RuleFormValues {
    const metric = rule.metric as RuleMetric;
    const ruleCategory: RuleCategory = metric === 'otel_metric' ? 'metric'
        : rule.type === 'request' ? 'request'
        : rule.type === 'service' ? 'endpoint' : rule.type === 'log' ? 'log' : 'resource';
    return {
        name: rule.name,
        ruleCategory,
        metric,
        metricName: rule.metricName ?? '',
        agentId: rule.agentId ?? '',
        serviceKey: rule.serviceKey ?? '',
        serviceId: rule.serviceId ?? '',
        operator: rule.operator,
        threshold: rule.threshold,
        duration: rule.duration,
        severity: rule.severity,
        // 수신 즉시 평가하는 규칙(업타임·로그·메트릭)은 쿨다운을 0으로 저장한다. 0은 값이 없다는 뜻이라 ??가 아니라 ||로 기본값을 채운다.
        cooldown: rule.cooldown || 300,
        channelIds: rule.channelIds || [],
        ...repeatFields(rule.repeatInterval ?? 0, rule.repeatMax ?? 6),
    };
}

/** 저장된 반복 설정을 폼 칸으로. 시간으로 나누어떨어지면 시간 단위로 보인다. */
function repeatFields(intervalSec: number, repeatMax: number): Pick<RuleFormValues, 'repeatOn' | 'repeatEvery' | 'repeatUnit' | 'repeatMax'> {
    if (intervalSec <= 0) return { repeatOn: false, repeatEvery: 10, repeatUnit: 'min', repeatMax };
    return intervalSec % 3600 === 0
        ? { repeatOn: true, repeatEvery: intervalSec / 3600, repeatUnit: 'hour', repeatMax }
        : { repeatOn: true, repeatEvery: Math.max(1, Math.round(intervalSec / 60)), repeatUnit: 'min', repeatMax };
}

/** 폼 값을 API 저장 형태로. */
export function toRulePayload(data: RuleFormValues, customMessage: string) {
    const isEndpoint = data.ruleCategory === 'endpoint';
    const isLog = data.ruleCategory === 'log';
    const isMetric = data.ruleCategory === 'metric';
    const isRequest = data.ruleCategory === 'request';
    const scoped = isServiceCategory(data.ruleCategory);
    return {
        name: data.name,
        // metric rules share the connected-agent (service) rule type.
        type: isRequest ? 'request' as const : isLog ? 'log' as const : (isEndpoint || isMetric) ? 'service' as const : 'resource' as const,
        metric: data.metric,
        metricName: isMetric ? (data.metricName || '') : '',
        agentId: data.agentId || null,
        serviceKey: scoped ? (data.serviceKey || null) : null,
        serviceId: scoped ? (data.serviceId || null) : null,
        operator: data.operator,
        threshold: data.threshold,
        duration: data.duration,
        severity: data.severity,
        // ingest-time evals (log/endpoint/metric) are dedup-driven, cooldown 0;
        // windowed request rules re-check every minute and need the cooldown.
        cooldown: scoped && !isRequest ? 0 : data.cooldown,
        message: customMessage.trim() || '',
        channelIds: data.channelIds,
        // 반복은 업타임 규칙만 둔다(서버도 다른 종류는 거절한다). 자원·API 요청 규칙은 쿨다운마다 다시 알린다.
        repeatInterval: isEndpoint ? repeatIntervalSec(data) : 0,
        repeatMax: data.repeatMax,
    };
}

const OPERATOR_SYMBOLS: Record<string, string> = {
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
    eq: '=',
};

export function buildDefaultMessage(metric: RuleMetric, operator: RuleFormValues['operator'], threshold: number, duration: number): string {
    const opSym = OPERATOR_SYMBOLS[operator] ?? operator;
    if (metric === 'http_status') return `HTTP Status ${opSym} ${threshold} detected`;
    if (metric === 'response_time') return `Response Time ${opSym} ${threshold}ms detected`;
    if (metric === 'cert_days_left') return `TLS certificate for {service_name} expires in {value} days`;
    if (metric === 'log_level') return `Log {level}: {message}`;
    if (metric === 'api_status_code') return `{method} {path} → {status} ({duration}ms)`;
    if (metric === 'otel_metric') return `{service_name} {metric} = {value} (threshold ${opSym} {threshold})`;
    if (metric === 'error_rate' || metric === 'latency_p95' || metric === 'latency_p99') {
        const label = { error_rate: 'error rate', latency_p95: 'p95 latency', latency_p99: 'p99 latency' }[metric];
        return `{service_name}: ${label} {value} over the last ${duration}min (threshold ${opSym} {threshold})`;
    }
    const metricLabel = { cpu: 'CPU', memory: 'Memory', disk: 'Disk' }[metric] ?? metric.toUpperCase();
    return `${metricLabel} usage ${opSym} ${threshold}%, sustained for ${duration}min on {host_name}`;
}

/** 알림 메시지에 쓸 수 있는 변수. 서버의 카테고리별 메시지 렌더러를 따른다. */
export function messageVariables(category: RuleCategory, metric: RuleMetric): string[] {
    if (category === 'request') return ['{service_name}', '{value}', '{threshold}', '{duration}'];
    if (metric === 'api_status_code') return ['{service_name}', '{method}', '{path}', '{status}', '{duration}'];
    if (category === 'log') return ['{service_name}', '{level}', '{message}'];
    if (category === 'endpoint') return ['{service_name}', '{value}', '{threshold}', '{metric}'];
    return ['{host_name}', '{value}', '{threshold}', '{metric}', '{duration}'];
}

export function thresholdUnit(category: RuleCategory, metric: RuleMetric): string {
    if (metric === 'response_time' || metric === 'latency_p95' || metric === 'latency_p99') return 'ms';
    if (metric === 'cert_days_left') return '일';
    if (metric === 'http_status' || metric === 'log_level' || metric === 'api_status_code' || category === 'metric') return '';
    return '%';
}

/** 서버는 채널을 고르지 않으면 켜진 채널 전부로, 고른 채널도 켜진 것에만 보낸다. */
export function deliveredChannels(channels: NotificationChannel[], channelIds: string[]): NotificationChannel[] {
    if (channelIds.length === 0) return channels.filter(c => c.isEnabled);
    const selected = new Set(channelIds);
    return channels.filter(c => selected.has(c.id) && c.isEnabled);
}

const OPERATOR_WORDS: Record<RuleFormValues['operator'], string> = { gt: '초과', gte: '이상', lt: '미만', lte: '이하', eq: '' };
const LOG_LEVEL_NAMES = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'];

/** 미리보기 문장(§3 대안 B). 평가 방식은 카테고리의 서버 평가기를 따른다. */
export function previewSentence(values: RuleFormValues, targetLabel: string, channels: NotificationChannel[]): string {
    const { ruleCategory: category, metric, threshold, duration, operator, channelIds } = values;
    const metricLabel = category === 'metric' ? (values.metricName || '메트릭') : METRIC_LABELS[metric];
    const thresholdText = Number.isNaN(threshold) ? '?'
        : metric === 'log_level' ? (LOG_LEVEL_NAMES[threshold] ?? String(threshold))
        : `${threshold}${thresholdUnit(category, metric)}`;
    const operatorWord = OPERATOR_WORDS[operator];
    const conditionText = `${metricLabel} ${thresholdText}${operatorWord ? ` ${operatorWord}` : ''}`;
    const evaluationText = category === 'endpoint' ? `${conditionText}인 체크가 ${duration}회 연속이면`
        : category === 'request' ? `최근 ${duration}분 ${conditionText}이면`
        : category === 'resource' ? `${conditionText} 상태로 ${duration}분 지속되면`
        : `${conditionText}이면 수신 즉시`;
    const delivered = deliveredChannels(channels, channelIds);
    const channelText = channels.length === 0 ? '등록된 채널이 없어 보내지 않습니다'
        : delivered.length === 0 ? '켜진 채널이 없어 보내지 않습니다'
        : `${channelIds.length === 0 ? '켜진 채널 전체' : delivered.length === 1 ? delivered[0].name : `채널 ${delivered.length}개`}로 ${SEVERITY_LABELS[values.severity]} 알림을 보냅니다`;
    return `${targetLabel}에서 ${evaluationText} ${channelText}.`;
}

/** 미리보기 문장의 주어인 대상 이름. 대상 선택지와 같은 라벨을 쓴다. */
export function formTargetLabel(values: RuleFormValues, names: TargetNames): string {
    const { ruleCategory: category, agentId, serviceKey, serviceId } = values;
    if (category === 'resource') {
        if (!agentId) return ALL_TARGETS_LABEL.resource;
        const resource = names.infrastructureResources.find(row => row.id === agentId);
        return resource ? directTargetLabel(resource, names.servers) : names.agents.find(a => a.id === agentId)?.name ?? agentId;
    }
    const direct = category === 'endpoint'
        ? names.uptimeMonitors.find(monitor => monitor.id === serviceId)
        : names.directServices.find(service => service.id === serviceId);
    if (direct) return directTargetLabel(direct, names.servers);
    if (agentId && serviceKey) {
        const container = names.agentServices.find(s => s.agentId === agentId && s.key === serviceKey);
        return container ? containerLabel(container, names.agents, names.servers) : serviceKey;
    }
    return category === 'request' ? '대상 선택 필요' : ALL_TARGETS_LABEL[category];
}
