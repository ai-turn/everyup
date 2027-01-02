import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { metricsFixture } from './fixtures/metrics';
import { metricTargetPicker, pickMetricTarget } from './fixtures/appScope';
import { copySecret } from './fixtures/copy';

test('the metric judgement links its value and threshold to the chart', async ({ page }) => {
  await page.goto('./servers/server_mock_batch_host_01/metrics?app=observed_mock_billing');
  const board = page.locator('[data-metrics-board]');
  const breach = board.getByRole('link', { name: /프로세스 메모리 640\sMB \(기준 512\sMB\)/ });
  await breach.focus();
  await page.keyboard.press('Enter');
  const card = board.locator('[data-layout-card]').filter({ has: page.getByRole('heading', { name: '프로세스 메모리', exact: true }) }).first();
  await expect(card).toBeFocused();
  await expect(card.getByText('기준 초과', { exact: true })).toBeVisible();
  await expect(board.locator('[data-layout-card]').getByText('기준 미설정', { exact: true })).toHaveCount(0);
});

// 화면에서 먼 차트는 스크롤이 가까워질 때 그린다. 자리는 처음부터 차지해 끌어 내려도 밀리지 않는다.
test('a chart far below the fold is drawn when it is scrolled near', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 400 });
  await page.goto('./servers/server_mock_db_primary_01/metrics?range=24h');
  const cards = page.locator('[data-metrics-board]').getByRole('button', { name: / 크게 보기, / });
  await expect(page.locator('[data-metrics-board] .recharts-wrapper').first()).toBeVisible();
  const last = cards.last();
  await expect(last.locator('.recharts-wrapper')).toHaveCount(0);
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('.recharts-wrapper').first()).toBeVisible();
});

// 데모: payment-worker는 장애이고 메모리가 한도의 95%다(SCENARIOS.md). 전체 보기는 문제가 있는 대상을 위에 크게, 나머지를 한 줄씩 그린다.
test('the overview puts the container in an outage on top and the rest in rows', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/metrics');
  const board = page.locator('[data-metrics-board]');
  await expect(board.getByRole('heading', { level: 2 })).toHaveText(['shop/payment-worker', 'shop/api', 'postgres']);
  const panel = board.getByRole('region', { name: 'shop/payment-worker 메트릭' });
  await expect(panel).toContainText(/장애 \d+분째/);
  await expect(panel).toContainText('재시작 4회');
  await expect(panel).toContainText(/한도 1\sGB의 9\d%/);
  await expect(panel.getByRole('link', { name: '로그 보기' })).toHaveAttribute('href', /containers\/shop%3Apayment-worker\?tab=logs/);
  await expect(panel.getByRole('button', { name: / 크게 보기/ })).toHaveCount(3);
  await expect(board.getByRole('region')).toHaveCount(1);
  await expect(board.locator('[data-layout-card]')).toHaveCount(0);

  // 하나로 좁히면 카드 격자다.
  await pickMetricTarget(page, 'shop/payment-worker · 컨테이너');
  await expect(board.locator('[data-layout-card]')).toHaveCount(4);
});

