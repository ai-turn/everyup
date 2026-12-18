import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { menuItem } from './fixtures/menu';
import { appOptions, appPicker, appScope, metricTargetPicker, pickApp, pickMetricTarget } from './fixtures/appScope';
import type { ObservedService, Server } from '../src/services/api';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다. mock은 쓰기 요청을 메모리에 반영하지만
// page.goto는 앱을 새로 띄워 그 메모리를 버린다. 변경 뒤에는 앱 안에서(뒤로 가기, 링크, 탭) 이동한다.
// 서버의 API 요청·메트릭 탭은 고른 앱의 데이터를 바로 보이고(2026-12-10), 앱은 자기 페이지도 있다(DESIGN.md §4.7 대상 상세).
const EDGE = 'server_mock_edge_host_01';       // checkout-api(로그만), orders-api(로그, 트레이스, 메트릭)
const BATCH = 'server_mock_batch_host_01';     // notification-worker, billing-worker(둘 다 로그, 메트릭)
const EMPTY = 'server_mock_staging_empty';
const panel = (page: Page) => page.getByRole('tabpanel').first();
const appTabs = (page: Page) => page.getByRole('tablist', { name: '앱 데이터' });

test('the API requests tab shows the requests of its one app right away and names the app', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/api`);
  // 로그만 보내는 checkout-api는 API 요청 탭의 대상이 아니다. 앱이 하나라 앱 선택 없이 이름만 있다.
  await expect(page.getByRole('table', { name: 'API 요청 목록' })).toBeVisible();
  await expect(appScope(page).getByRole('link', { name: 'orders-api' })).toBeVisible();
  await expect(appPicker(page)).toHaveCount(0);
  await expect(appScope(page).getByText('수집 중', { exact: true })).toBeVisible();
  await expect(appScope(page).getByText(/^마지막 수신 /)).toBeVisible();
  // 연결 버튼은 상태와 같은 줄에 있고, 탭 줄의 조작 자리는 비어 있다.
  await expect(appScope(page).getByRole('button', { name: 'API 요청 연결' })).toBeVisible();
  await expect(page.getByRole('group', { name: '탭 조작' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

  // 앱 이름은 그 앱의 페이지(연결 정보, 알림 규칙, 옮기기)로 간다.
  await appScope(page).getByRole('link', { name: 'orders-api' }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/apps/observed_mock_orders\\?tab=requests$`));
  await expect(page.getByRole('heading', { level: 1, name: 'orders-api' })).toBeVisible();
  await expect(appTabs(page).getByRole('tab', { selected: true })).toHaveText('API 요청');
  await expect(page.getByRole('table', { name: 'API 요청 목록' })).toBeVisible();
  // 옮기기는 머리말의 더보기 메뉴 안이다(DESIGN.md §4.1 상세 헤더).
  await expect(await menuItem(page.locator('#main-content header').first(), '다른 서버로 옮기기')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

// 서버의 메트릭 탭은 앱 선택 대신 대상 선택이고 기본은 전체다(대상마다 묶어 그린다).
test('the metrics tab offers only the apps that send metrics and keeps the chosen one in the address', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/metrics`);
  // 로그만 보내는 checkout-api는 메트릭 탭의 대상이 아니다.
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText(['orders-api']);
  await page.goto(`./servers/${BATCH}/metrics?range=24h`);
  await expect(page).toHaveURL(new RegExp(`/servers/${BATCH}/metrics\\?range=24h$`));
  await expect(metricTargetPicker(page)).toHaveText('전체');
  await metricTargetPicker(page).click();
  await expect(page.getByRole('option')).toHaveText(['전체', 'billing-worker · 앱', 'notification-worker · 앱']);
  await page.keyboard.press('Escape');

  // 고른 대상은 주소에 남고(기간은 그대로), 뒤로 가기는 전체로 돌아간다.
  await pickMetricTarget(page, 'notification-worker · 앱');
  await expect(page).toHaveURL(new RegExp(`/servers/${BATCH}/metrics\\?range=24h&app=observed_mock_notifications$`));
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText(['notification-worker']);
  await page.goBack();
  await expect(metricTargetPicker(page)).toHaveText('전체');
  await page.goForward();
  await expect(metricTargetPicker(page)).toHaveText('notification-worker · 앱');

  // 대상 이름은 앱 페이지의 메트릭 탭으로 간다(기간을 가지고). 연결을 멈추고 돌아오면 고른 대상은 그대로이고 수집이 멈췄다.
  await panel(page).getByRole('heading', { level: 2 }).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/servers/${BATCH}/apps/observed_mock_notifications\\?tab=metrics&range=24h$`));
  await page.getByRole('button', { name: '더보기' }).click();
  await page.getByRole('menuitem', { name: '연결 중지' }).click();
  await page.getByRole('dialog', { name: /연결을 중지할까요\?$/ }).getByRole('button', { name: '연결 중지' }).click();
  await expect(page.getByText('연결 중지됨').first()).toBeVisible();
  await page.goBack();
  await expect(metricTargetPicker(page)).toHaveText('notification-worker · 앱');
  await expect(panel(page).getByText('수집 중지', { exact: true })).toBeVisible();
});

