import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { ApiRequest, DirectSetupStatus, ObservedService, Server } from '../src/services/api';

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
  /** 요청 추이, 오류 유형, Endpoint가 나눠 쓰는 답 하나가 실패한다. */
  failOverview?: boolean;
  failRequests?: boolean;
  requests?: ApiRequest[];
  received?: boolean;
  /** 로그는 받았다(lastSeenAt과 로그 수신 기록이 있다). 트레이스 수신은 received가 따로 정한다. */
  logsReceived?: boolean;
  serviceName?: string;
  /** 받지 않은 데이터와 이유. */
  rejections?: DirectSetupStatus['rejections'];
  unidentified?: DirectSetupStatus['unidentified'];
  /** 앱 연결로 만든 앱의 데이터. */
  createdSignals?: ObservedService['signals'];
  beforeRequests?: (url: URL) => Promise<void>;
  /** 요청 추이, 오류 유형, Endpoint의 응답을 붙잡는다. */
  beforeSummaries?: Promise<void>;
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
      || (path.endsWith('/request-overview') && state.failOverview)
      || (path.endsWith('/requests') && state.failRequests);
    if (failed) {
      await route.fulfill({ status: 503, json: { success: false, error: { code: 'DATABASE_ERROR' } } });
      return;
    }
    if (/\/request-(overview|stats|errors|endpoints)$/.test(path)) await state.beforeSummaries;
    // 버킷은 지금이 든 10분 슬롯 하나다(키보드로 고르면 마지막 구간).
    const stats = () => ({ buckets: state.requests?.length && Date.parse(url.searchParams.get('to') ?? '') > Date.now() - 86_400_000 ? [{ time: new Date(BUCKET_START).toISOString(), count: 4, errorCount: 2, count2xx: 2, count3xx: 0, count4xx: 1, count5xx: 1, p50: 20, p95: 20, p99: 20, timed: 4 }] : [] });
    const errors = () => ({ groups: state.requests?.length ? [
      { method: 'GET', path: '/orders/:id', statusCode: 500, message: 'upstream unavailable', count: 1, firstAt: new Date(BUCKET_START).toISOString(), lastAt: new Date(BUCKET_START).toISOString(), series: [{ time: new Date(BUCKET_START).toISOString(), count: 1 }] },
      { method: 'GET', path: '/orders/:id', statusCode: 404, message: 'order not found', count: 1, firstAt: new Date(BUCKET_START).toISOString(), lastAt: new Date(BUCKET_START).toISOString(), series: [{ time: new Date(BUCKET_START).toISOString(), count: 1 }] },
    ] : [], total: state.requests?.length ? 2 : 0, count5xx: 1, count4xx: 1, countOtel: 0 });
    const endpoints = { endpoints: [
      { method: 'GET', path: '/orders/:id', count: 35, errorCount: 2, p50: 20, p95: 20, p99: 20, timed: 34 },
      { method: 'POST', path: '/orders', count: 1, errorCount: 0, p50: 9, p95: 9, p99: 9, timed: 1 },
    ], total: 2, count: 36, errorCount: 2 };
    // 그 밖의 요청(서버 화면이 함께 불러오는 모니터, 인프라, 로그 요약 등)은 빈 목록이다. 이 서버에는 앱 하나만 있다.
    let data: unknown = [];
    if (path === '/servers') data = [server];
    else if (path === `/servers/${server.id}`) data = server;
    else if (path === '/observed-services' && route.request().method() === 'POST') {
      state.createdSignals = route.request().postDataJSON().signals;
      data = { ...service, id: 'new-app', name: route.request().postDataJSON().name, signals: state.createdSignals, apiKey: 'test-only-key' };
    }
    else if (path === '/observed-services') data = [current(state)];
    else if (path === '/observed-services/new-app') {
      if (route.request().method() === 'PUT') state.createdSignals = route.request().postDataJSON().signals;
      data = { ...service, id: 'new-app', name: 'new-api', signals: state.createdSignals };
    }
    else if (path === '/observed-services/api-test') data = current(state);
    else if (path.endsWith('/api-exclusions')) data = { paths: ['/health'] };
    // 상태 줄은 전체 구간 통계를, 차트는 버킷 통계를 쓴다.
    else if (path.endsWith('/request-status-summary')) data = state.requests?.length && Date.parse(url.searchParams.get('to') ?? '') > Date.now() - 86_400_000
      ? { count2xx: 2, count3xx: 0, count4xx: 1, count5xx: 1, countOther: 0, errorCount: 2, p95: 20, timed: 4 }
      : { count2xx: 0, count3xx: 0, count4xx: 0, count5xx: 0, countOther: 0, errorCount: 0, p95: 0, timed: 0 };
    else if (path.endsWith('/request-overview')) data = { stats: stats(), errors: errors(), endpoints };
    else if (path.endsWith('/request-stats')) data = stats();
    else if (path.endsWith('/request-errors')) data = errors();
    else if (path.endsWith('/request-endpoints')) data = endpoints;
    else if (path.startsWith('/traces/')) {
      const traceId = path.split('/').at(-1);
      data = { traceId, spans: [], logs: [], apiRequests: (state.requests ?? []).filter(row => row.traceId === traceId) };
    }
    else if (path.endsWith('/traces')) data = (state.requests ?? []).map(row => ({ traceId: row.traceId, name: row.path, kind: 'SERVER', serviceName: service.name, startTime: row.createdAt, durationMs: row.durationMs, spanCount: 1, errorCount: 0 }));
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
      const limit = Number(url.searchParams.get('limit') ?? 25);
      data = { data: rows.slice(offset, offset + limit), total: rows.length };
    }
    else if (path.endsWith('/setup-status')) {
      const receipt = (signal: string) => ({ serviceName: service.name, signal, firstReceivedAt: new Date().toISOString(), lastReceivedAt: new Date().toISOString() });
      data = {
        signals: [...(state.received ? [receipt('traces')] : []), ...(state.logsReceived ? [receipt('logs')] : [])],
        rejections: state.rejections ?? [], unidentified: state.unidentified,
      } satisfies DirectSetupStatus;
    }
    else if (path === '/settings/connection') data = { publicUrl: 'https://monitor.example.com' };
    await route.fulfill({ json: { success: true, data } });
  });
}

