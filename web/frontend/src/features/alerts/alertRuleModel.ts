// 알림 규칙 폼의 값과 규칙(검증, 권장값, 저장 형태, 미리보기 문장). 화면이 없는 순수 함수만 둔다.
import { z } from 'zod';
import type { AlertRule, NotificationChannel, TelemetrySignal } from '../../services/api';
import { SEVERITY_LABELS } from './utils/severityLabel';
import { LOG_LEVEL_NAMES, containerLabel, databaseTargetLabel, directTargetLabel, type TargetNames } from './ruleDisplay';

export const ruleSchema = z.object({
    name: z.string().trim().min(1, '규칙 이름을 입력하세요'),
    ruleCategory: z.enum(['resource', 'endpoint', 'request', 'log', 'metric']),
    metric: z.enum(['cpu', 'memory', 'disk', 'disk_forecast', 'http_status', 'response_time', 'cert_days_left', 'log_level', 'api_status_code', 'otel_metric', 'error_rate', 'latency_p95', 'latency_p99', 'no_report', 'container_down', 'db_attention']),
    metricName: z.string().optional(),
    agentId: z.string().optional(),
    serviceKey: z.string().optional(),
    serviceId: z.string().optional(),
    // 고른 대상이 새 유형·지표와 맞지 않아 비워진 상태. 빈 대상은 `전체`라는 뜻이라 따로 둔다. 저장하지 않는다.
    targetUnset: z.boolean(),
    operator: z.enum(['gt', 'gte', 'lt', 'lte', 'eq']),
    // 빈 칸은 null이다(numberField). 숫자가 아니면 이 메시지가 나온다.
    threshold: z.number({ error: '임계값을 입력하세요' }).min(0, '0 이상으로 입력하세요'),
    duration: z.number({ error: '1~60 사이로 입력하세요' }).min(1, '1~60 사이로 입력하세요').max(60, '1~60 사이로 입력하세요'),
    severity: z.enum(['critical', 'warning', 'info']),
    // 0은 '쿨다운 없음'이 아니다: 서버는 새 규칙의 0 이하를 기본값 300초로 바꾸고(models.ToAlertRule), 평가기는 0이면 매 평가마다 다시 보낸다.
    cooldown: z.number({ error: '1~86400 사이로 입력하세요' }).min(1, '1~86400 사이로 입력하세요').max(86400, '1~86400 사이로 입력하세요'),
    channelIds: z.array(z.string()),
    // 반복 알림(업타임·DB 규칙만): 확인될 때까지 repeatEvery분/시간마다, 최대 repeatMax회(0이면 복구될 때까지).
    repeatOn: z.boolean(),
    repeatEvery: z.number({ error: '1 이상으로 입력하세요' }).int('정수로 입력하세요').min(1, '1 이상으로 입력하세요'),
    repeatUnit: z.enum(['min', 'hour']),
    repeatMax: z.number({ error: '0~100 사이로 입력하세요' }).int('정수로 입력하세요').min(0, '0~100 사이로 입력하세요').max(100, '0~100 사이로 입력하세요'),
})
    // 교차 필드 검사는 다른 칸이 틀려도 함께 돌린다(when). 그래야 첫 제출에서 모든 인라인 오류가 한 번에 보인다.
    .refine(data => data.ruleCategory !== 'metric' || !!data.metricName?.trim(), { path: ['metricName'], message: '메트릭 이름을 입력하세요', when: () => true })
    // A window over every service at once would let one noisy service hide another.
    .refine(data => !targetMissing(data), { path: ['serviceKey'], message: '대상을 선택하세요', when: () => true })
    // 서버와 같은 범위: 1분~24시간(models.RepeatError).
    .refine(data => !data.repeatOn || !canRepeat(data) || repeatIntervalSec(data) <= 86400, { path: ['repeatEvery'], message: '24시간 이하로 입력하세요', when: () => true })
    // 업타임의 연속 체크 횟수는 1~20이다(서버 범위). 다른 규칙의 1~60과 같은 메시지를 쓰면 21을 넣고도 이유를 알 수 없었다(alerts#29).
    .refine(data => data.ruleCategory !== 'endpoint' || !(data.duration > 20), { path: ['duration'], message: '1~20 사이로 입력하세요', when: () => true })
    // 화면이 서버를 `확인 필요`로 보는 시간(2분)보다 짧게 두지 않는다(models.MinNoReportMinutes).
    .refine(data => data.metric !== 'no_report' || !(data.duration < 2), { path: ['duration'], message: '2~60 사이로 입력하세요', when: () => true })
    // 6시간의 추이로 일주일보다 먼 일은 말할 수 없다(models.MaxForecastHours).
    .refine(data => data.metric !== 'disk_forecast' || !(data.threshold < 1 || data.threshold > 168), { path: ['threshold'], message: '1~168 사이로 입력하세요', when: () => true });