// 데모: 장애 패널에서 다른 메트릭을 누르면 그 자리에서 커지고 재시작과 장애 이름표가 남는다. 여러 번 바꿔도 뒤로 가기는 한 번이다.
test('a small chart grows in place and one back press folds it', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/metrics');
  const board = page.locator('[data-metrics-board]');
  const panel = board.getByRole('region', { name: 'shop/payment-worker 메트릭' });
  const big = board.locator('[data-metric-open]');
  await panel.getByRole('button', { name: /^shop\/payment-worker CPU 크게 보기/ }).click();
  const plot = big.getByRole('group', { name: /^shop\/payment-worker CPU 추이/ });
  await expect(plot).toBeFocused();
  await expect(plot).toContainText(/재시작 \d\d:\d\d/);
  await expect(plot).toContainText('장애');
  // 크던 메모리는 작은 칸으로 돌아간다.
  await expect(panel.getByRole('button', { name: /^shop\/payment-worker 메모리 크게 보기/ })).toBeVisible();
  // 누른 칸은 pointerleave 없이 사라진다. 공유 시각선이 남지 않는다.
  await page.mouse.move(2, 2);
  await expect(board.locator('[data-time-cursor]')).toHaveCount(0);

  // 정상인 대상의 줄도 그 자리에서 펼쳐진다. 펼친 그래프는 하나고 화면 안에 있다.
  await board.getByRole('button', { name: /^postgres 메모리 크게 보기/ }).click();
  await expect(board.getByRole('region', { name: 'postgres 메트릭' }).locator('[data-metric-open]')).toBeInViewport({ ratio: 0.99 });
  await expect(big).toHaveCount(1);
  await page.reload();
  await expect(board.getByRole('region', { name: 'postgres 메트릭' }).locator('[data-metric-open]')).toBeInViewport({ ratio: 0.99 });
  await page.goBack();
  await expect(big).toHaveCount(0);
  await expect(page).not.toHaveURL(/metric=/);

  // 주소로 열면 표와 분포가 화면을 맞춘 뒤에 온다. 그래도 패널의 아래 끝까지 화면 안에 있다.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./servers/agent_demo_01/metrics?metricTarget=container:shop:api&metric=http.server.request.duration&metricType=histogram&metricUnit=s');
  await expect(big.getByRole('group', { name: '값 분포', exact: true })).toBeVisible();
  await expect(board.getByRole('region', { name: 'shop/api 메트릭' })).toBeInViewport({ ratio: 1 });
});

test('pressing a moment pins its value with links to that time, and dragging still zooms', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/metrics');
  const panel = page.getByRole('region', { name: 'shop/payment-worker 메트릭' });
  const plot = panel.getByRole('group', { name: /메모리 추이/ });
  const moment = page.locator('[data-moment]');
  const logs = moment.getByRole('link', { name: '이 시각의 로그 보기' });
  await expect(plot.locator('.recharts-wrapper')).toBeVisible();
  const box = (await plot.boundingBox())!;
  await plot.click({ position: { x: box.width * 0.6, y: 90 } });
  await expect(moment).toContainText(/\d+\sMB/);
  await expect(logs).toHaveAttribute('href', /containers\/shop%3Apayment-worker\?tab=logs&from=[^&]+&to=[^&]+$/);
  await expect(moment.getByRole('link', { name: '이 시각의 API 요청 보기' })).toHaveAttribute('href', /tab=requests&from=/);
  // 고정된 동안에는 마우스를 움직여도 모든 그래프의 선이 그 시각에 머문다.
  const times = () => page.locator('[data-time-cursor]').evaluateAll(lines => [...new Set(lines.map(line => (line as HTMLElement).dataset.timeCursor))]);
  const pinned = await times();
  expect(pinned).toHaveLength(1);
  await plot.hover({ position: { x: box.width * 0.2, y: 150 } });
  expect(await times()).toEqual(pinned);
  await page.keyboard.press('Escape');
  await expect(moment).toHaveCount(0);

  // 키보드: 방향키로 읽던 시점에서 Enter로 고정하면 첫 링크로 가고, Esc는 그래프로 돌아온다.
  await plot.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(logs).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(moment).toHaveCount(0);
  await expect(plot).toBeFocused();

  await page.mouse.move(box.x + box.width * 0.4, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect(page).toHaveURL(/[?&]from=[^&]+&to=/);
  await expect(moment).toHaveCount(0);
});

