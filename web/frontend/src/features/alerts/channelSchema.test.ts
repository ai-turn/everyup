import { describe, expect, it } from 'vitest';
import { channelSchema, httpUrlError, splitRecipients, webhookUrlError, type ChannelType } from './channelSchema';

describe('webhookUrlError', () => {
  it('accepts the service hosts the server accepts', () => {
    expect(webhookUrlError('discord', 'https://discord.com/api/webhooks/1/x')).toBeNull();
    expect(webhookUrlError('discord', 'https://ptb.discord.com/api/webhooks/1/x')).toBeNull();
    expect(webhookUrlError('slack', 'https://hooks.slack.com/services/T/B/x')).toBeNull();
    // URL lowercases the host, so a pasted upper-case address still passes.
    expect(webhookUrlError('slack', 'https://HOOKS.SLACK.COM/services/T/B/x')).toBeNull();
  });

  it('rejects non-URLs, plain http, and look-alike hosts', () => {
    expect(webhookUrlError('slack', 'hooks.slack.com/services/x')).toBe('https://로 시작하는 Webhook URL을 입력하세요');
    expect(webhookUrlError('slack', 'http://hooks.slack.com/services/x')).toBe('https://로 시작하는 Webhook URL을 입력하세요');
    expect(webhookUrlError('discord', 'https://discord.com.evil.example/api/webhooks/1/x')).toBe('https://discord.com으로 시작하는 Discord Webhook URL을 입력하세요');
    expect(webhookUrlError('slack', 'https://evil.example/hooks.slack.com')).toBe('https://hooks.slack.com으로 시작하는 Slack Webhook URL을 입력하세요');
  });

  it('does not accept one service URL for the other', () => {
    expect(webhookUrlError('slack', 'https://discord.com/api/webhooks/1/x')).not.toBeNull();
  });
});

describe('channelSchema', () => {
  const issues = (input: Record<string, string>, storedType?: ChannelType) => {
    const result = channelSchema(storedType).safeParse(input);
    return result.success ? {} : Object.fromEntries(result.error.issues.map(i => [i.path.join('.'), i.message]));
  };

  it('requires the secret for a new channel', () => {
    expect(issues({ name: 'ops', type: 'telegram', botToken: ' ', chatId: '' })).toEqual({ botToken: 'Bot Token을 입력하세요', chatId: '채팅 ID를 입력하세요' });
    expect(issues({ name: 'ops', type: 'slack', webhookUrl: '  ' })).toEqual({ webhookUrl: 'Webhook URL을 입력하세요' });
  });

  it('lets an edit keep the stored secret, but still checks a new one', () => {
    expect(issues({ name: 'ops', type: 'telegram', chatId: '42' }, 'telegram')).toEqual({});
    expect(issues({ name: 'ops', type: 'slack' }, 'slack')).toEqual({});
    expect(issues({ name: 'ops', type: 'slack', webhookUrl: 'http://hooks.slack.com/x' }, 'slack')).toHaveProperty('webhookUrl');
  });

  it('asks for a new secret when an edit switches the channel type', () => {
    expect(issues({ name: 'ops', type: 'discord' }, 'slack')).toEqual({ webhookUrl: 'Webhook URL을 입력하세요' });
  });

  it('trims the name before checking its length', () => {
    expect(issues({ name: ' a ', type: 'slack', webhookUrl: 'https://hooks.slack.com/x' })).toEqual({ name: '이름을 2자 이상 입력하세요' });
  });

  it('checks a generic webhook URL and its optional auth header', () => {
    expect(issues({ name: 'ops', type: 'webhook', url: 'http://10.0.0.5/hook' })).toEqual({});
    expect(issues({ name: 'ops', type: 'webhook', url: 'ftp://x/hook' })).toEqual({ url: 'http:// 또는 https://로 시작하는 주소를 입력하세요' });
    expect(issues({ name: 'ops', type: 'webhook', url: 'https://x/h', headerName: 'X Token' })).toHaveProperty('headerName');
    expect(issues({ name: 'ops', type: 'webhook', url: 'https://x/h', headerValue: 'secret' })).toEqual({ headerName: '헤더 이름을 입력하세요' });
  });

  it('validates email addresses, port range, and refuses a password over plain SMTP', () => {
    const email = { name: 'ops', type: 'email', host: 'smtp.example.com', from: 'a@example.com', to: 'b@example.com, c@example.com' };
    expect(issues(email)).toEqual({});
    expect(issues({ ...email, port: '65536' })).toEqual({ port: '1~65535 사이의 숫자를 입력하세요' });
    expect(issues({ ...email, to: 'b@example.com, nope' })).toEqual({ to: '받는 주소를 name@example.com 형식으로 입력하세요' });
    expect(issues({ ...email, to: ' , ' })).toEqual({ to: '받는 주소를 하나 이상 입력하세요' });
    expect(issues({ ...email, password: 'p', security: 'none' })).toHaveProperty('password');
    expect(issues({ ...email, password: 'p', security: 'tls' })).toEqual({});
  });

  it('limits ntfy topics to URL-safe names', () => {
    expect(issues({ name: 'ops', type: 'ntfy', topic: 'everyup-alerts_1' })).toEqual({});
    expect(issues({ name: 'ops', type: 'ntfy', topic: 'a/b' })).toHaveProperty('topic');
    expect(issues({ name: 'ops', type: 'ntfy', topic: 'x'.repeat(65) })).toHaveProperty('topic');
  });
});

describe('helpers', () => {
  it('splits recipients on commas, semicolons, and whitespace', () => {
    expect(splitRecipients('a@x.io, b@x.io;c@x.io\n d@x.io')).toEqual(['a@x.io', 'b@x.io', 'c@x.io', 'd@x.io']);
    expect(splitRecipients()).toEqual([]);
  });

  it('accepts only http and https for user-chosen URLs', () => {
    expect(httpUrlError('https://ntfy.sh')).toBeNull();
    expect(httpUrlError('javascript:alert(1)')).not.toBeNull();
  });
});
