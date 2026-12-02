// 알림 규칙 폼의 단계(대상, 조건, 알림)와 미리보기. 값과 검증은 AlertRuleForm의 react-hook-form이 쥐고, 단계는 그리기만 한다.
import { useEffect, useMemo, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { Activity, ChartLine, Cpu, Globe, ScrollText, SlidersHorizontal } from 'lucide-react';
import { Advanced, FormStep, Field } from './FormLayout';
import { Button, Input, Select, Textarea, Toggle } from '../../../components/common';
import { repeatSummary } from '../../incidents/ackText';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { getChannelName, getChannelStyle } from '../utils/channelMeta';
import { SEVERITY_LABELS, severityTone } from '../utils/severityLabel';
import { SeverityBadge } from './SeverityBadge';
import { api, type NotificationChannel } from '../../../services/api';
import { containerLabel, directTargetLabel, type TargetNames } from '../ruleDisplay';
import {
    ALL_TARGETS_LABEL, CATEGORY_METRIC_CHOICES, METRIC_LABELS, buildDefaultMessage, deliveredChannels, directSignalFor,
    isServiceCategory, messageVariables, repeatIntervalSec, thresholdUnit, type RuleCategory, type RuleFormValues, type RuleMetric,
} from '../alertRuleModel';

interface StepProps {
    form: UseFormReturn<RuleFormValues>;
    /** watch로 읽은 현재 값. */
    values: RuleFormValues;
    /** 제출한 뒤에는 고칠 때마다 다시 검증해 인라인 오류를 바로 지운다. */
    revalidate: { shouldValidate: boolean };
}

// ─── 채널 선택 ───────────────────────────────────────────────────────────────

/** 알림 채널 토글 목록. 시스템 규칙 편집기와 일반 규칙 폼이 같이 쓴다. */
export function ChannelToggleList({ channels, selectedIds, onToggle, showType = false }: {
    channels: NotificationChannel[]; selectedIds: string[]; onToggle: (id: string) => void; showType?: boolean;
}) {
    const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
    if (channels.length === 0) return <p className="type-body text-text-muted">등록된 알림 채널이 없습니다</p>;
    return channels.map(ch => (
        <button
            key={ch.id}
            type="button"
            onClick={() => onToggle(ch.id)}
            aria-pressed={selected.has(ch.id)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 border-2 rounded-xl transition-colors ${
                selected.has(ch.id)
                    ? 'border-accent bg-accent/5 text-text'
                    : 'border-border text-text-muted hover:border-border'
            }`}
        >
            <ChannelIcon type={ch.type} className={getChannelStyle(ch.type).text} />
            <span className="type-control flex-1 text-left">{ch.name}</span>
            {showType && <span className="type-control text-text-faint">{getChannelName(ch.type)}</span>}
        </button>
    ));
}

// ─── Step 1: 대상 ────────────────────────────────────────────────────────────

const CATEGORIES = [
    { value: 'endpoint' as const, label: '업타임', icon: Activity },
    { value: 'request'  as const, label: 'API 요청', icon: Globe },
    { value: 'log'      as const, label: '로그',        icon: ScrollText },
    { value: 'metric'   as const, label: '메트릭', icon: ChartLine },
    { value: 'resource' as const, label: '인프라', icon: Cpu },
];

type TargetOption = { value: string; label: string };
const byLabel = (a: TargetOption, b: TargetOption) => a.label.localeCompare(b.label, 'ko');

// 대상 선택지는 종류(컨테이너, 서버의 직접 대상)로 묶고 묶음 안에서 라벨순이다. 문구는 그대로 "서버 / 대상"이다.
// 공용 Select는 children의 optgroup·option 요소를 직접 읽는다. 컴포넌트로 감싸지 말고 요소를 그대로 넘긴다.
function targetGroups(docker: TargetOption[], direct: TargetOption[]) {
    return ([['Docker Collector', docker], ['직접 연결', direct]] as const).filter(([, items]) => items.length > 0).map(([label, items]) => (
        <optgroup key={label} label={label}>
            {items.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </optgroup>
    ));
}

/** 서비스 대상(업타임·API 요청·로그·메트릭) 선택. 값은 `agentId:::serviceKey` 또는 `direct:::serviceId`다. */
function ServiceTargetSelect({ form, values, revalidate, names }: StepProps & { names: TargetNames }) {
    const { setValue } = form;
    const { ruleCategory: category, metric, agentId, serviceKey, serviceId } = values;
    const signal = directSignalFor(category, metric);
    const isEndpoint = category === 'endpoint';
    // 인증서는 HTTP 모니터만 확인한다. 컨테이너·TCP·Ping에는 인증서가 없다.
    const certOnly = metric === 'cert_days_left';
    // Docker 호스트도 서버라(ADR 0012) 컨테이너 앞의 이름도 서버 이름이다.
    const docker = certOnly ? [] : names.agentServices.map(svc => ({ value: `${svc.agentId}:::${svc.key}`, label: containerLabel(svc, names.agents, names.servers) })).sort(byLabel);
    const monitors = isEndpoint ? names.uptimeMonitors.filter(monitor => !certOnly || monitor.type === 'http') : [];
    const direct = [...(signal ? names.directServices.filter(service => service.signals.includes(signal)) : []), ...monitors]
        .map(target => ({ value: `direct:::${target.id}`, label: directTargetLabel(target, names.servers) })).sort(byLabel);

    const select = (val: string) => {
        if (!val) { setValue('agentId', ''); setValue('serviceId', ''); setValue('serviceKey', '', revalidate); return; }
        const [scope, key] = val.split(':::');
        if (scope === 'direct') { setValue('serviceId', key); setValue('agentId', ''); setValue('serviceKey', '', revalidate); }
        else { setValue('agentId', scope); setValue('serviceId', ''); setValue('serviceKey', key, revalidate); }
    };

    return (
        <Select
            id="rule-target"
            value={serviceId ? `direct:::${serviceId}` : agentId && serviceKey ? `${agentId}:::${serviceKey}` : ''}
            onChange={e => select(e.target.value)}
        >
            <option value="">{category === 'request' ? '대상 선택' : ALL_TARGETS_LABEL[category]}</option>
            {targetGroups(docker, direct)}
        </Select>
    );
}

function ResourceTargetSelect({ form, values, names }: StepProps & { names: TargetNames }) {
    const option = (resource: TargetNames['infrastructureResources'][number]) => ({ value: resource.id, label: directTargetLabel(resource, names.servers) });
    const docker = names.infrastructureResources.filter(resource => resource.adapter !== 'otel-collector').map(option).sort(byLabel);
    const direct = names.infrastructureResources.filter(resource => resource.adapter === 'otel-collector').map(option).sort(byLabel);
    return (
        <Select
            id="rule-target"
            value={values.agentId ?? ''}
            onChange={e => { form.setValue('agentId', e.target.value); form.setValue('serviceKey', ''); }}
        >
            <option value="">{ALL_TARGETS_LABEL.resource}</option>
            {targetGroups(docker, direct)}
        </Select>
    );
}

// Metric-name suggestions for the datalist: the selected service's exported
// OTLP metrics. Free text still allowed when no service is selected.
function useMetricNameOptions(agentId: string, serviceKey: string, serviceId: string): string[] {
    // 받은 목록을 요청한 대상과 함께 둔다. 대상이 바뀌면 새 목록이 올 때까지 제안이 비어 있다.
    const key = serviceId ? `direct:::${serviceId}` : agentId && serviceKey ? `${agentId}:::${serviceKey}` : '';
    const [loaded, setLoaded] = useState<{ key: string; names: string[] }>({ key: '', names: [] });
    useEffect(() => {
        if (!key) return;
        const request = serviceId ? api.getObservedServiceOtelMetricNames(serviceId) : api.getAgentServiceOtelMetricNames(agentId, serviceKey);
        let active = true;
        request
            .then(names => { if (active) setLoaded({ key, names: [...new Set((names ?? []).map(n => n.metricName))] }); })
            .catch(() => { if (active) setLoaded({ key, names: [] }); });
        return () => { active = false; };
    }, [key, agentId, serviceKey, serviceId]);
    return key && loaded.key === key ? loaded.names : [];
}

function MetricNameInput({ form, values, revalidate }: StepProps) {
    const options = useMetricNameOptions(values.agentId ?? '', values.serviceKey ?? '', values.serviceId ?? '');
    return (
        <>
            <Input
                id="rule-metric"
                list="otel-metric-names"
                value={values.metricName ?? ''}
                onChange={e => form.setValue('metricName', e.target.value, revalidate)}
                invalid={!!form.formState.errors.metricName}
                placeholder="예: jvm.memory.used"
            />
            <datalist id="otel-metric-names">
                {options.map(n => <option key={n} value={n} />)}
            </datalist>
        </>
    );
}

function MetricChoices({ category, metric, onChange }: { category: Exclude<RuleCategory, 'metric'>; metric: RuleMetric; onChange: (m: RuleMetric) => void }) {
    return (
        <div role="group" aria-label="지표" className="flex flex-wrap gap-2">
            {CATEGORY_METRIC_CHOICES[category].map(m => (
                <button
                    key={m}
                    type="button"
                    onClick={() => onChange(m)}
                    aria-pressed={metric === m}
                    className={`min-h-11 px-3 py-2 rounded-lg text-sm border-2 transition-colors sm:min-h-0 ${
                        metric === m
                            ? 'border-accent bg-accent-bg text-text'
                            : 'border-border text-text-muted hover:border-border'
                    }`}
                >
                    {m === 'api_status_code' ? 'API 요청' : METRIC_LABELS[m]}
                </button>
            ))}
        </div>
    );
}

export function TargetStep(props: StepProps & { names: TargetNames; onCategoryChange: (c: RuleCategory) => void; onMetricChange: (m: RuleMetric) => void }) {
    const { form, values, onCategoryChange, onMetricChange } = props;
    const { errors } = form.formState;
    const category = values.ruleCategory;
    const isMetric = category === 'metric';
    const isRequest = category === 'request';
    return (
        <FormStep n={1} title="대상">
            <Field label="카테고리">
                <div role="group" aria-label="카테고리" className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
                    {CATEGORIES.map(cat => (
                        <button
                            key={cat.value}
                            type="button"
                            onClick={() => onCategoryChange(cat.value)}
                            aria-pressed={category === cat.value}
                            className={`flex items-center gap-2 px-3 py-3 border-2 rounded-xl transition-colors text-left ${
                                category === cat.value
                                    ? 'border-accent bg-accent-bg text-text'
                                    : 'border-border text-text-muted hover:border-border'
                            }`}
                        >
                            <cat.icon />
                            <span className="type-control whitespace-nowrap">{cat.label}</span>
                        </button>
                    ))}
                </div>
            </Field>

            <div className="grid grid-cols-2 gap-4">
                <Field
                    htmlFor="rule-target"
                    label="대상"
                    required={isRequest}
                    error={errors.serviceKey?.message}
                    hint={isRequest ? null : !values.agentId && !values.serviceId ? '미선택 시 모든 대상에 적용됩니다' : null}
                >
                    {isServiceCategory(category) ? <ServiceTargetSelect {...props} /> : <ResourceTargetSelect {...props} />}
                </Field>

                <Field htmlFor={isMetric ? 'rule-metric' : undefined} label="지표" required={isMetric} error={isMetric ? errors.metricName?.message : undefined} hint={isMetric && !values.serviceKey && !values.serviceId ? '대상을 선택하면 수집된 메트릭이 제안됩니다' : null}>
                    {category === 'metric'
                        ? <MetricNameInput {...props} />
                        : <MetricChoices category={category} metric={values.metric} onChange={onMetricChange} />}
                </Field>
            </div>

            <Field htmlFor="rule-name" label="규칙 이름" required error={errors.name?.message}>
                <Input
                    id="rule-name"
                    invalid={!!errors.name}
                    {...form.register('name')}
                    placeholder="예: 결제 API 응답 지연"
                />
            </Field>
        </FormStep>
    );
}

// ─── Step 2: 조건 ────────────────────────────────────────────────────────────

function ThresholdInput({ form, values, revalidate }: StepProps) {
    const { errors } = form.formState;
    if (values.metric === 'log_level') {
        return (
            // 로그 레벨은 숫자로 저장된다. 이름으로 고르게 한다.
            <Select
                id="rule-threshold"
                value={values.threshold}
                onChange={e => form.setValue('threshold', Number(e.target.value), revalidate)}
            >
                <option value={4}>ERROR</option>
                <option value={3}>WARN</option>
                <option value={2}>INFO</option>
                <option value={1}>DEBUG</option>
                <option value={0}>TRACE</option>
            </Select>
        );
    }
    const unit = thresholdUnit(values.ruleCategory, values.metric);
    return (
        <div className="flex">
            <Input
                id="rule-threshold"
                type="number"
                step="any"
                invalid={!!errors.threshold}
                aria-describedby={errors.threshold ? 'rule-threshold-error' : undefined}
                {...form.register('threshold', { valueAsNumber: true })}
                className={unit ? 'rounded-r-none' : ''}
            />
            {unit && (
                <span className="px-3 py-2.5 bg-surface-hover border border-l-0 border-border rounded-r-lg type-label text-text-muted">
                    {unit}
                </span>
            )}
        </div>
    );
}

// 평가 방식 칸은 카테고리의 서버 평가기를 따른다. 로그·메트릭은 수신 시점에 바로 비교한다.
function DurationField({ form, values }: StepProps) {
    const { errors } = form.formState;
    const category = values.ruleCategory;
    if (category === 'log' || category === 'metric') {
        return (
            <Field label="평가 방식">
                <p className="type-body text-text-muted py-2.5">수신 즉시</p>
            </Field>
        );
    }
    const isEndpoint = category === 'endpoint';
    return (
        <Field
            htmlFor="rule-duration"
            label={isEndpoint ? '연속 체크 횟수' : category === 'request' ? '평가 구간 (분)' : '지속 시간 (분)'}
            error={errors.duration?.message}
            hint={isEndpoint ? '이 횟수만큼 연속으로 맞으면 한 번 보내고, 복구되면 한 번 더 보냅니다' : undefined}
        >
            <Input
                id="rule-duration"
                type="number" min={1} max={isEndpoint ? 20 : 60}
                invalid={!!errors.duration}
                {...form.register('duration', { valueAsNumber: true })}
            />
        </Field>
    );
}

/** 연산자·임계값은 늘 보인다. */
export function ConditionStep(props: StepProps & { onApplyRecommended: () => void }) {
    const { form, values, onApplyRecommended } = props;
    const { errors } = form.formState;
    const category = values.ruleCategory;
    return (
        <FormStep n={2} title="조건">
            <div className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_1fr] gap-3 items-start">
                <Field htmlFor="rule-operator" label="연산자">
                    {/* 공용 Select는 register의 ref를 받지 못해 표시가 첫 옵션에 머문다. 값을 직접 묶는다. */}
                    <Select
                        id="rule-operator"
                        value={values.operator}
                        onChange={e => form.setValue('operator', e.target.value as RuleFormValues['operator'])}
                        className="w-20"
                    >
                        <option value="gt">&gt;</option>
                        <option value="gte">&ge;</option>
                        <option value="lt">&lt;</option>
                        <option value="lte">&le;</option>
                        <option value="eq">=</option>
                    </Select>
                </Field>
                <Field htmlFor="rule-threshold" label="임계값" required error={errors.threshold?.message}>
                    <ThresholdInput {...props} />
                </Field>
                <DurationField {...props} />
            </div>

            {/* 메트릭 규칙은 수신 시점에 바로 비교하고 시리즈별 중복 억제로만 거른다(otlp_ingest evaluateOtelMetricAlerts).
                지속 시간·쿨다운은 서버가 쓰지 않으므로 받지 않는다. */}
            {category === 'metric' ? (
                <p className="type-body text-text-muted">수신할 때마다 평가합니다. 같은 시리즈는 일정 시간(기본 5분)에 한 번만 보냅니다.</p>
            ) : (
                <div>
                    <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={onApplyRecommended}>
                        <SlidersHorizontal />
                        권장값 채우기
                    </Button>
                </div>
            )}

            {(category === 'request' || category === 'resource') && (
                <Field
                    htmlFor="rule-cooldown"
                    label="쿨다운 (초)"
                    hint="동일 규칙은 이 시간 내 재발송하지 않음"
                    error={errors.cooldown?.message}
                >
                    <Input
                        id="rule-cooldown"
                        type="number" min={1} max={86400}
                        invalid={!!errors.cooldown}
                        {...form.register('cooldown', { valueAsNumber: true })}
                    />
                </Field>
            )}
        </FormStep>
    );
}

// ─── Step 3: 알림 ────────────────────────────────────────────────────────────

const SEVERITIES = (['critical', 'warning', 'info'] as const).map(value => ({ value, ...severityTone(value) }));

export function NotifyStep({ form, values, channels, customMessage, onCustomMessageChange, onToggleChannel }: Omit<StepProps, 'revalidate'> & {
    channels: NotificationChannel[]; customMessage: string; onCustomMessageChange: (v: string) => void; onToggleChannel: (id: string) => void;
}) {
    const { metric, operator, threshold, duration } = values;
    return (
        <FormStep n={3} title="알림">
            <Field label="심각도">
                <div role="group" aria-label="심각도" className="grid grid-cols-3 gap-2">
                    {SEVERITIES.map(s => (
                        <button
                            key={s.value}
                            type="button"
                            onClick={() => form.setValue('severity', s.value)}
                            aria-pressed={values.severity === s.value}
                            className={`py-2.5 text-sm rounded-xl border-2 transition-colors flex items-center justify-center gap-2 ${
                                values.severity === s.value
                                    ? `border-accent ${s.badge}`
                                    : 'border-border text-text-muted hover:border-border'
                            }`}
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
                            {SEVERITY_LABELS[s.value]}
                        </button>
                    ))}
                </div>
            </Field>

            <Field
                label="알림 채널"
                hint={values.channelIds.length === 0 && channels.length > 0 ? '미선택 시 모든 활성 채널로 발송됩니다' : null}
            >
                <div role="group" aria-label="알림 채널" className="space-y-label">
                    <ChannelToggleList channels={channels} selectedIds={values.channelIds} onToggle={onToggleChannel} showType />
                </div>
            </Field>

            <Field
                htmlFor="rule-message"
                label="알림 메시지"
                hint={'선택 사항입니다. 입력하면 자동 생성 메시지 대신 보냅니다. ' + `사용 가능한 변수: ${messageVariables(values.ruleCategory, metric).join(' ')}`}
            >
                <Textarea
                    id="rule-message"
                    value={customMessage}
                    onChange={e => onCustomMessageChange(e.target.value)}
                    rows={2}
                    placeholder={buildDefaultMessage(metric, operator, threshold, duration)}
                    className="resize-none"
                />
            </Field>

            <RepeatSection form={form} values={values} />
        </FormStep>
    );
}

/**
 * 업타임 규칙의 반복 알림(목업 "장애 확인·반복 알림"). 기본은 끔이라 접어 두고, 요약 줄이 지금 설정을 말한다.
 * 자원·API 요청 규칙은 쿨다운마다 다시 알리므로 칸이 없고, 확인하면 그 재발송이 멈춘다는 한 줄만 둔다.
 */
function RepeatSection({ form, values }: Omit<StepProps, 'revalidate'>) {
    const { errors } = form.formState;
    if (values.ruleCategory === 'resource' || values.ruleCategory === 'request') {
        return <p className="type-caption text-text-muted">장애를 확인하면 복구될 때까지 쿨다운마다 다시 보내지 않습니다.</p>;
    }
    if (values.ruleCategory !== 'endpoint') return null;
    const hasError = Boolean(values.repeatOn && (errors.repeatEvery || errors.repeatMax));
    // 끄면 숨은 칸의 잘못된 값이 저장을 막지 않게 기본값으로 되돌린다.
    const setRepeatOn = (on: boolean) => {
        form.setValue('repeatOn', on, { shouldDirty: true });
        if (on) return;
        if (!(values.repeatEvery >= 1)) form.setValue('repeatEvery', 10);
        if (!(values.repeatMax >= 0 && values.repeatMax <= 100)) form.setValue('repeatMax', 6);
        form.clearErrors(['repeatEvery', 'repeatMax']);
    };
    return (
        <Advanced title="반복 알림" summary={repeatSummary(repeatIntervalSec(values), values.repeatMax)} hasError={hasError}>
            <label className="flex items-center gap-3 type-control text-text">
                <Toggle checked={values.repeatOn} onChange={setRepeatOn} ariaLabel="확인될 때까지 다시 보내기" />
                확인될 때까지 다시 보내기
            </label>
            {values.repeatOn && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                    <Field htmlFor="rule-repeat-every" label="주기" error={errors.repeatEvery?.message}>
                        <div className="flex gap-2">
                            <Input id="rule-repeat-every" type="number" min={1} className="w-24" invalid={!!errors.repeatEvery}
                                {...form.register('repeatEvery', { valueAsNumber: true })} />
                            <Select aria-label="주기 단위" value={values.repeatUnit} className="w-24"
                                onChange={e => form.setValue('repeatUnit', e.target.value as RuleFormValues['repeatUnit'], { shouldDirty: true })}>
                                <option value="min">분</option>
                                <option value="hour">시간</option>
                            </Select>
                        </div>
                    </Field>
                    <Field htmlFor="rule-repeat-max" label="최대 횟수" hint="0이면 복구될 때까지" error={errors.repeatMax?.message}>
                        <Input id="rule-repeat-max" type="number" min={0} max={100} invalid={!!errors.repeatMax}
                            {...form.register('repeatMax', { valueAsNumber: true })} />
                    </Field>
                </div>
            )}
            <p className="type-caption text-text-muted">확인하거나 복구되면 멈춥니다. 같은 채널에 보내고, 알림을 끄는 점검 시간이 시작되어도 멈춥니다.</p>
        </Advanced>
    );
}

// ─── 미리보기 ────────────────────────────────────────────────────────────────

export function RulePreview({ values, channels, customMessage, sentence }: {
    values: RuleFormValues; channels: NotificationChannel[]; customMessage: string; sentence: string;
}) {
    const delivered = deliveredChannels(channels, values.channelIds);
    return (
        <div>
            <div className="flex items-center gap-3 mb-4">
                <div>
                    <p className="type-label text-text">미리보기</p>
                    <p className="mt-1 type-body text-text-muted">저장하면 이렇게 동작합니다</p>
                </div>
            </div>
            <div className="space-y-item">

                <div>
                    <p className="type-label-sm text-text-muted mb-2">조건</p>
                    <p className="type-body text-text">{sentence}</p>
                </div>

                {/* THEN block */}
                <div>
                    <p className="type-label-sm text-text-muted mb-2">메시지</p>
                    <div className="rounded-xl bg-surface-hover/50 px-3 py-3">
                        <div className="flex items-center gap-2 mb-label">
                            <SeverityBadge severity={values.severity} />
                            <span className="type-control text-text-muted truncate">{values.name || '<규칙 이름>'}</span>
                        </div>
                        <p className="type-body text-text">
                            {customMessage || buildDefaultMessage(values.metric, values.operator, values.threshold, values.duration)}
                        </p>
                    </div>
                </div>

                {/* Channels */}
                <div>
                    <p className="type-label-sm text-text-muted mb-2">
                        {values.channelIds.length === 0
                            ? `받는 채널 · 켜진 채널 전체 ${delivered.length}개`
                            : `받는 채널 · ${delivered.length}개`}
                    </p>
                    <div className="space-y-label">
                        {channels.length === 0 ? (
                            <p className="type-body text-text-muted">등록된 알림 채널이 없습니다</p>
                        ) : delivered.slice(0, 5).map(ch => (
                            <div key={ch.id} className="flex items-center gap-2 px-3 py-1.5 bg-surface-hover/50 rounded-lg">
                                <ChannelIcon type={ch.type} className={getChannelStyle(ch.type).text} />
                                <span className="type-label text-text flex-1 truncate">{ch.name}</span>
                                <span className="type-caption text-text-faint">{getChannelName(ch.type)}</span>
                            </div>
                        ))}
                        {delivered.length > 5 && (
                            <p className="type-body text-text-muted pl-1">{`+${delivered.length - 5}개 더`}</p>
                        )}
                    </div>
                </div>

            </div>
        </div>
    );
}
