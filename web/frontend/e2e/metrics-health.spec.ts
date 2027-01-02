import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { metricsFixture } from './fixtures/metrics';
import { metricTargetPicker } from './fixtures/appScope';

// 서버 화면의 메트릭 탭. 이 서버에는 메트릭 앱이 둘이라 주소에 앱을 둔다.
const detail = `${API_URL}servers/server-1/metrics/metrics-service`;

test('a breached metric is the large chart among many and pins survive reload', async ({ page }) => {
  const state = await metricsFixture(page);
  for (let i = 0; i < 20; i++) state.names.push({ metricName: `custom.${String(i).padStart(2, '0')}`, metricType: 'gauge', lastAt: state.service.createdAt, lastReceivedAt: state.service.createdAt, breached: i === 19 });
  await page.goto(detail);
  const panel = page.locator('[data-target-panel]');
  const cells = panel.getByRole('button', { name: / 크게 보기/ });
  const big = (title: string) => panel.getByRole('group', { name: `${title} 추이` });
  // 이름순으로 맨 끝인 custom.19가 기준을 넘어 크게 나온다. 22개는 한 화면에서 훑으므로 검색창이 없다.
  await expect(big('Custom 19')).toBeVisible();
  await expect(cells).toHaveCount(21);
  await expect(page.getByRole('textbox', { name: '메트릭 이름 또는 설명 검색' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Custom 19 고정', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Custom 19 고정 해제', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // 한도는 늘 붙은 안내 문구가 아니라 다 찼을 때 꺼진 고정 버튼의 툴팁이 말한다.
  for (const name of ['Custom 05', 'Custom 06', 'Custom 07']) {
    await panel.getByRole('button', { name: new RegExp(`^${name} 크게 보기`) }).click();
    await page.getByRole('button', { name: `${name} 고정`, exact: true }).click();
  }
  await panel.getByRole('button', { name: /^Custom 03 크게 보기/ }).click();
  await expect(big('Custom 03')).toBeVisible();
  // 고정한 메트릭이 작은 칸의 맨 앞이다.
  await expect(panel.getByRole('button', { name: /고정됨$/ })).toHaveCount(4);
  await expect(cells.first()).toHaveAccessibleName(/^Custom 05 .*고정됨$/);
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
  await expect(page.locator('[data-metric-open]').getByRole('heading', { name: /^JVM 메모리/ })).toBeVisible();
});

test('a new receipt does not disguise an old measurement and health failures stay visible', async ({ page }) => {
  const state = await metricsFixture(page);
  state.names[0].lastReceivedAt = state.service.createdAt;
  await page.goto(`${detail}?metric=jvm.memory.used`);
  await page.getByRole('button', { name: /JVM 메모리 정보$/ }).click();
  const meta = page.getByLabel('메트릭 정보');
  await expect(meta.locator('time').first()).toHaveAttribute('datetime', '2026-10-01T00:00:00Z');
  await expect(meta.locator('time').nth(1)).toHaveAttribute('datetime', state.service.createdAt);
  await expect(page.locator('[data-metric-open]').getByText('측정 시각이 오래됨', { exact: true })).toBeVisible();
  state.failures.add('/observed-services/metrics-service/otel-metrics/health');
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '최신 메트릭 상태를 불러오지 못했습니다' })).toBeVisible();
  state.failures.clear();
  await page.getByRole('button', { name: '상태 다시 불러오기', exact: true }).click();
  await expect(page.getByText('최신 메트릭 상태를 불러오지 못했습니다')).toHaveCount(0);
});

// 기준을 넘은 메트릭이 있는 앱은 전체 보기에서 이름순보다 앞이고 큰 패널이다. 아직 메트릭이 없는 앱도 줄은 남는다.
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
  await expect(page.getByRole('region', { name: 'zz-billing-api 메트릭' }).getByRole('heading', { level: 3 })).toContainText('응답 시간');
  await expect(page.getByRole('listitem').filter({ hasText: 'waiting-worker' })).toContainText('아직 받은 메트릭이 없습니다');
  await targets.first().getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'zz-billing-api', exact: true })).toBeVisible();
});
