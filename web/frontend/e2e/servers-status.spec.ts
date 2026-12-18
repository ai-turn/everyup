import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { ObservedService, Server, UptimeMonitor } from '../src/services/api';
import { monitor } from './fixtures/uptime';

// 서버 상태의 합산과 문구. 데모 데이터에 없는 조합이라 API를 가로챈다.
test.use({ baseURL: API_URL });

const at = '2026-11-01T00:00:00Z';
const server = (id: string, name: string): Server => ({ id, name, createdAt: at, updatedAt: at });
const app = (id: string, name: string, serverId: string, changes: Partial<ObservedService> = {}): ObservedService =>
  ({ id, name, serverId, signals: ['logs'], isActive: true, lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at, ...changes });
const down = (id: string, name: string, serverId: string, minutes: number): UptimeMonitor => monitor(id, {
  name, serverId, status: 'unhealthy',
  activeIncident: { source: 'uptime', targetName: name, targetPath: '', startedAt: at, durationSec: minutes * 60, active: true },
});

const servers = [
  server('mixed', 'mixed-01'), server('paused', 'paused-01'), server('empty', 'empty-01'),
  server('apps', 'apps-01'), server('logs-ok', 'logs-ok-01'), server('two-down', 'two-down-01'), server('one-down', 'one-down-01'),
];
const monitors = [
  monitor('m-up', { name: 'Storefront', serverId: 'mixed' }),
  // 일시정지는 마지막 상태가 장애여도 대기다.
  monitor('m-paused', { name: 'Old cron', serverId: 'mixed', isActive: false, status: 'unhealthy' }),
  monitor('m-only-paused', { name: 'Nightly job', serverId: 'paused', isActive: false }),
  down('d1', 'Checkout API', 'two-down', 12), down('d2', 'Payments API', 'two-down', 3),
  down('d3', 'Search API', 'one-down', 5),
];
const apps = [
  app('a-ok', 'orders-api', 'apps'), app('a-wait', 'billing-api', 'apps', { lastSeenAt: undefined }),
  app('a-logs', 'catalog-api', 'logs-ok'),
];

async function mockServers(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const data = path === '/servers' ? servers : path === '/services' ? monitors : path === '/observed-services' ? apps : [];
    await route.fulfill({ json: { success: true, data } });
  });
}

test('the overview gives every outage its own banner', async ({ page }) => {
  await mockServers(page);
  await page.goto('./servers/two-down');
  const banner = page.getByRole('region', { name: '진행 중 장애' });
  await expect(banner.getByRole('link')).toHaveCount(2);
  await expect(banner.getByRole('link').filter({ hasText: 'Checkout API' })).toHaveAttribute('href', /\/servers\/two-down\/monitors\/d1$/);
  await expect(banner.getByRole('link').filter({ hasText: 'Payments API' })).toBeVisible();

  await page.goto('./servers/one-down');
  // 원인은 배너 한 곳이다. 머리말에 같은 문장을 다시 쓰지 않는다.
  await expect(page.getByRole('region', { name: '진행 중 장애' }).getByRole('link', { name: /Search API 응답 없음, 5분째/ })).toBeVisible();
  await expect(page.locator('header').getByText('Search API 응답 없음, 5분째')).toHaveCount(0);
});

test('status filters stay on one line each at 320px', async ({ page }) => {
  await mockServers(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('./servers');
  const filters = page.getByRole('group', { name: '상태 필터' }).getByRole('button');
  // `전체` 탭 + 상태 넷(G안 상태 탭).
  await expect(filters).toHaveCount(5);
  for (const button of await filters.all()) {
    const label = button.locator('span').nth(1);
    const { height } = (await label.boundingBox())!;
    expect(height).toBeLessThan(24);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('an app with a metric over its threshold makes its server need attention and says why', async ({ page }) => {
  const fresh = new Date().toISOString();
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const data = path === '/servers' ? [server('metrics', 'metrics-01'), server('quiet', 'quiet-01')]
      : path === '/observed-services' ? [
        app('m-app', 'billing-api', 'metrics', { signals: ['logs', 'metrics'] }),
        app('q-app', 'search-api', 'quiet', { signals: ['metrics'] }),
      ]
        : path === '/observed-services/metric-catalog' ? [
          { serviceId: 'm-app', metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', lastAt: fresh, lastReceivedAt: fresh, breached: true },
          { serviceId: 'q-app', metricName: 'jvm.memory.used', metricType: 'gauge', unit: 'By', lastAt: fresh, lastReceivedAt: fresh },
        ] : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./servers');
  const rows = page.getByRole('table', { name: '서버 목록' }).locator('tbody tr');
  // 확인 필요가 정상보다 앞이다.
  await expect(rows.first()).toContainText('metrics-01');
  await expect(rows.first().getByRole('cell').nth(1)).toContainText('확인 필요');
  await expect(rows.first().getByRole('cell').nth(1)).toContainText('billing-api 응답 시간 임계값 초과');
  await expect(rows.nth(1).getByRole('cell').nth(1)).toContainText('정상');

  await rows.first().getByRole('link', { name: 'metrics-01' }).click();
  // 메트릭 탭에만 상태 점이 붙는다. 로그 탭의 상태는 로그 수신 여부다.
  const tabs = page.getByRole('tablist', { name: '서버 기능' });
  await expect(tabs.getByRole('tab', { name: /^메트릭/ }).getByRole('img', { name: '임계값 초과' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /^로그/ }).getByRole('img')).toHaveCount(0);
  await expect(page.locator('header', { has: page.getByRole('heading', { level: 1 }) }).getByRole('link', { name: 'billing-api 응답 시간 임계값 초과' }))
    .toHaveAttribute('href', /\/servers\/metrics\/apps\/m-app\?tab=metrics$/);
});
