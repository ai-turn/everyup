import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { monitor, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

test('outage history lists the monitor episodes with state and duration', async ({ page }) => {
  const state = await uptimeFixture(page);
  const now = Date.now();
  state.responses.set('GET /services/http-monitor/incidents', [
    { id: 7, source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor', startedAt: new Date(now - 600_000).toISOString(), durationSec: 600, active: true, message: 'connection refused' },
    { id: 6, source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor', startedAt: new Date(now - 5 * 3_600_000).toISOString(), endedAt: new Date(now - 4 * 3_600_000).toISOString(), durationSec: 3600, active: false, message: '503 from origin' },
  ]);
  state.responses.set('GET /incidents/7/timeline', []);
  state.responses.set('GET /observed-services', [{ id: 'orders', name: 'orders-api', serverId: 'server-1', signals: ['logs', 'traces'], isActive: true, lastSeenAt: new Date(now).toISOString() }]);
  const compared = {
    normalUntil: new Date(now - 780_000).toISOString(), failedFrom: new Date(now - 720_000).toISOString(), seconds: 660, cpu: null, memory: null, logs: [], failed: ['logs'],
    requests: [{ serviceId: 'orders', before: { count: 400, errors: 2 }, after: { count: 500, errors: 100 } }],
  };
  const asked = (id: number) => state.requests.filter(({ path }) => path === `/incidents/${id}/compare`).length;
  state.responses.set('GET /incidents/7/compare', compared);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: '장애 이력', exact: true }) });
  const rows = section.locator('tbody tr');
  // 진행 중 장애는 장애 카드가 말하고, 표에는 지난 장애만 남는다.
  const card = page.getByRole('region', { name: '장애 현황' });
  await expect(card).toContainText('10분');
  // 원인은 마지막으로 실패한 체크의 문구다.
  await expect(card).toContainText('Connection timed out');
  // 전후 비교의 한 칸을 불러오지 못해도 나머지 칸은 남는다. 연결하지 않은 인프라는 칸이 없다.
  await expect(card).toContainText('API 오류율0.5% → 20.0%orders-api');
  await expect(card).toContainText('오류 로그불러오지 못함');
  await expect(card.getByText('CPU')).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('복구');
  await expect(rows.first()).toContainText('1시간');
  await expect(rows.first()).toContainText('503 from origin');

  // 비교가 한 시간을 채우면 새로고침해도 다시 조회하지 않는다.
  const refresh = page.getByRole('button', { name: '새로고침' });
  state.responses.set('GET /incidents/7/compare', { ...compared, seconds: 3600, failed: [] });
  await refresh.click();
  await expect(card).toContainText('첫 실패 후 1시간');
  const full = asked(7), loads = () => state.requests.filter(({ path }) => path === '/services/http-monitor/incidents').length, before = loads();
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect.poll(loads).toBeGreaterThan(before);
  expect(asked(7)).toBe(full);

  // 지난 장애의 행은 그 장애의 화면을 연다. 거기에도 같은 비교가 응답 시간보다 먼저 있고, 한 번만 조회한다.
  const ended = (id: number, startedAt: number) => {
    const at = (ms: number) => new Date(startedAt + ms).toISOString();
    state.responses.set(`GET /incidents/${id}`, { id: String(id), kind: 'outage', targetName: 'Public API', targetId: 'http-monitor', targetPath: '/servers/server-1/monitors/http-monitor', serverId: 'server-1', serverName: 'web-01', startedAt: at(0), resolvedAt: at(3_600_000) });
    state.responses.set(`GET /incidents/${id}/timeline`, []);
    state.responses.set(`GET /incidents/${id}/compare`, { ...compared, normalUntil: at(-90_000), failedFrom: at(-60_000), seconds: 1800, failed: [] });
  };
  ended(6, now - 5 * 3_600_000);
  await page.getByRole('button', { name: '24시간', exact: true }).click();
  await rows.first().getByRole('cell', { name: '1시간', exact: true }).click();
  await expect(page).toHaveURL(/\/incidents\/6$/);
  const past = page.getByRole('region', { name: '장애 전후 비교' });
  await expect(past).toContainText('직전 30분 → 첫 실패 후 30분');
  await expect(past.getByRole('link', { name: 'API 오류율' })).toHaveAttribute('href', /\/apps\/orders\?tab=requests&range=6h$/);
  expect((await past.boundingBox())!.y).toBeLessThan((await page.getByRole('heading', { name: '체크 응답 시간' }).boundingBox())!.y);
  expect(asked(6)).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/monitors\/http-monitor\?range=24h$/);
  // 하루가 지난 장애도 그 시각을 여는 링크다.
  ended(5, now - 24 * 3_600_000 + 600_000);
  await page.goto('./incidents/5');
  await expect(past).toContainText('API 오류율0.5% → 20.0%orders-api');
  await expect(past.getByRole('link', { name: 'API 오류율' })).toHaveAttribute('href', /\/apps\/orders\?tab=requests&from=[^&]+Z&to=[^&]+Z$/);
  // 연결한 데이터가 없는 서버에는 비교가 없다.
  state.responses.set('GET /observed-services', []);
  await page.reload();
  await expect(page.getByRole('heading', { name: '체크 응답 시간' })).toBeVisible();
  await expect(past).toBeHidden();
});