/** 끊겼는지, 멈췄는지, 실패했는지만 보는 지표. 견줄 값이 없어 연산자·임계값·쿨다운 칸이 없고 저장하는 값도 서버가 쓰지 않는다(`>= 1`, 체크 실패는 `>= 400`). */
export const isOutageMetric = (metric: string): boolean => metric === 'no_report' || metric === 'container_down' || metric === 'http_status' || metric === 'db_attention';

/** 확인될 때까지 다시 보낼 수 있는 규칙(models.RepeatError). 다른 자원·API 요청 규칙은 쿨다운마다 다시 알린다. */
export const canRepeat = ({ ruleCategory, metric }: { ruleCategory: string; metric: string }): boolean => ruleCategory === 'endpoint' || metric === 'db_attention';

/** 대상을 아직 골라야 하는가. 비워진 상태(targetUnset)는 대상이나 `전체`를 고르면 풀린다. */
export function targetMissing(data: { ruleCategory: string; targetUnset: boolean; serviceKey?: string; serviceId?: string }): boolean {
    return data.targetUnset || (data.ruleCategory === 'request' && !data.serviceKey && !data.serviceId);
}

/** 반복 주기(초). 꺼져 있으면 0. */
export function repeatIntervalSec(data: { repeatOn: boolean; repeatEvery: number | null; repeatUnit: 'min' | 'hour' }): number {
    return data.repeatOn ? (data.repeatEvery ?? 0) * (data.repeatUnit === 'hour' ? 3600 : 60) : 0;
}

/** 검증을 통과한 값. 저장(toRulePayload)은 이것만 받는다. */
export type ValidRuleValues = z.infer<typeof ruleSchema>;
type NumberField = 'threshold' | 'duration' | 'cooldown' | 'repeatEvery' | 'repeatMax';
/** 고치는 중인 값. 숫자 칸은 비어 있을 수 있다(null). */
export type RuleFormValues = Omit<ValidRuleValues, NumberField> & Record<NumberField, number | null>;

/**
 * 숫자 칸의 register 옵션: 빈 칸은 null이다. valueAsNumber는 빈 칸을 NaN으로 넘겨, 그 값을 입력에 다시 쓸 때 브라우저가 콘솔에
 * 경고하고 미리보기 문장에는 `NaN회`가 보였다.
 */
export const numberField = { setValueAs: (value: unknown) => (value === '' || value == null ? null : Number(value)) };

export type RuleCategory = RuleFormValues['ruleCategory'];
export type RuleMetric = RuleFormValues['metric'];

/** 새 규칙 폼의 초기값. 대상 필터 목록의 `추가`와 메트릭 단독 보기의 `알림 추가`가 같은 통로로 넘긴다. */
export type AlertRuleFormInitial = Partial<Pick<RuleFormValues, 'ruleCategory' | 'metricName' | 'agentId' | 'serviceKey' | 'serviceId'>>;

export const CATEGORY_METRIC: Record<RuleCategory, RuleMetric> = {
    endpoint: 'http_status', request: 'error_rate', log: 'log_level', metric: 'otel_metric', resource: 'cpu',
};

/** 유형마다 고를 수 있는 지표. 메트릭 유형은 이름을 직접 입력한다. */
export const CATEGORY_METRIC_CHOICES: Record<Exclude<RuleCategory, 'metric'>, readonly RuleMetric[]> = {
    log: ['log_level', 'api_status_code'],
    request: ['error_rate', 'latency_p95', 'latency_p99'],
    endpoint: ['http_status', 'response_time', 'cert_days_left', 'container_down'],
    resource: ['cpu', 'memory', 'disk', 'disk_forecast', 'no_report', 'db_attention'],
};

