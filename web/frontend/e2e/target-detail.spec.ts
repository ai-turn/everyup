import { expect, test, type Page } from '@playwright/test';

// 대상 상세는 연결 방식과 상관없이 같은 머리말과 수치 묶음을 쓴다(DESIGN.md §4.7 대상 상세, 소유자 결정 2026-11-21).
const kpiLabels = (page: Page) => page.getByRole('region', { name: /^(업타임|응답률 90일)$/ }).locator('dt');

test('a Docker service shows how it is connected and where to change it', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
  // 제목 아래 한 줄이 방식을 말하고, 연결 줄은 접힌 컨테이너 정보 안에 있다.
  await page.locator('summary', { hasText: '컨테이너 정보' }).click();
  // 서버 이름은 크럼에 있으므로 연결 줄의 세부는 Docker Collector가 모으는 데이터 유형이다(ADR 0012).
  await expect(page.getByRole('navigation', { name: '현재 위치' })).toHaveText(/^서버.*prod-server.*api$/);
  const connection = page.locator('[data-connection="docker"]:visible');
  await expect(connection).toContainText('연결 Docker Collector');
  await expect(connection).toContainText('컨테이너 상태·API 요청·로그·메트릭·인프라');
  await expect(connection).not.toContainText('prod-server');
  await connection.getByRole('link', { name: '설정 가이드' }).click();
  await expect(page).toHaveURL(/\/servers\/agent_demo_01$/);
});

test('an uptime monitor and a Docker service show the same uptime figures, in the same order', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/uptime/uptime_mock_store');
  // 큰 수치는 90일 하나다. HTTPS 모니터만 인증서 카드가 옆에 붙는다.
  await expect(kpiLabels(page)).toHaveText(['업타임 · 90일']);
  await expect(page.getByText('인증서 만료', { exact: true })).toBeVisible();
  await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
  // 컨테이너 체크는 업타임 모니터와 다른 값이라 `응답률`이다(DESIGN.md §2.7). 30일·24시간은 큰 수치 아래 보조 줄이다.
  await expect(kpiLabels(page)).toHaveText(['응답률 · 90일']);
  // 업타임 카드 → 체크 응답 시간 순서다. 평균 응답은 응답 시간 카드에만 있다.
  const strip = await page.getByRole('region', { name: '응답률 90일' }).boundingBox();
  const response = await page.getByRole('heading', { name: '체크 응답 시간' }).boundingBox();
  expect(strip!.y + strip!.height).toBeLessThan(response!.y);
});

test('a monitor keeps the same section order while it is down', async ({ page }) => {
  // 장애일 때는 맨 앞에 장애 카드가 더해질 뿐, 업타임과 체크 응답 시간, 장애 이력은 자리를 바꾸지 않는다.
  const sections = () => page.getByRole('main').locator('section').evaluateAll((nodes) => nodes
    .map((node) => node.getAttribute('aria-label') ?? node.querySelector('h2')?.textContent ?? '')
    .filter((name) => ['장애 현황', '업타임', '체크 응답 시간', '장애 이력'].includes(name)));
  const order = ['업타임', '체크 응답 시간', '장애 이력'];
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_store');
  await expect.poll(sections).toEqual(order);
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_checkout');
  await expect.poll(sections).toEqual(['장애 현황', ...order]);
});
