import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { useForm, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CHANNEL_TYPES, channelSchema, splitRecipients, type ChannelFormValues, type ChannelType } from '../channelSchema';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { formatClock } from '../../../utils/incidentFormat';
import { Advanced, FormStep, Field } from './FormLayout';
import { choiceClass } from './alertStyles';
import { Button, Input, SegmentedControl } from '../../../components/common';
import { Truncate } from '../../../components/common/Tooltip';
import { IconTelegram, IconDiscord, IconSlack } from '../../../components/icons/ChannelIcons';
import {
    api,
    type CreateNotificationChannelData,
    type NotificationChannel,
    type SmtpSecurity,
} from '../../../services/api';
import { SetupGuide } from './SetupGuide';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { hasChanges } from '../../../utils/hasChanges';
import { TelegramPreview, DiscordPreview, SlackPreview, WebhookPreview, EmailPreview, NtfyPreview } from './ChannelPreview';
import { Bell, CircleAlert, CircleCheck, Mail, Send, Webhook } from 'lucide-react';

// ─── Channel type metadata ────────────────────────────────────────────────────

type IconComponent = React.FC<{ size?: number; className?: string }>;

// 아이콘: 브랜드 로고(선형) / Lucide(Webhook·Mail·Bell). 브랜드 색은 쓰지 않는다: 선택 표시는 모든 카드가 강조색이고(DESIGN.md §1.7),
// 브랜드 색 테두리는 3:1에 못 미치고 Slack의 분홍은 장애 빨강과 닮았다. 브랜드 색은 앱 화면을 흉내 내는 ChannelPreview에만 남는다.
const CHANNEL_META: Record<ChannelType, {
    label: string;
    sub: string;
    Icon: IconComponent;
    namePlaceholder: string;
}> = {
    telegram: { label: 'Telegram', sub: 'Bot API', Icon: IconTelegram, namePlaceholder: '예: 내 텔레그램 봇' },
    discord: { label: 'Discord', sub: 'Webhook', Icon: IconDiscord, namePlaceholder: '예: #alerts 채널' },
    slack: { label: 'Slack', sub: 'Webhook', Icon: IconSlack, namePlaceholder: '예: #incidents 채널' },
    webhook: { label: 'Webhook', sub: 'JSON POST', Icon: Webhook, namePlaceholder: '예: n8n 장애 흐름' },
    email: { label: '이메일', sub: 'SMTP', Icon: Mail, namePlaceholder: '예: 운영팀 메일' },
    ntfy: { label: 'ntfy', sub: '푸시 알림', Icon: Bell, namePlaceholder: '예: 내 휴대폰' },
};

const PREVIEW_BY_TYPE: Record<ChannelType, React.FC<{ name: string }>> = {
    telegram: TelegramPreview,
    discord: DiscordPreview,
    slack: SlackPreview,
    webhook: WebhookPreview,
    email: EmailPreview,
    ntfy: NtfyPreview,
};

const SECURITY_OPTIONS = [
    { value: 'starttls', label: 'STARTTLS' },
    { value: 'tls', label: 'TLS' },
    { value: 'none', label: '암호화 안 함' },
] as const;
const defaultPort = (security?: SmtpSecurity) => (security === 'tls' ? '465' : '587');

// 편집 중 비밀값 칸을 비워 두면 서버가 저장된 값을 유지한다는 안내다. 비밀값 자체가 아니다.
const STORED_VALUE_HINT = '저장된 값을 유지합니다. 바꿀 때만 입력하세요.';
const MASKED = '***';

