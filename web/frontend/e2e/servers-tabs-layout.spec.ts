import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { menuItem } from './fixtures/menu';
import type { ObservedService } from '../src/services/api';
import { monitor, uptimeFixture } from './fixtures/uptime';

// 서버 상세의 기능 탭이 같은 틀을 쓰는지 확인한다(Task 10b). 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.
// 앱은 자기 페이지가 있다(DESIGN.md §4.7 대상 상세, 2026-11-21). 서버의 로그·API 요청·메트릭 탭은 고른 앱의 데이터다(2026-12-10).
const EDGE = 'server_mock_edge_host_01';      // 모니터 2개, 로그 앱 2개, API·메트릭 앱 1개(orders-api), 메모리 72.8%
const PAYMENTS = 'server_mock_payments_api';  // 모니터 1개
const EMPTY = 'server_mock_staging_empty';
const panel = (page: Page) => page.getByRole('tabpanel');
const tablist = (page: Page) => page.getByRole('tablist', { name: '서버 기능' });
const serverHeader = (page: Page) => page.locator('header', { has: page.getByRole('heading', { level: 1 }) });
const appHeader = (page: Page) => page.locator('#main-content header').first();
const actionSlot = (page: Page) => page.getByRole('group', { name: '탭 조작' });
// 본문이 그려졌다. 목록 탭에는 제목이 없을 수 있고, 대상 페이지(모니터)에는 탭 패널이 없다.
const painted = (page: Page) => expect(page.locator('#main-content').locator('[role="tabpanel"] *, h2').first()).toBeVisible();

const DESKTOP = { width: 1440, height: 1000 };