export const METRIC_LABELS: Record<RuleMetric, string> = {
    cpu: 'CPU', memory: '메모리', disk: '디스크', disk_forecast: '디스크 남은 시간', http_status: '체크 실패', response_time: '응답 시간', cert_days_left: '인증서 남은 기간', log_level: '로그 레벨',
    api_status_code: 'API 상태 코드', otel_metric: '메트릭', error_rate: '오류율', latency_p95: '응답 시간 p95', latency_p99: '응답 시간 p99',
    no_report: '수신 끊김', container_down: '컨테이너 장애', db_attention: 'DB 확인 필요',
};

/** 대상을 고르지 않았을 때 규칙이 보는 범위. 대상이 필수인 API 요청은 없다. */
const ALL_TARGETS_LABEL: Record<Exclude<RuleCategory, 'request'>, string> = {
    log: '로그를 보내는 모든 대상', metric: '모든 대상', endpoint: '모든 업타임 대상', resource: '모든 서버',
};
export const allTargetsLabel = (category: Exclude<RuleCategory, 'request'>, metric: RuleMetric): string =>
    metric === 'db_attention' ? '모든 DB' : metric === 'container_down' ? '모든 컨테이너' : ALL_TARGETS_LABEL[category];

/** 서비스 대상(업타임·API 요청·로그·메트릭)인가. 인프라는 리소스를 agentId에 담는다(DB 규칙은 서버를 agentId에, DB 하나를 serviceId에). */
export const isServiceCategory = (category: RuleCategory) => category !== 'resource';

// 직접 연결 서비스는 그 신호를 받는 경우에만 대상 목록에 나온다.
export function directSignalFor(category: RuleCategory, metric: RuleMetric): TelemetrySignal | null {
    if (category === 'metric') return 'metrics';
    if (category === 'log') return metric === 'api_status_code' ? 'traces' : 'logs';
    if (category === 'request') return 'traces';
    return null;
}

/** 지금 고른 대상을 새 유형·지표에서도 고를 수 있는가. 대상 선택지(ServiceTargetSelect)와 같은 조건이다. */
export function canKeepTarget(values: RuleFormValues, category: RuleCategory, metric: RuleMetric, names: TargetNames): boolean {
    const certOnly = metric === 'cert_days_left';
    const containerOnly = metric === 'container_down';
    const signal = directSignalFor(category, metric);
    if ((metric === 'db_attention') !== (values.metric === 'db_attention')) return false;
    // 선택지가 그대로면 이름 목록을 보지 않는다. 목록을 받지 못했어도 고른 대상을 지우지 않는다.
    if (category === values.ruleCategory && (metric === values.metric || (!certOnly && !containerOnly && signal === directSignalFor(values.ruleCategory, values.metric)))) return true;
    if (category === 'resource' || values.ruleCategory === 'resource') return false;
    if (!values.serviceId) return !!values.serviceKey && !certOnly;
    if (category === 'endpoint') return !containerOnly && names.uptimeMonitors.some(monitor => monitor.id === values.serviceId && (!certOnly || monitor.type === 'http'));
    return !!signal && !!names.directServices.find(service => service.id === values.serviceId)?.signals.includes(signal);
}

/** 대상만 넘어온 새 규칙은 그 서비스가 받는 신호로 유형을 고른다. */
export function categoryForSignals(signals: readonly TelemetrySignal[]): RuleCategory {
    return signals.includes('metrics') ? 'metric' : signals.includes('traces') ? 'request' : 'log';
}

