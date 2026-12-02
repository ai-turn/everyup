import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { FormStep } from './FormLayout';
import { Textarea } from '../../../components/common';
import { api, type AlertRule, type NotificationChannel } from '../../../services/api';
import { useTargetNames } from '../ruleDisplay';
import {
    CATEGORY_METRIC, categoryForSignals, directSignalFor, formTargetLabel, initialFormValues, previewSentence, recommendedValues,
    ruleSchema, ruleToFormValues, toRulePayload, type AlertRuleFormInitial, type RuleCategory, type RuleFormValues, type RuleMetric,
} from '../alertRuleModel';
import { ChannelToggleList, ConditionStep, NotifyStep, RulePreview, TargetStep } from './AlertRuleFormSteps';
import { Lock } from 'lucide-react';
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
            toast.success('규칙이 수정되었습니다');
            onSuccess();
            onCancel();
        } catch (error) {
            toast.error(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    return (
        <form id="alert-rule-form" onSubmit={handleSubmit}>
            {leave.dialog}
            <div className="max-w-350 mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5">
                <div className="section-stack min-w-0">
                    <FormStep n={1} title="시스템 규칙" subtitle="시스템이 관리하는 규칙입니다. 메시지와 알림 채널만 수정할 수 있습니다.">
                        <div className="p-4 bg-surface-hover/50 rounded-xl">
                            <h3 className="type-card-title text-text">{rule.name}</h3>
                            <p className="mt-1 type-body text-text-muted">발동: {systemTrigger}</p>
                        </div>
                    </FormStep>

                    <FormStep n={2} title="알림 메시지" subtitle="알림 발송 시 사용될 메시지">
                        <Textarea
                            aria-label="알림 메시지"
                            value={message}
                            onChange={e => setMessage(e.target.value)}
                            rows={3}
                            placeholder="EveryUp이 시작되었습니다"
                            className="resize-none"
                        />
                    </FormStep>

                    <FormStep n={3} title="알림 채널" subtitle="발송할 채널 선택">
                        <div role="group" aria-label="알림 채널" className="space-y-label">
                            <ChannelToggleList channels={channels} selectedIds={selectedChannels} onToggle={handleToggleChannel} />
                            {selectedChannels.length === 0 && channels.length > 0 && (
                                <p className="type-body text-text-muted">비우면 전체 채널</p>
                            )}
                        </div>
                    </FormStep>
                </div>

                <div className="hidden lg:block">
                    {/* top-0: 패널 스크롤 영역 기준이라 0이어야 좌측 카드 시작선과 정렬 (실측 검증) */}
                    <div className="sticky top-0 space-y-heading">
                        <div>
                            <div className="flex items-center gap-3 mb-4">
                                <Lock className="text-text-faint" />
                                <div>
                                    <p className="type-label text-text">
                                        시스템 규칙
                                    </p>
                                    <p className="mt-1 type-body text-text-muted">
                                        발동: {systemTrigger}
                                    </p>
                                </div>
                            </div>
                            <div className="space-y-heading">
                                <div className="rounded-xl bg-surface-hover/50 p-3">
                                    <p className="type-label-sm text-text-muted">규칙 이름</p>
                                    <p className="mt-1 truncate type-body text-text">{rule.name}</p>
                                </div>
                                <div className="rounded-xl bg-surface-hover/50 p-3">
                                    <p className="type-label-sm text-text-muted">알림 채널</p>
                                    <p className="mt-1 type-body text-text">
                                        {selectedChannels.length === 0
                                            ? `전체 ${effectiveChannelCount}개`
                                            : `${effectiveChannelCount}개 선택`}
                                    </p>
                                </div>
                                <div className="rounded-xl bg-surface-hover/50 p-3">
                                    <p className="type-label-sm text-text-muted">알림 메시지</p>
                                    <p className="mt-2 type-body text-text">
                                        {message || 'EveryUp이 시작되었습니다'}
                                    </p>
                                </div>
                            </div>
                        </div>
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

    const form = useForm<RuleFormValues>({
        resolver: zodResolver(ruleSchema),
        mode: 'onBlur',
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

    const onSubmit = async (data: RuleFormValues) => {
        onSubmittingChange?.(true);
        try {
            const payload = toRulePayload(data, customMessage);
            if (isEdit && rule) {
                await api.updateAlertRule(rule.id, payload);
                toast.success('규칙이 수정되었습니다');
            } else {
                await api.createAlertRule(payload);
                toast.success('규칙이 생성되었습니다');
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
            // 검증 실패는 필드 아래 인라인 메시지가 정본이다(DESIGN §7). 첫 오류 필드로 포커스를 옮겨 화면에 보이게 한다.
            onSubmit={handleSubmit(onSubmit, invalid => {
                const first = INVALID_FOCUS_ORDER.find(([field]) => invalid[field]);
                if (first) document.getElementById(first[1])?.focus();
            })}
        >
            {leave.dialog}
            <div className="max-w-350 mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5">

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

                {/* ── Right: 미리보기. lg에서는 옆에 고정, 좁으면 폼 아래(모든 폭) ── */}
                <div>
                    {/* top-0: 패널 스크롤 영역 기준이라 0이어야 좌측 카드 시작선과 정렬 (실측 검증) */}
                    <div className="lg:sticky lg:top-0 space-y-heading">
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
