import { expect, test, type Locator, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

const cardFor = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: '체크 응답 시간', exact: true }) });
const stat = (card: Locator, label: string) => card.locator('[data-response-average] > div').filter({ has: card.page().locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd').first();
const step = 300_000;
const bucket = (t: number, latencyMs: number, uptimePct = 100, total = 1) => ({ time: new Date(t).toISOString(), latencyMs, uptimePct, total });

async function hoverTime(page: Page, card: Locator, t: number) {
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.getByRole('application').evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(200);
  const grid = await card.locator('.recharts-cartesian-grid-horizontal').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });
  if (!grid) throw new Error('Chart grid missing');
  const to = Date.now();
  const from = Math.floor((to - 6 * 3_600_000) / step) * step;
  await page.mouse.move(grid.x + (t - from) / (to - from) * grid.width, grid.y + grid.height / 2);
  await expect(card.locator('[data-response-tooltip]')).toBeVisible();
}

test('weighted summary and tooltips preserve partial failures, all-failed buckets and valid zero latency', async ({ page }) => {
  const state = await uptimeFixture(page);
  const end = Math.floor(Date.now() / step) * step;
  state.responses.set('GET /services/http-monitor/metrics/response-history', { points: [
    bucket(end - 5 * step, 0, 100, 2), bucket(end - 4 * step, 100, 50, 4),
    bucket(end - 3 * step, 200), bucket(end - 2 * step, 30_000, 0, 2), bucket(end - step, 120),
  ] });
  await page.goto('./servers/server-1/monitors/http-monitor');
  const card = cardFor(page);
  await expect(stat(card, '성공한 응답 평균')).toHaveText('87ms');
  // 장애가 없으면 체크 수는 평균 바로 아래 줄이다. p95는 서버가 주지 않았으니(성공 20회 미만) 없다.
  await expect(card.locator('[data-response-average] > div').filter({ has: page.locator('dt', { hasText: /^성공한 응답 평균$/ }) }).locator('[data-response-counts]')).toHaveText('체크 10회 중 실패 4회');
  await expect(stat(card, 'p95')).toHaveCount(0);
  await expect(card.locator('.response-failure')).toHaveCount(2);
  await expect(card.locator('[data-response-point]')).toHaveCount(1);
  await hoverTime(page, card, end - 5 * step);
  await expect(card.locator('[data-response-tooltip]')).toContainText('0 ms');
  await hoverTime(page, card, end - 4 * step);
  await expect(card.locator('[data-response-tooltip]')).toContainText('100 ms');
  await expect(card.locator('[data-response-tooltip]')).toContainText('체크 4회 중 실패 2회');
  await hoverTime(page, card, end - 2 * step);
  await expect(card.locator('[data-response-tooltip]')).toContainText('응답 없음');
  await expect(card).not.toContainText('30,000');
});

test('collection gaps break the line and only confirmed incidents receive outage shading', async ({ page }) => {
  const state = await uptimeFixture(page);
  const end = Math.floor(Date.now() / step) * step;
  state.responses.set('GET /services/http-monitor/metrics/response-history', { points: [
    bucket(end - 8 * step, 90), bucket(end - 7 * step, 100), bucket(end - 4 * step, 150), bucket(end - 3 * step, 160),
  ] });
  state.responses.set('GET /services/http-monitor/incidents', [{
    source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor',
    startedAt: new Date(end - 2 * step).toISOString(), endedAt: new Date(end - step).toISOString(), durationSec: 300, active: false,
  }]);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const card = cardFor(page);
  const curve = card.locator('.recharts-line:not(.chart-hero-glow) .recharts-line-curve');
  await expect(curve).toBeVisible();
  expect(((await curve.getAttribute('d')) ?? '').match(/M/g)).toHaveLength(2);
  await expect(card.locator('.response-outage')).toHaveCount(1);
  await hoverTime(page, card, end - 6 * step);
  await expect(card.locator('[data-response-tooltip]')).toContainText('수집 데이터 없음');
  await expect(card.locator('[data-response-tooltip]')).not.toContainText('실패');
});

test('6h is the default and 1h / 24h use their own server ranges and aggregation labels', async ({ page }) => {
  const state = await uptimeFixture(page);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const ranges = page.getByRole('group', { name: '기간' });
  await expect(ranges.getByRole('button', { name: '6시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  for (const [label, range, caption] of [['1시간', '1h', '2분 평균'], ['24시간', '24h', '20분 평균']]) {
    await ranges.getByRole('button', { name: label, exact: true }).click();
    await expect(cardFor(page).getByText(caption, { exact: true }).first()).toBeVisible();
    await expect.poll(() => state.requests.some((request) => request.path.endsWith('/metrics/response-history') && request.query === '?range=' + range)).toBe(true);
  }
});

test('failures in the window are listed with time, checks and message, and highlight their chart mark', async ({ page }) => {
  const state = await uptimeFixture(page);
  const end = Math.floor(Date.now() / step) * step;
  state.responses.set('GET /services/http-monitor/metrics/response-history', { points: [
    bucket(end - 20 * step, 120), bucket(end - 19 * step, 30_000, 0, 10), bucket(end - 18 * step, 120, 50, 10),
    bucket(end - 10 * step, 120, 90, 10), bucket(end - step, 120),
  ] });
  // The outage starts mid-bucket: that bucket belongs to the outage, not to a separate failure.
  state.responses.set('GET /services/http-monitor/incidents', [{ source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor',
    startedAt: new Date(end - 19 * step - 60_000).toISOString(), endedAt: new Date(end - 18 * step + 60_000).toISOString(), durationSec: 420, active: false, message: 'connection refused' }]);
  state.responses.set('GET /services/http-monitor/failures', [
    { id: 9, serviceId: 'http-monitor', status: 'failure', responseTime: 600, statusCode: 503, errorMessage: 'upstream connect error', checkedAt: new Date(end - 10 * step + 30_000).toISOString() },
  ]);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const card = cardFor(page);
  // 띠·파선에 이름표가 있어 목록은 접혀 있다.
  const labels = card.locator('[data-chart-label]');
  await expect(labels.filter({ hasText: /^업타임 장애 · 7분$/ })).toHaveCount(1);
  await expect(labels.filter({ hasText: /^실패 \d+회$/ })).toHaveCount(1);
  await card.getByRole('button', { name: '장애 1건 · 장애 밖 실패 1회 보기' }).click();
  const list = card.getByRole('list', { name: '장애 1건 · 장애 밖 실패 1회' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.locator('[data-response-event="failure"]')).toContainText('HTTP 503, upstream connect error');
  await expect(list.locator('[data-response-event="outage"]')).toContainText('connection refused');
  await expect(list.locator('[data-response-event="outage"]')).toContainText('15회');
  await expect(card.locator('.response-failure')).toHaveCount(1);
  await list.locator('[data-response-event="outage"]').hover();
  await expect(card.locator('.response-outage path, .response-outage rect').first()).toHaveAttribute('fill-opacity', '0.2');
  await hoverTime(page, card, end - 10 * step);
  await expect(card.locator('[data-response-tooltip]')).toContainText('upstream connect error');
});
