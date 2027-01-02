import { expect, test, type Page } from '@playwright/test';
import { menuItem } from './fixtures/menu';
import { appScope, logTargetPicker, metricTargetPicker, pickLogTarget, requestTargetPicker } from './fixtures/appScope';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다. mock은 쓰기 요청을 메모리에 반영하지만
// page.goto는 앱을 새로 띄워 그 메모리를 버린다. 변경 뒤에는 앱 안에서(뒤로 가기, 링크) 이동한다.
// 서버의 로그 탭은 처음에 모든 앱과 컨테이너의 로그를 함께 보인다(DESIGN.md §4.7). 대상이 하나면 그 대상의 로그다.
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

test('the logs tab shows every app of the server at once and offers only its own apps', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs`);
  await expect(logTargetPicker(page)).toHaveText('전체');
  await expect(logCount(page)).toHaveText(/^\d+건 중 1~25$/);
  await expect(panel(page).getByText(/^Connection timeout to upstream service:/)).toHaveCount(1);
  // 다른 서버의 앱은 고를 수 없다.
  await logTargetPicker(page).click();
  await expect(page.getByRole('option')).toHaveText(['전체', 'checkout-api · 앱', 'orders-api · 앱']);
  await page.keyboard.press('Escape');
  // 연결은 다른 탭처럼 범위 줄에, 조회 기간은 탭 줄에 한 번 둔다. 로그는 하루를 먼저 본다.
  await expect(appScope(page).getByRole('button', { name: '앱 연결' })).toBeVisible();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // 서버 이름이 유일한 h1이고, 새로고침은 머리말에만 있다.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: '새로고침' })).toHaveCount(0);
});

test('repeated logs are one row whose equal values show once', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs?app=observed_mock_checkout`);
  await expect(panel(page).getByText('3회 반복', { exact: true }).first()).toBeAttached();
  await panel(page).getByRole('button', { name: '로그 상세 보기', exact: true }).first().click();
  await expect(panel(page).getByRole('definition').filter({ hasText: 'auth.internal:8080' })).toHaveCount(1);
  await expect(panel(page).getByRole('table', { name: '반복된 로그' })).toHaveCount(0);
});

test('choosing another app shows its logs, and the app link opens its own page', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs?range=24h`);
  await pickLogTarget(page, 'orders-api · 앱');
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs\\?range=24h&app=observed_mock_orders$`));
  await expect(appScope(page).getByText('수집 중', { exact: true })).toBeVisible();
  await expect(logCount(page)).toBeVisible();
  // 기간을 바꿔도 고른 앱은 그대로다.
  await page.getByRole('button', { name: '6시간', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs\\?app=observed_mock_orders&range=6h$`));
  await expect(logTargetPicker(page)).toHaveText('orders-api · 앱');

  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/apps/observed_mock_orders\\?tab=logs&range=6h$`));
  await expect(appTitle(page, 'orders-api')).toBeVisible();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: '현재 위치' })).toContainText('orders-api');
  await page.goBack();
  await expect(logTargetPicker(page)).toHaveText('orders-api · 앱');
});

test('the chosen target follows to the other tabs, and a tab without it shows all targets', async ({ page }) => {
  const tab = (name: RegExp) => page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name });
  await page.goto(`./servers/${EDGE}/logs`);
  await pickLogTarget(page, 'orders-api · 앱');
  await tab(/^메트릭/).click();
  await expect(metricTargetPicker(page)).toHaveText('orders-api · 앱');
  await tab(/^API 요청/).click();
  await expect(requestTargetPicker(page)).toHaveText('orders-api · 앱');
  // checkout-api는 메트릭을 보내지 않는다. 메트릭 탭은 전체이고, 로그 탭으로 돌아오면 고른 앱이 그대로다.
  await tab(/^로그/).click();
  await pickLogTarget(page, 'checkout-api · 앱');
  await tab(/^메트릭/).click();
  await expect(page).toHaveURL(/app=observed_mock_checkout/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'orders-api', exact: true })).toBeVisible();
  await tab(/^로그/).click();
  await expect(logTargetPicker(page)).toHaveText('checkout-api · 앱');
});

