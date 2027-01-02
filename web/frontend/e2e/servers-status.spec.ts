import { expect, test, type Page } from '@playwright/test';
import { appScope, pickRequestTarget } from './fixtures/appScope';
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
    const data = path === '/servers' ? servers : path === '/services' ? monitors : path === '/observed-services' ? apps : path.endsWith('/setup-status') ? { signals: [], rejections: [] } : [];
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
  await expect(rows.first().getByRole('cell').nth(1)).toContainText('billing-api 응답 시간 기준 초과');
  await expect(rows.nth(1).getByRole('cell').nth(1)).toContainText('정상');

  await rows.first().getByRole('link', { name: 'metrics-01' }).click();
  // 메트릭 탭에만 상태 점이 붙는다. 로그 탭의 상태는 로그 수신 여부다.
  const tabs = page.getByRole('tablist', { name: '서버 기능' });
  await expect(tabs.getByRole('tab', { name: /^메트릭/ }).getByRole('img', { name: '기준 초과' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /^로그/ }).getByRole('img')).toHaveCount(0);
  await expect(page.locator('header', { has: page.getByRole('heading', { level: 1 }) }).getByRole('link', { name: 'billing-api 응답 시간 기준 초과' }))
    .toHaveAttribute('href', /\/servers\/metrics\/apps\/m-app\?tab=metrics$/);
});

test('a server whose API card needs attention needs attention everywhere, until its requests recover', async ({ page }) => {
  // 최근 10분의 요청 73건 가운데 오류. 카드(request-status-summary)와 서버 상태(request-counts)가 같은 값을 받는다.
  let errors = 30;
  let failing = false;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/observed-services/request-counts' && failing) return route.fulfill({ status: 500, json: { success: false, error: { code: 'DATABASE_ERROR', message: 'locked' } } });
    const data = path === '/servers' ? [server('api', 'api-01'), server('quiet', 'quiet-01')]
      : path === '/observed-services' ? [app('orders', 'orders-api', 'api', { signals: ['traces', 'logs'] }), app('billing', 'billing-api', 'api', { signals: ['traces'] }), app('q', 'search-api', 'quiet')]
        : path === '/observed-services/request-counts' ? [{ serviceId: 'orders', count: 73, errorCount: errors }, { serviceId: 'billing', count: 40, errorCount: 0 }]
          : path === '/observed-services/orders/request-status-summary' ? { count2xx: 73 - errors, count3xx: 0, count4xx: 0, count5xx: errors, countOther: 0, errorCount: errors, p95: 90, timed: 73 }
            : /request-status-summary$/.test(path) ? { count2xx: 40, count3xx: 0, count4xx: 0, count5xx: 0, countOther: 0, errorCount: 0, p95: 20, timed: 40 }
              : path.endsWith('/request-overview') ? { stats: { buckets: [] }, errors: { groups: [] }, endpoints: { endpoints: [] } }
              : /request-(stats|endpoints|errors)$/.test(path) ? { buckets: [], endpoints: [], groups: [] }
                : /\/(requests|logs)$/.test(path) ? { data: [], total: 0 }
                  : /log-filter|api-exclusions/.test(path) ? { levels: [], paths: [] } : path.endsWith('/setup-status') ? { signals: [], rejections: [] } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  const cause = 'orders-api API 오류율 41.1%(기준 20%)';
  const attention = page.getByRole('navigation', { name: '서버 상태' }).getByRole('link', { name: /확인 필요/ });
  const list = page.getByRole('table', { name: '서버 목록' });
  const tab = page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^API 요청/ });
  const card = page.getByRole('main').locator('[data-layout-card]').filter({ hasText: 'API 오류율 · 10분' });

  await page.goto('./servers');
  await expect(list.locator('tbody tr').first().getByRole('cell').nth(1)).toHaveText(`확인 필요${cause}`);
  await expect(attention).toContainText('1');
  await list.getByRole('link', { name: 'api-01' }).click();
  await expect(card).toContainText('확인 필요');
  await expect(tab.getByRole('img', { name: '오류율 기준 초과' })).toBeVisible();
  await expect(page.locator('header').getByRole('link', { name: cause })).toHaveAttribute('href', /\/servers\/api\/apps\/orders\?tab=requests$/);
  await page.goto('./');
  await expect(page.getByRole('list', { name: '살펴볼 서버' })).toContainText(cause);

  // 서버의 API 요청 탭에서 고른 앱 이름 옆은 수집 상태만이고 확인 필요는 오류율 칸이 말한다.
  await page.goto('./servers/api/api');
  await pickRequestTarget(page, 'orders-api · 앱');
  const scope = appScope(page);
  await expect(scope.getByText('수집 중', { exact: true })).toBeVisible();
  await expect(scope.getByText(/오류율|확인 필요/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: '최근 10분 요청' }).getByText('확인 필요', { exact: true })).toBeVisible();

  // API 요청 탭에서는 첫 세 칸이 같은 수치를 보이므로 머리말에는 확인 필요만 남는다.
  await page.goto('./servers/api/apps/orders?tab=requests');
  const header = page.locator('header', { has: page.getByRole('heading', { level: 1 }) });
  await expect(header.getByText('확인 필요', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('region', { name: '최근 10분 요청' })).toContainText('41.1');
  await expect(header.getByText(/최근 10분|평소보다 높음/)).toHaveCount(0);
  await page.getByRole('tab', { name: /^로그/ }).click();
  await expect(header.getByText(/^최근 10분 · 요청 73건 · 오류율 41\.1%/)).toBeVisible();
  await expect(header.getByText('확인 필요', { exact: true })).toHaveCount(1);

  // 다시 불러오지 못하면 상태를 바꾸지 않고 이전 정보라고 알린다.
  await page.goto('./servers');
  await expect(list).toContainText(cause);
  failing = true;
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(page.getByText('API 오류율 정보는 이전에 불러온 값이라 지금과 다를 수 있습니다.')).toBeVisible();
  await expect(list).toContainText(cause);

  failing = false;
  errors = 0;
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect(list).not.toContainText('API 오류율');
  await expect(list.getByRole('row').filter({ hasText: 'api-01' }).getByRole('cell').nth(1)).toHaveText('정상');
  await expect(attention).toContainText('0');
  await page.goto('./servers/api');
  await expect(card).toContainText('0.0%');
  await expect(card).not.toContainText('확인 필요');
  await expect(tab.getByRole('img')).toHaveCount(0);
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /살펴볼 서버/ })).toBeVisible();
  await expect(page.getByText(cause)).toHaveCount(0);
});

