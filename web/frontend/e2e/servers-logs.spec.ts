import { expect, test, type Page } from '@playwright/test';
import { menuItem } from './fixtures/menu';
import { appOptions, appPicker, appScope, pickApp } from './fixtures/appScope';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다. mock은 쓰기 요청을 메모리에 반영하지만
// page.goto는 앱을 새로 띄워 그 메모리를 버린다. 변경 뒤에는 앱 안에서(뒤로 가기, 링크) 이동한다.
// 서버의 로그 탭은 고른 앱의 로그를 바로 보인다(2026-12-10, DESIGN.md §4.7). 앱 목록 단계는 없다.
const EDGE = 'server_mock_edge_host_01';       // 로그 앱 checkout-api, orders-api
const DB = 'server_mock_db_primary_01';        // 메트릭만 연결된 catalog-worker
const BATCH = 'server_mock_batch_host_01';     // 로그와 메트릭을 함께 가진 notification-worker, billing-worker
const EMPTY = 'server_mock_staging_empty';
const panel = (page: Page) => page.getByRole('tabpanel');
const logCount = (page: Page) => panel(page).getByText(/^[\d,]+건 중/);
const serverRows = (page: Page) => page.getByRole('table', { name: '서버 목록' }).locator('tbody tr');
// 앱은 자기 페이지가 있다(DESIGN.md §4.7 대상 상세, 2026-11-21). 머리말이 앱의 것이다.
const appHeader = (page: Page) => page.locator('#main-content header').first();
const appTitle = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test('a server with several log apps shows the first app\'s logs at once and offers only its own apps', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs`);
  // 둘 다 수집 중이라 이름순이고, 맨 위 앱의 로그가 첫 화면이다.
  await expect(appPicker(page)).toHaveText('checkout-api');
  await expect(logCount(page)).toBeVisible();
  // 다른 서버의 앱은 고를 수 없다.
  expect(await appOptions(page)).toEqual(['checkout-api', 'orders-api']);
  await expect(appScope(page).getByText('수집 중', { exact: true })).toBeVisible();
  // 연결 버튼은 앱 범위 줄에 있다.
  await expect(appScope(page).getByRole('button', { name: '로그 연결' })).toBeVisible();
  // 서버 이름이 유일한 h1이고, 새로고침은 머리말에만 있다.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: '새로고침' })).toHaveCount(0);
});

test('choosing another app shows its logs, and the app link opens its own page', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs?range=24h`);
  await pickApp(page, 'orders-api');
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs\\?app=observed_mock_orders&range=24h$`));
  await expect(logCount(page)).toBeVisible();
  // 기간을 바꿔도 고른 앱은 그대로다.
  await appScope(page).getByRole('button', { name: '6시간' }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs\\?app=observed_mock_orders&range=6h$`));
  await expect(appPicker(page)).toHaveText('orders-api');

  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/apps/observed_mock_orders\\?tab=logs$`));
  await expect(appTitle(page, 'orders-api')).toBeVisible();
  await expect(page.getByRole('navigation', { name: '현재 위치' })).toContainText('orders-api');
  await page.goBack();
  await expect(appPicker(page)).toHaveText('orders-api');
});

test('on a phone the app choice, the range and the more menu share one line above the logs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`./servers/${EDGE}/logs`);
  await expect(appPicker(page)).toBeVisible();
  // 연결은 더보기 안의 `로그 연결`이다(기간 옆 `+` 아이콘만으로는 무엇을 더하는지 몰랐다). 앱 선택·기간·더보기가 한 줄이다.
  const more = appScope(page).getByRole('button', { name: '더보기' });
  const range = appScope(page).getByRole('group', { name: '기간' });
  const middles = await Promise.all([appPicker(page), range, more].map(async (locator) => { const box = (await locator.boundingBox())!; return box.y + box.height / 2; }));
  for (const y of middles) expect(Math.abs(y - middles[0])).toBeLessThanOrEqual(2);
  await more.click();
  await expect(page.getByRole('menuitem', { name: '로그 연결' })).toBeVisible();
  // 레벨 필터·검색·실시간도 한 줄이다.
  await page.keyboard.press('Escape');
  const filters = await Promise.all([panel(page).getByRole('combobox', { name: '레벨 필터' }), panel(page).getByRole('textbox', { name: '로그 메시지 검색' }), panel(page).getByRole('button', { name: /실시간/ })]
    .map(async (locator) => { const box = (await locator.boundingBox())!; return box.y + box.height / 2; }));
  for (const y of filters) expect(Math.abs(y - filters[0])).toBeLessThanOrEqual(2);
  // 320px에서는 줄을 바꾸되 옆으로 넘치지 않는다.
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('connecting logs to an empty server keeps the key guidance open and the app lands on this server', async ({ page }) => {
  await page.goto('./servers');
  const emptyRow = serverRows(page).filter({ has: page.getByRole('link', { name: 'staging-empty', exact: true }) });
  await emptyRow.getByRole('link', { name: 'staging-empty', exact: true }).click();
  await page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^로그/ }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/logs$`));
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 로그를 연결하세요' })).toBeVisible();

  await panel(page).getByRole('button', { name: '로그 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '로그 연결' });
  // 다른 서버의 앱(catalog-worker)은 기존 앱 후보가 아니다.
  await expect(dialog.getByText('연결 정보를 불러오는 중…')).toHaveCount(0);
  // 기존 앱은 이 서버의 앱만 고를 수 있다. 고를 앱이 없으면 선택은 막히고 이유를 말한다.
  await dialog.getByRole('button', { name: '기존 앱', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: '앱' })).toBeDisabled();
  await expect(dialog.getByText('이 서버에 로그를 더할 수 있는 앱이 없습니다. 다른 서버의 앱은 그 앱 페이지에서 이 서버로 옮긴 뒤 연결하세요.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '연결', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '새 앱', exact: true }).click();
  await dialog.getByLabel('앱 이름').fill('staging-logs');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();

  await expect(dialog.getByText('로그를 연결할 준비가 되었습니다')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'API Key 복사' })).toBeVisible();
  // 서버 데이터를 다시 불러와 본문이 바뀌어도 한 번만 볼 수 있는 안내는 닫히지 않는다.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(appScope(page).getByRole('link', { name: 'staging-logs' })).toBeAttached();
  await expect(dialog.getByText('로그를 연결할 준비가 되었습니다')).toBeVisible();

  await dialog.getByRole('button', { name: 'API Key 복사' }).click();
  await dialog.getByRole('button', { name: '로그 보기' }).click();
  await expect(dialog).toBeHidden();
  // 서버의 로그 탭에 머물며 새 앱을 고른다.
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/logs\\?app=observed_mock_[^/?&]+$`));
  await expect(appScope(page).getByRole('link', { name: 'staging-logs' })).toBeVisible();
  await expect(appScope(page).getByText('수신 대기', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '로그를 연결했습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();

  await page.goBack();
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(emptyRow).toContainText('staging-logs 수신 대기');
});

test('adding logs to an existing app offers only this server\'s apps and keeps the app here', async ({ page }) => {
  await page.goto(`./servers/${DB}/logs`);
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 로그를 연결하세요' })).toBeVisible();
  await panel(page).getByRole('button', { name: '로그 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '로그 연결' });
  await dialog.getByRole('button', { name: '기존 앱', exact: true }).click();
  await dialog.getByRole('combobox', { name: '앱' }).click();
  await expect(page.getByRole('option')).toHaveText(['앱 선택', 'catalog-worker']);
  await page.getByRole('option', { name: 'catalog-worker' }).click();
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await dialog.getByRole('button', { name: '로그 보기' }).click();

  await expect(page).toHaveURL(new RegExp(`/servers/${DB}/logs\\?app=observed_mock_catalog$`));
  await expect(appScope(page).getByRole('link', { name: 'catalog-worker' })).toBeVisible();
  // 로그와 메트릭을 함께 가지므로 앱 페이지에서는 삭제가 아니라 로그 연결 해제다.
  await appScope(page).getByRole('link', { name: 'catalog-worker' }).click();
  await expect(appTitle(page, 'catalog-worker')).toBeVisible();
  await expect(await menuItem(appHeader(page), '로그 연결 해제')).toBeVisible();
});

test('moving an app goes to its page under the new server and it leaves the old one', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs`);
  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await expect(appTitle(page, 'checkout-api')).toBeVisible();
  await (await menuItem(appHeader(page), '다른 서버로 옮기기')).click();
  const dialog = page.getByRole('dialog', { name: '다른 서버로 옮기기' });
  await expect(dialog.getByRole('radio', { name: /^edge-host-01/ })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'payments-api' }).check();
  await dialog.getByRole('button', { name: '옮기기' }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/servers\/server_mock_payments_api\/apps\/observed_mock_checkout\?tab=logs$/);
  await expect(page.getByRole('banner')).toContainText('payments-api');
  await expect(appTitle(page, 'checkout-api')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '앱을 옮겼습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();

  // 옮긴 주소가 앱 페이지를 대신했으므로 뒤로 가면 옛 서버의 로그 탭이다. 앱은 거기서 빠져 남은 앱 하나다.
  await page.goBack();
  await expect(appScope(page).getByRole('link', { name: 'orders-api' })).toBeVisible();
  await expect(appPicker(page)).toHaveCount(0);
});