test('the target box narrows to a target, and the picked bar and the list view survive a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date()); // 데모의 로그 시각은 지금을 따라 움직인다.
  await page.goto(`./servers/${EDGE}/logs`);
  const box = panel(page).getByRole('region', { name: '대상별 로그' });
  const total = async () => Number((await logCount(page).innerText()).replace(/[^\d].*$/, ''));
  const all = await total();
  await expect(box).toContainText('기간 전체');
  await box.getByRole('button', { name: /^orders-api/ }).press('Enter');
  await expect(logTargetPicker(page)).toHaveText('orders-api · 앱');
  await expect(logTargetPicker(page)).toBeFocused();
  await expect(box).toHaveCount(0);
  await expect.poll(total).toBeLessThan(all);

  await pickLogTarget(page, '전체');
  const chart = panel(page).getByRole('group', { name: /로그 발생량 차트/ });
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/logAt=\d+/);
  await expect.poll(total).toBeLessThan(all);
  const picked = await total();
  await expect(box).toContainText('선택한 구간');
  await page.reload();
  await expect.poll(total).toBe(picked);

  await panel(page).getByRole('button', { name: /^자주 발생한 오류·경고/ }).click();
  await expect(page).toHaveURL(/logView=frequent/);
  await page.reload();
  await expect(panel(page).getByRole('button', { name: /^자주 발생한 오류·경고/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('table', { name: '자주 발생한 오류·경고' }).getByRole('link').first().press('Enter');
  await expect(panel(page).getByRole('button', { name: '시간순' })).toBeFocused();
});

// 데모에는 로그를 보내는 앱과 컨테이너가 함께 있는 서버가 없다. 컨테이너가 있는 서버에 앱을 연결해 본다.
test('an app connected to a Docker server joins its containers in the same place', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/logs');
  await expect(logTargetPicker(page)).toHaveText('전체');
  await appScope(page).getByRole('button', { name: '앱 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('batch-app');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '터미널', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await page.getByRole('button', { name: '복사하지 않고 닫기' }).click();
  await expect(panel(page).getByRole('region', { name: '대상별 로그' })).toHaveCount(1);
  await logTargetPicker(page).click();
  await expect(page.getByRole('option', { name: 'batch-app · 앱', exact: true })).toBeVisible();
  await page.getByRole('option', { name: 'shop/api · 컨테이너', exact: true }).click();
  await expect(page).toHaveURL(/\/logs\?container=shop%3Aapi$/);
  await expect(appScope(page).getByRole('link', { name: '컨테이너 정보' })).toBeVisible();
  await expect(logCount(page)).toBeVisible();
  await pickLogTarget(page, 'batch-app · 앱');
  await expect(appScope(page).getByText('수신 대기', { exact: true })).toBeVisible();
});

test('connecting logs to an empty server keeps the key guidance open and the app lands on this server', async ({ page }) => {
  await page.goto('./servers');
  const emptyRow = serverRows(page).filter({ has: page.getByRole('link', { name: 'staging-empty', exact: true }) });
  await emptyRow.getByRole('link', { name: 'staging-empty', exact: true }).click();
  await page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^로그/ }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/logs$`));
  await expect(panel(page).getByRole('heading', { level: 2, name: '아직 연결한 로그가 없습니다' })).toBeVisible();

  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('staging-logs');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  const copy = dialog.getByRole('button', { name: '환경 변수 복사' });
  await expect(copy).toBeVisible();
  // 서버 데이터를 다시 불러와 본문이 바뀌어도 한 번만 볼 수 있는 안내는 닫히지 않는다.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(appScope(page).getByRole('link', { name: 'staging-logs' })).toBeAttached();
  await copy.click();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(dialog).toBeHidden();
  // 닫으면 서버의 로그 탭에 머물고, 새 앱의 줄이 있다.
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/logs$`));
  await expect(appScope(page).getByRole('link', { name: 'staging-logs' })).toBeVisible();
  await expect(appScope(page).getByText('수신 대기', { exact: true })).toBeVisible();

  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/servers$/);
  await expect(emptyRow).toContainText('staging-logs 수신 대기');
});

test('adding logs to an app of this server keeps the app here', async ({ page }) => {
  await page.goto(`./servers/${DB}/logs`);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('catalog-worker');
  await dialog.getByRole('button', { name: 'API 요청, 로그 연결', exact: true }).click();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/servers/${DB}/logs$`));
  // 로그와 메트릭을 함께 가지므로 앱 페이지에서는 삭제가 아니라 로그 연결 해제다.
  await pickLogTarget(page, 'catalog-worker · 앱');
  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await expect(appTitle(page, 'catalog-worker')).toBeVisible();
  await expect(await menuItem(appHeader(page), '로그 연결 해제')).toBeVisible();
});

test('moving an app goes to its page under the new server and it leaves the old one', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/logs?app=observed_mock_checkout`);
  await appScope(page).getByRole('link', { name: '앱 정보' }).click();
  await expect(appTitle(page, 'checkout-api')).toBeVisible();
  await (await menuItem(appHeader(page), '다른 서버로 옮기기')).click();
  const dialog = page.getByRole('dialog', { name: '다른 서버로 옮기기' });
  await expect(dialog.getByRole('radio', { name: /^edge-host-01/ })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'payments-api' }).check();
  await dialog.getByRole('button', { name: '다른 서버로 옮기기' }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/servers\/server_mock_payments_api\/apps\/observed_mock_checkout\?tab=logs$/);
  await expect(page.getByRole('banner')).toContainText('payments-api');
  await expect(appTitle(page, 'checkout-api')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '앱을 옮겼습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();

  // 옮긴 주소가 앱 페이지를 대신했으므로 뒤로 가면 옛 서버의 로그 탭이다. 앱은 거기서 빠져 남은 앱 하나다.
  await page.goBack();
  await expect(appScope(page).getByRole('link', { name: 'orders-api' })).toBeVisible();
  await expect(logTargetPicker(page)).toHaveCount(0);
});

test('another server\'s app id says it is not this server\'s app', async ({ page }) => {
  for (const path of [`./servers/${EDGE}/apps/observed_mock_payments`, `./servers/${EDGE}/logs/observed_mock_payments`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: '이 서버의 앱이 아닙니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'edge-host-01 서버 보기' })).toHaveAttribute('href', new RegExp(`/servers/${EDGE}$`));
  }
});

test('detaching logs from an app with metrics stays on the app without its logs', async ({ page }) => {
  await page.goto(`./servers/${BATCH}/logs`);
  await pickLogTarget(page, 'notification-worker · 앱');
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
