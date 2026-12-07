export type ChannelStyle = { bg: string; text: string };

// 채널 아바타는 브랜드 색을 쓰지 않는다 — 테마 토큰 밖의 색이고, 아이콘이 이미 채널을 구분한다.
// 바탕은 surface + 테두리다. surface-hover 채움은 hover된 행 바탕과 같아 행 위에서 아바타가 사라졌다(alerts#55).
const channelStyle: ChannelStyle = { bg: 'bg-surface border border-border', text: 'text-text-muted' };

export function getChannelStyle(_type: string): ChannelStyle {
  return channelStyle;
}

const channelNames: Record<string, string> = {
  telegram: 'Telegram', discord: 'Discord', slack: 'Slack', webhook: 'Webhook', email: '이메일', ntfy: 'ntfy',
};

export function getChannelName(type: string): string {
  return channelNames[type] ?? type;
}

// Brand name + transport, e.g. "Telegram · Bot API" — brand names are not translated
const channelSubtitles: Record<string, string> = {
  telegram: 'Telegram · Bot API',
  discord: 'Discord · Webhook',
  slack: 'Slack · Webhook',
  webhook: 'Webhook · JSON POST',
  email: '이메일 · SMTP',
  ntfy: 'ntfy · 푸시 알림',
};

export function getChannelSubtitle(type: string): string {
  return channelSubtitles[type] ?? type;
}
