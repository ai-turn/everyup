import { expect, test, type Page } from '@playwright/test';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다. 기본 시나리오는 attention이다.
const EDGE = 'server_mock_edge_host_01';
const serverHeader = (page: Page) => page.locator('header', { has: page.getByRole('heading', { level: 1 }) });
const tablist = (page: Page) => page.getByRole('tablist', { name: '서버 기능' });

// 장애의 원인은 개요의 장애 배너 한 곳에만 있다(DESIGN.md §4.7). 머리말은 상태만 말한다.
test('failing server shows its name and state, and the cause once in the banner', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  await expect(page.getByRole('heading', { level: 1, name: 'edge-host-01' })).toBeVisible();
  const header = serverHeader(page);
  await expect(header).toContainText('장애');
  await expect(header).not.toContainText('응답 없음');
  const cause = page.getByRole('region', { name: '진행 중 장애' }).getByRole('link', { name: /Checkout API 응답 없음/ });
  await expect(cause).toHaveAttribute('href', new RegExp(`/servers/${EDGE}/monitors/uptime_mock_checkout$`));
});

test('tabs come in order and name the failing capability', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  const tabs = tablist(page).getByRole('tab');
  await expect(tabs).toHaveText([/^개요/, /^업타임/, /^API 요청/, /^DB/, /^로그/, /^메트릭/, /^인프라/]);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  // 대상 수는 화면에 숫자로 두지 않고 접근 가능한 이름에만 담는다.
  await expect(tablist(page).getByRole('tab', { name: /업타임.*모니터 2개.*장애/ })).toBeVisible();
  await expect(tablist(page).getByRole('tab', { name: /인프라.*인프라 1개/ })).toBeVisible();
  await expect(tablist(page).getByRole('tab', { name: /로그.*앱 2개/ })).toBeVisible();
  await expect(tablist(page).getByRole('tab', { name: '개요', exact: true })).toBeVisible();
  await expect(tablist(page).getByRole('img', { name: '장애' })).toHaveCount(1);
  // 탭 이름 옆에 대상 수를 숫자로 두지 않는다.
  const visibleText = await tabs.nth(1).evaluate((tab) => [...tab.childNodes]
    .filter((node) => !(node instanceof Element && node.classList.contains('sr-only'))).map((node) => node.textContent).join(''));
  expect(visibleText).not.toMatch(/\d/);
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', await tabs.first().getAttribute('id') ?? '');
});

// 순서 규칙(DESIGN.md §3.11): 섹션은 탭과 같은 순서이고 장애 여부에 따라 바뀌지 않는다. Docker 서버는 컨테이너가 업타임 앞이다.
for (const [server, sections] of [
  [EDGE, ['최근 오류 로그', '연결할 수 있는 기능']],
  ['agent_demo_01', ['컨테이너', '최근 오류 로그', 'Docker Collector']],
] as const) {
  test(`overview sections keep their order in every state: ${server}`, async ({ page }) => {
    for (const scenario of ['attention', 'normal']) {
      await page.goto('./');
      await page.evaluate((value) => sessionStorage.setItem('everyup_demo_scenario', value), scenario);
      await page.goto(`./servers/${server}`);
      await expect(page.getByRole('region', { name: '진행 중 장애' })).toHaveCount(scenario === 'attention' ? 1 : 0);
      await expect(page.getByRole('tabpanel').getByRole('heading', { level: 2 })).toContainText([...sections]);
      // 24시간 안의 오류를 보이므로 링크도 24시간으로 연다. 6시간으로 열면 누른 로그가 없었다.
      const logLinks = page.getByRole('region', { name: '최근 오류 로그' }).getByRole('link');
      await expect(logLinks.first()).toBeVisible();
      for (const href of await logLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href')))) expect(href).toContain('range=24h');
    }
  });
}

test('a problem on a tab scrolled out of the strip still shows at its edge', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('./servers/server_mock_batch_host_01');
  const strip = tablist(page);
  // 가려진 인프라 탭의 `확인 필요` 세모를 꺾쇠 옆에 둔다. 끝까지 밀면 탭이 스스로 말하므로 없어진다.
  const edge = strip.locator('xpath=following-sibling::span').last();
  await expect(edge.locator('svg')).toHaveCount(2);
  await strip.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect(tablist(page).getByRole('tab', { name: /^인프라/ })).toBeInViewport();
  await expect(edge.locator('svg').nth(1)).toHaveCount(0);
});

