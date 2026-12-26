import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { monitor, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

// 공용 Select는 버튼 + 목록이다(네이티브 select가 아니다).
async function choose(scope: import('@playwright/test').Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label }).click();
  await scope.page().getByRole('option', { name: option, exact: true }).click();
}

async function openAddDialog(page: import('@playwright/test').Page) {
  await page.goto('./servers/server-1/uptime');
  await page.getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
  await dialog.getByRole('textbox', { name: '이름', exact: true }).fill('Health');
  return dialog;
}

test('HTTP advanced settings stay folded with a summary and are sent with the monitor', async ({ page }) => {
  const state = await uptimeFixture(page);
  const dialog = await openAddDialog(page);
  await dialog.getByRole('textbox', { name: 'URL', exact: true }).fill('https://api.example.com/health');
  const advanced = dialog.locator('summary', { hasText: '고급' });
  await expect(dialog.getByRole('textbox', { name: '응답 키워드' })).toBeHidden();
  await advanced.click();
  await choose(dialog, '키워드 조건', '미포함');
  await dialog.getByRole('textbox', { name: '응답 키워드' }).fill('maintenance');
  await dialog.getByRole('checkbox', { name: '대소문자 구분' }).check();
  // GET은 본문을 보내지 않으므로 본문 칸이 없다.
  await expect(dialog.getByRole('textbox', { name: '바디' })).toHaveCount(0);
  await choose(dialog, '메서드', 'POST');
  await dialog.getByRole('textbox', { name: '바디' }).fill('{"ping":true}');
  await dialog.getByRole('textbox', { name: '헤더' }).fill('Authorization: Bearer t0ken\nAccept: application/json');
  await advanced.click();
  // 접어도 바꾼 설정은 요약으로 보인다.
  await expect(advanced).toContainText('키워드 미포함, POST, 헤더 2개');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const post = state.requests.find((request) => request.method === 'POST' && request.path === '/services');
  expect(post?.body).toMatchObject({
    type: 'http', method: 'POST', body: '{"ping":true}',
    headers: { Authorization: 'Bearer t0ken', Accept: 'application/json' },
    keyword: 'maintenance', keywordMode: 'absent', keywordCaseSensitive: true,
  });
});

test('a malformed header line opens the folded section and points at it', async ({ page }) => {
  const state = await uptimeFixture(page);
  const dialog = await openAddDialog(page);
  await dialog.getByRole('textbox', { name: 'URL', exact: true }).fill('https://api.example.com/health');
  await dialog.locator('summary', { hasText: '고급' }).click();
  await dialog.getByRole('textbox', { name: '헤더' }).fill('not a header');
  await dialog.locator('summary', { hasText: '고급' }).click();
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  const headers = dialog.getByRole('textbox', { name: '헤더' });
  await expect(headers).toBeFocused();
  await expect(headers).toHaveAccessibleDescription('한 줄에 하나씩 "이름: 값" 형식으로 입력하세요');
  expect(state.requests.filter((request) => request.method === 'POST')).toHaveLength(0);
});

test('a private address refused by the server says how to allow it', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.failures.set('POST /services', 400);
  state.errorCodes.set('POST /services', 'PRIVATE_TARGET_BLOCKED');
  const dialog = await openAddDialog(page);
  const url = dialog.getByRole('textbox', { name: 'URL', exact: true });
  await url.fill('http://192.168.0.10:8080/health');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(url).toBeFocused();
  await expect(url).toHaveAccessibleDescription(/EVERYUP_ALLOW_PRIVATE_NETWORKS=true/);
  await expect(dialog.getByRole('button', { name: '.env 설정 복사' })).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('picking a service fills its port, and a port has to be picked or typed', async ({ page }) => {
  const state = await uptimeFixture(page);
  const dialog = await openAddDialog(page);
  await choose(dialog, '방식', '포트 (SMB, 원격 데스크톱, SSH, DB)');
  await dialog.getByRole('textbox', { name: '호스트', exact: true }).fill('files.example.com');
  const service = dialog.getByRole('combobox', { name: '확인할 서비스' });
  const port = dialog.getByRole('spinbutton', { name: '포트', exact: true });
  await expect(service).toHaveText('선택하세요');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(port).toBeFocused();
  await expect(port).toHaveAccessibleDescription('확인할 서비스를 선택하거나 포트를 입력하세요');
  await choose(dialog, '확인할 서비스', 'SMB');
  await expect(port).toHaveValue('445');
  // 직접 적은 포트가 아는 포트면 이름이 따라오고, 아니면 직접 입력이다.
  await port.fill('5432');
  await expect(service).toHaveText('PostgreSQL');
  await port.fill('8080');
  await expect(service).toHaveText('직접 입력');
  await choose(dialog, '확인할 서비스', 'SMB');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.requests.find((request) => request.method === 'POST' && request.path === '/services')?.body).toMatchObject({ type: 'tcp', host: 'files.example.com', port: 445 });
  await expect(page.locator('main')).toContainText('files.example.com:445 (SMB)');
});

test('a ping monitor asks only for a host', async ({ page }) => {
  const state = await uptimeFixture(page);
  const dialog = await openAddDialog(page);
  await choose(dialog, '방식', 'Ping');
  await expect(dialog.getByRole('spinbutton', { name: '포트' })).toHaveCount(0);
  await expect(dialog.getByRole('spinbutton', { name: '성공 상태 코드' })).toHaveCount(0);
  await expect(dialog.locator('summary', { hasText: '고급' })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: '호스트', exact: true }).fill('router.example.com');
  await dialog.getByRole('button', { name: '모니터 추가', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const post = state.requests.find((request) => request.method === 'POST' && request.path === '/services');
  expect(post?.body).toMatchObject({ type: 'icmp', host: 'router.example.com' });
  expect(post?.body).not.toHaveProperty('port');
});

test('a masked credential header is sent back as is, so the server keeps it', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [monitor('http-monitor', { headers: { Authorization: '***' }, keyword: 'ok', keywordMode: 'contains' })];
  await page.goto('./servers/server-1/monitors/http-monitor');
  await page.getByRole('button', { name: '수정', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 수정' });
  const advanced = dialog.locator('summary', { hasText: '고급' });
  await expect(advanced).toContainText('키워드 포함, 헤더 1개');
  await advanced.click();
  await expect(dialog.getByRole('textbox', { name: '헤더' })).toHaveAccessibleDescription(/저장된 값을 유지합니다/);
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const put = state.requests.find((request) => request.method === 'PUT');
  expect(put?.body).toMatchObject({ headers: { Authorization: '***' }, keyword: 'ok' });
});
