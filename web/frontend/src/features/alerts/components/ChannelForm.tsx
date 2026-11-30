import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { useForm, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '../../../utils/errors';
import { FormStep, Field } from './FormLayout';
import { Button, Input, SegmentedControl } from '../../../components/common';
import { IconTelegram, IconDiscord, IconSlack } from '../../../components/icons/ChannelIcons';
import {
    api,
    type CreateNotificationChannelData,
    type NotificationChannel,
    type NotificationChannelType,
    type SmtpSecurity,
} from '../../../services/api';
import { SetupGuide } from './SetupGuide';
import { TelegramPreview, DiscordPreview, SlackPreview, WebhookPreview, EmailPreview, NtfyPreview } from './ChannelPreview';
import { Bell, CircleAlert, CircleCheck, Mail, Send, Webhook } from 'lucide-react';

type ChannelType = NotificationChannelType;
const CHANNEL_TYPES: readonly ChannelType[] = ['telegram', 'discord', 'slack', 'webhook', 'email', 'ntfy'];

// ─── Schema ───────────────────────────────────────────────────────────────────

// 서버(webhook_validator.go)와 같은 규칙: HTTPS이고 서비스 도메인이어야 한다.
const WEBHOOK_HOSTS: Record<'discord' | 'slack', string[]> = {
    discord: ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'],
    slack: ['hooks.slack.com'],
};

function webhookUrlError(type: 'discord' | 'slack', value: string): string | null {
    let url: URL;
    try { url = new URL(value); } catch { return 'URL 형식이 아닙니다'; }
    if (url.protocol !== 'https:') return 'Webhook URL은 https://로 시작해야 합니다';
    if (!WEBHOOK_HOSTS[type].includes(url.hostname)) {
        return type === 'slack' ? 'Slack Webhook은 hooks.slack.com 주소입니다' : 'Discord Webhook은 discord.com 주소입니다';
    }
    return null;
}

/** 사용자가 고른 주소(Webhook·ntfy 서버). 내부 주소 차단은 서버가 한다(netguard). */
function httpUrlError(value: string): string | null {
    let url: URL;
    try { url = new URL(value); } catch { return 'URL 형식이 아닙니다'; }
    return url.protocol === 'https:' || url.protocol === 'http:' ? null : 'http:// 또는 https://로 시작해야 합니다';
}

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+$/;
/** 받는 주소 칸: 쉼표·공백·줄바꿈으로 여러 개. */
const splitRecipients = (value = '') => value.split(/[\s,;]+/).filter(Boolean);
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const NTFY_TOPIC_PATTERN = /^[-_A-Za-z0-9]{1,64}$/;

/** 편집 중인 채널과 같은 유형이면 비밀값 칸을 비워 둬도 된다 — 서버가 저장된 값을 유지한다. */
const channelSchema = (storedType?: ChannelType) => z.object({
    name: z.string().trim().min(2, '이름이 너무 짧습니다 (2자 이상)'),
    type: z.enum(CHANNEL_TYPES),
    botToken: z.string().optional(),
    chatId: z.string().optional(),
    webhookUrl: z.string().optional(),
    url: z.string().optional(),
    headerName: z.string().optional(),
    headerValue: z.string().optional(),
    host: z.string().optional(),
    port: z.string().optional(),
    security: z.enum(['starttls', 'tls', 'none']).optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    serverUrl: z.string().optional(),
    topic: z.string().optional(),
    token: z.string().optional(),
}).superRefine((data, ctx) => {
    const keepsSecret = data.type === storedType;
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (data.type === 'telegram') {
        if (!keepsSecret && !data.botToken?.trim()) issue('botToken', 'Bot Token을 입력하세요');
        if (!data.chatId?.trim()) issue('chatId', '채팅 ID를 입력하세요');
    }

    if (data.type === 'discord' || data.type === 'slack') {
        const url = data.webhookUrl?.trim();
        if (!url) {
            if (!keepsSecret) issue('webhookUrl', 'Webhook URL을 입력하세요');
        } else {
            const message = webhookUrlError(data.type, url);
            if (message) issue('webhookUrl', message);
        }
    }

    if (data.type === 'webhook') {
        const url = data.url?.trim();
        if (!url) {
            if (!keepsSecret) issue('url', 'URL을 입력하세요');
        } else {
            const message = httpUrlError(url);
            if (message) issue('url', message);
        }
        const header = data.headerName?.trim();
        if (header && !HEADER_NAME_PATTERN.test(header)) issue('headerName', '헤더 이름에는 공백이나 :를 쓸 수 없습니다');
        if (!header && data.headerValue?.trim()) issue('headerName', '헤더 이름을 입력하세요');
    }

    if (data.type === 'email') {
        if (!data.host?.trim()) issue('host', 'SMTP 서버를 입력하세요');
        const port = data.port?.trim();
        if (port && !(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) issue('port', '1~65535 사이의 숫자를 입력하세요');
        if (!EMAIL_PATTERN.test(data.from?.trim() ?? '')) issue('from', '보내는 주소를 입력하세요 (예: alerts@example.com)');
        const to = splitRecipients(data.to);
        if (to.length === 0) issue('to', '받는 주소를 하나 이상 입력하세요');
        else if (to.some(a => !EMAIL_PATTERN.test(a))) issue('to', '메일 주소 형식이 아닌 값이 있습니다');
        if (data.password && data.security === 'none') issue('password', '비밀번호는 STARTTLS나 TLS 연결에서만 보낼 수 있습니다');
    }

    if (data.type === 'ntfy') {
        if (!NTFY_TOPIC_PATTERN.test(data.topic?.trim() ?? '')) issue('topic', '영문·숫자·-·_로 된 토픽 이름을 입력하세요 (64자까지)');
        const server = data.serverUrl?.trim();
        if (server) {
            const message = httpUrlError(server);
            if (message) issue('serverUrl', message);
        }
    }
});

type ChannelFormValues = z.infer<ReturnType<typeof channelSchema>>;

// ─── Channel type metadata ────────────────────────────────────────────────────

type IconComponent = React.FC<{ size?: number; className?: string }>;

// 브랜드 채널은 브랜드 색, 나머지는 강조색이다. 아이콘: 브랜드 로고 / Lucide(Webhook·Mail·Bell).
const ACCENT = { color: 'text-accent', colorBg: 'bg-accent-bg border-accent' };

const CHANNEL_META: Record<ChannelType, {
    label: string;
    sub: string;
    color: string;
    colorBg: string;
    Icon: IconComponent;
    namePlaceholder: string;
}> = {
    telegram: { label: 'Telegram', sub: 'Bot API', color: 'text-[#26A5E4]', colorBg: 'bg-[#26A5E4]/10 border-[#26A5E4]', Icon: IconTelegram, namePlaceholder: '예: 내 텔레그램 봇' },
    discord: { label: 'Discord', sub: 'Webhook', color: 'text-[#5865F2]', colorBg: 'bg-[#5865F2]/10 border-[#5865F2]', Icon: IconDiscord, namePlaceholder: '예: #alerts 채널' },
    slack: { label: 'Slack', sub: 'Webhook', color: 'text-[#E01E5A]', colorBg: 'bg-[#E01E5A]/10 border-[#E01E5A]', Icon: IconSlack, namePlaceholder: '예: #incidents 채널' },
    webhook: { label: 'Webhook', sub: 'JSON POST', ...ACCENT, Icon: Webhook, namePlaceholder: '예: n8n 장애 흐름' },
    email: { label: '이메일', sub: 'SMTP', ...ACCENT, Icon: Mail, namePlaceholder: '예: 운영팀 메일' },
    ntfy: { label: 'ntfy', sub: '푸시 알림', ...ACCENT, Icon: Bell, namePlaceholder: '예: 내 휴대폰' },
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
}

type TestState = 'idle' | 'loading' | 'success' | 'error';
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

export function ChannelForm({ onSuccess, onCancel, channel, onSubmittingChange }: ChannelFormProps) {

    const isEdit = !!channel;
    const storedType = channel?.type;
    const schema = useMemo(() => channelSchema(storedType), [storedType]);
    const storedConfig = useMemo(() => parseConfig(channel), [channel]);

    const [testState, setTestState] = useState<TestState>('idle');
    const [testError, setTestError] = useState('');
    const [testTime, setTestTime] = useState('');

    const { register, handleSubmit, watch, reset, getValues, setValue, trigger, formState: { errors } } = useForm<ChannelFormValues>({
        resolver: zodResolver(schema),
        defaultValues: EMPTY_VALUES,
    });

    useEffect(() => {
        reset(channel ? channelToFormValues(channel, storedConfig) : EMPTY_VALUES);
    }, [channel, storedConfig, reset]);

    const values = watch();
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
                toast.success('채널이 수정되었습니다');
            } else {
                await api.createNotificationChannel(buildPayload(data));
                toast.success('채널이 추가되었습니다');
            }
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
        const valid = await trigger();
        if (!valid) {
            // 필드 아래 인라인 오류가 정본이다. 결과 상자에 이유만 남긴다(DESIGN §7).
            setTestState('error');
            setTestError('필수 항목을 먼저 입력하세요');
            return;
        }

        setTestState('loading');
        setTestError('');
        onSubmittingChange?.(true);
        try {
            await api.testNotificationChannelConfig(buildPayload(getValues()), channel?.id);
            setTestState('success');
            setTestTime(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        } catch (error) {
            setTestState('error');
            setTestError(getErrorMessage(error));
        } finally {
            onSubmittingChange?.(false);
        }
    };

    return (
        <form id="channel-form" onSubmit={handleSubmit(onSubmit)}>
            <div className="max-w-350 mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5">

                {/* ── Left: form steps ─────────────────────────────────── */}
                <div className="section-stack min-w-0">
                    <ChannelTypeStep register={register} errors={errors} type={watchedType} />
                    <ChannelCredentialsStep
                        register={register}
                        errors={errors}
                        type={watchedType}
                        keepsSecret={keepsSecret}
                        hasStored={hasStored}
                        values={values}
                        onSecurityChange={v => setValue('security', v, { shouldValidate: !!errors.password })}
                    />
                </div>

                {/* ── Right: preview (lg+) + test (모든 폭, 좁으면 폼 아래) ──────── */}
                <div>
                    <div className="lg:sticky lg:top-6 space-y-section">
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
}

function ChannelTypeStep({ register, errors, type: watchedType }: StepProps) {
    return (
        <FormStep n={1} title="채널 유형">
            <Field label="유형">
                <div className="grid grid-cols-3 gap-3">
                    {CHANNEL_TYPES.map(type => {
                        const m = CHANNEL_META[type];
                        const active = watchedType === type;
                        return (
                            <label
                                key={type}
                                className={`flex flex-col items-center gap-2 p-4 border-2 rounded-xl cursor-pointer transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${
                                    active
                                        ? m.colorBg
                                        : 'border-border hover:border-border'
                                }`}
                            >
                                <input {...register('type')} type="radio" value={type} className="sr-only" />
                                <m.Icon size={20} className={active ? m.color : 'text-text-faint'} />
                                {/* 선택지 카드의 제목 → 설명 4px(DESIGN.md §6) */}
                                <span className="flex flex-col items-center">
                                    <span className={`type-control ${active ? 'text-text' : 'text-text-muted'}`}>{m.label}</span>
                                    <span className="mt-1 type-caption-stack text-text-muted">{m.sub}</span>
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

/** 자주 바꾸지 않는 설정을 접어 둔다. 요약에 지금 값을 보이고, 안에 오류가 있으면 펼친다. */
function Advanced({ title, summary, hasError, children }: { title: string; summary: string; hasError: boolean; children: ReactNode }) {
    return (
        <details open={hasError || undefined}>
            <summary className="cursor-pointer type-label text-text">
                {title}
                {summary && <span className="ml-2 type-caption text-text-muted">{summary}</span>}
            </summary>
            <div className="mt-4 space-y-heading">{children}</div>
        </details>
    );
}

function ChannelCredentialsStep({ register, errors, type: watchedType, keepsSecret, hasStored, values, onSecurityChange }: StepProps & {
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
            <FormStep n={2} title="연결 설정">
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
                        mono
                    />
                </Field>
                <SetupGuide type="telegram" />
            </FormStep>
        );
    }

    if (watchedType === 'webhook') {
        const headerValue = optionalSecret('headerValue');
        return (
            <FormStep n={2} title="연결 설정">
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
                    <Field htmlFor="channel-header-name" label="헤더 이름" error={errors.headerName?.message}>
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
            <FormStep n={2} title="연결 설정">
                <Field htmlFor="channel-smtp-host" label="SMTP 서버" required error={errors.host?.message}>
                    <Input id="channel-smtp-host" {...register('host')} placeholder="smtp.example.com" mono invalid={!!errors.host} />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-heading">
                    <Field htmlFor="channel-smtp-username" label="사용자 이름" error={errors.username?.message}>
                        <Input id="channel-smtp-username" {...register('username')} mono autoComplete="off" />
                    </Field>
                    <Field htmlFor="channel-smtp-password" label="비밀번호" error={errors.password?.message} hint={password.hint}>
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
            <FormStep n={2} title="연결 설정">
                <Field htmlFor="channel-ntfy-topic" label="토픽" required error={errors.topic?.message} hint="ntfy 앱에서 구독한 토픽 이름">
                    <Input id="channel-ntfy-topic" {...register('topic')} placeholder="everyup-alerts" mono invalid={!!errors.topic} />
                </Field>
                <Field htmlFor="channel-ntfy-server" label="서버" error={errors.serverUrl?.message}>
                    <Input id="channel-ntfy-server" {...register('serverUrl')} placeholder="https://ntfy.sh" mono invalid={!!errors.serverUrl} />
                </Field>
                <Field htmlFor="channel-ntfy-token" label="접근 토큰" error={errors.token?.message} hint={token.hint}>
                    <Input id="channel-ntfy-token" {...register('token')} placeholder={token.placeholder || 'tk_…'} mono autoComplete="off" />
                </Field>
            </FormStep>
        );
    }

    return (
        <FormStep n={2} title="연결 설정">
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

/** 설정 요약 한 줄. 값이 잘릴 수 있어 라벨이 줄지 않게 한다. */
function ConfigRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between px-3 py-2 bg-surface-hover/50 rounded-lg gap-3">
            <span className="text-text-faint type-caption shrink-0">{label}</span>
            {children}
        </div>
    );
}

function ChannelPreviewCard({ type, name, rows }: { type: ChannelType; name: string; rows: ReturnType<typeof summaryRows> }) {
    const meta = CHANNEL_META[type];
    const PreviewComponent = PREVIEW_BY_TYPE[type];
    return (
        <div className="hidden lg:block">
            <div className="flex items-center gap-3 mb-4">
                <div>
                    <p className="type-label text-text">채널 미리보기</p>
                    <p className="mt-1 type-body text-text-muted">실제 전송 메시지 형식</p>
                </div>
            </div>
            <div className="space-y-heading">
                {/* Identity */}
                <div className="flex items-center gap-3 p-3 bg-surface-hover/50 rounded-xl">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border-2 ${meta.colorBg}`}>
                        <meta.Icon size={20} className={meta.color} />
                    </div>
                    <div className="min-w-0">
                        <p className="type-body text-text truncate">
                            {name || <span className="text-text-muted font-normal">채널 이름 미입력</span>}
                        </p>
                        <p className="type-body text-text-muted">{meta.label}</p>
                    </div>
                </div>

                {/* Config summary */}
                <div className="space-y-label type-control">
                    {rows.map(row => (
                        <ConfigRow key={row.label} label={row.label}>
                            <span className="font-mono text-text-muted truncate text-right">
                                {row.value || <span className="text-text-faint">{row.kept ? '저장된 값' : '미입력'}</span>}
                            </span>
                        </ConfigRow>
                    ))}
                </div>

                {/* Actual message preview */}
                <div>
                    <p className="type-label text-text-muted mb-2">테스트 메시지 미리보기</p>
                    <PreviewComponent name={name} />
                </div>
            </div>
        </div>
    );
}

function TestOutcome({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
    return (
        <div className="flex items-start gap-2 px-3 py-2.5 bg-surface-hover rounded-md">
            {ok ? <CircleCheck className="text-ok-text icon-lead" /> : <CircleAlert className="text-crit-text icon-lead" />}
            <div>
                <p className="type-body text-text">{title}</p>
                <p className="mt-1 type-body text-text-muted">{detail}</p>
            </div>
        </div>
    );
}

function ChannelTestCard({ state, time, error, onTest }: { state: TestState; time: string; error: string; onTest: () => void }) {
    return (
        <div>
            <div className="flex items-center gap-3 mb-4">
                <Send className="text-text-faint" />
                <div>
                    <p className="type-label text-text">테스트 전송</p>
                    <p className="mt-1 type-body text-text-muted">실제 채널로 테스트 메시지 발송</p>
                </div>
            </div>
            <div className="space-y-label">
                <p className="type-body text-text-muted">
                    현재 입력값으로 테스트 메시지를 보냅니다. 채널은 저장되지 않습니다.
                </p>

                <Button
                    type="button"
                    variant="secondary"
                    onClick={onTest}
                    loading={state === 'loading'}
                    className="w-full"
                >
                    <Send />
                    테스트 전송
                </Button>

                {state === 'success' && <TestOutcome ok title="발송 성공" detail={`${time}에 전송되었습니다`} />}
                {state === 'error' && <TestOutcome ok={false} title="발송 실패" detail={error} />}
            </div>
        </div>
    );
}
