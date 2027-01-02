import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { LogEntry, ObservedService, Server } from '../src/services/api';

// Real HTTP failures on the log detail — a failed load must not read as "no logs".
test.use({ baseURL: API_URL });

// 서버 화면은 이 서버의 로그 탭(/servers/server-1/logs/<앱>)에서 앱의 로그를 보여 준다.
const server: Server = { id: 'server-1', name: 'web-01', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' };

const service: ObservedService = {
  id: 'logs-test', name: 'checkout-api', serverId: server.id, signals: ['logs'], isActive: true,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
};

const log: LogEntry = {
  id: 1, level: 'error', message: 'Connection timeout', createdAt: new Date().toISOString(),
  metadata: { attributes: { 'http.route': '/api/v1/auth/login' } },
} as LogEntry;

interface LogState { failLogs?: boolean; failHistogram?: boolean; failFilter?: boolean; logs?: LogEntry[] }

async function mockLogs(page: Page, state: LogState) {
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const failed = (path.endsWith('/logs') && state.failLogs)
      || (path.endsWith('/log-histogram') && state.failHistogram)
      || (path.endsWith('/log-filter') && state.failFilter);
    if (failed) {
      await route.fulfill({ status: 503, json: { success: false, error: { code: 'DATABASE_ERROR' } } });
      return;
    }
    // 그 밖의 요청(서버 화면이 함께 불러오는 모니터, 인프라, 로그 요약 등)은 빈 목록이다.
    let data: unknown = [];
    if (path === '/servers') data = [server];
    else if (path === `/servers/${server.id}`) data = server;
    else if (path === '/observed-services') data = [service];
    else if (path === `/observed-services/${service.id}`) data = service;
    else if (path.endsWith('/setup-status')) data = { signals: [], rejections: [] };
    else if (path.endsWith('/logs')) data = { data: state.logs ?? [log], total: state.logs?.length ?? 1 };
    else if (path.endsWith('/log-histogram')) data = { stepSeconds: 1800, buckets: [{ time: log.createdAt, error: 1, warn: 0, info: 0, debug: 0, trace: 0 }] };
    else if (path.endsWith('/log-filter')) data = { levels: ['error', 'warn', 'info'] };
    await route.fulfill({ json: { success: true, data } });
  });
}

