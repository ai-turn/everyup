import { describe, expect, it } from 'vitest';
import type { AlertRule, NotificationChannel } from '../../services/api';
import {
    recommendedValues,
    canKeepTarget, categoryForSignals, deliveredChannels, directSignalFor, formTargetLabel, initialFormValues, isOutageMetric, messageVariables, numberField,
    previewSentence, ruleSchema, ruleToFormValues, thresholdUnit, toRulePayload, type RuleFormValues, type ValidRuleValues,
} from './alertRuleModel';
import type { TargetNames } from './ruleDisplay';

const values = (patch: Partial<RuleFormValues> = {}): RuleFormValues => ({ ...initialFormValues(), name: 'r', ...patch });

const channel = (id: string, isEnabled = true): NotificationChannel =>
    ({ id, name: `ch-${id}`, type: 'slack', config: '{}', isEnabled, createdAt: '' });

const noNames: TargetNames = { agentServices: [], agents: [], directServices: [], infrastructureResources: [], uptimeMonitors: [], databases: [], servers: [], complete: true };

const payloadOf = (input: RuleFormValues, message = '') => toRulePayload(input as ValidRuleValues, message);

const issuesOf = (input: RuleFormValues) => {
    const result = ruleSchema.safeParse(input);
    return result.success ? {} : Object.fromEntries(result.error.issues.map(i => [i.path.join('.'), i.message]));
};

describe('ruleSchema', () => {
    it('accepts the default form once it has a name', () => {
        expect(issuesOf(values())).toEqual({});
    });

    it('reports cross-field errors together with field errors on the first submit', () => {
        const issues = issuesOf(values({ name: ' ', ruleCategory: 'metric', metric: 'otel_metric', metricName: '  ' }));
        expect(issues).toMatchObject({ name: '규칙 이름을 입력하세요', metricName: '메트릭 이름을 입력하세요' });
    });

    it('requires a target for request rules, but either key or id is enough', () => {
        const request = { ruleCategory: 'request' as const, metric: 'error_rate' as const };
        expect(issuesOf(values(request))).toEqual({ serviceKey: '대상을 선택하세요' });
        expect(issuesOf(values({ ...request, serviceId: 'svc' }))).toEqual({});
        expect(issuesOf(values({ ...request, serviceKey: 'web' }))).toEqual({});
    });

    it('treats an empty number input as missing', () => {
        expect(issuesOf(values({ threshold: null }))).toEqual({ threshold: '임계값을 입력하세요' });
    });

    it('bounds duration and cooldown', () => {
        expect(Object.keys(issuesOf(values({ duration: 0, cooldown: 86401 })))).toEqual(['duration', 'cooldown']);
        expect(issuesOf(values({ ruleCategory: 'resource', metric: 'cpu', duration: 60, cooldown: 1 }))).toEqual({});
        // 업타임의 연속 체크 횟수는 1~20이다.
        expect(issuesOf(values({ duration: 21 }))).toEqual({ duration: '1~20 사이로 입력하세요' });
    });

    // 0 looks like "no cooldown", but the server turns it into 300s on create and re-alerts every evaluation on update.
    it('rejects a zero cooldown', () => {
        expect(issuesOf(values({ cooldown: 0 }))).toEqual({ cooldown: '1~86400 사이로 입력하세요' });
    });
});

describe('initialFormValues', () => {
    it('starts as an uptime rule with the recommended condition', () => {
        expect(initialFormValues()).toMatchObject({ ruleCategory: 'endpoint', metric: 'http_status', operator: 'gte', threshold: 400, duration: 1, cooldown: 300 });
    });

    // 빈 숫자 칸이 NaN이면 입력에 다시 쓸 때 브라우저가 경고하고 미리보기에 `NaN회`가 보였다.
    it('reads an empty number input as null, never NaN', () => {
        expect(numberField.setValueAs('')).toBeNull();
        expect(numberField.setValueAs('0')).toBe(0);
        expect(previewSentence(values({ duration: null }), 'T', [])).not.toContain('NaN');
    });

    it('leaves the metric threshold empty so the user has to choose one', () => {
        const form = initialFormValues({ ruleCategory: 'metric', metricName: 'queue_depth' });
        expect(form.metric).toBe('otel_metric');
        expect(form.threshold).toBeNull();
        expect(form.metricName).toBe('queue_depth');
    });

    it('uses the windowed defaults for request rules', () => {
        expect(initialFormValues({ ruleCategory: 'request' })).toMatchObject({ metric: 'error_rate', threshold: 5, duration: 5 });
    });
});