test('another server\'s app id says it is not this server\'s app', async ({ page }) => {
  for (const path of [`./servers/${EDGE}/apps/observed_mock_payments`, `./servers/${EDGE}/logs/observed_mock_payments`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: '이 서버의 앱이 아닙니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'edge-host-01 서버로' })).toHaveAttribute('href', new RegExp(`/servers/${EDGE}$`));
  }
});

test('detaching logs from an app with metrics stays on the app without its logs', async ({ page }) => {
  await page.goto(`./servers/${BATCH}/logs`);
  await pickApp(page, 'notification-worker');
  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await (await menuItem(appHeader(page), '로그 연결 해제')).click();
  await page.getByRole('dialog', { name: /의 로그 연결을 해제할까요\?$/ }).getByRole('button', { name: '로그 연결 해제' }).click();
  // 남은 데이터(메트릭)의 탭이 첫 탭이다. 로그 탭은 연결 전이다.
  await expect(page).toHaveURL(new RegExp(`/servers/${BATCH}/apps/observed_mock_notifications$`));
  const tabs = page.getByRole('tablist', { name: '앱 데이터' });
  await expect(tabs.getByRole('tab', { selected: true })).toHaveText('메트릭');
  await expect(tabs.getByRole('tab', { name: /^로그/ })).toContainText('연결 전');
  await expect(panel(page)).toBeFocused();
  // 서버의 로그 탭으로 돌아가면 주소의 앱이 이제 로그를 보내지 않으므로 남은 앱이 보인다.
  await page.goBack();
  await expect(appScope(page).getByRole('link', { name: 'billing-worker' })).toBeVisible();
});

test('stopping the connection sits in the more menu and shows the app as inactive', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/apps/observed_mock_checkout`);
  // 연결 중지는 드문 조작이라 상태 줄이 아니라 더보기에 있다(390px에서 상태 옆 버튼이 한 줄을 차지했다).
  await expect(appHeader(page).getByRole('button', { name: '연결 중지' })).toHaveCount(0);
  const more = appHeader(page).getByRole('button', { name: '더보기' });
  await more.click();
  await page.getByRole('menuitem', { name: '연결 중지' }).click();
  await page.getByRole('dialog', { name: /연결을 중지할까요\?$/ }).getByRole('button', { name: '연결 중지' }).click();
  await expect(appHeader(page).getByText('연결 중지됨', { exact: true })).toBeVisible();
  await more.click();
  await expect(page.getByRole('menuitem', { name: '연결 중지' })).toHaveCount(0);
});

test('the logs tab and the app page have no horizontal scroll at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [`./servers/${EDGE}/logs`, `./servers/${EDGE}/apps/observed_mock_checkout`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  }
});
