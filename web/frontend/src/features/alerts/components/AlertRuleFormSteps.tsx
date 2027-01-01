// 알림 규칙 폼의 단계(대상, 조건, 알림)와 미리보기. 값과 검증은 AlertRuleForm의 react-hook-form이 쥐고, 단계는 그리기만 한다.
import { useEffect, useMemo, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { Activity, ChartLine, Cpu, Globe, ScrollText, SlidersHorizontal } from 'lucide-react';
import { Advanced, FormStep, Field } from './FormLayout';
import { choiceClass } from './alertStyles';
import { Button, Input, Select, Textarea, Toggle } from '../../../components/common';
import { Truncate } from '../../../components/common/Tooltip';
import { repeatSummary } from '../../incidents/ackText';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { getChannelName } from '../utils/channelMeta';
import { SEVERITY_LABELS, severityTone } from '../utils/severityLabel';
import { SeverityBadge } from './SeverityBadge';
import { api, type NotificationChannel } from '../../../services/api';
import { LOG_LEVEL_NAMES, containerLabel, databaseTargetLabel, directTargetLabel, type TargetNames } from '../ruleDisplay';
import {
    CATEGORY_METRIC_CHOICES, METRIC_LABELS, allTargetsLabel, canRepeat, deliveredChannels, directSignalFor, formTargetLabel,
    isOutageMetric, isServiceCategory, messageVariables, numberField, repeatIntervalSec, thresholdUnit, type RuleCategory, type RuleFormValues, type RuleMetric,
} from '../alertRuleModel';

interface StepProps {
    form: UseFormReturn<RuleFormValues>;
    /** watch로 읽은 현재 값. */
    values: RuleFormValues;
    /** 제출한 뒤에는 고칠 때마다 다시 검증해 인라인 오류를 바로 지운다. */
    revalidate: { shouldValidate: boolean };
}

/**
 * Field가 같은 id의 자식에 잇는 오류·도움말·필수 표시. 감싸개 컴포넌트(대상 선택, 임계값, 메트릭 이름)는 id와 함께 받아
 * 안쪽 입력에 그대로 넘긴다. 예전에는 감싸개가 받지 않아 오류 문장이 입력에 이어지지 않았다(alerts#30).
 */
type FieldAria = { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; 'aria-required'?: boolean };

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
            className={`w-full min-w-0 ${choiceClass(selected.has(ch.id))}`}
        >
            <ChannelIcon type={ch.type} />
            <span className="type-control min-w-0 flex-1 wrap-anywhere text-left">{ch.name}</span>
            {showType && <span className="type-control shrink-0 text-text-muted">{getChannelName(ch.type)}</span>}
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

/** 고른 대상이 비워진 상태의 선택지 값. 빈 값은 `전체`다. */
const UNSET = ':::unset';

type TargetOption = { value: string; label: string; container?: string };
const byLabel = (a: TargetOption, b: TargetOption) => a.label.localeCompare(b.label, 'ko');

// 대상 선택지는 종류(컨테이너, 서버의 직접 대상)로 묶고 묶음 안에서 라벨순이다. 문구는 그대로 "서버 / 대상"이다.
// 공용 Select는 children의 optgroup·option 요소를 직접 읽는다. 컴포넌트로 감싸지 말고 요소를 그대로 넘긴다.
function targetGroups(docker: TargetOption[], direct: TargetOption[]) {
    return ([['Docker Collector', docker], ['직접 연결', direct]] as const).filter(([, items]) => items.length > 0).map(([label, items]) => (
        <optgroup key={label} label={label}>
            {items.map(item => <option key={item.value} value={item.value} data-container={item.container}>{item.label}</option>)}
        </optgroup>
    ));
}

// 고른 대상이 선택지에 없으면(지워짐, 목록 조회 실패) 그 대상을 선택지로 더한다. 없으면 공용 Select가 첫 선택지(`전체`)를 보인다.
function currentOption(value: string, options: TargetOption[], values: RuleFormValues, names: TargetNames) {
    if (!value || value === UNSET || options.some(option => option.value === value)) return null;
    return <option value={value}>{formTargetLabel(values, names)}</option>;
}

/** 서비스 대상(업타임·API 요청·로그·메트릭) 선택. 값은 `agentId:::serviceKey` 또는 `direct:::serviceId`다. */
function ServiceTargetSelect({ form, values, revalidate, names, ...aria }: StepProps & { names: TargetNames } & FieldAria) {
    const { setValue } = form;
    const { ruleCategory: category, metric, agentId, serviceKey, serviceId } = values;
    const signal = directSignalFor(category, metric);
    const isEndpoint = category === 'endpoint';
    // 인증서는 HTTP 모니터만 확인한다. 컨테이너·TCP·Ping에는 인증서가 없다.
    const certOnly = metric === 'cert_days_left';
    // Docker 호스트도 서버라(ADR 0012) 컨테이너 앞의 이름도 서버 이름이다.
    const docker = certOnly ? [] : names.agentServices.map(svc => ({ value: `${svc.agentId}:::${svc.key}`, label: containerLabel(svc, names.agents, names.servers), container: svc.name })).sort(byLabel);
    const monitors = isEndpoint && metric !== 'container_down' ? names.uptimeMonitors.filter(monitor => !certOnly || monitor.type === 'http') : [];
    const direct = [...(signal ? names.directServices.filter(service => service.signals.includes(signal)) : []), ...monitors]
        .map(target => ({ value: `direct:::${target.id}`, label: directTargetLabel(target, names.servers) })).sort(byLabel);

    const unset = values.targetUnset && category !== 'request';
    const value = unset ? UNSET : serviceId ? `direct:::${serviceId}` : agentId && serviceKey ? `${agentId}:::${serviceKey}` : '';

    const select = (val: string) => {
        // API 요청의 빈 선택지는 `대상 선택`이다. 유형을 바꿔도 `전체`가 되지 않게 한다.
        setValue('targetUnset', !val && category === 'request');
        if (!val) { setValue('agentId', ''); setValue('serviceId', ''); setValue('serviceKey', '', revalidate); return; }
        const [scope, key] = val.split(':::');
        if (scope === 'direct') { setValue('serviceId', key); setValue('agentId', ''); setValue('serviceKey', '', revalidate); }
        else { setValue('agentId', scope); setValue('serviceId', ''); setValue('serviceKey', key, revalidate); }
    };

    return (
        <Select
            {...aria}
            value={value}
            onChange={e => select(e.target.value)}
        >
            {unset && <option value={UNSET}>대상 선택</option>}
            <option value="">{category === 'request' ? '대상 선택' : allTargetsLabel(category, metric)}</option>
            {currentOption(value, [...docker, ...direct], values, names)}
            {targetGroups(docker, direct)}
        </Select>
    );
}

function ResourceTargetSelect({ form, values, revalidate, names, ...aria }: StepProps & { names: TargetNames } & FieldAria) {
    const option = (resource: TargetNames['infrastructureResources'][number]) => ({ value: resource.id, label: directTargetLabel(resource, names.servers) });
    const docker = names.infrastructureResources.filter(resource => resource.adapter !== 'otel-collector').map(option).sort(byLabel);
    const direct = names.infrastructureResources.filter(resource => resource.adapter === 'otel-collector').map(option).sort(byLabel);
    const value = values.targetUnset ? UNSET : values.agentId ?? '';
    return (
        <Select
            {...aria}
            value={value}
            onChange={e => { form.setValue('targetUnset', false); form.setValue('agentId', e.target.value); form.setValue('serviceKey', '', revalidate); }}
        >
            {values.targetUnset && <option value={UNSET}>대상 선택</option>}
            <option value="">{allTargetsLabel('resource', values.metric)}</option>
            {currentOption(value, [...docker, ...direct], values, names)}
            {targetGroups(docker, direct)}
        </Select>
    );
}

/** DB 규칙의 대상: 모든 DB, 서버 하나의 모든 DB(agentId에 서버 ID), DB 하나(serviceId). */
function DatabaseTargetSelect({ form, values, revalidate, names, ...aria }: StepProps & { names: TargetNames } & FieldAria) {
    const serverIds = [...new Set(names.databases.map(db => db.serverId))];
    const option = (target: { agentId?: string; serviceId?: string }) => ({ value: target.serviceId ? `db:::${target.serviceId}` : `server:::${target.agentId}`, label: databaseTargetLabel(target, names) ?? '' });
    const servers = serverIds.map(agentId => option({ agentId })).filter(({ label }) => label).sort(byLabel);
    const databases = names.databases.map(db => option({ serviceId: db.id })).sort(byLabel);
    const value = values.targetUnset ? UNSET : values.serviceId || values.agentId ? option(values).value : '';
    return (
        <Select
            {...aria}
            value={value}
            onChange={e => {
                const [scope, id = ''] = e.target.value.split(':::');
                form.setValue('targetUnset', false);
                form.setValue('agentId', scope === 'server' ? id : '');
                form.setValue('serviceId', scope === 'db' ? id : '');
                form.setValue('serviceKey', '', revalidate);
            }}
        >
            {values.targetUnset && <option value={UNSET}>대상 선택</option>}
            <option value="">{allTargetsLabel('resource', values.metric)}</option>
            {currentOption(value, [...servers, ...databases], values, names)}
            {([['서버', servers], ['DB', databases]] as const).filter(([, items]) => items.length > 0).map(([label, items]) => (
                <optgroup key={label} label={label}>{items.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</optgroup>
            ))}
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

function MetricNameInput({ form, values, revalidate, ...aria }: StepProps & FieldAria) {
    const options = useMetricNameOptions(values.agentId ?? '', values.serviceKey ?? '', values.serviceId ?? '');
    return (
        <>
            <Input
                {...aria}
                list="otel-metric-names"
                value={values.metricName ?? ''}
                onChange={e => form.setValue('metricName', e.target.value, revalidate)}
                invalid={!!form.formState.errors.metricName}
                placeholder="예: jvm.memory.used"
                mono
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
                    className={`type-control ${choiceClass(metric === m)}`}
                >
                    {METRIC_LABELS[m]}
                </button>
            ))}
        </div>
    );
}

export function TargetStep(props: StepProps & { names: TargetNames; onCategoryChange: (c: RuleCategory) => void; onMetricChange: (m: RuleMetric) => void }) {
    const { form, values, revalidate, names, onCategoryChange, onMetricChange } = props;
    const target = { form, values, revalidate, names };
    const { errors } = form.formState;
    const category = values.ruleCategory;
    const isMetric = category === 'metric';
    const targetRequired = category === 'request' || values.targetUnset;
    return (
        <FormStep n={1} title="대상">
            <Field label="유형">
                <div role="group" aria-label="유형" className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-2">
                    {CATEGORIES.map(cat => (
                        <button
                            key={cat.value}
                            type="button"
                            onClick={() => onCategoryChange(cat.value)}
                            aria-pressed={category === cat.value}
                            className={`text-left ${choiceClass(category === cat.value)}`}
                        >
                            <cat.icon />
                            <span className="type-control whitespace-nowrap">{cat.label}</span>
                        </button>
                    ))}
                </div>
            </Field>

            {/* 나란히 두는지는 폼이 놓인 폭(@container)으로 정한다. 320px 패널에서 대상 선택이 132px로 잘렸다(alerts#4).
                지표 버튼은 넓은 폼에서 제 폭(auto)을 받고 대상 선택이 나머지를 쓴다: 반씩 나누면 1440 패널에서 `인증서 남은 기간`만 둘째 줄로 꺾였다.
                지표가 여섯인 인프라는 위아래로 둔다: 나란히 두면 `모든 DB`가 `모든 …`으로 잘렸다. */}
            <div className={`grid grid-cols-1 gap-4 ${category === 'resource' ? '' : isMetric ? '@md:grid-cols-2' : '@md:grid-cols-2 @lg:grid-cols-[minmax(0,1fr)_auto]'}`}>
                <Field
                    htmlFor="rule-target"
                    label="대상"
                    required={targetRequired}
                    error={errors.serviceKey?.message}
                >
                    {values.metric === 'db_attention' ? <DatabaseTargetSelect {...target} id="rule-target" /> : isServiceCategory(category) ? <ServiceTargetSelect {...target} id="rule-target" /> : <ResourceTargetSelect {...target} id="rule-target" />}
                </Field>

                {isMetric ? (
                    <Field htmlFor="rule-metric" label="메트릭 이름" required error={errors.metricName?.message} hint={!values.serviceKey && !values.serviceId ? '대상을 선택하면 수집된 메트릭이 목록에 표시됩니다' : null}>
                        <MetricNameInput form={form} values={values} revalidate={revalidate} id="rule-metric" />
                    </Field>
                ) : (
                    <Field label="지표">
                        <MetricChoices category={category} metric={values.metric} onChange={onMetricChange} />
                    </Field>
                )}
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

function ThresholdInput({ form, values, revalidate, ...aria }: StepProps & FieldAria) {
    const { errors } = form.formState;
    if (values.metric === 'log_level') {
        return (
            // 로그 레벨은 숫자로 저장된다. 이름으로 고르게 한다.
            <Select
                {...aria}
                value={values.threshold ?? undefined}
                onChange={e => form.setValue('threshold', Number(e.target.value), revalidate)}
            >
                {LOG_LEVEL_NAMES.map((name, level) => <option key={name} value={level}>{name}</option>).reverse()}
            </Select>
        );
    }
    const unit = thresholdUnit(values.ruleCategory, values.metric);
    if (!unit) return <Input {...aria} type="number" step="any" invalid={!!errors.threshold} {...form.register('threshold', numberField)} />;
    return (
        // 입력과 단위가 한 칸(field)이다: hover·포커스·오류 경계가 단위까지 함께 두른다. 입력에만 두면 단위 칸이 후광의 오른쪽을 덮었다.
        <div className="flex h-11 w-full min-w-0 rounded-control field sm:h-10">
            <input
                {...aria}
                type="number"
                step="any"
                aria-invalid={errors.threshold ? true : undefined}
                {...form.register('threshold', numberField)}
                className="min-w-0 flex-1 bg-transparent px-3 type-body text-text focus-visible:outline-none max-sm:text-base"
            />
            {/* 안쪽 모서리 = 바깥 10px - 테두리 1px. */}
            <span aria-hidden="true" className="flex shrink-0 items-center whitespace-nowrap rounded-r-[calc(var(--radius-control)-1px)] border-l border-border-strong bg-surface-hover px-3 type-body text-text-muted">{unit}</span>
        </div>
    );
}

// 평가 방식 칸은 유형의 서버 평가기를 따른다. 로그·메트릭은 수신 시점에 바로 비교한다.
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
    const noReport = values.metric === 'no_report';
    return (
        <Field
            htmlFor="rule-duration"
            label={noReport ? '수신이 없는 시간 (분)' : isEndpoint ? '연속 체크 횟수' : category === 'request' ? '평가 구간 (분)' : '지속 시간 (분)'}
            error={errors.duration?.message}
            // 범위는 입력하기 전에 보인다. 틀린 뒤의 오류로 처음 알게 하지 않는다.
            hint={isEndpoint ? `이 횟수만큼 연속으로 ${values.metric === 'http_status' ? '실패' : '충족'}하면 알림을 보냅니다(1~20회)` : noReport ? '2~60분' : '1~60분'}
        >
            <Input
                id="rule-duration"
                type="number"
                invalid={!!errors.duration}
                {...form.register('duration', numberField)}
            />
        </Field>
    );
}

/** 연산자·임계값은 늘 보인다. */
export function ConditionStep({ onApplyRecommended, ...props }: StepProps & { onApplyRecommended: () => void }) {
    const { form, values } = props;
    const { errors } = form.formState;
    const category = values.ruleCategory;
    // 견줄 값이 없는 지표는 시간·횟수 하나만 정한다. 알리지 않는 경우는 고를 수 없으므로 문장으로 말한다.
    if (isOutageMetric(values.metric)) {
        return (
            <FormStep n={2} title="조건">
                <div className="max-w-60"><DurationField {...props} /></div>
                <p className="type-body text-text-muted">
                    {values.metric === 'http_status'
                        ? '상태 코드, 키워드, 시간 초과처럼 실패한 이유는 구분하지 않습니다. 알림은 한 번만 보내고, 체크가 다시 성공하면 복구 알림을 보냅니다.'
                        : values.metric === 'db_attention'
                        ? '접속 수가 한도의 80% 이상이거나, 쿼리가 30초 넘게 막히거나, 복제가 60초 이상 늦거나 중단되거나, DB에 연결할 수 없으면 확인 필요입니다. 이유가 여러 개여도 DB마다 한 번만 알리고, 모두 없어지면 복구 알림을 보냅니다.'
                        : values.metric === 'no_report'
                        ? '알림은 한 번만 보내고, 수신이 재개되면 복구 알림을 보냅니다. 데이터를 한 번도 보내지 않은 서버는 제외합니다.'
                        : '알림은 한 번만 보내고, 정상으로 돌아오면 복구 알림을 보냅니다. 처음부터 멈춰 있던 컨테이너와 정상 종료한 컨테이너(종료 코드 0)는 제외합니다.'}
                </p>
            </FormStep>
        );
    }
    // 디스크 남은 시간은 `이하`만 뜻이 있고(늘지 않는 디스크는 끝이 없다), 지속 시간은 최근 추이가 대신한다.
    if (values.metric === 'disk_forecast') {
        return (
            <FormStep n={2} title="조건">
                <div className="max-w-60">
                    <Field htmlFor="rule-threshold" label="가득 찰 때까지 남은 시간" required error={errors.threshold?.message} hint="1~168시간">
                        <ThresholdInput {...props} id="rule-threshold" />
                    </Field>
                </div>
                <p className="type-body text-text-muted">
                    최근 6시간 동안 늘어난 속도로 디스크마다 계산합니다. 사용률이 60%보다 낮거나 더 늘지 않는 디스크는 제외합니다. 알림은 한 번만 보내고, 가득 찰 위험이 사라지면 복구 알림을 보냅니다.
                </p>
            </FormStep>
        );
    }
    return (
        <FormStep n={2} title="조건">
            {/* 연산자는 80px, 값은 남는 폭이다. 횟수·기간은 좁으면 다음 줄 전체를 쓴다. 첫 열이 auto면 아래 줄의 횟수 칸
                폭까지 첫 열이 따라 넓어져, 390px에서 임계값 입력이 26px로 줄어 값이 보이지 않았다(디자인 점검 L). */}
            <div className="grid grid-cols-[5rem_minmax(0,1fr)] @md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)] gap-3 items-start">
                <Field htmlFor="rule-operator" label="연산자">
                    {/* 공용 Select는 register의 ref를 받지 못해 표시가 첫 옵션에 머문다. 값을 직접 묶는다. */}
                    <Select
                        id="rule-operator"
                        value={values.operator}
                        onChange={e => form.setValue('operator', e.target.value as RuleFormValues['operator'])}
                    >
                        <option value="gt">&gt;</option>
                        <option value="gte">&ge;</option>
                        <option value="lt">&lt;</option>
                        <option value="lte">&le;</option>
                        <option value="eq">=</option>
                    </Select>
                </Field>
                <Field htmlFor="rule-threshold" label="임계값" required error={errors.threshold?.message}>
                    <ThresholdInput {...props} id="rule-threshold" />
                </Field>
                <div className="col-span-2 @md:col-span-1"><DurationField {...props} /></div>
            </div>

            {/* 메트릭 규칙은 수신 시점에 바로 비교하고 시리즈별 중복 억제로만 거른다(otlp_ingest evaluateOtelMetricAlerts).
                지속 시간·쿨다운은 서버가 쓰지 않으므로 받지 않는다. */}
            {category === 'metric' ? (
                <p className="type-body text-text-muted">메트릭을 수신할 때마다 평가합니다. 같은 시리즈의 알림은 일정 시간(기본 5분)에 한 번만 보냅니다.</p>
            ) : (
                // 권장값은 입력 바로 아래 8px이다: 채우는 값이 위 칸이라는 관계가 붙어 읽힌다.
                <div className="-mt-2">
                    <Button type="button" variant="ghost" size="sm" onClick={onApplyRecommended}>
                        <SlidersHorizontal />
                        권장값 채우기
                    </Button>
                </div>
            )}

            {(category === 'request' || category === 'resource') && (
                <Field
                    htmlFor="rule-cooldown"
                    label="쿨다운 (초)"
                    hint="같은 대상의 알림을 이 시간 동안 다시 보내지 않습니다"
                    error={errors.cooldown?.message}
                >
                    {/* 숫자 칸은 위 줄의 숫자 칸(240px)과 같은 폭이다. 전체 폭(579px)이면 이 칸만 달랐다. */}
                    <div className="max-w-60">
                        <Input
                            id="rule-cooldown"
                            type="number"
                            invalid={!!errors.cooldown}
                            {...form.register('cooldown', numberField)}
                        />
                    </div>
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
    const { metric } = values;
    return (
        <FormStep n={3} title="알림">
            <Field label="심각도">
                {/* 선택은 다른 고르는 카드와 같은 중립 면(SELECTED_CELL)이다. 심각도의 색은 점에만 싣는다. */}
                <div role="group" aria-label="심각도" className="grid grid-cols-3 gap-2">
                    {SEVERITIES.map(s => (
                        <button
                            key={s.value}
                            type="button"
                            onClick={() => form.setValue('severity', s.value)}
                            aria-pressed={values.severity === s.value}
                            className={`type-control justify-center ${choiceClass(values.severity === s.value)}`}
                        >
                            <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
                            {SEVERITY_LABELS[s.value]}
                        </button>
                    ))}
                </div>
            </Field>

            <Field
                label="알림 채널"
                hint={values.channelIds.length === 0 && channels.length > 0 ? '선택하지 않으면 켜진 채널 전체로 보냅니다' : null}
            >
                <div role="group" aria-label="알림 채널" className="space-y-label">
                    <ChannelToggleList channels={channels} selectedIds={values.channelIds} onToggle={onToggleChannel} showType />
                </div>
            </Field>

            {/* 기본 메시지는 서버가 만든다(service_evaluator·evaluator). 화면이 흉내 낸 영어 문장을 placeholder로 두면 실제 알림과 달랐다(alerts#33). */}
            <Field
                htmlFor="rule-message"
                label="알림 메시지"
                hint={`비워 두면 기본 메시지를 보냅니다. 쓸 수 있는 변수: ${messageVariables(values.ruleCategory, metric).join(' ')}${metric === 'http_status' ? '. {value}는 상태 코드이고, 응답을 받지 못했으면 실패 원인입니다.' : ''}`}
            >
                <Textarea
                    id="rule-message"
                    value={customMessage}
                    onChange={e => onCustomMessageChange(e.target.value)}
                    rows={2}
                    className="resize-none"
                />
            </Field>

            <RepeatSection form={form} values={values} />
        </FormStep>
    );
}

/**
 * 업타임·DB 규칙의 반복 알림(목업 "확인 처리·반복 알림"). 기본은 끔이라 접어 두고, 요약 줄이 지금 설정을 말한다.
 * 다른 자원 규칙과 API 요청 규칙은 쿨다운마다 다시 알리므로 칸이 없고, 확인하면 그 재발송이 멈춘다는 한 줄만 둔다.
 */
function RepeatSection({ form, values }: Omit<StepProps, 'revalidate'>) {
    const { errors } = form.formState;
    if (values.metric === 'no_report' || values.metric === 'disk_forecast') return null;
    if (!canRepeat(values) && (values.ruleCategory === 'resource' || values.ruleCategory === 'request')) {
        return <p className="type-caption text-text-muted">장애를 확인 처리하면 복구될 때까지 알림을 다시 보내지 않습니다.</p>;
    }
    if (!canRepeat(values)) return null;
    const hasError = Boolean(values.repeatOn && (errors.repeatEvery || errors.repeatMax));
    // 끄면 숨은 칸의 잘못된 값이 저장을 막지 않게 기본값으로 되돌린다.
    const setRepeatOn = (on: boolean) => {
        form.setValue('repeatOn', on, { shouldDirty: true });
        if (on) return;
        if (!((values.repeatEvery ?? 0) >= 1)) form.setValue('repeatEvery', 10);
        if (values.repeatMax === null || values.repeatMax < 0 || values.repeatMax > 100) form.setValue('repeatMax', 6);
        form.clearErrors(['repeatEvery', 'repeatMax']);
    };
    return (
        <Advanced title="반복 알림" summary={repeatSummary(repeatIntervalSec(values), values.repeatMax ?? 0)} hasError={hasError}>
            <label className="flex items-center gap-3 type-control text-text">
                <Toggle checked={values.repeatOn} onChange={setRepeatOn} ariaLabel="확인 처리할 때까지 다시 보내기" />
                확인 처리할 때까지 다시 보내기
            </label>
            {values.repeatOn && (
                <div className="grid grid-cols-1 @md:grid-cols-2 gap-3 items-start">
                    <Field htmlFor="rule-repeat-every" label="주기" error={errors.repeatEvery?.message}>
                        <div className="flex gap-2">
                            <Input id="rule-repeat-every" type="number" className="w-24" invalid={!!errors.repeatEvery}
                                {...form.register('repeatEvery', numberField)} />
                            <Select aria-label="주기 단위" value={values.repeatUnit} className="w-24"
                                onChange={e => form.setValue('repeatUnit', e.target.value as RuleFormValues['repeatUnit'], { shouldDirty: true })}>
                                <option value="min">분</option>
                                <option value="hour">시간</option>
                            </Select>
                        </div>
                    </Field>
                    <Field htmlFor="rule-repeat-max" label="최대 횟수" hint="0~100회. 0이면 횟수 제한 없음" error={errors.repeatMax?.message}>
                        <Input id="rule-repeat-max" type="number" invalid={!!errors.repeatMax}
                            {...form.register('repeatMax', numberField)} />
                    </Field>
                </div>
            )}
            <p className="type-caption text-text-muted">확인 처리하거나 복구되면 멈춥니다. 알림을 끄는 점검 시간이 시작될 때도 멈춥니다.</p>
        </Advanced>
    );
}

// ─── 미리보기 ────────────────────────────────────────────────────────────────

export function RulePreview({ values, channels, customMessage, sentence }: {
    values: RuleFormValues; channels: NotificationChannel[]; customMessage: string; sentence: string;
}) {
    const delivered = deliveredChannels(channels, values.channelIds);
    return (
        <div className="space-y-heading">
            <div>
                <p className="type-label text-text">미리보기</p>
                <p className="mt-intra type-body text-text-muted">저장하면 이렇게 동작합니다</p>
            </div>
            <div className="space-y-item">

                <div>
                    <p className="type-label-sm text-text-muted mb-label">조건</p>
                    <p className="type-body text-text">{sentence}</p>
                </div>

                {/* 메시지 미리보기만 상자다(알림이 도착하는 모양). 나머지는 상자 없이 줄로 둔다(alerts#56). */}
                <div>
                    <p className="type-label-sm text-text-muted mb-label">메시지</p>
                    <div className="surface-sunken px-3 py-3">
                        <div className="flex min-w-0 items-center gap-2 mb-label">
                            <SeverityBadge severity={values.severity} />
                            {values.name
                                ? <Truncate text={values.name} className="type-control text-text-muted" />
                                : <span className="type-control text-text-faint">규칙 이름 미입력</span>}
                        </div>
                        <p className="wrap-anywhere type-body text-text">
                            {customMessage || <span className="text-text-muted">기본 메시지</span>}
                        </p>
                    </div>
                </div>

                {/* Channels */}
                <div>
                    <p className="type-label-sm text-text-muted mb-label">
                        {values.channelIds.length === 0
                            ? `알림 채널: 켜진 채널 전체 ${delivered.length}개`
                            : `알림 채널: ${delivered.length}개`}
                    </p>
                    <div className="space-y-label">
                        {channels.length === 0 ? (
                            <p className="type-body text-text-muted">등록된 알림 채널이 없습니다</p>
                        ) : delivered.slice(0, 5).map(ch => (
                            <div key={ch.id} className="flex min-w-0 items-center gap-2">
                                <ChannelIcon type={ch.type} className="text-text-muted" />
                                <Truncate text={ch.name} className="type-label text-text flex-1" />
                                <span className="type-caption shrink-0 text-text-muted">{getChannelName(ch.type)}</span>
                            </div>
                        ))}
                        {delivered.length > 5 && (
                            <p className="type-body text-text-muted">{`외 ${delivered.length - 5}개`}</p>
                        )}
                    </div>
                </div>

            </div>
        </div>
    );
}
