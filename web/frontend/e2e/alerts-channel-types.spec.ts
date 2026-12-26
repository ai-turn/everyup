import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

// Webhook·이메일·ntfy 채널: 유형을 고르면 그 유형의 칸만 보이고, 자주 바꾸지 않는 설정은 접혀 있으며,
// 테스트 발송과 추가가 서버 모양(models.WebhookConfig·EmailConfig·NtfyConfig)의 설정을 보낸다.

async function openChannelForm(page: Page, type: 'webhook' | 'email' | 'ntfy') {
  await page.goto('./alerts?tab=channels');
  // 빈 목록이면 머리말과 빈 상태 두 곳에 같은 버튼이 있다(L4). 머리말 것을 쓴다.
  await page.getByRole('button', { name: '채널 추가' }).first().click();
  const panel = page.getByRole('dialog', { name: '채널 추가' });
  await panel.locator('label', { has: page.locator(`input[type="radio"][value="${type}"]`) }).click();
  return panel;
}

const sent = (state: Awaited<ReturnType<typeof uptimeFixture>>, path: string) =>
  state.requests.filter((r) => r.method === 'POST' && r.path === path).map((r) => r.body as unknown as { type: string; config: Record<string, unknown> });

test('webhook: URL in front, secret header folded, test and add send the same config', async ({ page }) => {
  const state = await uptimeFixture(page);
  const panel = await openChannelForm(page, 'webhook');

  await expect(panel.getByLabel('헤더 이름')).toBeHidden();
  await panel.getByLabel('채널 이름').fill('n8n 장애 흐름');
  await panel.getByLabel('URL').fill('ftp://hooks.example.com');
  await panel.getByRole('button', { name: '테스트 발송' }).click();
  await expect(panel.getByText('http:// 또는 https://로 시작하는 주소를 입력하세요')).toBeVisible();

  await panel.getByLabel('URL').fill('https://hooks.example.com/everyup');
  await panel.getByText('인증 헤더').click();
  await panel.getByLabel('헤더 이름').fill('X-Key');
  await panel.getByLabel('헤더 값').fill('s3cret');
  await expect(panel.getByText('X-Key', { exact: true })).toBeVisible();

  await panel.getByRole('button', { name: '테스트 발송' }).click();
  await expect(panel.getByText('테스트 메시지를 보냈습니다')).toBeVisible();
  const expected = { url: 'https://hooks.example.com/everyup', headerName: 'X-Key', headerValue: 's3cret' };
  expect(sent(state, '/notifications/test')[0]).toMatchObject({ type: 'webhook', config: expected });

  await page.locator('button[type="submit"][form="channel-form"]').click();
  await expect(panel).toBeHidden();
  expect(sent(state, '/notifications')[0]).toMatchObject({ name: 'n8n 장애 흐름', type: 'webhook', config: expected });
});

test('email: security folded with its default, recipients split, no clear-text password', async ({ page }) => {
  const state = await uptimeFixture(page);
  const panel = await openChannelForm(page, 'email');

  // 접힌 요약이 기본값을 말한다.
  await expect(panel.getByText('STARTTLS · 포트 587')).toBeVisible();
  await expect(panel.getByRole('group', { name: '연결 보안' })).toBeHidden();

  await panel.getByLabel('채널 이름').fill('운영팀 메일');
  await panel.getByLabel('SMTP 서버').fill('smtp.example.com');
  await panel.getByLabel('사용자 이름').fill('alerts');
  await panel.getByLabel('비밀번호').fill('pw');
  await panel.getByLabel('보내는 주소').fill('alerts@example.com');
  await panel.getByLabel('받는 주소').fill('ops@example.com, dev@example.com');

  await panel.getByText('연결 보안').first().click();
  await panel.getByRole('button', { name: '암호화 안 함' }).click();
  await expect(panel.getByText('암호화 안 함 · 포트 587')).toBeVisible();
  await page.locator('button[type="submit"][form="channel-form"]').click();
  await expect(panel.getByText('비밀번호를 쓰려면 연결 보안을 STARTTLS나 TLS로 선택하세요')).toBeVisible();
  expect(sent(state, '/notifications')).toHaveLength(0);

  await panel.getByRole('button', { name: 'TLS', exact: true }).click();
  await expect(panel.getByText('TLS · 포트 465')).toBeVisible();
  await page.locator('button[type="submit"][form="channel-form"]').click();
  await expect(panel).toBeHidden();
  expect(sent(state, '/notifications')[0]).toMatchObject({
    type: 'email',
    config: { host: 'smtp.example.com', security: 'tls', username: 'alerts', password: 'pw', from: 'alerts@example.com', to: ['ops@example.com', 'dev@example.com'] },
  });
  expect(sent(state, '/notifications')[0].config).not.toHaveProperty('port');
});

test('ntfy: topic is checked, server defaults to ntfy.sh', async ({ page }) => {
  const state = await uptimeFixture(page);
  const panel = await openChannelForm(page, 'ntfy');

  await panel.getByLabel('채널 이름').fill('내 휴대폰');
  await panel.getByLabel('토픽').fill('my alerts');
  await page.locator('button[type="submit"][form="channel-form"]').click();
  await expect(panel.getByText('토픽 이름은 영문, 숫자, -, _만 사용해 64자까지 입력하세요')).toBeVisible();

  await panel.getByLabel('토픽').fill('everyup-alerts');
  await page.locator('button[type="submit"][form="channel-form"]').click();
  await expect(panel).toBeHidden();
  expect(sent(state, '/notifications')[0]).toMatchObject({ type: 'ntfy', config: { serverUrl: '', topic: 'everyup-alerts', token: '' } });
});