describe('toRulePayload', () => {
    it('stores metric rules as service rules and keeps the metric name', () => {
        const payload = payloadOf(values({ ruleCategory: 'metric', metric: 'otel_metric', metricName: 'q' }), '');
        expect(payload).toMatchObject({ type: 'service', metricName: 'q', cooldown: 0 });
    });

    it('drops service scope and metric name from infrastructure rules', () => {
        const payload = payloadOf(values({ ruleCategory: 'resource', metric: 'cpu', agentId: 'res-1', serviceKey: 'stale', serviceId: 'stale', metricName: 'stale', cooldown: 600 }), '');
        expect(payload).toMatchObject({ type: 'resource', agentId: 'res-1', serviceKey: null, serviceId: null, metricName: '', cooldown: 600 });
    });

    it('zeroes the cooldown only for ingest-time rules', () => {
        const cooldown = (patch: Partial<RuleFormValues>) => payloadOf(values({ cooldown: 900, serviceId: 's', ...patch }), '').cooldown;
        expect(cooldown({ ruleCategory: 'endpoint' })).toBe(0);
        expect(cooldown({ ruleCategory: 'log', metric: 'log_level' })).toBe(0);
        expect(cooldown({ ruleCategory: 'request', metric: 'error_rate' })).toBe(900);
        expect(cooldown({ ruleCategory: 'resource', metric: 'cpu' })).toBe(900);
    });

    it('sends empty ids as null and trims the custom message', () => {
        expect(payloadOf(values(), '  hi  ')).toMatchObject({ agentId: null, serviceKey: null, serviceId: null, message: 'hi' });
    });

    it('reopens an ingest-time rule (stored cooldown 0) with a cooldown the form accepts', () => {
        const saved = { ...payloadOf(values({ ruleCategory: 'endpoint' }), ''), id: '1', isEnabled: true, isSystem: false, createdAt: '', updatedAt: '' } as AlertRule;
        expect(saved.cooldown).toBe(0);
        const form = ruleToFormValues(saved);
        expect(form.cooldown).toBe(300);
        expect(issuesOf({ ...form, ruleCategory: 'resource', metric: 'cpu' })).toEqual({});
    });

    it('round-trips every category through the saved form', () => {
        const cases: Partial<RuleFormValues>[] = [
            { ruleCategory: 'endpoint', metric: 'response_time' },
            { ruleCategory: 'request', metric: 'latency_p95', serviceId: 's' },
            { ruleCategory: 'log', metric: 'api_status_code' },
            { ruleCategory: 'metric', metric: 'otel_metric', metricName: 'q' },
            { ruleCategory: 'resource', metric: 'disk' },
        ];
        for (const patch of cases) {
            const saved = { ...payloadOf(values(patch), ''), id: '1', isEnabled: true, isSystem: false, createdAt: '', updatedAt: '' } as AlertRule;
            expect(ruleToFormValues(saved)).toMatchObject({ ruleCategory: patch.ruleCategory, metric: patch.metric });
        }
    });
});

describe('signals', () => {
    it('picks the signal a direct service must send for the rule', () => {
        expect(directSignalFor('log', 'log_level')).toBe('logs');
        expect(directSignalFor('log', 'api_status_code')).toBe('traces');
        expect(directSignalFor('endpoint', 'http_status')).toBeNull();
    });

    it('prefers metrics, then traces, then logs for a new rule on a service', () => {
        expect(categoryForSignals(['logs', 'traces', 'metrics'])).toBe('metric');
        expect(categoryForSignals(['logs', 'traces'])).toBe('request');
        expect(categoryForSignals([])).toBe('log');
    });
});

