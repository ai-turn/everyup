import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { ApiRequest, ObservedService, Server } from '../src/services/api';

test.use({ baseURL: API_URL });

// 서버의 API 요청 탭(/servers/server-1/api)은 앱 목록이고, 앱의 요청은 앱 페이지(/servers/server-1/apps/api-test?tab=requests)에 있다.
// 옛 주소(/servers/server-1/api/api-test)는 앱 페이지로 넘어가므로 아래 테스트는 그 주소로 연다.
const server: Server = { id: 'server-1', name: 'web-01', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' };

const service: ObservedService = {
  id: 'api-test', name: 'orders-api', serverId: server.id, signals: ['traces'], isActive: true,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', apiExcludePaths: ['/health'],
};

interface ApiState {
  failList?: boolean;
  failErrors?: boolean;
  failRequests?: boolean;
  failStats?: boolean;
  truncated?: boolean;
  requests?: ApiRequest[];
  received?: boolean;
  /** 로그는 받았다(lastSeenAt과 로그 수신 기록이 있다). 트레이스 수신은 received가 따로 정한다. */
  logsReceived?: boolean;
  serviceName?: string;
  beforeRequests?: (url: URL) => Promise<void>;
  queries: URL[];
}

// 추이 차트의 마지막 구간(6시간 기본 = 10분 구간). 지금이 든 슬롯의 시작이다.
const BUCKET_MS = 10 * 60_000;
const BUCKET_START = Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS;

const current = (state: ApiState): ObservedService => ({
  ...service, name: state.serviceName ?? service.name, ...(state.logsReceived ? { lastSeenAt: new Date().toISOString() } : {}),
});

async function mockApi(page: Page, state: ApiState) {
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    state.queries.push(url);
    const path = url.pathname.replace('/api/v1', '');
    const failed = (path === '/observed-services' && state.failList)
      || (path.endsWith('/request-errors') && state.failErrors)
      || (path.endsWith('/requests') && state.failRequests)
      || (path.endsWith('/request-stats') && state.failStats);
    if (failed) {
      await route.fulfill({ status: 503, json: { success: false, error: { code: 'DATABASE_ERROR' } } });
      return;
    }
    // 그 밖의 요청(서버 화면이 함께 불러오는 모니터, 인프라, 로그 요약 등)은 빈 목록이다. 이 서버에는 앱 하나만 있다.
    let data: unknown = [];
    if (path === '/servers') data = [server];
    else if (path === `/servers/${server.id}`) data = server;
    else if (path === '/observed-services' && route.request().method() === 'POST') data = { ...service, name: route.request().postDataJSON().name, apiKey: 'test-only-key' };
    else if (path === '/observed-services') data = [current(state)];
    else if (path === '/observed-services/api-test') data = current(state);
    else if (path.endsWith('/api-exclusions')) data = { paths: ['/health'] };
    // 상태 줄은 전체 구간 통계를, 차트는 버킷 통계를 쓴다.
    else if (path.endsWith('/request-status-summary')) data = state.requests?.length && Date.parse(url.searchParams.get('to') ?? '') > Date.now() - 86_400_000
      ? { count2xx: 2, count3xx: 0, count4xx: 1, count5xx: 1, countOther: 0, errorCount: 2, p95: 20, timed: 4 }
      : { count2xx: 0, count3xx: 0, count4xx: 0, count5xx: 0, countOther: 0, errorCount: 0, p95: 0, timed: 0 };
    // 버킷은 지금이 든 10분 슬롯 하나다(키보드로 고르면 마지막 구간).
    else if (path.endsWith('/request-stats')) data = { buckets: state.requests?.length && Date.parse(url.searchParams.get('to') ?? '') > Date.now() - 86_400_000 ? [{ time: new Date(BUCKET_START).toISOString(), count: 4, errorCount: 2, count2xx: 2, count3xx: 0, count4xx: 1, count5xx: 1, p50: 20, p95: 20, p99: 20, timed: 4 }] : [], truncated: state.truncated ?? false };
    else if (path.endsWith('/request-errors')) data = { truncated: false, groups: state.requests?.length ? [
      { method: 'GET', path: '/orders/:id', statusCode: 500, message: 'upstream unavailable', count: 1, firstAt: new Date(BUCKET_START).toISOString(), lastAt: new Date(BUCKET_START).toISOString(), series: [{ time: new Date(BUCKET_START).toISOString(), count: 1 }] },
      { method: 'GET', path: '/orders/:id', statusCode: 404, message: 'order not found', count: 1, firstAt: new Date(BUCKET_START).toISOString(), lastAt: new Date(BUCKET_START).toISOString(), series: [{ time: new Date(BUCKET_START).toISOString(), count: 1 }] },
    ] : [] };
    else if (path.endsWith('/request-endpoints')) data = { truncated: false, endpoints: [
      { method: 'GET', path: '/orders/:id', count: 35, errorCount: 2, p50: 20, p95: 20, p99: 20, timed: 34 },
      { method: 'POST', path: '/orders', count: 1, errorCount: 0, p50: 9, p95: 9, p99: 9, timed: 1 },
    ] };
    else if (path.startsWith('/traces/')) data = { traceId: path.split('/').at(-1), spans: [], logs: [], apiRequests: [] };
    else if (path.endsWith('/requests')) {
      await state.beforeRequests?.(url);
      const rows = (state.requests ?? []).filter(row => (!url.searchParams.get('errorsOnly') || row.isError)
        && (!url.searchParams.get('traceId') || row.traceId === url.searchParams.get('traceId'))
        && (!url.searchParams.get('search') || row.path.includes(url.searchParams.get('search')!))
        && (!url.searchParams.get('pathTemplate') || (row.method === url.searchParams.get('method') && row.pathTemplate === url.searchParams.get('pathTemplate')))
        && (!url.searchParams.has('errorMessage') || (row.error ?? '') === url.searchParams.get('errorMessage'))
        && (!url.searchParams.get('minStatus') || row.statusCode >= Number(url.searchParams.get('minStatus')))
        && (!url.searchParams.get('maxStatus') || row.statusCode <= Number(url.searchParams.get('maxStatus'))));
      const offset = Number(url.searchParams.get('offset') ?? 0);
      data = { data: rows.slice(offset, offset + 25), total: rows.length };
    }
    else if (path.endsWith('/setup-status')) {
      const receipt = (signal: string) => ({ serviceName: service.name, signal, firstReceivedAt: new Date().toISOString(), lastReceivedAt: new Date().toISOString() });
      data = [...(state.received ? [receipt('traces')] : []), ...(state.logsReceived ? [receipt('logs')] : [])];
    }
    else if (path === '/settings/connection') data = { publicUrl: 'https://monitor.example.com' };
    await route.fulfill({ json: { success: true, data } });
  });
}

