import { useEffect, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { FormStep } from './FormLayout';
import { Textarea } from '../../../components/common';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { useTargetNames } from '../ruleDisplay';
import {
    CATEGORY_METRIC, categoryForSignals, directSignalFor, formTargetLabel, initialFormValues, previewSentence, recommendedValues,
    ruleSchema, ruleToFormValues, toRulePayload, type AlertRuleFormInitial, type RuleCategory, type RuleFormValues, type RuleMetric, type ValidRuleValues,
} from '../alertRuleModel';
import { ChannelToggleList, ConditionStep, NotifyStep, RulePreview, TargetStep } from './AlertRuleFormSteps';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { hasChanges } from '../../../utils/hasChanges';

export type { AlertRuleFormInitial };

const toggleId = (ids: string[], id: string) => ids.includes(id) ? ids.filter(c => c !== id) : [...ids, id];

// ─── Props ────────────────────────────────────────────────────────────────────

interface AlertRuleFormProps {
    onSuccess: () => void;
    onCancel: () => void;
    rule?: AlertRule;
    /** 새 규칙일 때만 쓴다. 수정은 `rule`이 값을 정한다. */
    initial?: AlertRuleFormInitial;
    channels: NotificationChannel[];
    onSubmittingChange?: (v: boolean) => void;
}

// ─── Public export ────────────────────────────────────────────────────────────

export function AlertRuleForm({ onSuccess, onCancel, rule, initial, channels, onSubmittingChange }: AlertRuleFormProps) {
    if (!!rule && rule.isSystem) {
        return <SystemRuleEditor rule={rule} channels={channels} onSuccess={onSuccess} onCancel={onCancel} onSubmittingChange={onSubmittingChange} />;
    }
    return <FullRuleForm onSuccess={onSuccess} onCancel={onCancel} rule={rule} initial={initial} channels={channels} onSubmittingChange={onSubmittingChange} />;
}

// ─── System rule editor ───────────────────────────────────────────────────────

function SystemRuleEditor({ rule, channels, onSuccess, onCancel, onSubmittingChange }: { rule: AlertRule; channels: NotificationChannel[]; onSuccess: () => void; onCancel: () => void; onSubmittingChange?: (v: boolean) => void }) {

    const [message, setMessage] = useState(rule.message ?? '');
    const [selectedChannels, setSelectedChannels] = useState<string[]>(rule.channelIds || []);
    const effectiveChannelCount = selectedChannels.length === 0 ? channels.length : selectedChannels.length;
    // 시드되는 시스템 규칙은 서버 시작 알림 하나다(migrations.go system-boot).
    const systemTrigger = rule.id === 'system-boot' ? 'EveryUp이 시작될 때' : '시스템이 정한 조건';

    const handleToggleChannel = (id: string) => setSelectedChannels(prev => toggleId(prev, id));
    const leave = useLeaveGuard(message !== (rule.message ?? '') || hasChanges(selectedChannels, rule.channelIds || []));

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        onSubmittingChange?.(true);
        try {
            await api.updateAlertRule(rule.id, { message, channelIds: selectedChannels });
            toast.success('규칙을 저장했습니다');
            onSuccess();
            onCancel();
        } catch (error) {
            toast.error(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    return (
        <form id="alert-rule-form" noValidate onSubmit={handleSubmit} className="@container">
            {leave.dialog}
            <div className="max-w-350 mx-auto grid grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_340px] gap-5">
                <div className="section-stack min-w-0">
                    {/* 단계에 부제를 두지 않는다: 일반 규칙 폼과 같은 틀이고, 고칠 수 없는 것은 입력이 없는 것이 말한다(2026-12-18).
                        규칙 이름과 발동 조건은 상자 없이 둔다. 상자는 미리보기의 메시지 하나다(alerts#56). */}
                    <FormStep n={1} title="시스템 규칙">
                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-label type-body">
                            <dt className="text-text-muted">규칙 이름</dt>
                            <dd className="wrap-anywhere text-text">{rule.name}</dd>
                            <dt className="text-text-muted">발동</dt>
                            <dd className="text-text">{systemTrigger}</dd>
                        </dl>
                    </FormStep>

                    <FormStep n={2} title="알림 메시지">
                        <Textarea
                            aria-label="알림 메시지"
                            value={message}
                            onChange={e => setMessage(e.target.value)}
                            rows={3}
                            placeholder="EveryUp이 시작되었습니다"
                            className="resize-none"
                        />
                    </FormStep>

                    <FormStep n={3} title="알림 채널">
                        <div role="group" aria-label="알림 채널" className="space-y-label">
                            <ChannelToggleList channels={channels} selectedIds={selectedChannels} onToggle={handleToggleChannel} showType />
                            {selectedChannels.length === 0 && channels.length > 0 && (
                                <p className="type-body text-text-muted">비우면 켜진 채널 전체로 보냅니다</p>
                            )}
                        </div>
                    </FormStep>
                </div>

                <div className="hidden @4xl:block">
                    {/* top-0: 패널 스크롤 영역 기준이라 0이어야 좌측 카드 시작선과 정렬 (실측 검증) */}
                    <div className="sticky top-0 space-y-heading">
                        {/* 규칙 이름·채널·메시지를 상자 셋에 나눠 담지 않고 한 목록으로 둔다(alerts#56). */}
                        <div>
                            <p className="type-label text-text">미리보기</p>
                            <p className="mt-intra type-body text-text-muted">발동: {systemTrigger}</p>
                        </div>
                        <dl className="space-y-heading type-body">
                            <div>
                                <dt className="type-label-sm text-text-muted">받는 채널</dt>
                                <dd className="mt-intra text-text">
                                    {selectedChannels.length === 0
                                        ? `켜진 채널 전체 ${effectiveChannelCount}개`
                                        : `${effectiveChannelCount}개 선택`}
                                </dd>
                            </div>
                            <div>
                                <dt className="type-label-sm text-text-muted">메시지</dt>
                                <dd className="mt-label surface-sunken px-3 py-3 wrap-anywhere text-text">
                                    {message || 'EveryUp이 시작되었습니다'}
                                </dd>
                            </div>
                        </dl>
                    </div>
                </div>
            </div>
        </form>
    );
}

// ─── Full rule form ───────────────────────────────────────────────────────────

// 검증 실패 시 포커스를 옮길 순서(필드, 입력 id).
const INVALID_FOCUS_ORDER: [keyof RuleFormValues, string][] = [['serviceKey', 'rule-target'], ['metricName', 'rule-metric'], ['name', 'rule-name'], ['threshold', 'rule-threshold'], ['duration', 'rule-duration'], ['cooldown', 'rule-cooldown'], ['repeatEvery', 'rule-repeat-every'], ['repeatMax', 'rule-repeat-max']];

function FullRuleForm({ onSuccess, onCancel, rule, initial, channels, onSubmittingChange }: AlertRuleFormProps) {

    const isEdit = !!rule;
    // 대상 선택지와 미리보기의 이름. 직접 대상의 이름 앞에는 서버 이름을 붙이고, 못 불러온 목록은 비어 있을 뿐이다.
    const names = useTargetNames();
    const [customMessage, setCustomMessage] = useState(rule?.message ?? '');

    const form = useForm<RuleFormValues, unknown, ValidRuleValues>({
        // 스키마는 빈 숫자 칸(null)을 오류로 돌려준다. 폼 값의 형만 그것을 허용한다.
        resolver: zodResolver(ruleSchema) as unknown as Resolver<RuleFormValues, unknown, ValidRuleValues>,
        // 첫 오류 칸은 아래 onInvalid가 칸 순서대로 고른다. RHF가 따로 포커스를 옮기면 register한 칸(규칙 이름)이 먼저 잡혔다(alerts#30).
        shouldFocusError: false,
        defaultValues: initialFormValues(initial),
    });
    const { handleSubmit, reset, setValue, watch, getValues, formState: { isSubmitted, defaultValues } } = form;
    const values = watch();
    const leave = useLeaveGuard(hasChanges(values, defaultValues) || customMessage !== (rule?.message ?? ''));

    // 대상만 넘어온 새 규칙은 그 서비스가 받는 신호로 카테고리를 고른다. 직접 연결 서비스가 아니면(업타임 모니터) 업타임 그대로다.
    // ponytail: 대상 이름 목록과 따로 한 번 더 받는다. 이 경우(대상만 넘어온 새 규칙)에만 요청한다.
    useEffect(() => {
        const serviceId = initial?.serviceId;
        if (isEdit || initial?.ruleCategory || !serviceId) return;
        let active = true;
        api.getObservedServices().then(rows => {
            const signals = (rows ?? []).find(service => service.id === serviceId)?.signals;
            if (!active || !signals) return;
            const category = categoryForSignals(signals);
            const metric = CATEGORY_METRIC[category];
            const preset = recommendedValues(metric);
            // 처음 값을 고르는 것이라 기본값으로 둔다(reset). 사용자가 바꾼 것이 아니어서 떠날 때 묻지 않는다.
            reset({
                ...getValues(), ruleCategory: category, metric, operator: preset.operator, threshold: preset.threshold,
                ...(preset.duration != null ? { duration: preset.duration } : {}),
            });
        }).catch(() => { });
        return () => { active = false; };
    }, [isEdit, initial?.ruleCategory, initial?.serviceId, reset, getValues]);

    useEffect(() => {
        if (rule) {
            reset(ruleToFormValues(rule));
            setCustomMessage(rule.message ?? '');
        }
    }, [rule, reset]);

    // 제출한 뒤에는 고칠 때마다 다시 검증해 인라인 오류를 바로 지운다.
    const revalidate = { shouldValidate: isSubmitted };

    const applyRecommended = (metric: RuleMetric) => {
        const vals = recommendedValues(metric);
        setValue('operator', vals.operator);
        setValue('threshold', vals.threshold, revalidate);
        if (vals.duration != null) setValue('duration', vals.duration);
    };

    // 대상 필터에서 넘어온 대상은 새 카테고리도 그 대상을 고를 수 있으면 유지한다.
    const canKeepTarget = (cat: RuleCategory) => {
        if (cat === 'resource' || values.ruleCategory === 'resource') return false;
        const serviceId = values.serviceId;
        if (!serviceId) return true;
        if (cat === 'endpoint') return names.uptimeMonitors.some(monitor => monitor.id === serviceId);
        const signal = directSignalFor(cat, CATEGORY_METRIC[cat]);
        return !!signal && !!names.directServices.find(service => service.id === serviceId)?.signals.includes(signal);
    };

    const handleCategoryChange = (cat: RuleCategory) => {
        const newMetric = CATEGORY_METRIC[cat];
        const keepTarget = canKeepTarget(cat);
        setValue('ruleCategory', cat);
        if (!keepTarget) {
            setValue('agentId', '');
            setValue('serviceKey', '');
            setValue('serviceId', '');
        }
        setValue('metricName', '');
        setValue('metric', newMetric);
        // 메트릭은 권장값이 없다. 임계값 칸이 빈 채로 직접 입력하게 된다.
        applyRecommended(newMetric);
    };

    const handleMetricChange = (m: RuleMetric) => {
        setValue('metric', m);
        applyRecommended(m);
        // 인증서는 HTTP 업타임 모니터만 본다. 고른 컨테이너는 대상이 될 수 없다.
        if (m === 'cert_days_left' && values.agentId) { setValue('agentId', ''); setValue('serviceKey', ''); }
    };

    const onSubmit = async (data: ValidRuleValues) => {
        onSubmittingChange?.(true);
        try {
            const payload = toRulePayload(data, customMessage);
            const sameSeries = rule?.metricName === payload.metricName && (rule?.serviceId ?? null) === payload.serviceId
                && (rule?.agentId ?? null) === payload.agentId && (rule?.serviceKey ?? null) === payload.serviceKey;
            const catalog = payload.metricName && (payload.serviceId
                ? api.getObservedServiceOtelMetricNames(payload.serviceId)
                : payload.agentId && payload.serviceKey ? api.getAgentServiceOtelMetricNames(payload.agentId, payload.serviceKey) : null);
            const metrics = catalog ? await catalog.catch(() => []) : [];
            const metricUnit = metrics.find((metric) => metric.metricName === payload.metricName)?.unit
                ?? (payload.metricName && sameSeries ? rule?.metricUnit : undefined);
            const request = { ...payload, metricUnit: metricUnit ?? '' };
            if (isEdit && rule) {
                await api.updateAlertRule(rule.id, request);
                toast.success('규칙을 저장했습니다');
            } else {
                await api.createAlertRule(request);
                toast.success('규칙을 추가했습니다');
            }
            onSuccess();
            onCancel();
        } catch (error) {
            toast.error(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    const stepProps = { form, values, revalidate };

    return (
        <form
            id="alert-rule-form"
            noValidate
            // 단계 안의 나란한 칸과 미리보기 분할은 폼이 놓인 폭(@container)을 따른다(밀기 패널·전면 시트).
            className="@container"
            // 검증 실패는 필드 아래 인라인 메시지가 정본이다(DESIGN §7). 첫 오류 필드로 포커스를 옮겨 화면에 보이게 한다.
            onSubmit={handleSubmit(onSubmit, invalid => {
                const first = INVALID_FOCUS_ORDER.find(([field]) => invalid[field]);
                if (first) document.getElementById(first[1])?.focus();
            })}
        >
            {leave.dialog}
            <div className="max-w-350 mx-auto grid grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_340px] gap-5">

                {/* ── Left: form steps ─────────────────────────────────── */}
                <div className="section-stack min-w-0">
                    <TargetStep {...stepProps} names={names} onCategoryChange={handleCategoryChange} onMetricChange={handleMetricChange} />
                    <ConditionStep {...stepProps} onApplyRecommended={() => applyRecommended(values.metric)} />
                    <NotifyStep
                        form={form}
                        values={values}
                        channels={channels}
                        customMessage={customMessage}
                        onCustomMessageChange={setCustomMessage}
                        onToggleChannel={id => setValue('channelIds', toggleId(values.channelIds || [], id))}
                    />
                </div>

                {/* ── Right: 미리보기. 넓으면 옆에 고정, 좁으면 폼 아래(모든 폭) ── */}
                <div className="min-w-0">
                    {/* top-0: 패널 스크롤 영역 기준이라 0이어야 좌측 카드 시작선과 정렬 (실측 검증) */}
                    <div className="@4xl:sticky @4xl:top-0 space-y-heading">
                        <RulePreview
                            values={values}
                            channels={channels}
                            customMessage={customMessage}
                            sentence={previewSentence(values, formTargetLabel(values, names), channels)}
                        />
                    </div>
                </div>
            </div>
        </form>
    );
}