test.describe('at 1440x1000', () => {
  test.use({ viewport: DESKTOP });

  test('each tab and app page has one h1 and never skips a heading level', async ({ page }) => {
    test.slow(); // 화면 열한 개를 차례로 연다. CI에서 통과할 때도 25초쯤 걸려 기본 제한 30초에 닿는다.
    for (const path of ['', '/uptime', '/monitors/uptime_mock_checkout', '/infrastructure', '/logs', '/api', '/metrics',
      '/apps/observed_mock_checkout?tab=logs', '/apps/observed_mock_orders?tab=requests', '/apps/observed_mock_orders?tab=traces', '/apps/observed_mock_orders?tab=metrics']) {
      await page.goto(`./servers/${EDGE}${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await painted(page);
      await expect(page.getByText('불러오는 중', { exact: true })).toHaveCount(0);
      // 화면에서 숨긴(sr-only) 제목도 제목 구조에 들어간다.
      const levels = await page.locator('#main-content').evaluate((main) => [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1])));
      expect(levels.filter((level) => level === 1), path).toHaveLength(1);
      levels.forEach((level, index) => { if (index > 0) expect(level, `${path} ${levels.join(',')}`).toBeLessThanOrEqual(levels[index - 1] + 1); });
    }
  });

  test('Tab moves from the tab row to the tab actions and then into the panel', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/uptime`);
    await expect(actionSlot(page).getByRole('button', { name: '업타임 모니터 추가' })).toBeVisible();
    await tablist(page).getByRole('tab', { selected: true }).focus();
    const slotStops = await actionSlot(page).locator('button').count();
    for (let index = 0; index < slotStops; index += 1) {
      await page.keyboard.press('Tab');
      expect(await actionSlot(page).evaluate((slot) => slot.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Tab');
    expect(await panel(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
  });

  test('refresh is one icon beside the update time and settings is an icon on the server name line', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/logs`);
    const refresh = page.getByRole('button', { name: '새로고침', exact: true });
    await expect(refresh).toHaveCount(1);
    // 갱신 시각·새로고침·자동 갱신이 한 묶음이다.
    await expect(page.getByRole('group', { name: '데이터 갱신' }).getByRole('button', { name: '새로고침', exact: true })).toBeVisible();
    const settings = page.getByRole('button', { name: '서버 설정', exact: true });
    // 아이콘 버튼이라 보이는 글자가 없다. 이름은 aria-label이 맡는다.
    await expect(settings).toHaveText('');
  });

  test('server actions appear once in their tab or scope', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/uptime`);
    await expect(actionSlot(page).getByRole('button', { name: '업타임 모니터 추가', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '업타임 모니터 추가', exact: true })).toHaveCount(1);
    // 로그·API 요청·메트릭은 앱 범위 줄에 연결 버튼을, 탭 줄에 기간을 한 번 둔다.
    const label = '앱 연결';
    for (const path of ['logs', 'api', 'metrics']) {
      await page.goto(`./servers/${EDGE}/${path}`);
      await expect(panel(page).locator('[data-app-scope]').getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(1);
      await expect(actionSlot(page).getByRole('group', { name: '기간' })).toBeVisible();
      await expect(page.getByRole('group', { name: '기간' })).toHaveCount(1);
    }
    // 업타임 목록의 보기 전환도 이 자리다.
    await page.goto(`./servers/${EDGE}/uptime`);
    await expect(actionSlot(page).getByRole('button', { name: '카드' })).toBeVisible();

    for (const path of ['', '/infrastructure']) {
      await page.goto(`./servers/${EDGE}${path}`);
      await expect(panel(page).getByRole('heading').first()).toBeVisible();
      await expect(page.getByRole('button', { name: /추가$|연결$/ })).toHaveCount(0);
    }
  });

  test('a capability without targets has one add or connect action', async ({ page }) => {
    for (const [path, label] of [['uptime', '업타임 모니터 추가'], ['infrastructure', '인프라 연결'], ['logs', '앱 연결'], ['api', '앱 연결'], ['metrics', '앱 연결']] as const) {
      await page.goto(`./servers/${EMPTY}/${path}`);
      await expect(panel(page).getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(1);
    }
  });

  test('infrastructure says why it needs attention and is titled once', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/infrastructure`);
    // 상태 줄과, 기준을 넘은 차트(메모리)의 머리가 같은 말(확인 필요)을 쓴다.
    await expect(panel(page).getByText('확인 필요', { exact: true }).first()).toBeVisible();
    await expect(page.locator('section', { has: page.getByRole('heading', { name: '메모리', exact: true }) })).toContainText('72.8%');
    await expect(page.getByRole('heading', { name: 'edge-host-01' })).toHaveCount(1);
    await expect(panel(page).getByRole('heading', { name: '인프라 추이' })).toHaveCount(0);

    await page.getByRole('button', { name: '24시간', exact: true }).click();
    await expect(page).toHaveURL(/[?&]range=24h/);
    await page.reload();
    await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // 고른 기간은 기간이 없는 탭을 거쳐도 남는다.
    await tablist(page).getByRole('tab', { name: /^업타임/ }).click();
    await tablist(page).getByRole('tab', { name: /^로그/ }).click();
    await expect(page).toHaveURL(/\/logs\?.*range=24h/);
    await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the server logs tab calls its targets apps', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/logs`);
    await expect(tablist(page).getByRole('tab', { name: /^로그 , 앱 2개/ })).toBeVisible();
    await expect(panel(page).getByRole('combobox', { name: '로그 대상' })).toBeVisible();
    await expect(panel(page)).not.toContainText('서비스');

    // 로그, API, 메트릭을 함께 가진 앱은 로그 연결만 해제한다. 사이드바의 메뉴가 없어지므로 "메뉴"라고 쓰지 않는다.
    await page.goto(`./servers/${EDGE}/apps/observed_mock_orders?tab=logs`);
    await (await menuItem(appHeader(page), '로그 연결 해제')).click();
    const dialog = page.getByRole('dialog', { name: /의 로그 연결을 해제할까요\?$/ });
    await expect(dialog).toContainText('저장된 로그 데이터는 보존 기간이 지나면 삭제됩니다.');
    await expect(dialog).not.toContainText('메뉴');
    await expect(dialog).not.toContainText('서비스');
  });

  // 원인 대상이 현재 탭에 있을 때는 머리말에서 다른 탭으로 보내지 않는다.
  test('the outage cause is written once, in the overview banner', async ({ page }) => {
    for (const path of ['', '/uptime', '/logs']) {
      await page.goto(`./servers/${EDGE}${path}`);
      await expect(serverHeader(page).getByRole('link', { name: /Checkout API 응답 없음/ })).toHaveCount(0);
      // 개요 배너와 업타임 목록은 같은 모니터 장애를 보여 준다.
      await expect(serverHeader(page).getByRole('link', { name: '장애 원인 보기' })).toHaveCount(path === '/logs' ? 1 : 0);
    }
    await serverHeader(page).getByRole('link', { name: '장애 원인 보기' }).click();
    // 원인이 하나라 개요를 거치지 않고 그 모니터로 간다.
    await expect(page.getByRole('heading', { level: 1, name: 'Checkout API' })).toBeVisible();
    await page.goto(`./servers/${EDGE}`);
    await page.getByRole('region', { name: '진행 중 장애' }).getByRole('link', { name: /Checkout API 응답 없음/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Checkout API' })).toBeVisible();
  });

  test('server tab panels fold their connection details, an app page shows them like a Docker service', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/infrastructure`);
    const details = panel(page).getByRole('button', { name: '연결 정보' });
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    await expect(panel(page).getByRole('button', { name: 'API Key 재발급' })).toBeHidden();
    // 접힌 상태에서도 마지막 수집은 상태 줄에 있다. 연결 중지는 더보기에 있다.
    await expect(panel(page).getByText(/^마지막 수신/)).toBeVisible();
    await details.focus();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('button', { name: 'API Key 재발급' })).toBeVisible();

    // 대상 상세의 머리말도 속성을 접어 두고(G안), 마지막 수신은 상태 줄에 있다.
    await page.goto(`./servers/${EDGE}/apps/observed_mock_checkout`);
    await expect(appHeader(page).getByRole('button', { name: 'API Key 재발급' })).toBeHidden();
    await appHeader(page).getByRole('button', { name: '연결 정보' }).click();
    await expect(appHeader(page).getByRole('button', { name: 'API Key 재발급' })).toBeVisible();
    await expect(appHeader(page).getByText(/^마지막 수신/)).toBeVisible();
  });
});

test.describe(`at ${DESKTOP.width}px`, () => {
  test.use({ viewport: DESKTOP });

  test('a monitor page links back to the uptime list', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/monitors/uptime_mock_store`);
    await page.getByRole('link', { name: '모니터 목록', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/uptime$`));
    // 모니터가 하나여도 업타임 탭은 목록이다.
    await page.goto(`./servers/${PAYMENTS}/uptime`);
    await expect(page.getByRole('table', { name: '업타임 모니터' }).locator('tbody a[data-row-link]')).toHaveText(['Payment endpoint']);
  });
});

// 대상이 하나뿐인 탭의 원인 링크. 데모 데이터에는 이런 서버가 없어서 API를 가로챈다.
test.describe('the cause link on a tab with one target', () => {
  test.use({ baseURL: API_URL, viewport: DESKTOP });
  const at = '2026-11-01T00:00:00Z';

  async function serve(page: Page, apps: ObservedService[]) {
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const data = path === '/servers' ? [{ id: 's1', name: 'web-01', createdAt: at, updatedAt: at }]
        : path === '/observed-services' ? apps : path.endsWith('/setup-status') ? { signals: [], rejections: [] } : [];
      await route.fulfill({ json: { success: true, data } });
    });
  }

  test('the logs overview links the cause to the app page', async ({ page }) => {
    // 데이터 대기 중인 로그 앱 하나가 서버의 원인이다. 로그 탭은 그 앱의 로그이고, 원인 링크는 앱 페이지(연결 정보)로 간다.
    await serve(page, [{ id: 'a1', name: 'worker', serverId: 's1', signals: ['logs'], isActive: true, createdAt: at, updatedAt: at } as ObservedService]);
    await page.goto('./servers/s1/logs');
    await expect(page.locator('[data-app-scope]').getByText('수신 대기', { exact: true })).toBeVisible();
    const cause = serverHeader(page).getByRole('link', { name: 'worker 수신 대기' });
    await expect(cause).toHaveAttribute('href', /\/servers\/s1\/apps\/a1$/);
    await cause.click();
    await expect(page.getByRole('heading', { level: 1, name: 'worker' })).toBeVisible();
    await expect(appHeader(page).getByText('수신 대기', { exact: true })).toBeVisible();
  });

  test('the uptime tab with its only monitor down lists it and the overview banner links the cause to its page', async ({ page }) => {
    // 모니터 상세가 부르는 이력 API까지 응답하는 업타임 fixture를 쓴다.
    const state = await uptimeFixture(page);
    state.monitors = [monitor('m1', { serverId: 's1', status: 'unhealthy' })];
    state.responses.set('GET /servers', [{ id: 's1', name: 'web-01', createdAt: at, updatedAt: at }]);
    await page.goto('./servers/s1');
    await expect(page.getByRole('region', { name: '진행 중 장애' }).getByRole('link', { name: /^Public API 응답 없음/ })).toHaveAttribute('href', /\/servers\/s1\/monitors\/m1$/);
    await page.goto('./servers/s1/uptime');
    // 모니터가 하나여도 업타임 탭은 목록이라, 그 모니터의 행이 페이지로 가는 링크다.
    await expect(page.getByRole('table', { name: '업타임 모니터' }).locator('tbody a[data-row-link]')).toHaveText(['Public API']);
  });
});