test('capabilities without targets read as not connected yet', async ({ page }) => {
  // payments-api: 업타임, 로그, API 요청만 있다.
  await page.goto('./servers/server_mock_payments_api');
  await expect(tablist(page).getByRole('tab', { name: /^메트릭\W*연결 전$/ })).toBeVisible();
  await expect(tablist(page).getByRole('tab', { name: /^인프라\W*연결 전$/ })).toBeVisible();
  await expect(tablist(page).getByRole('tab', { name: /^로그\W*앱 1개$/ })).toBeVisible();
  const connectable = page.getByRole('region', { name: '연결할 수 있는 기능' });
  // Docker Collector가 없는 서버는 설치를 마지막에 더한다(ADR 0012).
  // API 요청·로그·메트릭은 `앱 연결` 하나다. 기능 탭으로 옮기는 것은 링크, 창을 여는 것은 버튼이다.
  await expect(connectable.locator('a, button')).toHaveText(['앱 연결', '인프라 연결', 'Docker Collector 설치']);
  await connectable.getByRole('button', { name: '앱 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
  // 인프라는 데이터가 보일 탭에서 시작한다: 그 탭으로 옮기면서 대화 상자를 연다. 새로고침하면 다시 열리지 않는다.
  await connectable.getByRole('link', { name: '인프라 연결' }).click();
  await expect(page).toHaveURL(/\/servers\/server_mock_payments_api\/infrastructure$/);
  const infrastructure = page.getByRole('dialog', { name: '인프라 연결' });
  await expect(infrastructure).toBeVisible();
  await infrastructure.getByRole('button', { name: '취소', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결' })).toBeVisible();
  await expect(infrastructure).toHaveCount(0);
});

test('switching tabs changes the address and back returns to the overview', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  const logs = tablist(page).getByRole('tab', { name: /^로그/ });
  await logs.click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs$`));
  await expect(logs).toHaveAttribute('aria-selected', 'true');
  await expect(tablist(page).getByRole('tab', { name: '개요' })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('tabpanel').locator('[data-app-scope]')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}$`));
  await expect(tablist(page).getByRole('tab', { name: '개요' })).toHaveAttribute('aria-selected', 'true');
});

test('an outage gets a banner on the overview that opens its target, above the key figures', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  const panel = page.getByRole('tabpanel');
  // 원인은 배너 한 곳이다(머리말에 다시 쓰지 않는다). G안: 장애가 하나여도 개요 맨 위에 배너가 있고 그 대상으로 간다.
  const banner = panel.getByRole('region', { name: '진행 중 장애' }).getByRole('link');
  await expect(banner).toHaveCount(1);
  await expect(banner).toContainText('Checkout API 응답 없음');
  await expect(banner).toHaveAttribute('href', new RegExp(`/servers/${EDGE}/monitors/uptime_mock_checkout$`));
  await expect(panel.getByRole('region', { name: '주요 지표' })).toContainText('CPU');
});

