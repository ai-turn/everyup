import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { deferred, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });
const source = '/agents/docker-host/services/shop%3Aapi';
const url = './servers/docker-host/containers/shop%3Aapi';

async function seed(page: import('@playwright/test').Page) {
  const state = await uptimeFixture(page);
  state.responses.set(`GET ${source}/history`, [
    { time: new Date(Date.now() - 120_000).toISOString(), latencyMs: 100, uptimePct: 100, total: 9 },
    { time: new Date(Date.now() - 60_000).toISOString(), latencyMs: 0, uptimePct: 0, total: 1 },
  ]);
  state.responses.set(`GET ${source}/uptime`, [{ date: new Date().toLocaleDateString('sv-SE'), uptimePct: 90, healthyChecks: 9, totalChecks: 10 }]);
  return state;
}

test('[12] Docker snapshot loading, errors, stale refresh and missing keys are distinct', async ({ page }) => {
  const state = await seed(page);
  state.failures.set('GET /agents/services/all', 500);
  const gate = deferred(); state.holds.set('GET /agents/services/all', gate.promise);
  try {
    await page.goto(url);
    await expect(page.getByText('컨테이너 정보를 불러오는 중…', { exact: true })).toBeVisible();
    gate.resolve(); state.holds.clear();
    await expect(page.getByText('컨테이너를 불러오지 못했습니다', { exact: true })).toBeVisible();
    state.failures.clear();
    await page.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
    state.failures.set('GET /agents/services/all', 500);
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.getByText(/^이전에 불러온 정보입니다/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
    state.failures.clear();
    await page.goto('./servers/docker-host/containers/missing');
    await expect(page.getByText('컨테이너를 찾을 수 없습니다', { exact: true })).toBeVisible();
  } finally { gate.resolve(); }
});

// 출처마다 같은 LoadErrorBanner다. 대표로 90일 이력 하나만 본다.
for (const [path, label] of [['/uptime', '90일 이력']]) {
  test(`[12] Docker ${label} errors are visible and recoverable without losing known data`, async ({ page }) => {
    const state = await seed(page);
    state.failures.set(`GET ${source}${path}`, 500);
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: label }).first()).toBeVisible();
    await expect(page.getByText('장애 기록이 없습니다', { exact: true })).toHaveCount(0);
    state.failures.clear();
    const alerts = page.getByRole('alert').filter({ hasText: label });
    const alertCount = await alerts.count();
    await page.getByRole('button', { name: '다시 시도', exact: true }).first().click();
    await expect(alerts).toHaveCount(alertCount - 1);
    if (alertCount > 1) await alerts.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(alerts).toHaveCount(0);
    await expect(page.getByText('90.00%', { exact: true }).first()).toBeVisible();
    state.failures.set(`GET ${source}${path}`, 500);
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: label }).first()).toContainText('이전');
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
  });
}

// 상태 판정(일시정지·확인 대기·수집 지연)은 operationalStatus.test.ts의 dockerUptimeState가, 화면 라벨은 uptime-docker-list가 본다.

// 모니터 상세와 같은 수치 묶음이다(DESIGN.md §4.7 대상 상세).
const kpis = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: '업타임 현황', exact: true }) });

test('[12] Docker data sources show loading until their own requests complete', async ({ page }) => {
  const state = await seed(page); const gate = deferred();
  for (const path of ['/history', '/uptime', '/events']) state.holds.set(`GET ${source}${path}`, gate.promise);
  try {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
    // 큰 수치는 90일 응답률 하나이고 30일·24시간은 그 아래 보조 줄이다(불러오는 동안은 줄이 없다).
    await expect(kpis(page).locator('dd')).toHaveText(['-']);
    await expect(page.getByText('이벤트 없음', { exact: true })).toHaveCount(0);
    gate.resolve();
    await expect(kpis(page).locator('dd').first()).toHaveText('90.00%');
    await expect(page.getByText('이벤트 없음', { exact: true })).toBeVisible();
  } finally { gate.resolve(); }
});

// 24시간·30일·90일 업타임의 가중 계산은 uptimeKpis의 dockerUptimeFigures 단위 테스트가 본다.
test('[12] the event timeline names alerts and keeps other container events', async ({ page }) => {
  const state = await seed(page);
  state.responses.set(`GET ${source}/events`, ['alert_sent', 'recovery_sent', 'container_started'].map((type, id) => ({ id, agentId: 'docker-host', type, time: new Date().toISOString(), createdAt: new Date().toISOString(), message: type })));
  await page.goto(url);
  // G안 타임라인: 알림은 이름(`알림 발송`·`복구 알림`)으로, 이름을 모르는 이벤트는 그 종류 그대로 보인다.
  const events = page.getByRole('region', { name: '이벤트' });
  await expect(events.getByText('알림 발송', { exact: true })).toBeVisible();
  await expect(events.getByText('복구 알림', { exact: true })).toBeVisible();
  await expect(events.getByText('container_started', { exact: true }).first()).toBeVisible();
});
