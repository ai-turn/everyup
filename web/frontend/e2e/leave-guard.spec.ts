import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 저장하지 않은 입력이 있는 폼은 화면을 떠나기 전에 묻는다(useLeaveGuard, DESIGN.md §6). 앱 안의 링크·navigate와
// 브라우저 뒤로 가기(popstate)를 같은 확인 대화 상자가 막는다. 깨끗한 폼과 저장을 마친 폼은 묻지 않는다.

test.use({ viewport: { width: 1440, height: 900 } });

const confirm = (page: Page) => page.getByRole('dialog', { name: /^저장하지 않고 .+까요\?$/ });
const serverPanel = (page: Page) => page.getByRole('dialog', { name: '서버 추가' });
const navLink = (page: Page, name: RegExp) => page.getByRole('complementary').getByRole('link', { name }).first();

test('browser back with a half-typed server asks first; keep editing stays, discard goes back', async ({ page }) => {
  await page.goto('./servers');
  await page.getByRole('link', { name: '서버 추가', exact: true }).click();
  await expect(page).toHaveURL(/\/servers\/new$/);
  await serverPanel(page).getByRole('textbox', { name: '이름' }).fill('half-typed');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/servers\/new$/);
  await expect(serverPanel(page).getByRole('textbox', { name: '이름' })).toHaveValue('half-typed');

  await page.goBack();
  await confirm(page).getByRole('button', { name: '저장하지 않고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(serverPanel(page)).toHaveCount(0);
});

test('an untouched server panel and the panel own close button never ask', async ({ page }) => {
  await page.goto('./servers');
  await page.getByRole('link', { name: '서버 추가', exact: true }).click();
  await expect(serverPanel(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(serverPanel(page)).toHaveCount(0);

  // 취소는 사용자가 고른 닫기다. 입력이 있어도 묻지 않는다.
  await page.getByRole('link', { name: '서버 추가', exact: true }).click();
  await serverPanel(page).getByRole('textbox', { name: '이름' }).fill('typed');
  await serverPanel(page).getByRole('button', { name: '취소' }).click();
  await expect(serverPanel(page)).toHaveCount(0);
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/servers$/);
});

test('a channel page with typed input asks before a link leaves it', async ({ page }) => {
  await page.goto('./alerts/channels/new');
  const name = page.getByLabel('채널 이름');
  await name.fill('운영팀');

  await navLink(page, /^서버/).click();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(page).toHaveURL(/\/alerts\/channels\/new$/);
  await expect(name).toHaveValue('운영팀');

  // 지웠다가 처음 값으로 돌아오면 깨끗하다.
  await name.fill('');
  await navLink(page, /^서버/).click();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(confirm(page)).toHaveCount(0);

  await page.goto('./alerts/channels/new');
  await page.getByLabel('채널 이름').fill('운영팀');
  await navLink(page, /^서버/).click();
  await confirm(page).getByRole('button', { name: '저장하지 않고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test('a maintenance dialog with typed input asks on browser back and keeps the draft', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '점검 시간', exact: true }).click();
  await page.getByRole('button', { name: '점검 추가' }).click();
  const dialog = page.getByRole('dialog', { name: '점검 추가' });
  await dialog.getByRole('textbox', { name: '이름' }).fill('DB 업그레이드');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  // Escape는 맨 위의 확인 대화 상자만 닫는다(계속 입력). 밑의 점검 대화 상자는 남는다.
  await page.keyboard.press('Escape');
  await expect(confirm(page)).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: '이름' })).toHaveValue('DB 업그레이드');
  await expect(page).toHaveURL(/\/settings\/maintenance$/);
});

test('typed app settings ask before leaving their tab, but not when only the range changes', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/apps/observed_mock_orders?tab=requests');
  const fold = page.locator('summary', { hasText: 'API 요청 제외 경로' });
  await fold.click();
  const paths = page.getByRole('textbox', { name: 'API 요청 제외 경로' });
  // 펼친 내용이 화면 밖이면 보일 만큼 스크롤한다(useRevealOpened).
  await expect(page.getByRole('button', { name: '저장', exact: true })).toBeInViewport({ ratio: 1 });
  await paths.fill('/health');
  await page.getByRole('button', { name: '1시간', exact: true }).first().click();
  await expect(page).toHaveURL(/range=1h/);
  await expect(confirm(page)).toHaveCount(0);

  // 접어 두어도 묻는다.
  await fold.click();
  await page.getByRole('tab', { name: '로그', exact: true }).click();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await fold.click();
  await expect(paths).toHaveValue('/health');
  await page.getByRole('tab', { name: '로그', exact: true }).click();
  await confirm(page).getByRole('button', { name: '저장하지 않고 이동' }).click();
  await expect(page).toHaveURL(/tab=logs/);

  const connection = page.getByRole('button', { name: '연결 정보', exact: true });
  await connection.click();
  await page.getByRole('button', { name: '변경', exact: true }).click();
  await page.getByRole('checkbox', { name: 'debug' }).click();
  await connection.click();
  await navLink(page, /^알림/).click();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await connection.click();
  await expect(page.getByRole('checkbox', { name: 'debug' })).toBeChecked();
});