test('a paused monitor has no outage card, so its open outage stays in the history', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.monitors = [monitor('http-monitor', { isActive: false, status: 'unhealthy' })];
  state.responses.set('GET /services/http-monitor/incidents', [
    { source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor', startedAt: new Date(Date.now() - 600_000).toISOString(), durationSec: 600, active: true, message: 'connection refused' },
  ]);
  await page.goto('./servers/server-1/monitors/http-monitor');
  await expect(page.getByRole('region', { name: '장애 이력' }).locator('tbody tr')).toContainText('장애 진행 중');
  await expect(page.getByRole('region', { name: '장애 현황' })).toHaveCount(0);
});

test('no outages reads as none, not as an error', async ({ page }) => {
  await uptimeFixture(page);
  await page.goto('./servers/server-1/monitors/http-monitor');
  await expect(page.getByText('최근 90일 동안 기록된 장애가 없습니다', { exact: true })).toBeVisible();
});

test('certificate expiry and expected status show in the header, and the status code is editable', async ({ page }) => {
  const state = await uptimeFixture(page);
  // 남은 날은 내림이다(서버 알림과 같은 계산). 반나절을 더해 테스트가 도는 동안 4일로 넘어가지 않게 한다.
  state.monitors = [monitor('http-monitor', { keyword: 'ok', certExpiresAt: new Date(Date.now() + 5.5 * 86_400_000).toISOString() })];
  await page.goto('./servers/server-1/monitors/http-monitor');
  // Certificate expiry is its own card beside the uptime card for HTTPS monitors, coloured only near expiry.
  const cert = page.locator('[data-layout-card]').filter({ hasText: '인증서 만료' });
  await expect(cert).toContainText('5일 남음');
  await expect(cert).toContainText('확인 필요');
  await expect(page.locator('#main-content header').first()).toContainText('성공 상태 코드 200 · 키워드 포함');
  await expect(cert.locator('.text-attn-text')).toHaveText('5');
  await page.getByRole('button', { name: '수정', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 수정' });
  const expected = dialog.getByRole('spinbutton', { name: '성공 상태 코드' });
  await expect(expected).toHaveValue('200');
  await expected.fill('204');
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const put = state.requests.find((request) => request.method === 'PUT');
  expect(put?.body).toMatchObject({ expectedStatus: 204 });
});

test('port monitors have no expected status field or header entry', async ({ page }) => {
  await uptimeFixture(page);
  await page.goto('./servers/server-1/monitors/tcp-monitor');
  const header = page.locator('#main-content header').first();
  await expect(header).toContainText('포트 · 체크 주기');
  await expect(header).not.toContainText('성공 상태 코드');
  await page.getByRole('button', { name: '수정', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '업타임 모니터 수정' }).getByRole('spinbutton', { name: '성공 상태 코드' })).toHaveCount(0);
});

test('a failed outage history or 30-day summary says so in place instead of looking like a clean record', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.failures.set('GET /services/http-monitor/incidents', 500);
  state.failures.set('GET /services/http-monitor/metrics/summary', 500);
  await page.goto('./servers/server-1/monitors/http-monitor');
  // 섹션이 사라지면 "장애가 없는 모니터"와 구분되지 않는다. 제목은 남고 그 자리에서 다시 시도한다.
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: '장애 이력', exact: true }) });
  await expect(section.getByText('장애 이력을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(section.getByText('최근 90일 동안 기록된 장애가 없습니다')).toHaveCount(0);
  // 30일은 90일 업타임 아래 보조 줄이다.
  const uptime = page.getByRole('region', { name: '업타임', exact: true });
  await expect(uptime).toContainText('30일 확인 불가');

  state.failures.clear();
  await section.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(section.getByText('최근 90일 동안 기록된 장애가 없습니다')).toBeVisible();
  await expect(uptime).toContainText('30일 50.00%');
});