test('request failures remain distinct from zero results', async ({ page }) => {
  const state: ApiState = { failRequests: true, received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results.getByText('API 요청을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(results.getByText('이 기간에 받은 API 요청이 없습니다', { exact: true })).toHaveCount(0);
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
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText('GET /v1/payments');
    // 열리며 받은 첫 포커스에는 힌트가 없고, 마우스를 올리면 트레이스 ID가 보인다.
    const copyId = panel.getByRole('button', { name: '트레이스 ID 복사', exact: true });
    await expect(copyId).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await copyId.hover();
    await expect(page.getByRole('tooltip')).toHaveText('trace-0');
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
  await expect(results.locator('tbody tr')).toHaveCount(10);
  await results.getByRole('button', { name: '다음', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.reload();
  await expect(results.getByText('/orders/10', { exact: true })).toBeVisible();
  // 요청과 트레이스는 앱 페이지의 두 탭이다(Docker 서비스 상세와 같다). 주소의 tab=traces가 트레이스 탭이다.
  const tabs = page.getByRole('tablist', { name: '앱 데이터' });
  const requestsTab = tabs.getByRole('tab', { name: /^API 요청/ });
  const tracesTab = tabs.getByRole('tab', { name: /^트레이스/ });
  await tracesTab.click();
  await page.getByRole('button', { name: '느린 순', exact: true }).click();
  await page.reload();
  await expect(tracesTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: '느린 순', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await requestsTab.click();
  await expect(results.getByText('/orders/10', { exact: true })).toBeVisible();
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
  const statsQuery = state.queries.filter(url => url.pathname.endsWith('/request-overview')).find(url => url.searchParams.get('from') === listQuery.searchParams.get('from'));
  expect(statsQuery).toBeDefined();
  expect(listQuery.searchParams.get('to')).toBe(statsQuery!.searchParams.get('to'));
  expect(listQuery.searchParams.get('limit')).toBe('10');
  expect(state.queries.some(url => url.pathname.endsWith('/requests') && url.searchParams.get('limit') === '25')).toBe(true);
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

/** 앱 연결의 둘째 단계까지 간다. */
async function connectNewApp(page: Page, uncheck: string[] = []) {
  await page.goto('./servers/server-1/api');
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('new-api');
  for (const name of uncheck) await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  return { dialog, receipt: dialog.getByRole('region', { name: '데이터 수신 확인' }) };
}

test('connecting an app distinguishes registration from data receipt', async ({ page }) => {
  const state: ApiState = { queries: [] };
  await page.clock.install();
  await mockApi(page, state);
  const { dialog, receipt } = await connectNewApp(page);
  await expect(receipt.getByText('수신 대기', { exact: true })).toHaveCount(3);
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog', { name: '복사하지 않고 닫을까요?' })).toBeVisible();
  state.received = true;
  await page.clock.fastForward(5000);
  await expect(receipt.getByText('수집 중', { exact: true })).toHaveCount(1);
  await expect(dialog).toBeVisible();
});

test('refused data says why in its own row, and a data type that is off can be turned on there', async ({ page }) => {
  const at = new Date().toISOString();
  const state: ApiState = { queries: [], rejections: [{ signal: 'traces', reason: 'json', at }, { signal: 'metrics', reason: 'signal_off', at }] };
  await page.clock.install();
  await mockApi(page, state);
  const { receipt } = await connectNewApp(page, ['메트릭']);
  const traces = receipt.getByRole('listitem').filter({ hasText: 'API 요청' });
  await expect(traces).toContainText('JSON 형식으로 보내고 있습니다');
  await expect(traces).toContainText('OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf');
  const metrics = receipt.getByRole('listitem').filter({ hasText: '메트릭' });
  await expect(metrics).toContainText('받지 않도록 설정되어 있습니다');
  state.rejections = [];
  await metrics.getByRole('button', { name: '메트릭 연결', exact: true }).click();
  await expect(receipt.getByText('수신 대기', { exact: true })).toHaveCount(3);
  await page.clock.fastForward(5000);
  await expect(receipt).not.toContainText('JSON');
  expect(state.createdSignals).toEqual(['traces', 'logs', 'metrics']);
});

test('a wrong key is reported by its source, and two silent minutes bring the checks to make', async ({ page }) => {
  const state: ApiState = { queries: [] };
  await page.clock.install();
  await mockApi(page, state);
  const { dialog, receipt } = await connectNewApp(page);
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  await expect(receipt.getByText('수신 대기', { exact: true })).toHaveCount(3);
  await expect(receipt).not.toContainText('2분이 지나도');
  await page.clock.fastForward(121_000);
  await expect(receipt).toContainText('2분이 지나도 데이터가 오지 않습니다');
  await expect(receipt).toContainText('환경 변수를 넣은 뒤 앱을 재시작했나요?');
  await expect(receipt.getByRole('group', { name: '확인 명령' })).toContainText('https://monitor.example.com/api/v1/otlp/v1/traces');
  state.unidentified = [{ source: '203.0.113.7', reason: 'invalid_key', at: new Date().toISOString() }];
  await page.clock.fastForward(5000);
  await expect(receipt).toContainText('203.0.113.7에서 보낸 데이터를 거부했습니다');
  await expect(receipt).toContainText('API Key가 맞지 않습니다.');
  // 데이터가 하나라도 오면 두 안내 모두 사라진다.
  state.received = true;
  await page.clock.fastForward(5000);
  await expect(receipt.getByText('수집 중', { exact: true })).toHaveCount(1);
  await expect(receipt).not.toContainText('203.0.113.7');
  await expect(receipt).not.toContainText('2분이 지나도');
});

test('without a saved address the connection asks for one the app can reach', async ({ page }) => {
  await mockApi(page, { queries: [] });
  await page.route('**/api/v1/settings/connection', route => route.fulfill({ json: { success: true, data: { publicUrl: '' } } }));
  const { dialog } = await connectNewApp(page);
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  const copy = dialog.getByRole('button', { name: '환경 변수 복사' });
  // 지금 브라우저의 주소(127.0.0.1)는 다른 서버의 앱이 접속할 수 없다.
  await expect(copy).toBeDisabled();
  await dialog.getByLabel('EveryUp 연결 주소').fill('https://monitor.example.com');
  await expect(copy).toBeEnabled();
  await expect(dialog.getByRole('group', { name: '환경 변수', exact: true })).toContainText('https://monitor.example.com/api/v1/otlp');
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

// 로그는 받아서 lastSeenAt이 있지만 트레이스는 받은 적이 없는 앱. 패널의 안내는 트레이스 수신 기록을 따른다.
test('an app that never received traces says so in its panel and shows what to do', async ({ page }) => {
  await mockApi(page, { logsReceived: true, queries: [] });
  await page.goto('./servers/server-1/api/api-test');
  const receipt = page.getByRole('region', { name: '데이터 수신 확인' });
  await expect(receipt.getByRole('listitem').first()).toHaveText(/API 요청.*앱에 요청을 보내면 들어옵니다/);
  // 앱을 만든 지 2분이 넘었으므로 확인할 것도 바로 보인다.
  await expect(receipt).toContainText('2분이 지나도 데이터가 오지 않습니다');
  await expect(page.getByRole('button', { name: 'API Key 재발급', exact: true })).toBeVisible();
});

// 옛 API 목록의 "요약 하나가 실패해도 대상은 보이고 그 요약만 다시 시도한다"를 패널의 오류 유형으로 옮겼다.
test('an error group failure keeps the app and its requests visible and retries only the groups', async ({ page }) => {
  const state: ApiState = { failOverview: true, requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const panel = page.getByRole('tabpanel');
  const failure = panel.getByRole('alert').filter({ hasText: '오류 유형을 불러오지 못했습니다' });
  await expect(failure).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'orders-api', exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'API 요청 목록' })).toBeVisible();
  await expect(page.getByRole('region', { name: '전체 요청' })).toContainText('전체 35건');
  const requestReads = state.queries.filter(url => url.pathname.endsWith('/requests')).length;
  state.failOverview = false;
  await failure.getByRole('button', { name: '오류 유형 다시 불러오기', exact: true }).click();
  await expect(page.getByRole('table', { name: '오류 유형 목록' })).toBeVisible();
  await expect(panel.getByText('오류 유형을 불러오지 못했습니다', { exact: true })).toHaveCount(0);
  expect(state.queries.filter(url => url.pathname.endsWith('/requests')).length).toBe(requestReads);
});

// 최근 10분 띠는 API 지표만 말한다. 업타임 장애는 차트의 띠가 잇는다(이 서버에는 모니터가 없어 띠도 없다).
test('the last-ten-minutes strip judges the last ten minutes and the chart bucket narrows every block below', async ({ page }) => {
  // 이 파일을 읽은 뒤 10분 경계를 넘으면 화면의 마지막 구간이 BUCKET_START가 아니게 된다. 화면의 시각을 그 구간 안에 둔다.
  await page.clock.setFixedTime(BUCKET_START + BUCKET_MS / 2);
  const state: ApiState = { requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results).toContainText('전체 35건');
  // 4건 중 2건 오류: 요청이 적어(MIN_RATE_REQUESTS 미만) 오류율 대신 건수로 쓰고 판정·확인 필요를 붙이지 않는다. 판정 규칙은 단위 테스트가 지킨다.
  // R·E·D 세 칸: 요청 · 오류 · p95.
  const nowLine = page.getByRole('region', { name: '최근 10분 요청' });
  await expect(nowLine.locator('[data-layout-card]')).toHaveText([/요청 · 최근 10분\s*4건/, /오류\s*2건/, /p95\s*20\s*ms/]);
  await expect(nowLine).not.toContainText('평소보다 높음');
  await expect(nowLine).not.toContainText('확인 필요');
  const summaryReads = state.queries.filter(url => url.pathname.endsWith('/request-status-summary')).length;
  for (const hours of [1, 24, 6]) {
    await page.getByRole('button', { name: `${hours}시간`, exact: true }).click();
    await expect(nowLine).toBeVisible();
    expect(state.queries.filter(url => url.pathname.endsWith('/request-status-summary'))).toHaveLength(summaryReads);
  }
  await expect(page.getByRole('link', { name: /^업타임 장애/ })).toHaveCount(0);
  // 주소는 transition으로 반영되어, 버튼을 누른 직후에는 아직 24시간 차트(30분 구간)다. 6시간 차트가 그려진 다음에 누른다.
  await expect(page.getByText('최근 6시간', { exact: true })).toBeVisible();
  // 키보드: 오른쪽 화살표로 마지막 구간, Enter로 그 구간만 본다.
  const chart = page.getByRole('group', { name: /^요청 추이/ });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).searchParams.get('at')).toBe(String(BUCKET_START));
  // 고른 구간 위에서 Enter는 해제다.
  await expect(chart.getByText(/Enter로 구간 선택 해제$/)).toBeVisible();
  // 주소가 먼저 바뀌고 목록 조회는 그 뒤에 나간다.
  await expect.poll(() => state.queries.filter(url => url.pathname.endsWith('/requests')).at(-1)?.searchParams.get('from')).toBe(new Date(BUCKET_START).toISOString());
  // 앞의 200개만 받으므로 두 표도 고른 구간으로 다시 묻고, 추이만 조회 기간 전체를 받는다.
  for (const table of ['request-errors', 'request-endpoints']) {
    const query = () => state.queries.filter(url => url.pathname.endsWith(`/${table}`)).at(-1)!.searchParams;
    await expect.poll(() => query().get('from')).toBe(new Date(BUCKET_START).toISOString());
    expect(Date.parse(query().get('seriesTo')!) - Date.parse(query().get('seriesFrom')!)).toBe(6 * 3_600_000);
  }
  // 고른 구간의 요약이 기간 요약의 자리를 대신한다.
  await expect(page.getByRole('group', { name: '선택한 구간' })).toContainText('4건');
  await expect(page.getByText('최근 6시간', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '오류 유형' })).toContainText('upstream unavailable');
  await page.getByRole('button', { name: '구간 선택 해제', exact: true }).press('Enter');
  expect(new URL(page.url()).searchParams.has('at')).toBe(false);
  await expect(chart).toBeFocused();
});

test('old figures keep their own range name until the new ones arrive, and a failed refresh leaves them', async ({ page }) => {
  const state: ApiState = { requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const old = page.getByText('최근 6시간', { exact: true });
  await expect(old).toBeVisible();
  let release = () => {};
  state.beforeSummaries = new Promise<void>(resolve => { release = resolve; });
  const day = page.getByRole('button', { name: '24시간', exact: true });
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  const dayReads = () => state.queries.filter(url => url.pathname.endsWith('/request-overview')
    && Date.parse(url.searchParams.get('to')!) - Date.parse(url.searchParams.get('from')!) === 86_400_000).length;
  await expect.poll(dayReads).toBe(1);
  await expect(old).toBeVisible();
  await expect(page.getByText('최근 24시간', { exact: true })).toHaveCount(0);
  release();
  await expect(page.getByText('최근 24시간', { exact: true })).toBeVisible();
  await expect(old).toHaveCount(0);
  // 요청 추이, 오류 유형, Endpoint가 답 하나를 나눠 갖는다.
  expect(dayReads()).toBe(1);
  expect(state.queries.some(url => /\/request-(errors|endpoints)$/.test(url.pathname))).toBe(false);
  state.failOverview = true;
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(page.getByText('최신 요청 추이를 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(page.getByText('최근 24시간', { exact: true })).toBeVisible();
});

test('an endpoint or error group opens its recent requests in place and leads to the filtered list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const state: ApiState = { requests: requestRows(), received: true, queries: [] };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const results = page.getByRole('region', { name: '전체 요청' });
  await expect(results).toContainText('전체 35건');

  // 오류 유형 하나 = Endpoint + 상태 코드 + 메시지. 두 행을 차례로 열어도 누른 행은 제자리다.
  const groups = page.getByRole('table', { name: '오류 유형 목록' });
  const first = groups.getByRole('button', { name: '500 upstream unavailable, GET /orders/:id 최근 요청', exact: true });
  const second = groups.getByRole('button', { name: '404 order not found, GET /orders/:id 최근 요청', exact: true });
  await groups.scrollIntoViewIfNeeded();
  await groups.getByText('upstream unavailable').click();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(groups.getByText('/orders/2', { exact: true })).toBeInViewport();
  const before = (await second.boundingBox())!.y;
  await second.click();
  await expect(groups.getByText('/orders/1', { exact: true })).toBeInViewport();
  expect((await second.boundingBox())!.y).toBe(before);
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  // 한 건뿐이라 이미 다 보인다. 행을 여는 것은 아래 목록과 주소를 바꾸지 않는다.
  await expect(groups.getByRole('button', { name: /모두 보기/ })).toHaveCount(0);
  await expect(results).toContainText('전체 35건');
  expect(new URL(page.url()).searchParams.has('status')).toBe(false);
  await second.click();
  await expect(groups.getByText('/orders/1', { exact: true })).toHaveCount(0);

  const endpoint = page.getByRole('button', { name: 'GET /orders/:id 최근 요청', exact: true });
  await endpoint.click();
  const recent = page.getByRole('table', { name: 'GET /orders/:id 최근 요청', exact: true }).last();
  await expect(recent.getByRole('button')).toHaveCount(5);
  await recent.getByRole('button').first().click();
  await expect(page.getByRole('dialog', { name: '트레이스 상세', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '요청 35건 모두 보기', exact: true }).click();
  await expect(results.getByRole('heading', { name: '전체 요청' })).toBeFocused();
  await expect(results.getByRole('heading', { name: '전체 요청' })).toBeInViewport();
  await expect(results.getByRole('table')).toBeInViewport();
  await expect(results).toContainText('조건에 맞는 요청 35건');
  expect(new URL(page.url()).searchParams.get('pathTemplate')).toBe('/orders/:id');
  // 열린 행은 그대로다.
  await expect(endpoint).toHaveAttribute('aria-expanded', 'true');
});

test('the trace panel leads to the filtered list and stays there while the charts above arrive', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let release = () => {};
  const state: ApiState = { requests: requestRows(), received: true, queries: [], beforeSummaries: new Promise<void>(resolve => { release = resolve; }) };
  await mockApi(page, state);
  const heading = page.getByRole('region', { name: '전체 요청' }).getByRole('heading', { name: '전체 요청' });
  const top = async () => Math.round((await heading.boundingBox())!.y);
  const jump = page.getByRole('dialog', { name: '트레이스 상세' }).getByRole('button', { name: 'API 요청 목록에서 보기' });

  // 다른 탭에서 온다. 위의 차트와 표는 아직 비어 있다.
  await page.goto('./servers/server-1/apps/api-test?tab=traces');
  await page.getByRole('tabpanel').getByRole('button', { name: /\/orders\/3/ }).first().click();
  await jump.click();
  await expect(heading).toBeFocused();
  await expect(page.getByText('조건에 맞는 요청 1건')).toBeVisible();
  const arrived = await top();
  expect(arrived).toBeLessThan(150);
  release();
  await expect(page.getByRole('table', { name: '오류 유형 목록' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'GET /orders/:id 최근 요청', exact: true })).toBeAttached();
  expect(Math.abs(await top() - arrived)).toBeLessThanOrEqual(2);
  await expect(heading).toBeFocused();

  // 같은 탭에서 연 패널의 링크도 목록으로 내려간다. 위로 올라간 뒤 같은 링크를 다시 눌러도 같다.
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('main').evaluate(main => { main.scrollTop = 0; });
    const endpoint = page.getByRole('button', { name: 'GET /orders/:id 최근 요청', exact: true });
    if (await endpoint.getAttribute('aria-expanded') !== 'true') await endpoint.click();
    await page.getByRole('table', { name: 'GET /orders/:id 최근 요청', exact: true }).last().getByRole('button').first().click();
    await jump.click();
    await expect(heading).toBeFocused();
    await expect.poll(top).toBe(arrived);
  }

  // 조건 없이 연 탭은 맨 위에서 시작한다.
  await page.goto('./servers/server-1/apps/api-test?tab=requests');
  await expect(page.getByRole('region', { name: '전체 요청' })).toContainText('전체 35건');
  expect(await page.getByRole('main').evaluate(main => main.scrollTop)).toBe(0);
});

for (const takeover of [false, true]) {
  test(takeover ? 'going back never fights a reader who scrolls while the data is late' : 'going back returns to the place even when the data is late', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state: ApiState = { requests: requestRows(), received: true, queries: [] };
    await mockApi(page, state);
    const main = page.getByRole('main');
    const top = () => main.evaluate(element => Math.round(element.scrollTop));
    const list = page.getByRole('table', { name: 'API 요청 목록' });
    await page.goto('./servers/server-1/apps/api-test?tab=requests');
    await expect(list).toBeVisible();
    await expect(page.getByRole('table', { name: '오류 유형 목록' })).toBeVisible();
    await main.evaluate(element => { element.scrollTop = 450; });
    await expect.poll(top).toBe(450);
    await page.getByRole('navigation').getByRole('link', { name: /^서버/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: /^서버/ })).toBeVisible();
    expect(await top()).toBe(0);

    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    state.beforeSummaries = gate;
    state.beforeRequests = () => gate;
    await page.goBack();
    await expect(page.getByRole('region', { name: '전체 요청' })).toBeAttached();
    if (takeover) {
      await main.hover();
      await page.mouse.wheel(0, -3000);
      await expect.poll(top).toBe(0);
    }
    release();
    await expect(list).toBeAttached();
    await expect(page.getByRole('table', { name: '오류 유형 목록' })).toBeAttached();
    await expect.poll(top).toBe(takeover ? 0 : 450);
  });
}

test('opened requests hold their place while loading, retry in place and say when nothing is left', async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const state: ApiState = { requests: requestRows(), received: true, queries: [], beforeRequests: url => url.searchParams.get('limit') === '5' ? gate : Promise.resolve() };
  await mockApi(page, state);
  await page.goto('./servers/server-1/api/api-test');
  const region = page.getByRole('region', { name: 'Endpoint' });
  await region.getByRole('button', { name: 'GET /orders/:id 최근 요청', exact: true }).click();
  await expect(region.getByText('최근 요청을 불러오는 중…')).toBeAttached();
  const loading = (await region.boundingBox())!.height;
  release();
  await expect(region.getByText('/orders/0', { exact: true })).toBeVisible();
  expect((await region.boundingBox())!.height).toBe(loading);

  state.failRequests = true;
  await region.getByRole('button', { name: 'POST /orders 최근 요청', exact: true }).click();
  const failure = region.getByRole('alert').filter({ hasText: '최근 요청을 불러오지 못했습니다' });
  await expect(failure).toBeVisible();
  state.failRequests = false;
  await failure.getByRole('button', { name: '최근 요청 다시 불러오기' }).click();
  await expect(region.getByText('남아 있는 요청이 없습니다. 보존 기간이 지나 삭제되었을 수 있습니다.')).toBeVisible();
});