test('a failed log load stays distinct from an empty period', async ({ page }) => {
  const state: LogState = { failLogs: true };
  await mockLogs(page, state);
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  await expect(page.getByText('로그를 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(page.getByText('이 기간에 받은 로그가 없습니다', { exact: true })).toHaveCount(0);
});

test('a search the server gave up on says how to narrow it, and only the reader sends it again', async ({ page }) => {
  await page.clock.install();
  await mockLogs(page, {});
  let sent = 0, slow = true;
  await page.route(/\/api\/v1\/.*\/logs\?/, async (route) => {
    sent += 1;
    if (slow) await route.fulfill({ status: 503, json: { success: false, error: { code: 'QUERY_TOO_LONG' } } });
    else await route.fallback();
  });
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h&logQ=timeout`);
  const failed = page.getByRole('alert').filter({ hasText: '로그를 불러오지 못했습니다' });
  await expect(failed).toContainText('기록이 많아 검색을 끝내지 못했습니다. 기간이나 대상을 좁혀 보세요.');
  const first = sent;
  await page.getByRole('button', { name: '실시간' }).click();
  const refreshed = page.waitForRequest(/\/log-histogram/);
  await page.clock.fastForward(6_000);
  await refreshed;
  await expect(failed).toBeVisible();
  expect(sent).toBe(first);
  slow = false;
  await failed.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByText('Connection timeout', { exact: true })).toBeVisible();
});

test('histogram and ingest-level failures say so and retry', async ({ page }) => {
  const state: LogState = { failHistogram: true, failFilter: true };
  await mockLogs(page, state);
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  // 수집 레벨은 앱 페이지 머리말의 접힌 속성 목록에 있다(G안: 자세한 것은 눌러서 본다).
  await expect(page.getByText('로그 발생량을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await page.locator('#main-content header').first().getByRole('button', { name: '연결 정보' }).click();
  await expect(page.getByText('확인 불가', { exact: true })).toBeVisible();
  state.failHistogram = false;
  state.failFilter = false;
  await page.getByRole('status').filter({ hasText: '로그 발생량을' }).getByRole('button', { name: '로그 발생량 다시 불러오기' }).click();
  await page.getByRole('status').filter({ hasText: /^확인 불가/ }).getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('group', { name: /로그 발생량 차트/ })).toBeVisible();
  await expect(page.getByText('error, warn, info', { exact: true })).toBeVisible();
});

test('keyboard picks a histogram slice; rows expand without nested buttons', async ({ page }) => {
  await mockLogs(page, {});
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  const chart = page.getByRole('group', { name: /로그 발생량 차트/ });
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /\d{2}:\d{2} ~ (\d+월 \d+일 )?\d{2}:\d{2}/ })).toBeVisible();

  await expect(page.locator('main div[role="button"]')).toHaveCount(0);
  const toggle = page.getByRole('button', { name: '로그 상세 보기', expanded: false });
  await toggle.click();
  await expect(page.getByRole('button', { name: '로그 상세 보기' })).toHaveAttribute('aria-expanded', 'true');
});

test('a log value filters without collapsing its row, and dragging selects it', async ({ page }) => {
  await mockLogs(page, {});
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  const toggle = page.getByRole('button', { name: '로그 상세 보기' });
  await toggle.click();
  const value = page.getByRole('definition').getByRole('button', { name: '/api/v1/auth/login', exact: true });
  const filter = page.getByRole('button', { name: 'http.route=/api/v1/auth/login 필터 해제' });
  const box = (await value.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('api/v1/auth');
  await expect(filter).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await value.press('Enter');
  await expect(filter).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await filter.click();
  await value.click();
  await expect(filter).toBeVisible();
});

test('an expanded row stays open when the same log repeats in live view', async ({ page }) => {
  const second = Math.floor(Date.now() / 1000) * 1000;
  const at = (id: number): LogEntry => ({ ...log, id, createdAt: new Date(second + id).toISOString() });
  const state: LogState = { logs: [at(1)] };
  await mockLogs(page, state);
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  const toggle = page.getByRole('button', { name: '로그 상세 보기' });
  await toggle.click();
  state.logs = [at(2), at(1)];
  await page.getByRole('button', { name: '실시간' }).click();
  await expect(page.getByText('2회 반복', { exact: true })).toBeAttached({ timeout: 10_000 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

// 조건을 바꾼 뒤에 이전 조건의 응답이 늦게 오면, `error`를 골랐는데 모든 레벨의 로그와 합계가 남았다.
test('a late response for the previous filter does not replace the current list or chart', async ({ page }) => {
  await mockLogs(page, {});
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/observed-services\/logs-test\/(logs|log-histogram)\?/, async (route) => {
    const url = new URL(route.request().url());
    const old = !url.searchParams.get('level');
    if (old) await held;
    const data = url.pathname.endsWith('/logs')
      ? { data: [{ ...log, message: old ? 'late answer' : 'current answer' }], total: 1 }
      : { stepSeconds: 1800, buckets: [{ time: log.createdAt, error: 1, warn: old ? 7 : 0, info: 0, debug: 0, trace: 0 }] };
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  await page.getByRole('group', { name: '레벨 필터' }).getByRole('button', { name: 'error', exact: true }).click();
  await expect(page.getByText('current answer')).toBeVisible();
  const late = ['/logs', '/log-histogram'].map((path) => page.waitForResponse((res) => new URL(res.url()).pathname.endsWith(path) && !res.url().includes('level=')));
  release();
  await Promise.all((await Promise.all(late)).map((res) => res.finished()));
  await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
  await expect(page.getByText('current answer')).toBeVisible();
  await expect(page.getByText('late answer')).toHaveCount(0);
  await expect(page.locator('section').filter({ hasText: '24시간 합계' }).last()).not.toContainText('warn');
});

test('the search and the page stay in the address, and turning the page keeps the focus', async ({ page }) => {
  await mockLogs(page, {});
  await page.route(/\/observed-services\/logs-test\/logs\?/, async (route) => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset') ?? 0);
    await route.fulfill({ json: { success: true, data: { data: [{ ...log, message: `row ${offset}` }], total: 40 } } });
  });
  await page.goto(`./servers/${server.id}/logs/${service.id}?range=24h`);
  const search = page.getByRole('textbox', { name: '로그 메시지 검색' });
  await search.fill('timeout');
  await page.getByRole('button', { name: '검색', exact: true }).click();
  await expect(page).toHaveURL(/logQ=timeout/);
  await expect(page.getByText('row 0', { exact: true })).toBeVisible();
  const next = page.getByRole('button', { name: '다음', exact: true });
  await next.press('Enter');
  await expect(page.getByText('row 25', { exact: true })).toBeVisible();
  // 마지막 쪽이라 버튼이 비활성이 되어도 포커스는 그 자리에 있다.
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await page.reload();
  await expect(page.getByText('row 25', { exact: true })).toBeVisible();
  await expect(search).toHaveValue('timeout');
});