// 지표별 권장 조건. 문제가 생겼을 때 참이 되는 조건만 둔다. 평소에 참인 "정상" 조건은 늘 발동하므로 두지 않는다(A-08).
export function recommendedValues(metric: RuleMetric): { operator: RuleFormValues['operator']; threshold: number | null; duration?: number } {
    if (metric === 'http_status') return { operator: 'gte', threshold: 400 };
    if (metric === 'response_time') return { operator: 'gt', threshold: 3000 };
    if (metric === 'cert_days_left') return { operator: 'lte', threshold: 14 };
    if (metric === 'no_report') return { operator: 'gte', threshold: 1, duration: 5 };
    if (metric === 'disk_forecast') return { operator: 'lte', threshold: 24, duration: 1 };
    if (metric === 'container_down') return { operator: 'gte', threshold: 1, duration: 3 };
    if (metric === 'db_attention') return { operator: 'gte', threshold: 1, duration: 2 };
    if (metric === 'log_level') return { operator: 'gte', threshold: 3 };
    if (metric === 'api_status_code') return { operator: 'gte', threshold: 500 };
    // 메트릭은 공통 기본값이 없다. 임계값을 비워 두고 사용자가 정하게 한다(빈 칸은 검증에 걸린다).
    if (metric === 'otel_metric') return { operator: 'gt', threshold: null };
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
        name: '', ruleCategory, metric, metricName: '', agentId: '', serviceKey: '', serviceId: '', targetUnset: false,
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
        targetUnset: false,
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
export function toRulePayload(data: ValidRuleValues, customMessage: string) {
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
        serviceId: scoped || data.metric === 'db_attention' ? (data.serviceId || null) : null,
        operator: data.operator,
        threshold: data.threshold,
        duration: data.duration,
        severity: data.severity,
        // ingest-time evals (log/endpoint/metric) are dedup-driven, cooldown 0;
        // windowed request rules re-check every minute and need the cooldown.
        cooldown: scoped && !isRequest ? 0 : data.cooldown,
        message: customMessage.trim() || '',
        channelIds: data.channelIds,
        repeatInterval: canRepeat(data) ? repeatIntervalSec(data) : 0,
        repeatMax: data.repeatMax,
    };
}

/** 알림 메시지에 쓸 수 있는 변수. 서버의 유형별 메시지 렌더러를 따른다. */
export function messageVariables(category: RuleCategory, metric: RuleMetric): string[] {
    if (category === 'request') return ['{service_name}', '{value}', '{threshold}', '{duration}'];
    if (metric === 'api_status_code') return ['{service_name}', '{method}', '{path}', '{status}', '{duration}'];
    if (category === 'log') return ['{service_name}', '{level}', '{message}'];
    if (metric === 'container_down') return ['{service_name}'];
    if (metric === 'no_report') return ['{host_name}', '{duration}'];
    if (metric === 'db_attention') return ['{db_name}', '{host_name}', '{reason}', '{duration}'];
    if (metric === 'disk_forecast') return ['{host_name}', '{disk}', '{value}', '{threshold}'];
    if (metric === 'http_status') return ['{service_name}', '{value}'];
    if (category === 'endpoint') return ['{service_name}', '{value}', '{threshold}', '{metric}'];
    return ['{host_name}', '{value}', '{threshold}', '{metric}', '{duration}'];
}

export function thresholdUnit(category: RuleCategory, metric: RuleMetric): string {
    if (metric === 'response_time' || metric === 'latency_p95' || metric === 'latency_p99') return 'ms';
    if (metric === 'cert_days_left') return '일';
    if (metric === 'disk_forecast') return '시간';
    if (metric === 'log_level' || metric === 'api_status_code' || category === 'metric' || isOutageMetric(metric)) return '';
    return '%';
}

/** 서버는 채널을 고르지 않으면 켜진 채널 전부로, 고른 채널도 켜진 것에만 보낸다. */
export function deliveredChannels(channels: NotificationChannel[], channelIds: string[]): NotificationChannel[] {
    if (channelIds.length === 0) return channels.filter(c => c.isEnabled);
    const selected = new Set(channelIds);
    return channels.filter(c => selected.has(c.id) && c.isEnabled);
}

const OPERATOR_WORDS: Record<RuleFormValues['operator'], string> = { gt: '초과', gte: '이상', lt: '미만', lte: '이하', eq: '' };

