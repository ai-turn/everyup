import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { monitor, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL, viewport: { width: 1440, height: 1000 } });

// 개요의 주인공 차트(DESIGN.md §4.8): 지금 가장 나쁜 업타임 모니터의 체크 응답 시간. 상태마다 꾸며 낸 값 없이 까닭을 말한다.
const hero = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: /체크 응답 시간$/ }) });
const step = 120_000;
const NOW = new Date('2026-12-30T00:03:00').getTime();
const points = (values: (number | null)[], now = Date.now()) => {
  const end = Math.floor(now / step) * step;
  return values.map((latency, i) => ({ time: new Date(end - (values.length - 1 - i) * step).toISOString(), total: 2,
    latencyMs: latency ?? 0, uptimePct: latency === null ? 0 : 100 }));
};

test('an outage makes its monitor the hero: no response, since when, a labelled band, and one batch request per refresh', async ({ page }) => {
  // 시각이 보이는 것은 오늘 시작했거나 어제 자정 직전에 시작했을 때다. 실행하는 때에 따라 글자가 바뀌지 않게 시계를 고정한다.
  await page.clock.setFixedTime(NOW);
  const state = await uptimeFixture(page);
  const startedAt = new Date(NOW - 6 * 60_000).toISOString();
  state.monitors = [
    monitor('http-monitor', { uptime90d: 99.9, status: 'unhealthy', activeIncident: { source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor', startedAt, durationSec: 360, active: true } }),
    monitor('tcp-monitor', { name: 'Database', type: 'tcp', uptime90d: 99.5 }),
  ];
  state.responses.set('GET /metrics/history', { 'http-monitor': points([200, 210, 220, 230, null, null, null], NOW), 'tcp-monitor': points([90, 95, 100, 92, 94, 96, 98], NOW) });
  await page.goto('./');
  const card = hero(page);
  await expect(card.getByRole('heading', { name: 'Public API 체크 응답 시간' })).toBeVisible();
  await expect(card.locator('[data-hero-value]')).toHaveText('응답 없음');
  await expect(card).toContainText(/어제 23:57부터 6분째, 장애 직전 230\s?ms/);
  await expect(card.locator('[data-chart-label]').filter({ hasText: /^장애$/ })).toBeVisible();
  // 선 끝 이름표: 주인공과 비교 선(다른 모니터)
  await expect(card.locator('[data-chart-label]').filter({ hasText: 'Database' })).toBeVisible();
  // 띠와 주인공 차트가 모니터마다 요청하지 않는다: 24시간 띠 한 번 + 1시간 주인공 한 번.
  const perMonitor = state.requests.filter((request) => /^\/services\/[^/]+\/metrics\/history$/.test(request.path));
  expect(perMonitor).toEqual([]);
  expect(state.requests.filter((request) => request.path === '/metrics/history').map((request) => new URLSearchParams(request.query).get('range')).sort()).toEqual(['1h', '24h']);
  // 24시간으로 바꾸면 띠의 버킷을 그대로 쓴다(새 요청 없음).
  const before = state.requests.length;
  await card.getByRole('group', { name: '기간' }).getByRole('button', { name: '24시간' }).click();
  await expect(card.locator('[data-hero-value]')).toHaveText('응답 없음');
  expect(state.requests.slice(before).filter((request) => request.path === '/metrics/history')).toEqual([]);
  // 고른 기간은 주소에 있어 새로고침해도 남는다.
  await page.reload();
  await expect(card.getByRole('button', { name: '24시간' })).toHaveAttribute('aria-pressed', 'true');
});

test('all healthy: the lowest 90-day monitor is the hero with its latest value and the period average', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [monitor('http-monitor', { uptime90d: 99.99 }), monitor('tcp-monitor', { name: 'Database', type: 'tcp', uptime90d: 99.5, uptimeDays: 8 })];
  state.responses.set('GET /metrics/history', { 'http-monitor': points([100, 100]), 'tcp-monitor': points([100, 300]) });
  await page.goto('./');
  const card = hero(page);
  await expect(card.getByRole('heading', { name: 'Database 체크 응답 시간' })).toBeVisible();
  await expect(card.locator('[data-hero-value]')).toHaveText('300 ms');
  await expect(card).toContainText('1시간 평균 200 ms');
  // 90일을 채우지 못한 값은 며칠의 기록인지 함께 말한다.
  await expect(page.getByRole('region', { name: '요약' })).toContainText(/Database · .*90일 중 8일 기록/);
});

test('too few checks, paused-only and no monitors each say why instead of drawing', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [monitor('http-monitor', { uptime90d: 99.9 })];
  state.responses.set('GET /metrics/history', { 'http-monitor': points([120]) });
  await page.goto('./');
  await expect(hero(page)).toContainText('1시간 동안 체크 기록이 부족해 추이를 그릴 수 없습니다.');

  state.monitors = [monitor('http-monitor', { isActive: false, status: 'unknown' })];
  await page.reload();
  await expect(hero(page)).toContainText('모든 모니터가 일시정지 중입니다');
  await expect(hero(page).getByRole('group', { name: '기간' })).toHaveCount(0);

  state.monitors = [];
  await page.reload();
  await expect(page.getByRole('region', { name: '요약' })).toBeVisible();
  await expect(hero(page)).toHaveCount(0);
});

test('a failed response-time query is reported inside the hero card, not drawn as no data', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [monitor('http-monitor', { uptime90d: 99.9 })];
  state.failures.set('GET /metrics/history', 500);
  await page.goto('./');
  await expect(hero(page)).toContainText('응답 시간을 불러오지 못했습니다');
  await expect(hero(page)).not.toContainText('이 기간에 데이터 없음');
});

test('line names stand in a column right of the plot at their line ends, apart when values are close, long names cut with a hint', async ({ page }) => {
  const state = await uptimeFixture(page);
  const long = 'Very long monitor name for the payment gateway';
  state.monitors = [monitor('http-monitor', { uptime90d: 99.5 }), monitor('tcp-monitor', { name: long, type: 'tcp', uptime90d: 99.9 })];
  state.responses.set('GET /metrics/history', { 'http-monitor': points([100, 100, 100]), 'tcp-monitor': points([101, 101, 101]) });
  await page.goto('./');
  const labels = hero(page).locator('[data-plot] > [data-chart-label]');
  await expect(labels).toHaveCount(2);
  const boxes = await labels.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON() as DOMRect));
  // 같은 왼쪽 정렬선, 겹치지 않는다.
  expect(boxes[0].left).toBe(boxes[1].left);
  expect(Math.abs(boxes[0].top - boxes[1].top)).toBeGreaterThanOrEqual(20);
  // 긴 이름은 말줄임이고 hover하면 전체 이름이 툴팁으로 나온다.
  const cut = labels.filter({ hasText: long });
  expect(await cut.locator('[data-overflow]').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await cut.hover();
  await expect(page.getByRole('tooltip')).toHaveText(long);
});
