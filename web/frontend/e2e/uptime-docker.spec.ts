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
    // 처음부터 실패하면 띠 자리 한 곳에서만 말한다(위 배너와 두 번 쓰지 않는다).
    const failure = page.getByText(`${label}을 불러오지 못했습니다`);
    await expect(failure).toHaveCount(1);
    await expect(page.getByText('장애 기록이 없습니다', { exact: true })).toHaveCount(0);
    state.failures.clear();
    await page.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(failure).toHaveCount(0);
    await expect(page.getByText('90.00%', { exact: true }).first()).toBeVisible();
    state.failures.set(`GET ${source}${path}`, 500);
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: label }).first()).toContainText('이전');
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
  });
}

// 상태 판정(일시정지·확인 대기·수신 끊김)은 operationalStatus.test.ts의 dockerUptimeState가, 화면 라벨은 uptime-docker-list가 본다.

// 모니터 상세와 같은 수치 묶음이다(DESIGN.md §4.7 대상 상세).
const kpis = (page: Page) => page.getByRole('region', { name: '응답률 90일' });

test('[12] Docker data sources show loading until their own requests complete', async ({ page }) => {
  const state = await seed(page); const gate = deferred();
  for (const path of ['/history', '/uptime', '/events']) state.holds.set(`GET ${source}${path}`, gate.promise);
  try {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Docker API', exact: true })).toBeVisible();
    // 큰 수치는 90일 응답률 하나이고 30일·24시간은 그 아래 보조 줄이다(불러오는 동안에도 줄을 두어 카드 높이가 같다).
    await expect(kpis(page).locator('dd')).toHaveText(['-', '불러오는 중']);
    await expect(page.getByText('이벤트 없음', { exact: true })).toHaveCount(0);
    gate.resolve();
    await expect(kpis(page).locator('dd').first()).toHaveText('90.00%');
    await expect(page.getByText('이벤트 없음', { exact: true })).toBeVisible();
  } finally { gate.resolve(); }
});

// 24시간·30일·90일 업타임의 가중 계산은 uptimeKpis의 dockerUptimeFigures 단위 테스트가 본다.
test('[12] the event timeline names what happened', async ({ page }) => {
  const state = await seed(page);
  state.responses.set(`GET ${source}/events`, ['alert_sent', 'recovery_sent'].map((type, id) => ({ id, agentId: 'docker-host', type, time: new Date().toISOString(), createdAt: new Date().toISOString(), message: type })));
  await page.goto(url);
  // Collector의 `alert_sent`·`recovery_sent`는 상태 변화의 기록이라 `장애 시작`·`복구`다.
  const events = page.getByRole('region', { name: '이벤트' });
  await expect(events.getByText('장애 시작', { exact: true })).toBeVisible();
  await expect(events.getByText('복구', { exact: true })).toBeVisible();
});

test('a container checked by its Docker state only has no response time card, nor a range that only the card uses', async ({ page }) => {
  const state = await seed(page);
  const card = page.getByRole('heading', { name: '체크 응답 시간' });
  const range = page.getByRole('button', { name: '24시간', exact: true });
  await page.goto(url);
  await expect(card).toBeVisible();
  await expect(range).toBeVisible();
  state.services = state.services.map((service) => ({ ...service, checkType: 'docker', lastLatency: '0s' }));
  await page.reload();
  await expect(page.getByRole('region', { name: '이벤트' })).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(range).toHaveCount(0);
});

test('a container outage is a band on its response chart, and its start is told once, by the outage card', async ({ page }) => {
  const state = await seed(page);
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const event = (id: number, type: string, minutes: number, error = '') => ({ id, agentId: 'docker-host', type, targetKey: 'shop:api', time: at(minutes), createdAt: at(minutes), message: error && `http://docker-api:8080/health failed: ${error}` });
  state.services = state.services.map((service) => ({ ...service, healthy: false, lastError: 'connection refused' }));
  const ongoing = { agentId: 'docker-host', key: 'shop:api', serviceName: 'Docker API', startedAt: at(12), durationSec: 720, active: true };
  state.responses.set('GET /agents/docker-host/incidents', [ongoing,
    { ...ongoing, startedAt: at(200), endedAt: at(160), durationSec: 2400, active: false },
    { ...ongoing, key: 'shop:other', startedAt: at(100), endedAt: at(70), durationSec: 1800, active: false }]);
  state.responses.set(`GET ${source}/response-history`, { points: Array.from({ length: 72 }, (_, i) => ({ time: at(i * 5), latencyMs: i < 2 ? 0 : 100, uptimePct: i < 2 ? 0 : 100, total: 10 })) });
  // Collector의 기록은 서버가 적은 장애 시작보다 조금 이르다(체크한 때와 보낸 때).
  state.responses.set(`GET ${source}/events`, [event(3, 'alert_sent', 12.4, 'connection refused')]);
  await page.goto(url);

  const labels = page.locator('[data-chart-label]').filter({ hasText: '업타임 장애' });
  await expect(labels).toHaveText([/40분/, /12분/]);
  await expect(page.locator('.response-outage')).toHaveCount(2);
  await expect(page.locator('[data-response-failed]')).toHaveClass(/text-crit-text/);
  const main = page.getByRole('main');
  const events = page.getByRole('region', { name: '이벤트' });
  await expect(events).toContainText('이번 장애 외에는 이벤트가 없습니다');
  await expect(events).toContainText('최근 0건');
  await expect(main.getByText(/connection refused/)).toHaveCount(1);
  // 장애 목록은 한 번 받아 함께 쓴다.
  expect(state.requests.filter(({ path }) => path === '/agents/docker-host/incidents')).toHaveLength(1);

  // 지난 장애의 시작과 원인, 복구는 그대로 남고, 건수는 보이는 줄 수다.
  state.responses.set(`GET ${source}/events`, [event(3, 'alert_sent', 12.4, 'connection refused'), event(2, 'recovery_sent', 160), event(1, 'alert_sent', 200, 'old timeout')]);
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(events).toContainText('최근 2건');
  await expect(events.getByRole('listitem')).toHaveCount(2);
  await expect(events.getByText('응답 없음: old timeout')).toBeVisible();
  await expect(main.getByText(/connection refused/)).toHaveCount(1);
});

test('a container whose API error rate is over the threshold says so on its API requests tab, like a server and an app', async ({ page }) => {
  const state = await seed(page);
  state.responses.set(`GET ${source}/request-status-summary`, { count2xx: 43, count3xx: 0, count4xx: 0, count5xx: 30, countOther: 0, errorCount: 30, p95: 90, timed: 73 });
  await page.goto(url);
  await expect(page.getByRole('tablist', { name: '컨테이너 데이터' }).getByRole('tab', { name: /^API 요청/ }).getByRole('img', { name: '오류율 기준 초과', exact: true })).toBeVisible();
});