test('API targets recover after a failed load', async ({ page }) => {
  const state: ApiState = { failList: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api');
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('API 요청 연결 정보를 불러오지 못했습니다', { exact: true })).toBeVisible();
  state.failList = false;
  await panel.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(panel.locator('[data-app-scope]').getByRole('link', { name: 'orders-api', exact: true })).toBeVisible();
  await expect(panel.getByText('API 요청 연결 정보를 불러오지 못했습니다', { exact: true })).toHaveCount(0);
});

test('limited statistics do not display a partial period as a complete chart', async ({ page }) => {
  await mockApi(page, { truncated: true, queries: [] });
  await page.goto('./servers/server-1/api/api-test');
  await expect(page.getByText('조회 범위의 요청이 많아 추이를 표시하지 못했습니다', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: /^요청 추이/ })).toHaveCount(0);
});

test('request failures remain distinct from zero results and recover on retry', async ({ page }) => {
  const state: ApiState = { failRequests: true, received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results.getByText('API 요청을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(results.getByText('최근 6시간 동안 받은 API 요청이 없습니다', { exact: true })).toHaveCount(0);
  state.failRequests = false;
  await results.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(results.getByText('최근 6시간 동안 받은 API 요청이 없습니다', { exact: true })).toBeVisible();
});

function requestRows(): ApiRequest[] {
  return Array.from({ length: 35 }, (_, index) => ({
    id: index + 1, serviceId: service.id, requestId: `request-${index}`, traceId: `trace-${index}`,
    method: 'GET', path: `/orders/${index}`, pathTemplate: '/orders/:id', statusCode: index === 1 ? 404 : index === 2 ? 500 : 200,
    isError: index === 0 || index === 2, durationMs: index === 3 ? 0 : 20,
    error: index === 2 ? 'upstream unavailable' : index === 1 ? 'order not found' : undefined,
    createdAt: new Date(Date.now() - (index + 1) * 1000).toISOString(),
  }));
}

test('request paths advertise their trace panel and support pointer and keyboard activation', async ({ page }, testInfo) => {
  const rows = requestRows().slice(0, 2);
  rows[0].path = '/v1/payments';
  rows[0].isError = false;
  rows[1].traceId = undefined;
  await mockApi(page, { requests: rows, queries: [] });
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./servers/server-1/api/api-test');
    const table = page.getByRole('table', { name: 'API 요청 목록' });
    // 접근 가능한 이름은 보이는 글자(경로)로 시작한다(WCAG 2.5.3).
    const trigger = table.getByRole('button', { name: '/v1/payments 트레이스 상세 열기, GET 200', exact: true });
    await expect(trigger.getByText('트레이스 상세', { exact: true })).toHaveCount(0);
    const path = trigger.getByText('/v1/payments', { exact: true });
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(table.getByRole('row').filter({ hasText: '/orders/1' }).getByRole('button')).toHaveCount(0);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => (document.documentElement.dataset.theme = value), theme);
      await expect(path).toHaveCSS('text-decoration-line', 'none');
      await table.screenshot({ path: testInfo.outputPath(`request-actions-${width}-${theme}.png`) });
      await trigger.hover();
      await expect(path).toHaveCSS('text-decoration-line', 'underline');
      await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await table.screenshot({ path: testInfo.outputPath(`request-actions-hover-${width}-${theme}.png`) });
      await page.mouse.move(0, 0);
      await expect(path).toHaveCSS('text-decoration-line', 'none');
    }
    await trigger.getByText('/v1/payments', { exact: true }).click();
    const panel = page.getByRole('dialog', { name: '트레이스 상세', exact: true });
    await expect(panel).toBeVisible();
    await expect(panel.getByText('trace-0', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '트레이스 상세 닫기', exact: true }).click();
    // The reopened panel slides in under a resting pointer; keep the pointer away so no hover tooltip opens.
    await page.mouse.move(0, 0);
    await expect(trigger).toBeFocused();
    for (const key of ['Enter', 'Space']) {
      await trigger.press(key);
      await expect(panel).toBeVisible();
      // 패널이 열리며 옮겨 준 첫 포커스에는 힌트를 띄우지 않는다. 첫 Escape가 패널을 닫는다.
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test('investigation range, filters, pagination and tabs survive reload', async ({ page }) => {
  const state: ApiState = { requests: requestRows(), queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test?range=24h&keep=yes');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results.getByText('전체 35건', { exact: true })).toBeVisible();
  await results.getByRole('button', { name: '다음', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.reload();
  await expect(results.getByText('/orders/25', { exact: true })).toBeVisible();
  // 요청과 트레이스는 앱 페이지의 두 탭이다(Docker 서비스 상세와 같다). 주소의 tab=traces가 트레이스 탭이다.
  const tabs = page.getByRole('tablist', { name: '앱 데이터' });
  const requestsTab = tabs.getByRole('tab', { name: /^API 요청/ });
  const tracesTab = tabs.getByRole('tab', { name: /^트레이스/ });
  await tracesTab.click();
  await page.getByRole('button', { name: '느린순', exact: true }).click();
  await page.reload();
  await expect(tracesTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: '느린순', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await requestsTab.click();
  await expect(results.getByText('/orders/25', { exact: true })).toBeVisible();
  // 키보드로도 전환한다. 탭 줄은 화살표 키로 옮긴다.
  await requestsTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tracesTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(requestsTab).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '오류만', exact: true }).click();
  await expect(results.getByText('조건에 맞는 요청 2건', { exact: true })).toBeVisible();
  await expect(results.getByText('/orders/0', { exact: true })).toBeVisible();
  await expect(results.getByText('/orders/1', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: '오류만', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('keep')).toBe('yes');
  // 추이 차트는 조회 기간과 지난주 같은 기간이다. 목록은 조회 기간과 같은 창이다.
  const listQuery = state.queries.find(url => url.pathname.endsWith('/requests'))!;
  const statsQuery = state.queries.filter(url => url.pathname.endsWith('/request-stats')).find(url => url.searchParams.get('from') === listQuery.searchParams.get('from'));
  expect(statsQuery).toBeDefined();
  expect(listQuery.searchParams.get('to')).toBe(statsQuery!.searchParams.get('to'));
});

test('trace and path filters are visible, removable and preserve the range', async ({ page }) => {
  await mockApi(page, { requests: requestRows(), queries: [] });
  await page.goto('./servers/server-1/api/api-test?range=1h&traceId=trace-0&q=orders');
  await expect(page.getByLabel('적용한 요청 필터')).toContainText('트레이스 ID: trace-0');
  await expect(page.getByRole('textbox', { name: '요청 경로 검색' })).toHaveValue('orders');
  await page.getByRole('button', { name: '필터 해제', exact: true }).click();
  await expect(page.getByRole('region', { name: '전체 요청' })).toContainText('전체 35건');
  const params = new URL(page.url()).searchParams;
  expect(params.get('range')).toBe('1h');
  expect(params.has('traceId')).toBe(false);
  expect(params.has('q')).toBe(false);
});

test('API connection recovers options and distinguishes registration from data receipt', async ({ page }) => {
  const state: ApiState = { queries: [] };
  await page.clock.install();
  await mockApi(page, state);
  await page.goto('./servers/server-1/api');
  await expect(page.locator('[data-app-scope]').getByRole('link', { name: 'orders-api', exact: true })).toBeVisible();
  // 대화 상자가 불러오는 선택지는 이 서버의 기존 앱 목록이다.
  state.failList = true;
  await page.getByRole('button', { name: 'API 요청 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'API 요청 연결' });
  await expect(dialog.getByText('연결 정보를 불러오지 못했습니다', { exact: true })).toBeVisible();
  state.failList = false;
  await dialog.getByRole('button', { name: '다시 시도', exact: true }).click();
  await dialog.getByRole('textbox', { name: '새 앱 이름', exact: true }).fill('new-api');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'API 요청을 연결할 준비가 되었습니다', exact: true })).toBeVisible();
  const receipt = dialog.getByRole('region', { name: '데이터 수신 확인' });
  await expect(receipt).toContainText('수신 대기');
  await dialog.locator('summary', { hasText: '앱에 설정하는 방법' }).click();
  await dialog.getByRole('button', { name: '처음 설정', exact: true }).click();
  await expect(dialog.locator('pre')).toContainText('OTEL_METRICS_EXPORTER=none');
  await expect(dialog.locator('pre')).not.toContainText('OTEL_TRACES_EXPORTER=none');
  await page.mouse.click(5, 5);
  await expect(dialog.getByText('이 창을 닫으면 API Key를 다시 볼 수 없습니다.', { exact: false })).toBeVisible();
  state.received = true;
  await page.clock.fastForward(5000);
  await expect(receipt).toContainText('수집 중');
});

test('late request responses cannot replace a newer search result', async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state: ApiState = { requests: requestRows(), queries: [], beforeRequests: url => url.searchParams.has('search') ? Promise.resolve() : gate };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const search = page.getByRole('textbox', { name: '요청 경로 검색' });
  await search.fill('/orders/0');
  await search.press('Enter');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results).toContainText('조건에 맞는 요청 1건');
  const pending = page.waitForResponse(response => response.url().includes('/requests?') && !new URL(response.url()).searchParams.has('search'));
  release();
  await (await pending).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(null))));
  await expect(results).toContainText('조건에 맞는 요청 1건');
  await expect(results.getByText('/orders/1', { exact: true })).toHaveCount(0);
});