const EMPTY_VALUES: ChannelFormValues = {
    type: 'telegram', name: '', botToken: '', chatId: '', webhookUrl: '',
    url: '', headerName: '', headerValue: '',
    host: '', port: '', security: 'starttls', username: '', password: '', from: '', to: '',
    serverUrl: '', topic: '', token: '',
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface ChannelFormProps {
    onSuccess: () => void;
    onCancel: () => void;
    channel?: NotificationChannel;
    onSubmittingChange?: (v: boolean) => void;
    /** 단계 제목의 단계. 페이지(제목 h1 바로 아래)는 h2, 밀기 패널(제목 h2 아래)은 h3이다. */
    stepHeading?: 'h2' | 'h3';
}

/** 시험 발송 결과. invalid는 칸 오류 때문에 보내지 않은 것이다(보냈다가 실패한 것과 다르다). */
type TestState = 'idle' | 'loading' | 'success' | 'error' | 'invalid';
type StoredConfig = Record<string, unknown>;

function parseConfig(channel?: NotificationChannel): StoredConfig {
    if (!channel) return {};
    try {
        const config: unknown = typeof channel.config === 'string' ? JSON.parse(channel.config) : channel.config;
        return config && typeof config === 'object' ? config as StoredConfig : {};
    } catch { return {}; }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** 비밀값(Bot Token·Webhook URL·비밀번호·토큰)은 서버가 `***`로 가려 보낸다. 칸에 넣으면 그대로 저장돼
 *  실제 값을 덮어썼다 — 비워 두고, 비운 채 저장하면 서버가 기존 값을 유지한다. */
function channelToFormValues(channel: NotificationChannel, config: StoredConfig): ChannelFormValues {
    const values: ChannelFormValues = { ...EMPTY_VALUES, name: channel.name, type: channel.type };
    switch (channel.type) {
        case 'telegram':
            return { ...values, chatId: str(config.chatId) };
        case 'webhook':
            return { ...values, headerName: str(config.headerName) };
        case 'email':
            return {
                ...values,
                host: str(config.host),
                port: config.port ? String(config.port) : '',
                security: (str(config.security) || 'starttls') as SmtpSecurity,
                username: str(config.username),
                from: str(config.from),
                to: Array.isArray(config.to) ? config.to.join(', ') : '',
            };
        case 'ntfy':
            return { ...values, serverUrl: str(config.serverUrl), topic: str(config.topic) };
        default:
            return values;
    }
}

function buildConfig(data: ChannelFormValues): CreateNotificationChannelData['config'] {
    const t = (v?: string) => v?.trim() ?? '';
    switch (data.type) {
        case 'telegram':
            return { botToken: t(data.botToken), chatId: t(data.chatId) };
        case 'webhook':
            return { url: t(data.url), headerName: t(data.headerName), headerValue: data.headerValue ?? '' };
        case 'email':
            return {
                host: t(data.host),
                ...(t(data.port) ? { port: Number(t(data.port)) } : {}),
                security: data.security ?? 'starttls',
                username: t(data.username),
                password: data.password ?? '',
                from: t(data.from),
                to: splitRecipients(data.to),
            };
        case 'ntfy':
            return { serverUrl: t(data.serverUrl), topic: t(data.topic), token: t(data.token) };
        default:
            return { webhookUrl: t(data.webhookUrl) };
    }
}

const buildPayload = (data: ChannelFormValues): CreateNotificationChannelData => ({
    name: data.name,
    type: data.type,
    config: buildConfig(data),
});

// ─── Main component ───────────────────────────────────────────────────────────

export function ChannelForm({ onSuccess, onCancel, channel, onSubmittingChange, stepHeading = 'h3' }: ChannelFormProps) {

    const isEdit = !!channel;
    const storedType = channel?.type;
    const schema = useMemo(() => channelSchema(storedType), [storedType]);
    const storedConfig = useMemo(() => parseConfig(channel), [channel]);

    const [testState, setTestState] = useState<TestState>('idle');
    const [testError, setTestError] = useState('');
    const [testTime, setTestTime] = useState('');

    const { register, handleSubmit, watch, reset, getValues, setValue, trigger, formState: { errors, defaultValues } } = useForm<ChannelFormValues>({
        resolver: zodResolver(schema),
        defaultValues: EMPTY_VALUES,
    });

    useEffect(() => {
        reset(channel ? channelToFormValues(channel, storedConfig) : EMPTY_VALUES);
    }, [channel, storedConfig, reset]);

    const values = watch();
    const leave = useLeaveGuard(hasChanges(values, defaultValues));
    const watchedType = values.type ?? 'telegram';
    const keepsSecret = isEdit && watchedType === storedType;
    /** 선택 비밀값(헤더 값·토큰)이 저장돼 있는지. 없으면 "저장된 값 유지"라고 말하지 않는다. */
    const hasStored = (key: string) => keepsSecret && storedConfig[key] === MASKED;

    // Normal save (page header button)
    const onSubmit = async (data: ChannelFormValues) => {
        onSubmittingChange?.(true);
        try {
            if (isEdit) {
                await api.updateNotificationChannel(channel.id, buildPayload(data));
                toast.success('채널을 저장했습니다');
            } else {
                await api.createNotificationChannel(buildPayload(data));
                toast.success('채널을 추가했습니다');
            }
            leave.release();
            onSuccess();
            onCancel();
        } catch (error) {
            toast.error(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    // Test button handler: validate the current form values and send without saving.
    const handleTest = async () => {
        // 첫 오류 칸으로 포커스를 옮긴다. 칸 아래 오류가 정본이고, 결과 자리에는 보내지 않았다는 것만 남긴다(DESIGN §7).
        const valid = await trigger(undefined, { shouldFocus: true });
        if (!valid) {
            setTestState('invalid');
            setTestError('');
            return;
        }

        setTestState('loading');
        setTestError('');
        onSubmittingChange?.(true);
        try {
            await api.testNotificationChannelConfig(buildPayload(getValues()), channel?.id);
            setTestState('success');
            setTestTime(formatClock(new Date(), true));
        } catch (error) {
            setTestState('error');
            setTestError(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    return (
        // 검증은 브라우저 말풍선이 아니라 칸 아래 문구다(DESIGN.md §6 noValidate).
        // 분할은 화면 폭이 아니라 폼이 놓인 폭(@container)을 따른다: 같은 폼이 페이지와 밀기 패널 양쪽에 선다.
        <form id="channel-form" noValidate onSubmit={handleSubmit(onSubmit)} className="@container">
            {leave.dialog}
            <div className="max-w-350 mx-auto grid grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_340px] gap-5">

                {/* ── Left: form steps ─────────────────────────────────── */}
                <div className="section-stack min-w-0">
                    <ChannelTypeStep register={register} errors={errors} type={watchedType} heading={stepHeading} />
                    <ChannelCredentialsStep
                        register={register}
                        errors={errors}
                        type={watchedType}
                        heading={stepHeading}
                        keepsSecret={keepsSecret}
                        hasStored={hasStored}
                        values={values}
                        onSecurityChange={v => setValue('security', v, { shouldValidate: !!errors.password })}
                    />
                </div>

                {/* ── Right: preview (넓을 때) + test (모든 폭, 좁으면 폼 아래) ──────── */}
                <div className="min-w-0">
                    <div className="@4xl:sticky @4xl:top-6 space-y-section">
                        <ChannelPreviewCard type={watchedType} name={values.name ?? ''} rows={summaryRows(values, keepsSecret)} />
                        <ChannelTestCard state={testState} time={testTime} error={testError} onTest={handleTest} />
                    </div>
                </div>

            </div>
        </form>
    );
}

// ─── Steps ────────────────────────────────────────────────────────────────────

interface StepProps {
    register: UseFormRegister<ChannelFormValues>;
    errors: FieldErrors<ChannelFormValues>;
    type: ChannelType;
    heading: 'h2' | 'h3';
}

function ChannelTypeStep({ register, errors, type: watchedType, heading }: StepProps) {
    return (
        <FormStep n={1} title="채널 유형" heading={heading}>
            <Field label="유형">
                {/* 좁은 폭(320px 휴대폰, 밀기 패널)에서는 두 열이다. 세 열이면 `Telegr/am`처럼 이름이 끊겼다. */}
                <div role="radiogroup" aria-label="채널 유형" className="grid grid-cols-2 @md:grid-cols-3 gap-3">
                    {CHANNEL_TYPES.map(type => {
                        const m = CHANNEL_META[type];
                        const active = watchedType === type;
                        return (
                            <label
                                key={type}
                                className={`flex flex-col items-center gap-label p-4 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${choiceClass(active)}`}
                            >
                                <input {...register('type')} type="radio" value={type} className="sr-only" />
                                <m.Icon size={20} className={active ? 'text-text' : 'text-text-muted'} />
                                {/* 선택지 카드의 제목 → 설명 4px(DESIGN.md §6) */}
                                <span className="flex flex-col items-center">
                                    <span className={`type-control ${active ? 'text-text' : 'text-text-muted'}`}>{m.label}</span>
                                    <span className="mt-intra type-caption-stack text-text-muted">{m.sub}</span>
                                </span>
                            </label>
                        );
                    })}
                </div>
            </Field>

            <Field htmlFor="channel-name" label="표시 이름" required error={errors.name?.message}>
                <Input
                    id="channel-name"
                    {...register('name')}
                    placeholder={CHANNEL_META[watchedType].namePlaceholder}
                    invalid={!!errors.name}
                />
            </Field>
        </FormStep>
    );
}

function ChannelCredentialsStep({ register, errors, type: watchedType, heading, keepsSecret, hasStored, values, onSecurityChange }: StepProps & {
    keepsSecret: boolean;
    hasStored: (key: string) => boolean;
    values: ChannelFormValues;
    onSecurityChange: (value: SmtpSecurity) => void;
}) {
    const keptPlaceholder = (fallback: string) => (keepsSecret ? '저장된 값 유지' : fallback);
    const optionalSecret = (key: string) => ({
        placeholder: hasStored(key) ? '저장된 값 유지' : '',
        hint: hasStored(key) ? STORED_VALUE_HINT : null,
    });

    if (watchedType === 'telegram') {
        return (
            <FormStep n={2} title="연결 설정" heading={heading}>
                <Field
                    htmlFor="channel-bot-token"
                    label="Bot Token"
                    required={!keepsSecret}
                    error={errors.botToken?.message}
                    hint={keepsSecret ? STORED_VALUE_HINT : 'BotFather에서 발급받은 Bot Token'}
                >
                    <Input
                        id="channel-bot-token"
                        {...register('botToken')}
                        placeholder={keptPlaceholder('123456:ABC-DEF1234ghIkl…')}
                        mono invalid={!!errors.botToken}
                    />
                </Field>
                <Field
                    htmlFor="channel-chat-id"
                    label="채팅 ID"
                    required
                    error={errors.chatId?.message}
                    hint="채팅방 또는 채널의 Chat ID"
                >
                    <Input
                        id="channel-chat-id"
                        {...register('chatId')}
                        placeholder="-100123456789"
                        mono invalid={!!errors.chatId}
                    />
                </Field>
                <SetupGuide type="telegram" />
            </FormStep>
        );
    }

    if (watchedType === 'webhook') {
        const headerValue = optionalSecret('headerValue');
        return (
            <FormStep n={2} title="연결 설정" heading={heading}>
                <Field
                    htmlFor="channel-url"
                    label="URL"
                    required={!keepsSecret}
                    error={errors.url?.message}
                    hint={keepsSecret ? STORED_VALUE_HINT : '알림마다 JSON을 POST로 보냅니다'}
                >
                    <Input
                        id="channel-url"
                        {...register('url')}
                        placeholder={keptPlaceholder('https://example.com/hooks/everyup')}
                        mono invalid={!!errors.url}
                    />
                </Field>
                <Advanced
                    title="비밀 헤더"
                    summary={values.headerName?.trim() || '없음'}
                    hasError={!!errors.headerName || !!errors.headerValue}
                >
                    {/* 칸의 규칙은 입력하기 전에 도움말로 보인다. 틀린 뒤에야 오류로 알게 하지 않는다. */}
                    <Field htmlFor="channel-header-name" label="헤더 이름" error={errors.headerName?.message} hint="공백과 : 없이 씁니다">
                        <Input id="channel-header-name" {...register('headerName')} placeholder="Authorization" mono invalid={!!errors.headerName} />
                    </Field>
                    <Field htmlFor="channel-header-value" label="헤더 값" error={errors.headerValue?.message} hint={headerValue.hint}>
                        <Input id="channel-header-value" {...register('headerValue')} placeholder={headerValue.placeholder || 'Bearer …'} mono autoComplete="off" />
                    </Field>
                </Advanced>
            </FormStep>
        );
    }

    if (watchedType === 'email') {
        const security = values.security ?? 'starttls';
        const password = optionalSecret('password');
        return (
            <FormStep n={2} title="연결 설정" heading={heading}>
                <Field htmlFor="channel-smtp-host" label="SMTP 서버" required error={errors.host?.message}>
                    <Input id="channel-smtp-host" {...register('host')} placeholder="smtp.example.com" mono invalid={!!errors.host} />
                </Field>
                <div className="grid grid-cols-1 @md:grid-cols-2 gap-heading">
                    <Field htmlFor="channel-smtp-username" label="사용자 이름" error={errors.username?.message}>
                        <Input id="channel-smtp-username" {...register('username')} mono autoComplete="off" />
                    </Field>
                    <Field htmlFor="channel-smtp-password" label="비밀번호" error={errors.password?.message}
                        hint={security === 'none' ? '암호화 안 함에서는 비밀번호를 보낼 수 없습니다' : password.hint}>
                        <Input id="channel-smtp-password" type="password" {...register('password')} placeholder={password.placeholder} autoComplete="new-password" invalid={!!errors.password} />
                    </Field>
                </div>
                <Field htmlFor="channel-smtp-from" label="보내는 주소" required error={errors.from?.message}>
                    <Input id="channel-smtp-from" {...register('from')} placeholder="alerts@example.com" mono invalid={!!errors.from} />
                </Field>
                <Field htmlFor="channel-smtp-to" label="받는 주소" required error={errors.to?.message} hint="여러 명이면 쉼표로 구분합니다">
                    <Input id="channel-smtp-to" {...register('to')} placeholder="ops@example.com, dev@example.com" mono invalid={!!errors.to} />
                </Field>
                <Advanced
                    title="연결 보안"
                    summary={`${SECURITY_OPTIONS.find(o => o.value === security)?.label} · 포트 ${values.port?.trim() || defaultPort(security)}`}
                    hasError={!!errors.port}
                >
                    <Field label="보안">
                        <SegmentedControl options={SECURITY_OPTIONS} value={security} onChange={onSecurityChange} ariaLabel="연결 보안" />
                    </Field>
                    <Field htmlFor="channel-smtp-port" label="포트" error={errors.port?.message}>
                        <Input id="channel-smtp-port" {...register('port')} inputMode="numeric" placeholder={defaultPort(security)} mono invalid={!!errors.port} />
                    </Field>
                </Advanced>
            </FormStep>
        );
    }

    if (watchedType === 'ntfy') {
        const token = optionalSecret('token');
        return (
            <FormStep n={2} title="연결 설정" heading={heading}>
                <Field htmlFor="channel-ntfy-topic" label="토픽" required error={errors.topic?.message} hint="ntfy 앱에서 구독한 토픽 이름">
                    <Input id="channel-ntfy-topic" {...register('topic')} placeholder="everyup-alerts" mono invalid={!!errors.topic} />
                </Field>
                {/* 기본값을 placeholder로 두면 이미 채워진 칸처럼 보였다. 비웠을 때의 값은 도움말이 말한다. */}
                <Field htmlFor="channel-ntfy-server" label="서버" error={errors.serverUrl?.message} hint="비우면 https://ntfy.sh로 보냅니다">
                    <Input id="channel-ntfy-server" {...register('serverUrl')} mono invalid={!!errors.serverUrl} />
                </Field>
                <Field htmlFor="channel-ntfy-token" label="접근 토큰" error={errors.token?.message} hint={token.hint}>
                    <Input id="channel-ntfy-token" {...register('token')} placeholder={token.placeholder || 'tk_…'} mono autoComplete="off" />
                </Field>
            </FormStep>
        );
    }

    return (
        <FormStep n={2} title="연결 설정" heading={heading}>
            <Field
                htmlFor="channel-webhook-url"
                label="Webhook URL"
                required={!keepsSecret}
                error={errors.webhookUrl?.message}
                hint={keepsSecret ? STORED_VALUE_HINT : watchedType === 'slack' ? 'Slack Incoming Webhooks URL' : 'Discord Channel Webhook URL'}
            >
                <Input
                    id="channel-webhook-url"
                    {...register('webhookUrl')}
                    placeholder={keptPlaceholder(watchedType === 'slack'
                        ? 'https://hooks.slack.com/services/…'
                        : 'https://discord.com/api/webhooks/…')}
                    mono invalid={!!errors.webhookUrl}
                />
            </Field>
            <SetupGuide type={watchedType} />
        </FormStep>
    );
}

// ─── Preview & test ───────────────────────────────────────────────────────────

const maskToken = (v: string) => v.length > 8 ? v.slice(0, 6) + '••••' + v.slice(-4) : v ? '••••••' : '';
const shortUrl = (v: string) => v.replace(/^https?:\/\//, '').slice(0, 32) + (v.length > 40 ? '…' : '');

/** 미리보기의 설정 요약 한 줄. value가 비면 `미입력`(또는 편집 중 비밀값이면 `저장된 값`)이다. */
interface SummaryRow { label: string; value: string; secret?: boolean }

function summaryRows(v: ChannelFormValues, keepsSecret: boolean): (SummaryRow & { kept: boolean })[] {
    const rows: SummaryRow[] = (() => {
        switch (v.type) {
            case 'telegram':
                return [{ label: 'Bot Token', value: maskToken(v.botToken ?? ''), secret: true }, { label: 'Chat ID', value: v.chatId ?? '' }];
            case 'webhook':
                return [{ label: 'URL', value: shortUrl(v.url ?? ''), secret: true }];
            case 'email': {
                const host = v.host?.trim();
                return [
                    { label: 'SMTP', value: host ? `${host}:${v.port?.trim() || defaultPort(v.security)}` : '' },
                    { label: '받는 사람', value: (() => { const to = splitRecipients(v.to); return to.length > 1 ? `${to[0]} 외 ${to.length - 1}명` : to[0] ?? ''; })() },
                ];
            }
            case 'ntfy':
                return [{ label: '토픽', value: v.topic ?? '' }, { label: '서버', value: (v.serverUrl?.trim() || 'https://ntfy.sh').replace(/^https?:\/\//, '') }];
            default:
                return [{ label: 'Webhook', value: shortUrl(v.webhookUrl ?? ''), secret: true }];
        }
    })();
    return rows.map(row => ({ ...row, kept: !!row.secret && keepsSecret }));
}

/** 설정 요약 한 줄. 값이 잘릴 수 있어 라벨이 줄지 않게 한다. 상자 없이 줄로만 둔다: 상자는 메시지 미리보기 하나다. */
function ConfigRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 items-center justify-between gap-3">
            <span className="text-text-muted type-caption shrink-0">{label}</span>
            {children}
        </div>
    );
}

function ChannelPreviewCard({ type, name, rows }: { type: ChannelType; name: string; rows: ReturnType<typeof summaryRows> }) {
    const meta = CHANNEL_META[type];
    const PreviewComponent = PREVIEW_BY_TYPE[type];
    return (
        <div className="hidden @4xl:block space-y-heading">
            <div>
                <p className="type-label text-text">채널 미리보기</p>
                <p className="mt-intra type-body text-text-muted">알림이 이 모양으로 도착합니다</p>
            </div>
            <div className="space-y-heading">
                {/* Identity */}
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border border-border bg-surface">
                        <meta.Icon size={20} className="text-text-muted" />
                    </div>
                    <div className="min-w-0">
                        {name
                            ? <Truncate as="p" text={name} className="type-body text-text" />
                            : <p className="type-body text-text-muted">채널 이름 미입력</p>}
                        <p className="type-body text-text-muted">{meta.label}</p>
                    </div>
                </div>

                {/* Config summary */}
                <div className="space-y-label type-control">
                    {rows.map(row => (
                        <ConfigRow key={row.label} label={row.label}>
                            {row.value
                                ? <Truncate text={row.value} className="font-mono text-text-muted text-right" />
                                : <span className="text-text-faint">{row.kept ? '저장된 값' : '미입력'}</span>}
                        </ConfigRow>
                    ))}
                </div>

                {/* Actual message preview */}
                <div>
                    <p className="type-label text-text-muted mb-label">테스트 메시지 미리보기</p>
                    <PreviewComponent name={name} />
                </div>
            </div>
        </div>
    );
}

function TestOutcome({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
    return (
        <div className="flex items-start gap-2">
            {ok ? <CircleCheck className="text-ok-text icon-lead" /> : <CircleAlert className="text-crit-text icon-lead" />}
            <div className="min-w-0">
                <p className="type-body text-text">{title}</p>
                <p className="mt-intra break-words type-body text-text-muted">{detail}</p>
            </div>
        </div>
    );
}

function ChannelTestCard({ state, time, error, onTest }: { state: TestState; time: string; error: string; onTest: () => void }) {
    return (
        <div className="space-y-heading">
            <div>
                <p className="type-label text-text">테스트 발송</p>
                <p className="mt-intra type-body text-text-muted">지금 입력한 값으로 테스트 메시지를 보냅니다. 채널은 저장하지 않습니다.</p>
            </div>
            <div className="space-y-label">
                <Button
                    type="button"
                    variant="secondary"
                    onClick={onTest}
                    loading={state === 'loading'}
                    className="w-full"
                >
                    <Send />
                    테스트 발송
                </Button>

                {/* 결과 자리는 늘 있는 role=status다. 결과 줄을 새로 끼우면 화면 낭독기가 읽지 않았다(alerts#31b). */}
                <div role="status">
                    {state === 'success' && <TestOutcome ok title="테스트 메시지를 보냈습니다" detail={`${time}에 보냈습니다. 채널에서 메시지를 확인하세요`} />}
                    {state === 'error' && <TestOutcome ok={false} title="보내지 못했습니다" detail={error} />}
                    {state === 'invalid' && <TestOutcome ok={false} title="보내지 않았습니다" detail="오류가 표시된 칸을 먼저 고치세요" />}
                </div>
            </div>
        </div>
    );
}
