import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 저장하지 않은 입력이 있는 폼은 화면을 떠나기 전에 묻는다(useLeaveGuard, DESIGN.md §6). 앱 안의 링크·navigate와
// 브라우저 뒤로 가기(popstate)를 같은 확인 대화 상자가 막는다. 깨끗한 폼과 저장을 마친 폼은 묻지 않는다.

test.use({ viewport: { width: 1440, height: 900 } });

const confirm = (page: Page) => page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' });
const serverPanel = (page: Page) => page.getByRole('dialog', { name: '서버 추가' });
const navLink = (page: Page, name: RegExp) => page.getByRole('complementary').getByRole('link', { name }).first();

test('browser back with a half-typed server asks first; keep editing stays, discard goes back', async ({ page }) => {
  await page.goto('./servers');
  await page.getByRole('link', { name: '서버 추가', exact: true }).click();
  await expect(page).toHaveURL(/\/servers\/new$/);
  await serverPanel(page).getByRole('textbox', { name: '이름' }).fill('half-typed');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/servers\/new$/);
  await expect(serverPanel(page).getByRole('textbox', { name: '이름' })).toHaveValue('half-typed');

  await page.goBack();
  await confirm(page).getByRole('button', { name: '버리고 이동' }).click();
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
  const name = page.getByLabel('표시 이름');
  await name.fill('운영팀');

  await navLink(page, /^서버/).click();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/alerts\/channels\/new$/);
  await expect(name).toHaveValue('운영팀');

  // 지웠다가 처음 값으로 돌아오면 깨끗하다.
  await name.fill('');
  await navLink(page, /^서버/).click();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(confirm(page)).toHaveCount(0);

  await page.goto('./alerts/channels/new');
  await page.getByLabel('표시 이름').fill('운영팀');
  await navLink(page, /^서버/).click();
  await confirm(page).getByRole('button', { name: '버리고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test('a maintenance dialog with typed input asks on browser back and keeps the draft', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('link', { name: /점검 시간 관리/ }).click();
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

const rulePanel = (page: Page) => page.getByRole('dialog', { name: '새 알림 규칙' });

// 알림 규칙 패널은 스크림 위 오버레이라 옆 링크를 누를 수 없다. 패널이 열린 채 떠나는 길은 뒤로 가기와 명령 팔레트다.
test('an alert rule panel with a typed name asks on browser back and on a palette jump', async ({ page }) => {
  await page.goto('./servers');
  await navLink(page, /^알림/).click();
  await page.getByRole('button', { name: '규칙 추가' }).click();
  const name = rulePanel(page).getByLabel('규칙 이름');
  await name.fill('CPU 경고');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/alerts(\?.*)?$/);
  await expect(name).toHaveValue('CPU 경고');

  await page.evaluate(() => window.dispatchEvent(new Event('everyup:command-palette')));
  const palette = page.getByRole('dialog', { name: '검색' });
  await palette.getByRole('textbox').fill('전체 로그');
  await expect(palette.getByRole('option', { name: /^전체 로그/ }).first()).toBeAttached();
  // 키보드로 고른다. 팔레트는 열린 규칙 패널 아래 층에 그려져 포인터가 닿지 않는다(같은 z-50).
  await palette.getByRole('textbox').press('Enter');
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(name).toHaveValue('CPU 경고');

  await page.goBack();
  await confirm(page).getByRole('button', { name: '버리고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test('a saved alert rule and an untouched rule panel never ask', async ({ page }) => {
  // 모니터 페이지에서 연 규칙은 대상이 골라져 있어 이름만 적으면 저장된다.
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_checkout');
  await page.getByRole('link', { name: '알림 규칙', exact: true }).click();
  await page.getByRole('button', { name: '규칙 추가', exact: true }).click();
  await page.goBack();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);

  await page.goForward();
  await page.getByRole('button', { name: '규칙 추가', exact: true }).click();
  await rulePanel(page).getByLabel('규칙 이름').fill('Checkout 다운');
  await page.locator('button[type="submit"][form="alert-rule-form"]').click();
  await expect(rulePanel(page)).toHaveCount(0);
  await page.goBack();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);
});

// 상태 페이지 편집기는 바꾸는 즉시(디바운스) 저장한다. 저장을 막는 문제가 있는 동안만 입력이 남아 있다.
test('a status page with an unsaved address asks on a link and on browser back; once saved it lets go', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('link', { name: /상태 페이지/ }).click();
  await expect(page).toHaveURL(/\/settings\/status-pages\/1$/);
  const slug = page.getByLabel('주소');
  await slug.fill('Bad slug');
  await expect(page.getByText('저장 안 됨')).toBeVisible();

  await navLink(page, /^서버/).click();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/settings\/status-pages\/1$/);
  await expect(slug).toHaveValue('bad slug');

  await page.goBack();
  await expect(confirm(page)).toBeVisible();
  await confirm(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/settings\/status-pages\/1$/);

  // 고쳐서 저장되면 묻지 않는다.
  await slug.fill('acme');
  await expect(page.getByRole('status').filter({ hasText: /저장됨/ })).toBeVisible();
  await page.goBack();
  await expect(confirm(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings$/);

  await page.goForward();
  await page.getByLabel('주소').fill('Bad slug');
  await expect(page.getByText('저장 안 됨')).toBeVisible();
  await navLink(page, /^서버/).click();
  await confirm(page).getByRole('button', { name: '버리고 이동' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test.describe('saved forms', () => {
  test.use({ baseURL: API_URL });

  test('a saved channel goes back to the alerts without asking', async ({ page }) => {
    await uptimeFixture(page);
    await page.goto('./alerts/channels/new');
    await page.locator('label', { has: page.locator('input[type="radio"][value="webhook"]') }).click();
    await page.getByLabel('표시 이름').fill('n8n 장애 흐름');
    await page.getByLabel('URL').fill('https://hooks.example.com/everyup');
    await page.locator('button[type="submit"][form="channel-form"]').click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(confirm(page)).toHaveCount(0);
  });
});
