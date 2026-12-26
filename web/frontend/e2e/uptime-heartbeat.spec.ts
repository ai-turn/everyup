import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

test('heartbeat: add with interval and grace, then copy the signal URL and examples', async ({ page }) => {
  const state = await uptimeFixture(page);
  await page.goto('./servers/server-1/uptime');
  await page.getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
  await dialog.getByRole('textbox', { name: '이름', exact: true }).fill('Nightly backup');
  await dialog.getByRole('combobox', { name: /^방식/ }).click();
  await page.getByRole('option', { name: /하트비트/ }).click();
  // 주소·포트·타임아웃은 하트비트에 없다.
  await expect(dialog.getByRole('textbox', { name: 'URL', exact: true })).toHaveCount(0);
  const every = dialog.getByRole('spinbutton', { name: '작업 주기', exact: true });
  const grace = dialog.getByRole('spinbutton', { name: '유예 시간', exact: true });
  await expect(every).toHaveValue('1');
  await expect(grace).toHaveValue('30');

  await every.fill('10');
  await dialog.getByRole('combobox', { name: '작업 주기 단위' }).click();
  await page.getByRole('option', { name: '초', exact: true }).click();
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(every).toHaveAccessibleDescription('30초에서 31일 사이로 입력하세요');
  expect(state.requests.filter((request) => request.method === 'POST')).toHaveLength(0);

  await dialog.getByRole('combobox', { name: '작업 주기 단위' }).click();
  await page.getByRole('option', { name: '시간', exact: true }).click();
  await every.fill('6');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const create = state.requests.find((request) => request.method === 'POST' && request.path === '/services');
  expect(create?.body).toMatchObject({ name: 'Nightly backup', type: 'push', interval: 21_600, gracePeriod: 1800 });
  expect(create?.body).not.toHaveProperty('url');

  // 첫 신호 전에는 주소와 명령 예시가 펼쳐져 있다. 응답 시간 차트는 없다.
  await expect(page.getByRole('heading', { level: 1, name: 'Nightly backup' })).toBeVisible();
  const section = page.getByRole('region', { name: '하트비트 URL' });
  await expect(section.locator('[data-push-url]')).toHaveText(/\/api\/v1\/push\/tok-first$/);
  await expect(section.getByText('첫 신호 대기')).toBeVisible();
  await expect(section.locator('pre')).toHaveText(/^curl -fsS -m 10 --retry 3 .*\/api\/v1\/push\/tok-first$/);
  await section.getByRole('button', { name: 'crontab' }).click();
  await expect(section.locator('pre')).toHaveText(/^0 3 \* \* \* \/backup\.sh && curl -fsS/);
  await expect(page.getByRole('heading', { name: '체크 응답 시간' })).toHaveCount(0);

  // 주소를 다시 만들면 확인을 거쳐 새 주소로 바뀐다.
  await section.getByRole('button', { name: 'URL 다시 만들기' }).click();
  await page.getByRole('dialog', { name: '하트비트 URL을 다시 만들까요?' }).getByRole('button', { name: 'URL 다시 만들기' }).click();
  await expect(section.locator('[data-push-url]')).toHaveText(/\/api\/v1\/push\/tok-second$/);
});

test('heartbeat: detail shows the last and next signal and folds the examples once signals arrive', async ({ page }) => {
  const state = await uptimeFixture(page);
  const lastPushAt = new Date(Date.now() - 3_600_000).toISOString();
  state.monitors = [{ ...state.monitors[0], id: 'push-1', name: 'Hourly sync', type: 'push', url: '', interval: 7200, gracePeriod: 600, pushToken: 'tok', lastPushAt, pushDueAt: '2031-05-06T07:08:00' }];
  state.metrics = [{ id: 9, serviceId: 'push-1', status: 'success', responseTime: 0, errorMessage: 'synced 12 rows', checkedAt: lastPushAt }];
  await page.goto('./servers/server-1/monitors/push-1');
  await expect(page.getByRole('group', { name: '최근 신호' })).toContainText('정상 · synced 12 rows');
  // 다음 신호(1시간 뒤)가 내일이면 날짜가 앞에 붙는다: 브라우저 시간대로 23시 이후에 돌리면 그렇다.
  await expect(page.getByText(/^다음 신호 (\d+월 \d+일 )?\d{2}:\d{2}$/)).toBeVisible();
  // 마감은 서버가 준 시각이다. 재개나 재시작 뒤에는 마지막 신호 + 주기 + 유예와 다르다.
  await page.getByText(/^다음 신호 /).hover();
  await expect(page.getByRole('tooltip')).toContainText('2031. 5. 6. 07:08:00까지');
  const section = page.getByRole('region', { name: '하트비트 URL' });
  await expect(section.getByText('명령 예시')).toBeVisible();
  await expect(section.locator('pre')).toBeHidden();

  // 목록에서는 주소 대신 주기를, 방식은 하트비트로 보인다.
  await page.goto('./servers/server-1/uptime');
  await expect(page.getByText('작업 주기 2시간')).toBeVisible();
});

// 감사 H3: localhost로 열고 외부 주소(EVERYUP_PUBLIC_URL)가 없으면 주소가 `/api/v1/push/…`로 호스트 없이 나와, 복사한 명령이 실패했다.
test('heartbeat: without a public address the signal URL keeps a host and asks for the outside address', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [{ ...state.monitors[0], id: 'push-1', name: 'Nightly backup', type: 'push', url: '', interval: 86_400, gracePeriod: 1800, pushToken: 'tok' }];
  state.responses.set('GET /settings/connection', { publicUrl: '' });
  await page.goto('./servers/server-1/monitors/push-1');
  const section = page.getByRole('region', { name: '하트비트 URL' });
  const pushUrl = section.locator('[data-push-url]');
  await expect(pushUrl).toHaveText(`${new URL(API_URL).origin}/api/v1/push/tok`);
  await expect(section.locator('pre')).toHaveText(`curl -fsS -m 10 --retry 3 ${new URL(API_URL).origin}/api/v1/push/tok`);

  // 다른 서버에서 닿는 주소를 넣으면 주소와 명령이 그 주소로 바뀌고, 입력하는 동안 칸은 그대로다.
  const field = section.getByRole('textbox', { name: 'EveryUp 연결 주소' });
  await expect(field).toHaveAccessibleDescription(/EVERYUP_PUBLIC_URL/);
  await field.fill('https://monitor.example.com');
  await expect(pushUrl).toHaveText('https://monitor.example.com/api/v1/push/tok');
  await expect(section.locator('pre')).toHaveText('curl -fsS -m 10 --retry 3 https://monitor.example.com/api/v1/push/tok');
  await expect(field).toBeVisible();

  // 외부 주소가 설정돼 있으면 묻지 않는다.
  state.responses.set('GET /settings/connection', { publicUrl: 'https://status.example.com' });
  await page.reload();
  await expect(pushUrl).toHaveText('https://status.example.com/api/v1/push/tok');
  await expect(field).toHaveCount(0);
});