// 패널의 링크는 보고 있던 기간과 대상, 큰 그래프의 메트릭을 가지고 간다.
test('the panel opens the logs of the same period and a rule form filled with its metric', async ({ page }) => {
  await page.goto('./servers/agent_demo_03/metrics?range=24h');
  // 메트릭 13개는 한 화면에서 훑으므로 검색창이 없다.
  const panel = page.getByRole('region', { name: 'jobs/notification-worker 메트릭' });
  await expect(panel.getByRole('button', { name: / 크게 보기/ })).toHaveCount(4);
  await expect(page.getByRole('textbox', { name: '메트릭 이름 또는 설명 검색' })).toHaveCount(0);
  await panel.getByRole('link', { name: '로그 보기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'jobs/notification-worker', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { selected: true })).toHaveText(/^로그/);
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await panel.getByRole('link', { name: '알림 규칙 추가' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('메트릭 이름')).toHaveValue('queue.messages.pending');
  await expect(form).toContainText('notification-worker');
});

// 데모: edge-host-01은 메트릭을 보내는 앱이 하나이고 문제가 없다. 작은 그래프 한 줄 대신 카드 격자다.
test('a server with one healthy target shows the cards', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/metrics');
  await expect(metricTargetPicker(page)).toHaveText('전체');
  await expect(page.locator('[data-metrics-board] [data-layout-card]')).toHaveCount(2);
  await expect(page.locator('[data-target-panel]')).toHaveCount(0);
});

// 데모: db-primary-01은 앱(catalog-worker)과 합친 Docker Collector의 컨테이너(pgbouncer, backup-runner)가 메트릭을 보낸다(SCENARIOS.md).
// 서버의 메트릭 탭은 기본이 전체라 대상마다 묶어 차트를 바로 그린다. 컨테이너도 대표값 표를 거치지 않는다.
test('the server metrics tab shows every target, narrows to one in the address and widens a card in place', async ({ page }) => {
  await page.goto('./servers/server_mock_db_primary_01/metrics?range=24h');
  await expect(metricTargetPicker(page)).toHaveText('전체');
  const board = page.getByRole('tabpanel');
  await expect(board.getByRole('heading', { level: 2, name: 'catalog-worker', exact: true })).toBeVisible();
  await expect(board.getByRole('heading', { level: 2, name: 'db/pgbouncer', exact: true })).toBeVisible();
  await expect(board.getByRole('button', { name: /^catalog-worker 처리 중인 요청 크게 보기/ })).toBeVisible();
  // 넘은 값은 그 자리에서 한 번만 말한다. 맨 위에 개수를 되풀이하지 않는다.
  await expect(board.getByText(/^기준 500\sms 초과$/)).toBeVisible();
  await expect(board.getByText(/^기준 초과/)).toHaveCount(0);

  // 대상 하나로 좁히면 주소에 남고 기간은 그대로다.
  await pickMetricTarget(page, 'catalog-worker · 앱');
  await expect(page).toHaveURL(/\/servers\/server_mock_db_primary_01\/metrics\?range=24h&app=observed_mock_catalog$/);
  await expect(board.getByRole('heading', { level: 2, name: 'db/pgbouncer', exact: true })).toHaveCount(0);
  // 메트릭이 12개 이하면 검색창이 없다.
  await expect(page.getByRole('textbox', { name: '메트릭 이름 또는 설명 검색' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // 카드 어디를 눌러도 그 자리에서 넓어진다. 접기와 뒤로 가기로 줄고, 포커스는 누른 카드로 돌아온다.
  const card = board.locator('[data-layout-card]').filter({ has: page.getByRole('heading', { name: '응답 시간', exact: true }) });
  const big = board.locator('[data-metric-open]');
  const open = () => card.locator('[data-plot]').click();
  await open();
  await expect(page).toHaveURL(/[?&]metric=http\.server\.request\.duration(&|$)/);
  await expect(big.getByRole('group', { name: /추이/ })).toBeFocused();
  await expect(big.getByRole('group', { name: '값 분포', exact: true })).toBeVisible();
  // 원래 이름과 수집 정보는 눌러야 보인다.
  await expect(big.getByText('http.server.request.duration', { exact: true })).toHaveCount(0);
  await big.getByRole('button', { name: /정보$/ }).click();
  await expect(big.getByText('http.server.request.duration', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '접기', exact: true }).click();
  await expect(big).toHaveCount(0);
  await expect(card.getByRole('button', { name: '응답 시간 크게 보기', exact: true })).toBeFocused();
  await expect(page).not.toHaveURL(/metric=/);
  await open();
  await expect(big).toBeVisible();
  await page.goBack();
  await expect(big).toHaveCount(0);
  await expect(page).toHaveURL(/\?range=24h&app=observed_mock_catalog$/);
  // 접은 뒤 뒤로 가기는 그래프를 다시 펼치지 않고 전체로 돌아간다.
  await page.goBack();
  await expect(metricTargetPicker(page)).toHaveText('전체');
  await expect(big).toHaveCount(0);
});

test('a failed first load of the apps is not shown as an empty tab', async ({ page }) => {
  const state = await metricsFixture(page);
  state.failures.add('/observed-services');
  await page.goto(`${API_URL}servers/server-1/metrics`);
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('메트릭 연결 정보를 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(panel.getByText('아직 연결한 메트릭이 없습니다', { exact: true })).toHaveCount(0);
});

test('metric names and chart have independent HTTP failure states', async ({ page }) => {
  const state = await metricsFixture(page);
  state.failures.add('/observed-services/metrics-service/otel-metrics/health');
  state.failures.add('points:jvm.memory.used');
  await page.goto(`${API_URL}servers/server-1/metrics/metrics-service`);
  const namesError = page.getByRole('heading', { name: '메트릭 목록을 불러오지 못했습니다' });
  await expect(namesError).toBeVisible();
  await expect(page.getByText('아직 수집된 메트릭이 없습니다', { exact: false })).toHaveCount(0);
  state.failures.delete('/observed-services/metrics-service/otel-metrics/health');
  await namesError.locator('..').getByRole('button', { name: '다시 시도' }).click();
  const memory = page.locator('section').filter({ has: page.getByRole('heading', { name: 'JVM 메모리', exact: true }) }).last();
  await expect(memory.getByText('메트릭을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(memory.getByText('이 기간에 데이터 없음', { exact: true })).toHaveCount(0);
  state.failures.delete('points:jvm.memory.used');
  await memory.getByRole('button', { name: '다시 시도' }).click();
  await expect(memory.locator('.recharts-wrapper')).toBeVisible();
});

test('refresh keeps existing charts visible while names are loading', async ({ page }) => {
  const state = await metricsFixture(page);
  await page.goto(`${API_URL}servers/server-1/metrics/metrics-service`);
  await expect(page.locator('.recharts-wrapper')).toHaveCount(2);
  const initialReads = state.requests.filter(path => path === '/observed-services/metrics-service/otel-metrics/health').length;
  let release = () => {};
  state.holdNames = new Promise<void>(resolve => { release = resolve; });
  try {
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect.poll(() => state.requests.filter(path => path === '/observed-services/metrics-service/otel-metrics/health').length).toBeGreaterThan(initialReads);
    await expect(page.locator('.recharts-wrapper')).toHaveCount(2);
  } finally {
    release();
    state.holdNames = null;
  }
});

test('histogram distribution failure is explicit and retries without hiding the chart', async ({ page }) => {
  const state = await metricsFixture(page);
  state.failures.add('/observed-services/metrics-service/otel-metrics/quantiles');
  await page.goto(`${API_URL}servers/server-1/metrics/metrics-service?metric=http.server.request.duration`);
  await expect(page.getByText('값 분포를 불러오지 못했습니다')).toBeVisible();
  await expect(page.locator('[data-metric-open]').locator('.recharts-wrapper')).toBeVisible();
  state.failures.clear();
  await page.getByRole('button', { name: '값 분포 다시 불러오기' }).click();
  await expect(page.getByRole('group', { name: '값 분포', exact: true })).toBeVisible();
  await expect(page.getByText('값 분포를 불러오지 못했습니다')).toHaveCount(0);
});

// 데모: payments-api 서버에는 메트릭 앱이 없다(SCENARIOS.md).
test('connecting from the metrics tab opens the new app waiting for its metrics', async ({ page }) => {
  await page.goto('./servers/server_mock_payments_api/metrics');
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('new-metrics-service');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  await copySecret(dialog.getByRole('button', { name: '환경 변수 복사' }));
  await dialog.getByRole('button', { name: '앱 보기', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'new-metrics-service', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^메트릭/ }).click();
  const receipt = page.getByRole('region', { name: '데이터 수신 확인' });
  await expect(receipt).toContainText('수신 대기');
  await expect(receipt).toContainText('앱을 시작하고 1분 안에 들어옵니다.');
});
