import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { metricsFixture } from './fixtures/metrics';
import { metricTargetPicker } from './fixtures/appScope';

// 서버 화면의 메트릭 탭. 이 서버에는 메트릭 앱이 둘이라 주소에 앱을 둔다.
const detail = `${API_URL}servers/server-1/metrics/metrics-service`;

test('a breached metric leads a large grid and pins survive reload', async ({ page }) => {
  const state = await metricsFixture(page);
  for (let i = 0; i < 20; i++) state.names.push({ metricName: `custom.${String(i).padStart(2, '0')}`, metricType: 'gauge', lastAt: state.service.createdAt, lastReceivedAt: state.service.createdAt, breached: i === 19 });
  await page.goto(detail);
  const cards = page.locator('[data-metrics-board] [data-layout-card]');
  await expect(cards).toHaveCount(22);
  // 메트릭이 12개를 넘으면 검색창이 있다.
  await expect(page.getByRole('textbox', { name: '메트릭 이름 또는 설명 검색' })).toBeVisible();
  // 이름순으로 맨 끝인 custom.19가 기준을 넘어 맨 앞이고, 카드의 상태 표지와 맨 위 상태 줄이 그 메트릭을 말한다.
  await expect(cards.first().getByRole('heading')).toHaveText('Custom 19');
  await expect(page.getByText('기준 초과', { exact: true })).toHaveCount(1);
  await page.getByRole('link', { name: 'Custom 19', exact: true }).click();
  await expect(cards.first()).toBeFocused();
  await expect(page.getByRole('button', { name: / 고정$/ })).toHaveCount(0);
  await cards.first().getByRole('button', { name: 'Custom 19 상세 보기', exact: true }).click();
  await page.getByRole('button', { name: 'Custom 19 고정', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Custom 19 고정 해제', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cards.first().getByText('고정됨')).toBeAttached();
  // 한도는 늘 붙은 안내 문구가 아니라 다 찼을 때 꺼진 고정 버튼의 툴팁이 말한다.
  for (const name of ['Custom 00', 'Custom 01', 'Custom 02']) {
    await page.getByRole('button', { name: `${name} 상세 보기`, exact: true }).click();
    await page.getByRole('button', { name: `${name} 고정`, exact: true }).click();
    await page.keyboard.press('Escape');
  }
  await expect(cards.getByText('고정됨')).toHaveCount(4);
  await page.getByRole('button', { name: 'Custom 03 상세 보기', exact: true }).click();
  const unpinned = page.getByRole('button', { name: 'Custom 03 고정', exact: true });
  await expect(unpinned).toHaveAttribute('aria-disabled', 'true');
  await unpinned.hover();
  await expect(page.getByRole('tooltip')).toHaveText('메트릭은 4개까지 고정할 수 있습니다');
  await unpinned.click({ force: true });
  await expect(unpinned).toHaveAttribute('aria-pressed', 'false');
});

test('duplicate names require an explicit type and unit and preserve them in the URL', async ({ page }) => {
  const state = await metricsFixture(page);
  state.names.push({ metricName: 'jvm.memory.used', metricType: 'gauge', unit: 'MB', lastAt: state.service.createdAt, conflicting: true });
  await page.goto(`${detail}?metric=jvm.memory.used`);
  await expect(page.getByText('이름이 같은 메트릭이 여러 개입니다. 타입과 단위를 보고 선택하세요.')).toBeVisible();
  await page.getByRole('button', { name: 'jvm.memory.used 현재 값 MB', exact: true }).click();
  await expect(page).toHaveURL(/metricUnit=MB/);
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'JVM 메모리 사용량' })).toBeVisible();
});

test('a new receipt does not disguise an old measurement and health failures stay visible', async ({ page }) => {
  const state = await metricsFixture(page);
  state.names[0].lastReceivedAt = state.service.createdAt;
  await page.goto(`${detail}?metric=jvm.memory.used`);
  const meta = page.getByLabel('메트릭 정보');
  await expect(meta.locator('time').first()).toHaveAttribute('datetime', '2026-10-01T00:00:00Z');
  await expect(meta.locator('time').nth(1)).toHaveAttribute('datetime', state.service.createdAt);
  await expect(page.getByRole('dialog').getByText('측정 시각이 오래됨', { exact: true })).toBeVisible();
  // 새로고침은 대화 상자 뒤의 탭 줄에 있다.
  await page.keyboard.press('Escape');
  state.failures.add('/observed-services/metrics-service/otel-metrics/health');
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '최신 메트릭 상태를 불러오지 못했습니다' })).toBeVisible();
  state.failures.clear();
  await page.getByRole('button', { name: '상태 다시 불러오기', exact: true }).click();
  await expect(page.getByText('최신 메트릭 상태를 불러오지 못했습니다')).toHaveCount(0);
});

// 기준을 넘은 메트릭이 있는 앱은 전체 보기에서 이름순보다 앞이고, 맨 위 상태 줄이 대상 이름과 메트릭을 말한다.
test('the metrics tab puts the app with a breached metric first and names it', async ({ page }) => {
  const state = await metricsFixture(page);
  const fresh = new Date().toISOString();
  state.names.splice(0, state.names.length,
    { metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', lastAt: fresh, lastReceivedAt: fresh, breached: true },
    { metricName: 'jvm.memory.used', metricType: 'gauge', unit: 'By', lastAt: fresh, lastReceivedAt: fresh },
  );
  state.catalog.splice(0, state.catalog.length,
    { serviceId: 'metrics-service', metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', lastAt: fresh, lastReceivedAt: fresh, breached: true },
    { serviceId: 'metrics-service', metricName: 'jvm.memory.used', metricType: 'gauge', unit: 'By', lastAt: fresh, lastReceivedAt: fresh },
  );
  // 이름순이면 waiting-worker가 먼저이므로 기준 초과만이 이 앱을 앞에 둘 수 있다.
  state.service.name = 'zz-billing-api';
  state.service.lastSeenAt = fresh;
  state.waiting.lastSeenAt = fresh;
  await page.goto(`${API_URL}servers/server-1/metrics`);
  await expect(metricTargetPicker(page)).toHaveText('전체');
  const targets = page.getByRole('tabpanel').getByRole('heading', { level: 2 });
  await expect(targets).toHaveText(['zz-billing-api', 'waiting-worker']);
  // 링크를 누르면 도착한 카드가 포커스를 받고 테두리로 보인다.
  await page.locator('[data-metrics-board]').getByRole('link', { name: /^zz-billing-api 응답 시간/ }).click();
  const arrived = page.locator('[data-arrived]');
  await expect(arrived).toBeFocused();
  await expect(arrived).toHaveCSS('outline-style', 'solid');
  await targets.first().getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'zz-billing-api', exact: true })).toBeVisible();
});