/** 미리보기 문장(§3 대안 B). 평가 방식은 유형의 서버 평가기를 따른다. */
export function previewSentence(values: RuleFormValues, targetLabel: string, channels: NotificationChannel[]): string {
    const { ruleCategory: category, metric, threshold, duration, operator, channelIds } = values;
    const metricLabel = category === 'metric' ? (values.metricName || '메트릭') : METRIC_LABELS[metric];
    // API 요청 규칙과 대상이 비워진 규칙은 대상을 골라야 한다. 대상 없이 이어 붙이면 `대상 선택 필요에서 …`처럼 문장이 깨졌다(alerts#33).
    if (targetMissing(values)) return '대상을 선택하면 조건이 여기에 표시됩니다.';
    const thresholdText = threshold === null ? '임계값'
        : metric === 'log_level' ? (LOG_LEVEL_NAMES[threshold] ?? String(threshold))
        : `${threshold}${thresholdUnit(category, metric)}`;
    const operatorWord = OPERATOR_WORDS[operator];
    const conditionText = `${metricLabel} ${thresholdText}${operatorWord ? ` ${operatorWord}` : ''}`;
    const evaluationText = metric === 'no_report' ? `${duration ?? 'N'}분 동안 데이터 수신이 없으면`
        : metric === 'db_attention' ? `확인 필요 상태가 ${duration ?? 'N'}분 지속되면`
        : metric === 'disk_forecast' ? `디스크가 가득 찰 때까지 ${thresholdText} ${operatorWord}로 남으면`
        : metric === 'container_down' ? duration === 1 ? '장애가 확인되면' : `장애가 ${duration ?? 'N'}회 연속 확인되면`
        : metric === 'http_status' ? `체크가 ${duration === 1 ? '' : `${duration ?? 'N'}회 연속 `}실패하면`
        : category === 'endpoint' ? `${conditionText}인 체크가 ${duration === 1 ? '' : `${duration ?? 'N'}회 연속 `}나오면`
        : category === 'request' ? `최근 ${duration ?? 'N'}분 ${conditionText}이면`
        : category === 'resource' ? `${conditionText} 상태가 ${duration ?? 'N'}분 지속되면`
        : `${conditionText}이면 수신 즉시`;
    const delivered = deliveredChannels(channels, channelIds);
    const channelText = channels.length === 0 ? '등록된 채널이 없어 알림을 보내지 않습니다'
        : delivered.length === 0 ? '켜진 채널이 없어 알림을 보내지 않습니다'
        // 사용자가 지은 채널 이름 뒤에는 조사를 바로 붙이지 않는다(`Ops Telegram로`). 괄호 안에 둔다.
        : `${channelIds.length === 0 ? '켜진 채널 전체' : delivered.length === 1 ? `채널 1개(${delivered[0].name})` : `채널 ${delivered.length}개`}로 ${SEVERITY_LABELS[values.severity]} 알림을 보냅니다`;
    return `${targetLabel}에서 ${evaluationText} ${channelText}.`;
}

/** 미리보기 문장의 주어인 대상 이름. 대상 선택지와 같은 라벨을 쓴다. */
export function formTargetLabel(values: RuleFormValues, names: TargetNames): string {
    const { ruleCategory: category, agentId, serviceKey, serviceId } = values;
    if (targetMissing(values)) return '대상 선택 필요';
    if (values.metric === 'db_attention' && (agentId || serviceId)) return databaseTargetLabel(values, names) ?? (serviceId || agentId || '');
    if (category === 'resource') {
        if (!agentId) return allTargetsLabel(category, values.metric);
        const resource = names.infrastructureResources.find(row => row.id === agentId);
        return resource ? directTargetLabel(resource, names.servers) : names.agents.find(a => a.id === agentId)?.name ?? agentId;
    }
    if (serviceId) {
        const direct = names.uptimeMonitors.find(monitor => monitor.id === serviceId) ?? names.directServices.find(service => service.id === serviceId);
        // 이름을 찾지 못해도 `전체`라고 하지 않는다. 저장되는 범위는 이 대상 하나다.
        return direct ? directTargetLabel(direct, names.servers) : serviceId;
    }
    if (agentId && serviceKey) {
        const container = names.agentServices.find(s => s.agentId === agentId && s.key === serviceKey);
        return container ? containerLabel(container, names.agents, names.servers) : serviceKey;
    }
    // 대상이 필수인 API 요청은 위(targetMissing)에서 끝났다.
    return category === 'request' ? '' : allTargetsLabel(category, values.metric);
}