test('an address naming an app opens that app, and one this tab does not show falls back to all', async ({ page }) => {
  await page.goto(`./servers/${BATCH}/metrics?app=observed_mock_notifications`);
  await expect(metricTargetPicker(page)).toHaveText('notification-worker · 앱');
  // orders-api는 다른 서버의 앱이다.
  await page.goto(`./servers/${BATCH}/metrics?app=observed_mock_orders`);
  await expect(metricTargetPicker(page)).toHaveText('전체');
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveCount(2);
});

test('requests and traces are two tabs of the app page, like a Docker service', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/apps/observed_mock_orders?tab=requests`);
  await expect(appTabs(page).getByRole('tab')).toHaveText(['로그', 'API 요청', '트레이스', '메트릭']);
  await appTabs(page).getByRole('tab', { name: '트레이스' }).click();
  await expect(page).toHaveURL(/[?&]tab=traces/);
  await expect(page.getByRole('table', { name: '트레이스 목록' })).toBeVisible();
  // 요청/트레이스를 바꾸던 두 번째 조작은 없다.
  await expect(page.getByRole('group', { name: '요청/트레이스 보기' })).toHaveCount(0);
});

test('a data type the app does not send is a muted tab that offers to add it to this app', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/apps/observed_mock_checkout`);
  // checkout-api는 로그만 보낸다. 첫 탭은 받는 데이터(로그)다.
  await expect(appTabs(page).getByRole('tab', { selected: true })).toHaveText('로그');
  await expect(appTabs(page).getByRole('tab', { name: /^메트릭/ })).toContainText('연결 전');
  // 받지 않는 유형이 둘(API 요청, 메트릭)이라 연결 줄의 `연결 추가`는 고르는 메뉴다. 고르면 그 탭으로 옮기면서 대화 상자를 연다.
  await page.locator('[data-connection="otel"]:visible').getByRole('button', { name: '연결 추가' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['API 요청 연결', '메트릭 연결']);
  await page.getByRole('menuitem', { name: 'API 요청 연결' }).click();
  await expect(page).toHaveURL(/[?&]tab=requests/);
  const dialog = page.getByRole('dialog', { name: 'API 요청 연결' });
  await expect(dialog.getByText('이 앱 하나 · 앱 재시작', { exact: true })).toBeVisible();
  // 이 앱에 더한다. 새 앱과 기존 앱 중에서 고르지 않는다.
  await expect(dialog.getByRole('group', { name: '앱 선택 방식' })).toHaveCount(0);
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await expect(dialog.getByText('대상 앱 · checkout-api')).toBeVisible();
});

test('a server without metrics apps asks to connect them', async ({ page }) => {
  await page.goto(`./servers/${EMPTY}/metrics`);
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 메트릭을 연결하세요' })).toBeVisible();
  await expect(panel(page).getByText('앱이 OpenTelemetry로 보내는 메트릭을 차트로 봅니다.', { exact: true })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: '메트릭 연결' })).toBeVisible();
  await page.goto(`./servers/${EMPTY}/api`);
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 API 요청을 연결하세요' })).toBeVisible();
});