test('outage history merges outages with failures that never became one, and filters by kind and day', async ({ page }) => {
  const state = await uptimeFixture(page);
  const now = Date.now();
  const day = (ms: number) => new Date(ms).toLocaleDateString('sv-SE');
  state.history = { percentage: 99, days: [{ date: day(now), status: 'up', uptime: 100 }, { date: day(now - 2 * 86_400_000), status: 'partial', uptime: 98 }] };
  state.responses.set('GET /services/http-monitor/incidents', [
    { source: 'uptime', targetName: 'Public API', targetPath: '/servers/server-1/monitors/http-monitor', startedAt: new Date(now - 2 * 86_400_000).toISOString(), endedAt: new Date(now - 2 * 86_400_000 + 1_800_000).toISOString(), durationSec: 1800, active: false, message: 'connection refused' },
  ]);
  state.responses.set('GET /services/http-monitor/failures', [
    { id: 9, serviceId: 'http-monitor', status: 'failure', responseTime: 600, statusCode: 503, errorMessage: 'upstream connect error', checkedAt: new Date(now - 600_000).toISOString() },
  ]);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const overview = page.locator('section').filter({ has: page.getByRole('heading', { name: '장애 이력', exact: true }) });
  const rows = overview.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('실패');
  await expect(rows.first()).toContainText('HTTP 503, upstream connect error');
  await expect(rows.nth(1)).toContainText('장애 복구');
  await overview.getByRole('group', { name: '장애 이력 구분' }).getByRole('button', { name: '장애 구간', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('connection refused');
  await overview.getByRole('group', { name: '장애 이력 구분' }).getByRole('button', { name: '전체', exact: true }).click();
  // Picking the outage's day in the 90-day strip keeps only that day.
  const uptime = page.getByRole('region', { name: '업타임', exact: true });
  const strip = uptime.getByRole('slider', { name: /최근 90일/ });
  await strip.locator(':scope > div').nth(87).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('connection refused');
  // 이력은 띠에서 멀다. 띠 아래 버튼이 그날의 건수를 말하고, 누르면 이력으로 내려간다. 이력이 없는 날에는 버튼이 없다.
  await page.setViewportSize({ width: 1440, height: 500 });
  await uptime.scrollIntoViewIfNeeded();
  await uptime.getByRole('button', { name: '이력 1건 보기', exact: true }).click();
  await expect(overview.getByRole('heading', { name: '장애 이력' })).toBeFocused();
  await expect(rows.first()).toBeInViewport();
  await strip.locator(':scope > div').nth(86).click();
  await expect(uptime.getByRole('button', { name: /^이력 \d+건 보기$/ })).toHaveCount(0);
  await strip.locator(':scope > div').nth(87).click();
  // 고른 날짜는 `12월 5일`로 보이고 읽힌다(formatDate).
  const label = new Date(now - 2 * 86_400_000).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
  // 이력 표는 띠에서 멀어서, 고른 날과 해제가 띠 아래에도 있다. 어느 쪽으로 풀어도 포커스는 띠로 돌아간다.
  for (const place of [uptime, overview]) {
    await place.getByRole('button', { name: `${label} 선택 해제` }).click();
    await expect(rows).toHaveCount(2);
    await expect(strip).toBeFocused();
    if (place === uptime) await strip.locator(':scope > div').nth(87).click();
  }
});

test('a failure shows the readable reason once and keeps the raw error in its tooltip', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.responses.set('GET /services/http-monitor/incidents', []);
  state.responses.set('GET /services/http-monitor/failures', [
    { id: 9, serviceId: 'http-monitor', status: 'failure', responseTime: 12, statusCode: 503, errorMessage: 'HTTP 503: 서버 오류 응답입니다', checkedAt: new Date(Date.now() - 600_000).toISOString() },
    { id: 8, serviceId: 'http-monitor', status: 'failure', responseTime: 3, errorMessage: '연결이 거부되었습니다. 포트가 열려 있고 서비스가 실행 중인지 확인하세요', errorDetail: 'dial tcp 203.0.113.7:443: connect: connection refused', checkedAt: new Date(Date.now() - 1_200_000).toISOString() },
  ]);
  await page.goto('./servers/server-1/monitors/http-monitor');
  const rows = page.locator('section').filter({ has: page.getByRole('heading', { name: '장애 이력', exact: true }) }).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('HTTP 503: 서버 오류 응답입니다');
  await expect(rows.first()).not.toContainText('HTTP 503, HTTP 503');
  await expect(rows.nth(1)).not.toContainText('dial tcp');
  await rows.nth(1).getByText(/^연결이 거부되었습니다/).hover();
  await expect(page.getByRole('tooltip')).toContainText('원문: dial tcp 203.0.113.7:443: connect: connection refused');
});