// 빈 대상은 `전체`로 저장된다. 고른 대상이 새 선택과 맞지 않을 때 비우기만 하면 규칙의 범위가 모르게 커졌다.
describe('a target that no longer fits', () => {
    const names = {
        ...noNames,
        uptimeMonitors: [{ id: 'web', type: 'http' }, { id: 'db', type: 'tcp' }, { id: 'gw', type: 'icmp' }],
        directServices: [{ id: 'app', signals: ['logs'] }],
    } as unknown as TargetNames;
    const container = { agentId: 'a1', serviceKey: 'api' };

    it('keeps only HTTP monitors for certificate rules', () => {
        const keeps = (patch: Partial<RuleFormValues>) => canKeepTarget(values(patch), 'endpoint', 'cert_days_left', names);
        expect(keeps({ serviceId: 'web' })).toBe(true);
        expect(keeps({ serviceId: 'db' })).toBe(false);
        expect(keeps({ serviceId: 'gw' })).toBe(false);
        expect(keeps(container)).toBe(false);
    });

    it('follows the target across categories', () => {
        expect(canKeepTarget(values(container), 'log', 'log_level', names)).toBe(true);
        expect(canKeepTarget(values(container), 'resource', 'cpu', names)).toBe(false);
        expect(canKeepTarget(values({ ruleCategory: 'resource', metric: 'cpu', agentId: 'host' }), 'endpoint', 'http_status', names)).toBe(false);
        expect(canKeepTarget(values({ serviceId: 'web' }), 'log', 'log_level', names)).toBe(false);
        // 로그만 보내는 앱은 API 상태 코드 규칙의 대상이 아니다.
        expect(canKeepTarget(values({ ruleCategory: 'log', metric: 'log_level', serviceId: 'app' }), 'log', 'api_status_code', names)).toBe(false);
    });

    it('keeps the target when the choices stay the same, even without the name lists', () => {
        expect(canKeepTarget(values({ serviceId: 'db' }), 'endpoint', 'response_time', noNames)).toBe(true);
        expect(canKeepTarget(values({ ruleCategory: 'resource', metric: 'cpu', agentId: 'host' }), 'resource', 'disk', noNames)).toBe(true);
    });

    it('blocks saving and never reads as the whole scope until a target is chosen', () => {
        for (const patch of [{}, { ruleCategory: 'resource', metric: 'cpu' }, { ruleCategory: 'log', metric: 'log_level' }] as Partial<RuleFormValues>[]) {
            const unset = values({ ...patch, targetUnset: true });
            expect(issuesOf(unset)).toEqual({ serviceKey: '대상을 선택하세요' });
            expect(formTargetLabel(unset, names)).toBe('대상 선택 필요');
            expect(previewSentence(unset, formTargetLabel(unset, names), [])).toBe('대상을 선택하면 조건이 여기에 표시됩니다.');
            expect(issuesOf(values(patch))).toEqual({});
        }
        expect(payloadOf(values())).not.toHaveProperty('targetUnset');
    });
});

describe('deliveredChannels', () => {
    const channels = [channel('a'), channel('b', false), channel('c')];

    it('sends to every enabled channel when none is selected', () => {
        expect(deliveredChannels(channels, []).map(c => c.id)).toEqual(['a', 'c']);
    });

    it('skips selected channels that are turned off', () => {
        expect(deliveredChannels(channels, ['b', 'c']).map(c => c.id)).toEqual(['c']);
    });
});

describe('previewSentence', () => {
    it('shows a missing threshold as ? and log levels by name', () => {
        expect(previewSentence(values({ ruleCategory: 'metric', metric: 'otel_metric', metricName: 'q', threshold: null }), 'T', [channel('a')]))
            .toBe('T에서 q 임계값 이상이면 수신 즉시 켜진 채널 전체로 경고 알림을 보냅니다.');
        expect(previewSentence(values({ ruleCategory: 'log', metric: 'log_level', threshold: 3 }), 'T', []))
            .toBe('T에서 로그 레벨 warn 이상이면 수신 즉시 등록된 채널이 없어 알림을 보내지 않습니다.');
    });

    it('says nothing is sent when every channel is off', () => {
        expect(previewSentence(values(), 'T', [channel('a', false)])).toContain('켜진 채널이 없어 알림을 보내지 않습니다');
        expect(previewSentence(values({ ruleCategory: 'request', metric: 'error_rate' }), '대상 선택 필요', [])).toBe('대상을 선택하면 조건이 여기에 표시됩니다.');
    });

    it('names a single selected channel', () => {
        expect(previewSentence(values({ channelIds: ['a'] }), 'T', [channel('a'), channel('b')]))
            .toBe('T에서 체크가 실패하면 채널 1개(ch-a)로 경고 알림을 보냅니다.');
    });
});