test('connecting API requests to an empty server keeps the key guidance and lands on the new app', async ({ page }) => {
  await page.goto(`./servers/${EMPTY}/api`);
  await panel(page).getByRole('button', { name: 'API 요청 연결' }).click();
  const dialog = page.getByRole('dialog', { name: 'API 요청 연결' });
  await expect(dialog.getByText('연결 정보를 불러오는 중…')).toHaveCount(0);
  await dialog.getByLabel('앱 이름').fill('staging-api');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'API Key 복사' })).toBeVisible();
  // 서버 데이터를 다시 불러와 탭의 본문이 바뀌어도 키 안내는 남는다.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(appScope(page).getByRole('link', { name: 'staging-api' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'API Key 복사' })).toBeVisible();

  await dialog.getByRole('button', { name: 'API Key 복사' }).click();
  await dialog.getByRole('button', { name: 'API 요청 보기' }).click();
  await expect(dialog).toBeHidden();
  // 서버의 API 요청 탭에 머물며 새 앱을 고른다.
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/api\\?app=observed_mock_[^/?&]+$`));
  await expect(appScope(page).getByRole('link', { name: 'staging-api' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'API 요청을 연결했습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();
});

test('moving a metrics app goes to its page under the new server', async ({ page }) => {
  await page.goto(`./servers/${BATCH}/apps/observed_mock_notifications?tab=metrics`);
  await (await menuItem(page.locator('#main-content header').first(), '다른 서버로 옮기기')).click();
  const dialog = page.getByRole('dialog', { name: '다른 서버로 옮기기' });
  await dialog.getByRole('radio', { name: 'payments-api' }).check();
  await dialog.getByRole('button', { name: '옮기기' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/servers\/server_mock_payments_api\/apps\/observed_mock_notifications\?tab=metrics$/);
  await expect(page.getByRole('heading', { level: 1, name: 'notification-worker' })).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('payments-api');
  await expect(page.getByRole('status').filter({ hasText: '앱을 옮겼습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();
});

test('detaching metrics from an app with logs stays on the app and on its server', async ({ page }) => {
  await page.goto(`./servers/${BATCH}`);
  await page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^메트릭/ }).click();
  await panel(page).getByRole('heading', { level: 2, name: 'notification-worker', exact: true }).getByRole('link').click();
  await (await menuItem(page.locator('#main-content header').first(), '메트릭 연결 해제')).click();
  await page.getByRole('dialog', { name: /의 메트릭 연결을 해제할까요\?$/ }).getByRole('button', { name: '메트릭 연결 해제' }).click();
  // 로그가 남았으므로 이 앱의 첫 탭(로그)이다. 메트릭 탭은 연결 전이 된다.
  await expect(page).toHaveURL(new RegExp(`/servers/${BATCH}/apps/observed_mock_notifications$`));
  await expect(appTabs(page).getByRole('tab', { selected: true })).toHaveText('로그');
  await expect(appTabs(page).getByRole('tab', { name: /^메트릭/ })).toContainText('연결 전');
  await expect(panel(page)).toBeFocused();
  await page.locator('#main-content header').first().getByRole('link', { name: 'batch-host-01' }).or(page.getByRole('link', { name: 'batch-host-01' })).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'batch-host-01' })).toBeVisible();
});

test('the app list and the app page fit 320px without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [`./servers/${BATCH}/metrics`, `./servers/${EDGE}/apps/observed_mock_orders?tab=requests`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  }
});

// 데모 데이터에 없는 앱 구성(앱이 늘어나는 서버, 이름이 긴 앱)은 API를 가로챈다. 앱 범위 줄은 로그 탭에서 본다(메트릭 탭은 대상 선택이다).
test.describe('app compositions outside the demo data', () => {
  test.use({ baseURL: API_URL });
  const at = '2026-11-01T00:00:00Z';
  const server = (id: string, name: string): Server => ({ id, name, createdAt: at, updatedAt: at });
  const app = (id: string, name: string, serverId: string, changes: Partial<ObservedService> = {}): ObservedService =>
    ({ id, name, serverId, signals: ['logs'], isActive: true, lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at, ...changes });
  const waiting = { lastSeenAt: undefined };

  async function mockApps(page: Page, apps: () => ObservedService[]) {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const servers = [server('one', 'one-01'), server('four', 'four-01')];
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const data = path === '/servers' ? servers : path === '/observed-services' ? apps() : [];
      await route.fulfill({ json: { success: true, data } });
    });
    return errors;
  }

  test('a second app appearing adds the app choice without moving away from the app on screen', async ({ page }) => {
    const apps = [app('a-first', 'first-worker', 'one')];
    const errors = await mockApps(page, () => apps);
    await page.goto('./servers/one/logs');
    await expect(appScope(page).getByRole('link', { name: 'first-worker' })).toBeVisible();
    // 수신 대기인 새 앱이 선택지의 맨 위이지만(확인 필요), 보던 앱은 그대로다.
    apps.push(app('a-new', 'new-worker', 'one', waiting));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(appPicker(page)).toHaveText('first-worker');
    expect(await appOptions(page)).toEqual(['new-worker', 'first-worker']);
    await expect(page).toHaveURL(/\/servers\/one\/logs$/);
    expect(errors).toEqual([]);
  });

  test('long app names and non-healthy states stay readable in the app scope at 320px', async ({ page }) => {
    const long = 'payment-settlement-reconciliation-worker';
    await mockApps(page, () => [
      app('f1', `${long}-a`, 'four'), app('f2', `${long}-b`, 'four', waiting),
      app('f3', `${long}-c`, 'four', { isActive: false }), app('f4', `${long}-d`, 'four'),
    ]);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('./servers/four/logs');
    // 확인 필요(수신 대기) → 수집 중 → 연결 중지됨 순서이고, 맨 위 앱을 보인다.
    expect(await appOptions(page)).toEqual([`${long}-b`, `${long}-a`, `${long}-d`, `${long}-c`]);
    await expect(appScope(page).getByText('수신 대기', { exact: true })).toBeVisible();
    await pickApp(page, `${long}-c`);
    await expect(appScope(page).getByText('연결 중지됨', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  });
});
