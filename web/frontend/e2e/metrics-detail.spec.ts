import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { metricsFixture } from './fixtures/metrics';

// 앱 페이지의 메트릭 탭(옛 서버 탭 주소는 앱 페이지로 넘어간다). 이 서버에는 메트릭 앱이 둘이다.
const detail = `${API_URL}servers/server-1/metrics/metrics-service`;

// 앱 페이지는 Docker 서비스 상세와 같은 머리말이다: 넓은 화면에서 연결 정보를 펼쳐 둔다.
test('connection fields sit in the app page header, like a Docker service', async ({ page }) => {
  const state = await metricsFixture(page);
  await page.goto(detail);
  await expect(page).toHaveURL(/\/servers\/server-1\/apps\/metrics-service\?tab=metrics$/);
  await expect(page.locator('summary').filter({ hasText: '연결 관리' })).toHaveCount(0);
  // 속성은 머리말 안에서 접혀 있다(G안). 펼치면 API Key 재발급이 있다.
  await page.locator('#main-content header').first().locator('summary').click();
  await expect(page.locator('#main-content header').getByRole('button', { name: 'API Key 재발급', exact: true })).toBeVisible();
  await expect(page.locator('.recharts-wrapper')).toHaveCount(2);
  // 서버 화면이 부르는 API를 이 fixture가 모두 처리한다(개발 서버나 백엔드로 새지 않는다).
  expect(state.unhandled).toEqual([]);
});

test('period, search and the open metric survive reload and browser history', async ({ page }) => {
  const state = await metricsFixture(page);
  for (let index = 0; index < 8; index += 1) state.names.push({ metricName: `custom.metric.${index}`, metricType: 'gauge', lastAt: state.service.createdAt });
  // 지표가 12개 이하라 검색창은 주소에 검색어가 있을 때만 보인다.
  await page.goto(`${detail}?range=24h&metricSearch=JVM&keep=value`);
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const search = page.getByRole('textbox', { name: '이름 또는 설명으로 지표 찾기' });
  await expect(search).toHaveValue('JVM');
  await expect(page.getByRole('heading', { name: 'JVM 메모리 사용량', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '응답 시간', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'JVM 메모리 사용량 상세 보기', exact: true }).click();
  await expect(page).toHaveURL(/metric=jvm\.memory\.used/);
  const dialog = page.getByRole('dialog', { name: 'JVM 메모리 사용량' });
  const metadata = dialog.locator('dl[aria-label="메트릭 정보"]');
  await expect(metadata.locator('time').first()).toHaveAttribute('datetime', '2026-10-01T00:00:00Z');
  await page.reload();
  await expect(metadata).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(search).toHaveValue('JVM');
  await expect(page).toHaveURL(/keep=value/);
  await expect(page).toHaveURL(/range=24h/);
  await expect(page).not.toHaveURL(/metric=/);
  await page.getByRole('button', { name: '1시간', exact: true }).click();
  await expect(page).toHaveURL(/range=1h/);
  await page.goBack();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await search.fill('no-such-metric');
  // 빈 상태는 보드가 한 번만 그린다(대상 묶음마다 겹치지 않는다).
  await expect(page.getByRole('heading', { name: '일치하는 지표가 없습니다', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '검색 초기화', exact: true }).click();
  await expect(page.getByRole('heading', { name: '응답 시간', exact: true })).toBeVisible();
});

test('all chart and histogram reads share the same exact window, including retries', async ({ page }) => {
  const state = await metricsFixture(page);
  await page.goto(`${detail}?range=24h`);
  await expect(page.locator('.recharts-wrapper')).toHaveCount(2);
  const open = () => page.getByRole('button', { name: '응답 시간 상세 보기', exact: true }).click();
  await open();
  await expect(page.getByText('선택한 시리즈의 기간 분포', { exact: true })).toBeVisible();
  const windows = state.reads.filter(read => read.path.endsWith('/query') || read.path.endsWith('/quantiles'));
  expect(windows.length).toBeGreaterThanOrEqual(3);
  expect(new Set(windows.map(read => `${read.from}/${read.to}`)).size).toBe(1);
  expect(Date.parse(windows[0].to!) - Date.parse(windows[0].from!)).toBe(24 * 3_600_000);
  // 새로고침은 대화 상자 뒤의 탭 줄에 있다. 닫고 새로고침한 뒤 다시 연다.
  state.failures.add('/observed-services/metrics-service/otel-metrics/quantiles');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await open();
  await expect(page.getByText('선택한 시리즈의 기간 분포를 불러오지 못했습니다', { exact: true })).toBeVisible();
  const refreshed = state.reads.filter(read => read.path.endsWith('/quantiles')).at(-1)!;
  expect(refreshed.to).not.toBe(windows[0].to);
  state.failures.clear();
  await page.getByRole('button', { name: '분포 다시 시도', exact: true }).click();
  await expect(page.getByText('선택한 시리즈의 기간 분포', { exact: true })).toBeVisible();
  const retried = state.reads.filter(read => read.path.endsWith('/query') || read.path.endsWith('/quantiles')).slice(-2);
  expect(retried.map(read => [read.from, read.to])).toEqual([[refreshed.from, refreshed.to], [refreshed.from, refreshed.to]]);
});

test('full attribute names retain separate chart lines and per-series statistics', async ({ page }) => {
  const state = await metricsFixture(page);
  const now = state.service.createdAt;
  state.points.set('http.server.request.duration', [
    { id: 1, metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', value: 0.2, attributes: { 'http.method': 'GET' }, createdAt: now },
    { id: 2, metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', value: 0.4, attributes: { 'rpc.method': 'GET' }, createdAt: now },
  ]);
  await page.goto(`${detail}?metric=http.server.request.duration`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.recharts-line')).toHaveCount(2);
  const http = dialog.getByRole('row').filter({ hasText: 'http.method="GET"' });
  const rpc = dialog.getByRole('row').filter({ hasText: 'rpc.method="GET"' });
  await expect(http).toContainText('200');
  await expect(rpc).toContainText('400');
});

test('long names and attributes stay inside the mobile viewport in light and dark modes', async ({ page }) => {
  const state = await metricsFixture(page);
  const name = `application.${'very_long_metric_name.'.repeat(10)}duration`;
  state.names.push({ metricName: name, metricType: 'gauge', lastAt: state.service.createdAt });
  state.points.set(name, [
    { id: 1, metricName: name, metricType: 'gauge', value: 1, attributes: { 'deployment.environment': 'production'.repeat(20) }, createdAt: state.service.createdAt },
    { id: 2, metricName: name, metricType: 'gauge', value: 2, attributes: { 'deployment.environment': 'staging' }, createdAt: state.service.createdAt },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`${detail}?metric=${encodeURIComponent(name)}`);
    const dialog = page.getByRole('dialog');
    const heading = dialog.getByRole('heading', { level: 2, name, exact: true });
    await expect(heading).toBeVisible();
    await expect(dialog.locator('.recharts-wrapper')).toHaveCount(1);
    expect(await heading.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(page.locator('.recharts-wrapper')).toHaveCount(3);
    expect(await page.locator('#main-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

test('Docker metric search does not reuse the log or request search', async ({ page }) => {
  await page.goto('./servers/agent_demo_03/containers/jobs%3Acatalog-worker?tab=metrics&range=24h&q=log-only-filter');
  await expect(page.getByRole('heading', { name: 'JVM 메모리 사용량', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '응답 시간', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