describe('outage metrics', () => {
    const noReport = values({ ruleCategory: 'resource', metric: 'no_report', operator: 'gte', threshold: 1, duration: 5 });
    const down = values({ metric: 'container_down', operator: 'gte', threshold: 1, duration: 3 });

    it('says what they watch and for how long', () => {
        expect(previewSentence(noReport, formTargetLabel(noReport, noNames), [channel('a')])).toBe('모든 서버에서 5분 동안 데이터 수신이 없으면 켜진 채널 전체로 경고 알림을 보냅니다.');
        expect(previewSentence(down, formTargetLabel(down, noNames), [channel('a')])).toBe('모든 컨테이너에서 장애가 3회 연속 확인되면 켜진 채널 전체로 경고 알림을 보냅니다.');
        expect(issuesOf({ ...noReport, duration: 1 })).toMatchObject({ duration: '2~60 사이로 입력하세요' });
    });

    it('asks only how many failed checks in a row, and still saves the condition the API requires', () => {
        const failed = values({ name: 'r', duration: 3 });
        expect(previewSentence(failed, 'T', [channel('a')])).toBe('T에서 체크가 3회 연속 실패하면 켜진 채널 전체로 경고 알림을 보냅니다.');
        expect(isOutageMetric(failed.metric)).toBe(true);
        expect(toRulePayload(ruleSchema.parse(failed), '')).toMatchObject({ metric: 'http_status', operator: 'gte', threshold: 400, duration: 3 });
        expect(messageVariables('endpoint', 'http_status')).toEqual(['{service_name}', '{value}']);
    });

    it('cannot target a monitor with the container rule, but keeps a container', () => {
        const names = { ...noNames, uptimeMonitors: [{ id: 'm1', name: 'm', type: 'http' }] } as typeof noNames;
        expect(canKeepTarget(values({ serviceId: 'm1' }), 'endpoint', 'container_down', names)).toBe(false);
        expect(canKeepTarget(values({ agentId: 'a1', serviceKey: 'web' }), 'endpoint', 'container_down', names)).toBe(true);
    });
});

describe('database rule', () => {
    const names = { ...noNames, servers: [{ id: 's1', name: 'shop-01' }], databases: [{ id: 'd1', name: 'orders-db', serverId: 's1' }] } as unknown as typeof noNames;
    const rule = (patch: Partial<RuleFormValues> = {}) => values({ name: 'r', ruleCategory: 'resource', metric: 'db_attention', ...recommendedValues('db_attention'), ...patch } as Partial<RuleFormValues>);

    it('watches every database, those of a server, or one', () => {
        expect(previewSentence(rule(), formTargetLabel(rule(), names), [channel('a')])).toBe('모든 DB에서 확인 필요 상태가 2분 지속되면 켜진 채널 전체로 경고 알림을 보냅니다.');
        expect(formTargetLabel(rule({ agentId: 's1' }), names)).toBe('shop-01의 모든 DB');
        expect(formTargetLabel(rule({ serviceId: 'd1' }), names)).toBe('shop-01 / orders-db');
        expect(toRulePayload(ruleSchema.parse(rule({ serviceId: 'd1', repeatOn: true })), '')).toMatchObject({ type: 'resource', serviceId: 'd1', agentId: null, duration: 2, repeatInterval: 600 });
    });

    it('does not take over the target of another infrastructure rule', () => {
        expect(canKeepTarget(rule({ serviceId: 'd1' }), 'resource', 'cpu', names)).toBe(false);
        expect(canKeepTarget(values({ ruleCategory: 'resource', metric: 'cpu', agentId: 'h1' }), 'resource', 'db_attention', names)).toBe(false);
        expect(canKeepTarget(rule({ agentId: 's1' }), 'resource', 'db_attention', names)).toBe(true);
    });
});

