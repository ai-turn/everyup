// 알림 채널 폼의 검증 규칙. 화면이 없는 순수 함수만 둔다.
import { z } from 'zod';
import type { NotificationChannelType } from '../../services/api';

export type ChannelType = NotificationChannelType;
export const CHANNEL_TYPES: readonly ChannelType[] = ['telegram', 'discord', 'slack', 'webhook', 'email', 'ntfy'];

// 서버(webhook_validator.go)와 같은 규칙: HTTPS이고 서비스 도메인이어야 한다.
const WEBHOOK_HOSTS: Record<'discord' | 'slack', string[]> = {
    discord: ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'],
    slack: ['hooks.slack.com'],
};

export function webhookUrlError(type: 'discord' | 'slack', value: string): string | null {
    let url: URL;
    try { url = new URL(value); } catch { return 'URL 형식이 아닙니다'; }
    if (url.protocol !== 'https:') return 'Webhook URL은 https://로 시작해야 합니다';
    if (!WEBHOOK_HOSTS[type].includes(url.hostname)) {
        return type === 'slack' ? 'Slack Webhook은 hooks.slack.com 주소입니다' : 'Discord Webhook은 discord.com 주소입니다';
    }
    return null;
}

/** 사용자가 고른 주소(Webhook·ntfy 서버). 내부 주소 차단은 서버가 한다(netguard). */
export function httpUrlError(value: string): string | null {
    let url: URL;
    try { url = new URL(value); } catch { return 'URL 형식이 아닙니다'; }
    return url.protocol === 'https:' || url.protocol === 'http:' ? null : 'http:// 또는 https://로 시작해야 합니다';
}

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+$/;
/** 받는 주소 칸: 쉼표·공백·줄바꿈으로 여러 개. */
export const splitRecipients = (value = '') => value.split(/[\s,;]+/).filter(Boolean);
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const NTFY_TOPIC_PATTERN = /^[-_A-Za-z0-9]{1,64}$/;

/** 편집 중인 채널과 같은 유형이면 비밀값 칸을 비워 둬도 된다 — 서버가 저장된 값을 유지한다. */
export const channelSchema = (storedType?: ChannelType) => z.object({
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

export type ChannelFormValues = z.infer<ReturnType<typeof channelSchema>>;