// 개요에서 같은 내용은 한 번만 보인다: 업타임 장애는 상태 줄·업타임 탭·장애 배너 세 곳이고 카드는 다시 말하지 않는다(DESIGN.md §4.7).
test('an uptime outage is marked in the status line, the uptime tab and the banner, and on no card', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  const main = page.locator('#main-content');
  const panel = page.getByRole('tabpanel');
  await expect(main.locator('header').first().getByText('장애', { exact: true })).toHaveCount(1);
  await expect(tablist(page).getByRole('img', { name: '장애' })).toHaveCount(1);
  const banner = panel.getByRole('region', { name: '진행 중 장애' });
  await expect(banner).toBeVisible();
  const cards = panel.locator('[data-layout-card]');
  await expect(cards).toHaveText([/^업타임 · 90일/, /^API 오류율/, /^CPU/, /^메모리/, /^디스크/, /^네트워크 수신/]);
  await expect(cards.filter({ hasText: /장애|응답 없음/ })).toHaveCount(0);
  await expect(cards.getByRole('img', { name: '장애' })).toHaveCount(0);
  // 배너 밖의 개요에는 장애라는 말이 없다(구역 머리·차트 띠로 돌아오지 않게).
  expect((await panel.innerText()).replace(await banner.innerText(), '')).not.toContain('장애');
  // 카드 하나에 링크 하나이고, 그 지표의 탭으로 간다.
  await expect(cards.getByRole('link')).toHaveCount(6);
  await cards.filter({ hasText: /^메모리/ }).click({ position: { x: 20, y: 150 } });
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/infrastructure$`));
});

// 지표 카드는 증상 먼저(API 오류율) 원인 뒤(CPU·메모리·디스크·네트워크)이고, 상태는 라벨 옆 모양과 낱말이다(DESIGN.md §4.7·§5.2).
test('the key figures put symptoms first and mark the error rate over the line', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  const cells = page.getByRole('tabpanel').getByRole('region', { name: '주요 지표' }).locator('[data-layout-card]');
  await expect(cells).toHaveText([/^API 오류율 · 10분\s*확인 필요\s*[\d.]+%/, /^CPU/, /^메모리/, /^디스크/, /^네트워크 수신/]);
  await page.setViewportSize({ width: 320, height: 900 });
  await expect.poll(() => cells.evaluateAll((items) => items.map((cell) => cell.scrollWidth - cell.clientWidth))).toEqual([0, 0, 0, 0, 0]);
  await page.setViewportSize({ width: 1440, height: 900 });
  // 앱 머리말도 같은 기준이다: 수집 중이라는 초록 모양 대신 최근 10분과 확인 필요. 수치는 API 요청 탭이 아닌 탭에서만 보인다.
  await page.goto(`./servers/${EDGE}/apps/observed_mock_orders?tab=logs`);
  const status = page.locator('#main-content header').first();
  await expect(status.getByText('확인 필요', { exact: true })).toBeVisible();
  await expect(status.getByText(/^최근 10분 · 요청 \d+건 · 오류율 [\d.]+%/)).toBeVisible();
  await expect(status.getByText('수집 중', { exact: true })).toHaveCount(0);
});

test('a server without targets offers to connect the first capability', async ({ page }) => {
  await page.goto('./servers/server_mock_staging_empty');
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('아직 연결한 기능이 없습니다')).toBeVisible();
  await expect(panel.getByRole('link', { name: '업타임 모니터 추가' })).toBeVisible();
  await expect(panel.getByRole('region', { name: '연결된 기능' })).toHaveCount(0);
  await expect(panel.getByRole('region', { name: '연결할 수 있는 기능' })).toHaveCount(0);
  await panel.getByRole('link', { name: '업타임 모니터 추가' }).click();
  await expect(page).toHaveURL(/\/servers\/server_mock_staging_empty\/uptime$/);
  await expect(page.getByRole('tabpanel')).toContainText('업타임 모니터를 추가하세요');
});

test('unknown capability falls back to the overview, unknown server says so', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/nonsense`);
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}$`));
  await expect(tablist(page).getByRole('tab', { name: '개요' })).toHaveAttribute('aria-selected', 'true');

  await page.goto('./servers/missing');
  await expect(page.getByText('서버를 찾을 수 없습니다')).toBeVisible();
  await page.getByRole('link', { name: '서버 목록' }).click();
  await expect(page).toHaveURL(/\/servers$/);
});

test('a failed app list reads as unknown, not as not connected', async ({ page }) => {
  await page.goto(`./servers/${EDGE}`);
  await page.getByRole('combobox', { name: '데모 시나리오' }).click();
  await page.getByRole('option', { name: '부분 수집 실패', exact: true }).click();
  await expect(page.getByText('일부 정보를 불러오지 못했습니다')).toBeVisible();
  const logs = tablist(page).getByRole('tab', { name: /^로그.*확인 불가/ });
  await expect(logs).toBeVisible();
  await expect(logs).not.toContainText('연결 전');
  // 모르는 기능을 연결 전이라고 하지 않는다. Docker Collector 설치만 남는다.
  await expect(page.getByRole('region', { name: '연결할 수 있는 기능' }).getByRole('button')).toHaveText(['Docker Collector 설치']);

  await logs.click();
  await expect(page.getByRole('tabpanel')).toContainText('로그 연결 정보를 불러오지 못했습니다');
  await expect(page.getByRole('tabpanel').getByRole('button', { name: '다시 시도' })).toBeVisible();
});

test('a usage over the warning line is marked in the key figures, not only by color', async ({ page }) => {
  // batch-host-01: 인프라 확인 필요(CPU 76.1%).
  await page.goto('./servers/server_mock_batch_host_01');
  const figures = page.getByRole('tabpanel').getByRole('region', { name: '주요 지표' });
  await expect(figures).toContainText('76.1%');
  // 색만이 아니라 라벨 옆의 보이는 `▲ 확인 필요`가 말한다(화면 낭독기도 같은 글자를 읽는다).
  await expect(figures.getByText('확인 필요', { exact: true })).toBeVisible();
});

test('arrow keys move through tabs without piling up history', async ({ page }) => {
  await page.goto('./servers');
  await page.getByRole('link', { name: 'edge-host-01', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}$`));
  const tabs = tablist(page).getByRole('tab');
  await tabs.first().click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/logs$`));
  await expect(tabs.nth(4)).toBeFocused();
  await expect(tabs.nth(4)).toHaveAttribute('aria-selected', 'true');

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}$`));
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/servers$/);
});