test('long service names and request paths remain accessible on narrow screens', async ({ page }) => {
  const rows = requestRows().slice(0, 1);
  rows[0].path = `/orders/${'long-request-segment/'.repeat(20)}`;
  await mockApi(page, { serviceName: '아주 긴 주문 처리 서비스 '.repeat(8), requests: rows, queries: [] });
  for (const width of [360, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    // 긴 앱 이름은 앱 페이지의 제목에서 줄바꿈되어 페이지를 넓히지 않는다.
    await page.goto('./servers/server-1/api/api-test');
    await expect(page.getByRole('heading', { level: 1, name: '아주 긴 주문 처리 서비스 '.repeat(8).trim(), exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const path = page.getByRole('button', { name: `${rows[0].path} 트레이스 상세 열기, GET 200`, exact: true });
    await expect(path).toBeVisible();
    await expect(path).not.toHaveAttribute('title');
    // 잘린 경로는 버튼 자기 포커스로 전체 경로를 연다(Tooltip overflow).
    await path.focus();
    await expect(page.getByRole('tooltip')).toHaveText(rows[0].path);
    expect(await page.locator('#main-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

// 로그는 받아서 lastSeenAt이 있지만 트레이스는 받은 적이 없는 앱. 패널의 안내는 트레이스 수신 기록을 따른다.
test('an app that never received traces says so in its panel and opens setup guidance', async ({ page }) => {
  await mockApi(page, { logsReceived: true, queries: [] });
  await page.goto('./servers/server-1/api/api-test');
  await expect(page.getByText('아직 받은 API 요청이 없습니다', { exact: true })).toBeVisible();
  await expect(page.locator('details').filter({ hasText: '수집 설정 안내' })).toHaveAttribute('open', '');
});

// 옛 API 목록의 "요약 하나가 실패해도 대상은 보이고 그 요약만 다시 시도한다"를 패널의 오류 묶음으로 옮겼다.
test('an error group failure keeps the app and its requests visible and retries only the groups', async ({ page }) => {
  const state: ApiState = { failErrors: true, requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const panel = page.getByRole('tabpanel');
  const failure = panel.getByRole('alert').filter({ hasText: '오류 묶음을 불러오지 못했습니다' });
  await expect(failure).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'orders-api', exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'API 요청 목록' })).toBeVisible();
  await expect(page.getByRole('region', { name: '전체 요청' })).toContainText('전체 35건');
  const requestReads = state.queries.filter(url => url.pathname.endsWith('/requests')).length;
  state.failErrors = false;
  await failure.getByRole('button', { name: '오류 묶음 다시 시도', exact: true }).click();
  await expect(page.getByRole('table', { name: '오류 묶음 목록' })).toBeVisible();
  await expect(panel.getByText('오류 묶음을 불러오지 못했습니다', { exact: true })).toHaveCount(0);
  expect(state.queries.filter(url => url.pathname.endsWith('/requests')).length).toBe(requestReads);
});

// 상태 줄은 API 지표만 말한다(최근 10분). 업타임 장애는 차트의 띠가 잇는다(이 서버에는 모니터가 없어 띠도 없다).
test('the status line judges the last ten minutes and the chart bucket narrows every block below', async ({ page }) => {
  const state: ApiState = { requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results).toContainText('전체 35건');
  // 4건 중 2건 오류 = 50%, 지난주 값이 없으니 절대 기준(1% 이상)으로 평소보다 높음이다.
  // 기간이 수치 앞이다. 평소와 견준 판정은 그 뒤의 중립 글자다.
  await expect(page.getByRole('status').filter({ hasText: '최근 10분 · 오류율 50% · p95 20 ms' })).toContainText('평소보다 높음');
  const summaryReads = state.queries.filter(url => url.pathname.endsWith('/request-status-summary')).length;
  for (const hours of [1, 24, 6]) {
    await page.getByRole('button', { name: `${hours}시간`, exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '최근 10분 · 오류율 50% · p95 20 ms' })).toContainText('평소보다 높음');
    expect(state.queries.filter(url => url.pathname.endsWith('/request-status-summary'))).toHaveLength(summaryReads);
  }
  await expect(page.getByRole('link', { name: /^업타임 장애/ })).toHaveCount(0);
  // 키보드: 오른쪽 화살표로 마지막 구간, Enter로 그 구간만 본다.
  const chart = page.getByRole('group', { name: /^요청 추이/ });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).searchParams.get('at')).toBe(String(BUCKET_START));
  // 주소가 먼저 바뀌고 목록 조회는 그 뒤에 나간다.
  await expect.poll(() => state.queries.filter(url => url.pathname.endsWith('/requests')).at(-1)?.searchParams.get('from')).toBe(new Date(BUCKET_START).toISOString());
  await expect(page.getByRole('group', { name: '고른 구간' })).toBeVisible();
  await expect(page.getByRole('region', { name: '오류 묶음' })).toContainText('upstream unavailable');
  await page.getByRole('button', { name: '구간 선택 해제', exact: true }).click();
  expect(new URL(page.url()).searchParams.has('at')).toBe(false);
});

test('endpoint rows and error groups filter the request list', async ({ page }) => {
  const state: ApiState = { requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results).toContainText('전체 35건');
  const endpoint = page.getByRole('button', { name: 'POST /orders 요청만 보기', exact: true });
  await endpoint.click();
  await expect(endpoint).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('pathTemplate')).toBe('/orders');
  await expect(results).toContainText('조건에 맞는 요청 0건');
  await page.getByRole('button', { name: 'GET /orders/:id 요청만 보기', exact: true }).click();
  await expect(results).toContainText('조건에 맞는 요청 35건');
  await page.getByRole('button', { name: '필터 해제', exact: true }).click();
  // 오류 묶음 하나 = Endpoint + 상태 코드 + 메시지.
  const group = page.getByRole('button', { name: '500 upstream unavailable, GET /orders/:id, 1건, 이 묶음만 보기', exact: true });
  await group.click();
  await expect(group).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('status')).toBe('500');
  expect(new URL(page.url()).searchParams.get('errorMessage')).toBe('upstream unavailable');
  await expect(results).toContainText('조건에 맞는 요청 1건');
  await expect(page.getByLabel('적용한 요청 필터')).toContainText('상태 코드: 500');
});