test('the app connect dialog asks on Escape once a name is typed', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/logs');
  const connect = page.getByRole('button', { name: '앱 연결', exact: true });
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await connect.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await connect.click();
  await dialog.getByRole('textbox', { name: '앱 이름' }).fill('orders-new');
  await page.keyboard.press('Escape');
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(dialog.getByRole('textbox', { name: '앱 이름' })).toHaveValue('orders-new');
});

const rulePanel = (page: Page) => page.getByRole('dialog', { name: '알림 규칙 추가' });

// 알림 규칙 패널은 스크림 위 오버레이라 옆 링크를 누를 수 없다. 패널이 열린 채 떠나는 길은 뒤로 가기와 명령 팔레트다.
test('an alert rule panel with a typed name asks on browser back and on a palette jump', async ({ page }) => {
  await page.goto('./servers');
  await navLink(page, /^알림/).click();
  await page.getByRole('button', { name: '규칙 추가' }).click();
  const name = rulePanel(page).getByLabel('규칙 이름');
  await name.fill('CPU 경고');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(page).toHaveURL(/\/alerts(\?.*)?$/);
  await expect(name).toHaveValue('CPU 경고');

  await page.evaluate(() => window.dispatchEvent(new Event('everyup:command-palette')));
  const palette = page.getByRole('dialog', { name: '검색' });
  await palette.getByRole('combobox').fill('전체 로그');
  await palette.getByRole('option', { name: /^전체 로그/ }).first().click();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(name).toHaveValue('CPU 경고');

  await page.goBack();
  await confirm(page).getByRole('button', { name: '저장하지 않고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test('a saved alert rule and an untouched rule panel never ask', async ({ page }) => {
  // 모니터 페이지에서 연 규칙은 대상이 골라져 있어 이름만 적으면 저장된다.
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_checkout');
  await page.getByRole('link', { name: '알림 규칙', exact: true }).click();
  await page.getByRole('button', { name: '규칙 추가', exact: true }).first().click();
  await page.goBack();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);

  await page.goForward();
  // 이 모니터에 걸린 규칙이 없으면 빈 상태에도 `규칙 추가`가 있다. 머리말의 주 버튼(첫째)을 누른다.
  await page.getByRole('button', { name: '규칙 추가', exact: true }).first().click();
  await rulePanel(page).getByLabel('규칙 이름').fill('Checkout 장애');
  await page.locator('button[type="submit"][form="alert-rule-form"]').click();
  await expect(rulePanel(page)).toHaveCount(0);
  await page.goBack();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);
});

test.describe('saved forms', () => {
  test.use({ baseURL: API_URL });

  test('a saved channel goes back to the alerts without asking', async ({ page }) => {
    await uptimeFixture(page);
    await page.goto('./alerts/channels/new');
    await page.locator('label', { has: page.locator('input[type="radio"][value="webhook"]') }).click();
    await page.getByLabel('채널 이름').fill('n8n 장애 흐름');
    await page.getByLabel('URL').fill('https://hooks.example.com/everyup');
    await page.locator('button[type="submit"][form="channel-form"]').click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(confirm(page)).toHaveCount(0);
  });
});