describe('thresholdUnit', () => {
    it('uses ms for latency, % for resources, nothing for codes and custom metrics', () => {
        expect(thresholdUnit('request', 'latency_p99')).toBe('ms');
        expect(thresholdUnit('resource', 'memory')).toBe('%');
        expect(thresholdUnit('request', 'error_rate')).toBe('%');
        expect(thresholdUnit('metric', 'otel_metric')).toBe('');
        expect(thresholdUnit('endpoint', 'http_status')).toBe('');
    });
});

describe('formTargetLabel', () => {
    it('falls back to the whole-scope label, except for request rules which need a target', () => {
        expect(formTargetLabel(values({ ruleCategory: 'resource' }), noNames)).toBe('모든 서버');
        expect(formTargetLabel(values({ ruleCategory: 'request' }), noNames)).toBe('대상 선택 필요');
    });

    it('shows the raw service key when the container is not in the list', () => {
        expect(formTargetLabel(values({ ruleCategory: 'log', agentId: 'a1', serviceKey: 'web' }), noNames)).toBe('web');
        // 지워진 모니터의 규칙도 그 모니터 하나만 본다.
        expect(formTargetLabel(values({ serviceId: 'gone' }), noNames)).toBe('gone');
    });
});

describe('repeat alerts', () => {
    const saved = (patch: Partial<AlertRule>): AlertRule => ({
        id: 'r1', name: 'down', type: 'service', serviceId: 'mon-1', metric: 'http_status', operator: 'gte', threshold: 400, duration: 1,
        severity: 'critical', isEnabled: true, isSystem: false, cooldown: 0, channelIds: [], createdAt: '', updatedAt: '', ...patch,
    });

    it('is off by default and saves as 0', () => {
        expect(payloadOf(values(), '')).toMatchObject({ repeatInterval: 0, repeatMax: 6 });
    });

    it('saves minutes and hours as seconds, for uptime rules only', () => {
        expect(payloadOf(values({ repeatOn: true, repeatEvery: 10 }), '')).toMatchObject({ repeatInterval: 600 });
        expect(payloadOf(values({ repeatOn: true, repeatEvery: 2, repeatUnit: 'hour', repeatMax: 0 }), '')).toMatchObject({ repeatInterval: 7200, repeatMax: 0 });
        expect(payloadOf(values({ ruleCategory: 'resource', metric: 'cpu', repeatOn: true }), '')).toMatchObject({ repeatInterval: 0 });
    });

    it('reads a saved rule back into the same fields', () => {
        expect(ruleToFormValues(saved({ repeatInterval: 3600, repeatMax: 3 }))).toMatchObject({ repeatOn: true, repeatEvery: 1, repeatUnit: 'hour', repeatMax: 3 });
        expect(ruleToFormValues(saved({ repeatInterval: 900 }))).toMatchObject({ repeatOn: true, repeatEvery: 15, repeatUnit: 'min', repeatMax: 6 });
        expect(ruleToFormValues(saved({}))).toMatchObject({ repeatOn: false, repeatEvery: 10, repeatMax: 6 });
    });

    it('keeps the interval within a day and the count within 0-100', () => {
        expect(issuesOf(values({ repeatOn: true, repeatEvery: 25, repeatUnit: 'hour' }))).toMatchObject({ repeatEvery: '24시간 이하로 입력하세요' });
        expect(issuesOf(values({ repeatOn: true, repeatMax: 101 }))).toMatchObject({ repeatMax: '0~100 사이로 입력하세요' });
    });
});

describe('disk forecast rule', () => {
    const forecast = (threshold: number | null) => values({ ruleCategory: 'resource', metric: 'disk_forecast', operator: 'lte', threshold });

    it('recommends a day and stays within a week', () => {
        expect(recommendedValues('disk_forecast')).toEqual({ operator: 'lte', threshold: 24, duration: 1 });
        expect(issuesOf(forecast(24))).toEqual({});
        expect(issuesOf(forecast(0))).toEqual({ threshold: '1~168 사이로 입력하세요' });
        expect(issuesOf(forecast(169))).toEqual({ threshold: '1~168 사이로 입력하세요' });
    });

    it('previews the condition as a sentence', () => {
        expect(previewSentence(forecast(24), '모든 서버', [])).toContain('모든 서버에서 디스크가 가득 찰 때까지 24시간 이하로 남으면');
    });
});