// 서버를 고른 점검은 모니터가 없는 서버에도 보인다: 알림이 오지 않는 까닭이다. 장애·정상은 그대로 두고 따로 더한다.
for (const role of ['admin', 'viewer'] as const) test(`a server in maintenance says until when and whether alerts are off (${role})`, async ({ page }) => {
  await page.addInitScript((r) => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'a', name: 'a', role: r })), role);
  const now = Date.now();
  const inMaintenance = (id: string, name: string, suppressAlerts: boolean): Server => ({
    ...server(id, name), maintenance: { id: `w-${id}`, name: 'DB 엔진 업그레이드', startsAt: new Date(now - 3_600_000).toISOString(), endsAt: new Date(now + 3_600_000).toISOString(), suppressAlerts },
  });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const data = path === '/servers' ? [inMaintenance('one-down', 'one-down-01', true), inMaintenance('logs-ok', 'logs-ok-01', true), inMaintenance('apps', 'apps-01', false), server('two-down', 'two-down-01')]
      : path === '/services' ? monitors.filter((m) => m.serverId.endsWith('-down')) : path === '/observed-services' ? apps : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./servers');
  const status = (name: string) => page.getByRole('table', { name: '서버 목록' }).getByRole('row').filter({ hasText: name }).getByRole('cell').nth(1);
  for (const width of [1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    // 장애와 그 원인은 점검 중에도 그대로다.
    await expect(status('one-down-01')).toHaveText(/^장애Search API 응답 없음, 5분째점검 중, (\d+월 \d+일 )?\d\d:\d\d까지알림 꺼짐$/);
    // 모니터가 없는 서버.
    await expect(status('logs-ok-01')).toHaveText(/^정상점검 중, .*까지알림 꺼짐$/);
    await expect(status('apps-01')).toHaveText(/점검 중, .*까지알림 켜짐$/);
    await expect(status('two-down-01')).not.toContainText('점검');
    expect(await status('one-down-01').evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
  }
  // 휴대폰은 상태 열이 이름 칸으로 접힌다.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('row').filter({ hasText: 'logs-ok-01' }).getByText(/^점검 중, .*까지$/).filter({ visible: true })).toHaveCount(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [id, state, alerts] of [['one-down', '장애', '알림 꺼짐'], ['logs-ok', '정상', '알림 꺼짐'], ['apps', '확인 필요', '알림 켜짐']] as const) {
    await page.goto(`./servers/${id}`);
    const header = page.locator('#main-content header').first();
    await expect(header.getByText(state, { exact: true })).toBeVisible();
    await expect(header.getByText('점검 중', { exact: true })).toBeVisible();
    await expect(header.getByText(/\d\d:\d\d ~ .*\d\d:\d\d, DB 엔진 업그레이드/)).toBeVisible();
    await expect(header.getByText(alerts, { exact: true })).toBeVisible();
    await expect(header.getByRole('link', { name: '점검 수정' })).toHaveCount(role === 'admin' ? 1 : 0);
  }
});
