import { expect, test } from '@playwright/test';

// Docker 환경은 같은 ID의 서버다(ADR 0012). Docker Collector가 있는 서버는 컨테이너 탭을 갖고,
// Docker Collector가 모으는 인프라·컨테이너 로그·요청은 그 서버의 기능 탭에 함께 보인다.
test.describe('docker server', () => {
  test('the server list holds the Docker host and finds it by a container name', async ({ page }) => {
    await page.goto('./servers');
    const grid = page.getByRole('table', { name: '서버 목록' });
    const row = grid.getByRole('row').filter({ has: page.getByRole('link', { name: 'prod-server', exact: true }) });
    await expect(row.getByText(/컨테이너 \d+개/)).toBeVisible();
    await page.getByRole('textbox', { name: '서버, 앱, DB, 모니터 검색' }).fill('payment-worker');
    await expect(grid.getByRole('link', { name: 'prod-server', exact: true })).toBeVisible();
  });

  test('tabs hold the containers, host metrics, container logs and requests', async ({ page }) => {
    await page.goto('./servers/agent_demo_01');
    await expect(page.getByRole('heading', { level: 1, name: 'prod-server' })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: '서버 기능' });
    await expect(tabs.getByRole('tab', { name: /^컨테이너/ })).toBeVisible();
    // 개요는 컨테이너 행을 기능 행과 같은 틀로 보인다.
    await expect(page.getByRole('heading', { name: '컨테이너', exact: true })).toBeVisible();

    await tabs.getByRole('tab', { name: /^컨테이너/ }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/containers$/);
    await expect(page.getByRole('table', { name: '컨테이너 표' }).getByRole('link', { name: 'shop/payment-worker' })).toBeVisible();

    await tabs.getByRole('tab', { name: /^인프라/ }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/infrastructure$/);
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText('CPU').first()).toBeVisible();
    await expect(panel.getByText('디스크', { exact: true }).first()).toBeVisible();

    // 뒤로 가기는 이전 탭으로 돌아간다.
    await page.goBack();
    await expect(tabs.getByRole('tab', { name: /^컨테이너/ })).toHaveAttribute('aria-selected', 'true');
    await page.goForward();

    await tabs.getByRole('tab', { name: /^로그/ }).click();
    // 모든 컨테이너의 로그가 앱 로그와 같은 목록에 함께 있다.
    await expect(panel.getByRole('region', { name: '대상별 로그' }).getByRole('button', { name: /^shop\/payment-worker/ })).toBeVisible();
    await expect(panel.getByText(/^[\d,]+건 중 1~25$/)).toBeVisible();
    await page.getByRole('button', { name: /^자주 발생한 오류·경고/ }).click();
    const pattern = page.getByRole('table', { name: '자주 발생한 오류·경고' }).getByRole('row').filter({ hasText: 'Payment gateway timeout after 5000ms' });
    await expect(pattern.getByRole('cell', { name: '24회' })).toBeVisible();
    await pattern.getByRole('link', { name: /Payment gateway timeout after 5000ms/ }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/logs\?.*pattern=/);
    await expect(panel.getByText(/^24건 중/)).toBeVisible();
  });

  // 데모: agent_demo_03의 컨테이너 셋이 메트릭을 보낸다(SCENARIOS.md). 메트릭 탭은 대표값 표 없이 컨테이너마다 차트를 그리고,
  // 컨테이너 하나로 좁히면 주소의 ?container=에 남는다.
  test('the metrics tab draws the charts of each container without a table step', async ({ page }) => {
    await page.goto('./servers/agent_demo_03/metrics?range=24h');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByRole('heading', { level: 2, name: 'jobs/notification-worker', exact: true })).toBeVisible();
    await expect(panel.getByRole('heading', { level: 2, name: 'redis', exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: /^jobs\/notification-worker 메모리 크게 보기/ }).first()).toBeVisible();
    await expect(panel.getByRole('table')).toHaveCount(0);
    await page.getByRole('combobox', { name: '메트릭 대상' }).click();
    await page.getByRole('option', { name: 'redis · 컨테이너', exact: true }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_03\/metrics\?range=24h&container=[^&]*redis$/);
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText(['redis']);
  });

  test('a container opens under its server and returns to the containers tab', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./servers/agent_demo_01/containers');
    await page.getByRole('table', { name: '컨테이너 표' }).getByRole('link', { name: 'shop/payment-worker', exact: true }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/containers\/shop%3Apayment-worker$/);
    await expect(page.getByRole('heading', { level: 1, name: 'shop/payment-worker' })).toBeVisible();
    // 좁은 화면의 복귀 링크는 연 목록이다.
    await page.getByRole('link', { name: '컨테이너 목록', exact: true }).click();
    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/containers$/);
  });

  test('the containers tab tells an ongoing outage once, in its banner, and lists rollouts below the history', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText(/응답 없음, \d+분째/)).toBeVisible();
    // 배너의 장애는 장애 이력에 다시 나오지 않는다. 건수도 남은 것만 센다.
    const history = page.getByRole('region', { name: '장애 이력' });
    await expect(history).toContainText('30일 · 2건');
    await expect(history).not.toContainText('payment-worker');
    await expect(page.getByRole('region', { name: '배포 이력' })).toContainText('ghcr.io/shop/api:2.4.0 → ghcr.io/shop/api:2.4.1');
  });

  // 인프라 탭의 링크는 그 값으로 정렬한 목록을 연다. 정렬은 주소에 남아 컨테이너를 보고 돌아와도 그대로다.
  test('the infrastructure tab opens the containers sorted by usage and the order survives a visit', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/infrastructure');
    await page.getByRole('link', { name: '메모리 컨테이너별로 보기', exact: true }).click();
    await expect(page).toHaveURL(/\/containers\?sort=memory&range=6h$/);
    const table = page.getByRole('table', { name: '컨테이너 표' });
    const memory = table.getByRole('columnheader', { name: /^메모리/ });
    await expect(memory).toHaveAttribute('aria-sort', 'descending');
    const names = await table.getByRole('rowheader').or(table.getByRole('link')).allInnerTexts();
    await table.getByRole('link').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goBack();
    await expect(memory).toHaveAttribute('aria-sort', 'descending');
    expect(await table.getByRole('rowheader').or(table.getByRole('link')).allInnerTexts()).toEqual(names);
    // 다시 누르면 볼 것이 먼저인 기본 순서로 돌아간다.
    await memory.getByRole('button').click();
    await expect(page).toHaveURL(/\/containers\?range=6h$/);
  });

  test('a container of another server is not found', async ({ page }) => {
    await page.goto('./servers/server_mock_edge_host_01/containers/shop%3Aapi');
    await expect(page.getByText('컨테이너를 찾을 수 없습니다')).toBeVisible();
  });

  test('the header carries the Docker Collector actions', async ({ page }) => {
    await page.goto('./servers/agent_demo_01');
    await page.getByRole('button', { name: 'Docker Collector 관리', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'API Key 보기' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Docker Collector 연결 해제' })).toBeVisible();
  });

  test('a server without Docker Collector has no containers tab, and its containers address opens the overview', async ({ page }) => {
    await page.goto('./servers/server_mock_edge_host_01/containers');
    await expect(page).toHaveURL(/\/servers\/server_mock_edge_host_01$/);
    await expect(page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^컨테이너/ })).toHaveCount(0);
  });
});
