import { expect, test, type Locator, type Page } from '@playwright/test';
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
const chartOf = (heading: Locator) => heading.locator('xpath=ancestor::section[1]');
// 본문이 그려졌다. 목록 탭에는 제목이 없을 수 있고, 대상 페이지(모니터)에는 탭 패널이 없다.
const painted = (page: Page) => expect(page.locator('#main-content').locator('[role="tabpanel"] *, h2').first()).toBeVisible();

const top = async (locator: Locator) => (await locator.boundingBox())!.y;

const DESKTOP = { width: 1440, height: 1000 };
const PHONE = { width: 390, height: 844 };

// 각 탭에서 사용자가 처음 보는 데이터 요소가 탭 줄 아래 몇 px에서 시작하는지와 그 상한. 패널 머리(제목·상태·연결 정보)가
// 데이터를 밀어내면 실패한다. 상한은 1440×1000에서 잰 값에 30px 정도의 여유(글꼴 대체)를 둔 값이다.
// 2026-11-21(간격 체계 P6): 화면 위쪽 절대 좌표 대신 탭 줄 아래 거리를 잰다. 서버 머리말이 바뀔 때마다 상한을 올려야 했다
// (#140). 탭 줄의 위치는 아래 'the tab row does not move between tabs'가, 블록 사이 간격은 spacing-rhythm spec이 지킨다.
// 앱 페이지는 앱의 탭 줄(앱 데이터)에서 잰다. 앱의 머리말이 탭 줄 위에 있으므로 탭 아래에는 데이터만 있다(76·227·152px, 2026-11-21).
const FIRST_CONTENT: [string, string, string, (page: Page) => Locator, number][] = [
  // 첫 차트 카드
  ['infrastructure', `${EDGE}/infrastructure`, '서버 기능', (page) => chartOf(panel(page).getByRole('heading', { name: 'CPU', exact: true })), 154],
  // 로그 발생량 차트 카드
  ['app logs', `${EDGE}/apps/observed_mock_checkout?tab=logs`, '앱 데이터', (page) => chartOf(panel(page).getByRole('heading', { name: '로그 발생량', exact: true })), 106],
  // 요청 상태 줄 다음에 오는 첫 데이터 차트. 탭과 데이터 사이의 간격을 계속 검증한다.
  ['app requests', `${EDGE}/apps/observed_mock_orders?tab=requests`, '앱 데이터', (page) => chartOf(panel(page).getByRole('heading', { name: '요청 추이', exact: true })), 154],
  // 첫 지표 차트 카드(앱 상세는 대상 머리가 없어 카드 제목이 h2다)
  ['app metrics', `${EDGE}/apps/observed_mock_orders?tab=metrics`, '앱 데이터', (page) => chartOf(panel(page).getByRole('heading', { level: 2 }).first()), 182],
];

test.describe('at 1440x1000', () => {
  test.use({ viewport: DESKTOP });

  for (const [name, path, tabs, first, limit] of FIRST_CONTENT) {
    test(`the ${name} data starts within its measured distance below the tabs`, async ({ page }) => {
      await page.goto(`./servers/${path}`);
      await expect(first(page)).toBeVisible();
      const row = (await page.getByRole('tablist', { name: tabs }).boundingBox())!;
      const y = await top(first(page)) - (row.y + row.height);
      test.info().annotations.push({ type: 'first-content-below-tabs', description: `${name}: ${Math.round(y)}` });
      expect(y).toBeLessThan(limit);
    });
  }

  test('the tab row does not move between tabs', async ({ page }) => {
    await page.goto(`./servers/${EDGE}`);
    const tops: number[] = [];
    for (const tab of ['개요', '업타임', '인프라', '로그', 'API 요청', '메트릭']) {
      await tablist(page).getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      await painted(page);
      tops.push(await top(tablist(page)));
    }
    expect(new Set(tops.map(Math.round)).size).toBe(1);
  });

  test('each tab and app page has one h1 and never skips a heading level', async ({ page }) => {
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
    const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    const button = (await settings.boundingBox())!;
    // 버튼의 세로 범위가 제목의 세로 범위와 겹친다.
    expect(button.y).toBeLessThan(title.y + title.height);
    expect(button.y + button.height).toBeGreaterThan(title.y);
  });

  test('the tab row holds the add action of the open tab, the app scope holds the connect action', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/uptime`);
    await expect(actionSlot(page).getByRole('button', { name: '업타임 모니터 추가', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '업타임 모니터 추가', exact: true })).toHaveCount(1);
    // 로그·API 요청·메트릭 탭의 연결 버튼은 앱의 상태와 같은 줄(앱 범위 줄)이다. 같은 버튼을 두 번 두지 않는다.
    for (const [path, label] of [['logs', '로그 연결'], ['api', 'API 요청 연결'], ['metrics', '메트릭 연결']] as const) {
      await page.goto(`./servers/${EDGE}/${path}`);
      await expect(panel(page).locator('[data-app-scope]').getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(1);
      await expect(actionSlot(page)).toBeHidden();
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

  test('a capability without targets has no tab action and its prompt uses the same words', async ({ page }) => {
    for (const [path, label] of [['uptime', '업타임 모니터 추가'], ['infrastructure', '인프라 연결'], ['logs', '로그 연결'], ['api', 'API 요청 연결'], ['metrics', '메트릭 연결']] as const) {
      await page.goto(`./servers/${EMPTY}/${path}`);
      await expect(panel(page).getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(1);
    }
  });

  test('infrastructure says why it needs attention and is titled once', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/infrastructure`);
    // 상태 줄과, 기준을 넘은 차트(메모리)의 머리가 같은 말(확인 필요)을 쓴다.
    await expect(panel(page).getByText('확인 필요', { exact: true }).first()).toBeVisible();
    await expect(panel(page).getByText(/메모리 72\.8%\(기준 70%\)/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'edge-host-01' })).toHaveCount(1);
    await expect(panel(page).getByRole('heading', { name: '인프라 추세' })).toHaveCount(0);

    await panel(page).getByRole('button', { name: '24시간', exact: true }).click();
    await expect(page).toHaveURL(/[?&]range=24h/);
    await page.reload();
    await expect(panel(page).getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the server logs tab calls its targets apps', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/logs`);
    await expect(tablist(page).getByRole('tab', { name: /^로그 , 앱 2개/ })).toBeVisible();
    await expect(panel(page).getByRole('combobox', { name: '앱' })).toBeVisible();
    await expect(panel(page)).not.toContainText('서비스');

    // 로그, API, 메트릭을 함께 가진 앱은 로그 연결만 해제한다. 사이드바의 메뉴가 없어지므로 "메뉴"라고 쓰지 않는다.
    await page.goto(`./servers/${EDGE}/apps/observed_mock_orders?tab=logs`);
    await (await menuItem(appHeader(page), '로그 연결 해제')).click();
    const dialog = page.getByRole('dialog', { name: /의 로그 연결을 해제할까요\?$/ });
    await expect(dialog).toContainText('이 앱의 로그 데이터');
    await expect(dialog).not.toContainText('메뉴');
    await expect(dialog).not.toContainText('서비스');
  });

  // 장애의 원인은 개요의 배너 한 곳이다. 다른 탭에서는 탭의 장애 표시가 그 기능을 가리키고, 머리말은 같은 원인을 되풀이하지 않는다.
  test('the outage cause is written once, in the overview banner', async ({ page }) => {
    for (const path of ['', '/uptime', '/logs']) {
      await page.goto(`./servers/${EDGE}${path}`);
      await expect(serverHeader(page).getByRole('link', { name: /Checkout API 응답 없음/ })).toHaveCount(0);
      // 다른 탭에서는 머리말의 `장애`가 배너로 가는 링크다. 배너가 바로 아래인 개요에는 두지 않는다.
      await expect(serverHeader(page).getByRole('link', { name: '장애 원인 보기' })).toHaveCount(path ? 1 : 0);
    }
    await serverHeader(page).getByRole('link', { name: '장애 원인 보기' }).click();
    await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}$`));
    await page.getByRole('region', { name: '진행 중 장애' }).getByRole('link', { name: /Checkout API 응답 없음/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Checkout API' })).toBeVisible();
  });

  test('server tab panels fold their connection details, an app page shows them like a Docker service', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/infrastructure`);
    const details = panel(page).locator('details');
    await expect(details.getByText('연결 정보')).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'API Key 재발급' })).toBeHidden();
    // 접힌 상태에서도 연결 중지와 마지막 수집은 상태 줄에 있다.
    await expect(panel(page).getByRole('button', { name: '연결 중지' })).toBeVisible();
    await expect(panel(page).getByText(/^마지막 수신/)).toBeVisible();
    await details.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('button', { name: 'API Key 재발급' })).toBeVisible();

    // 대상 상세의 머리말도 속성을 접어 두고(G안), 연결 중지와 마지막 수신은 상태 줄에 있다.
    await page.goto(`./servers/${EDGE}/apps/observed_mock_checkout`);
    await expect(appHeader(page).getByRole('button', { name: 'API Key 재발급' })).toBeHidden();
    await appHeader(page).locator('summary').click();
    await expect(appHeader(page).getByRole('button', { name: 'API Key 재발급' })).toBeVisible();
    await expect(appHeader(page).getByRole('button', { name: '연결 중지' })).toBeVisible();
    await expect(appHeader(page).getByText(/^마지막 수신/)).toBeVisible();
  });
});

for (const viewport of [DESKTOP, PHONE]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('a monitor page links back to the uptime list', async ({ page }) => {
      await page.goto(`./servers/${EDGE}/monitors/uptime_mock_store`);
      await page.getByRole('link', { name: '모니터 목록', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/uptime$`));
      // 모니터가 하나여도 업타임 탭은 목록이다.
      await page.goto(`./servers/${PAYMENTS}/uptime`);
      await expect(page.getByRole('table', { name: '업타임 모니터' }).locator('tbody a[data-row-link]')).toHaveText(['Payment endpoint']);
    });

    test('the back link takes no line of its own', async ({ page }) => {
      await page.goto(`./servers/${EDGE}/monitors/uptime_mock_store`);
      const back = page.getByRole('link', { name: '모니터 목록', exact: true });
      if (viewport.width >= 1024) {
        // 넓은 화면은 상단 바 오른쪽이다(크럼과 같은 줄).
        await expect(page.getByRole('banner').getByRole('link', { name: '모니터 목록', exact: true })).toBeVisible();
      } else {
        // 좁은 화면은 갱신 상태와 같은 첫 줄이다(기간 선택은 응답 시간 카드로 갔다, DESIGN.md §4.2).
        const link = (await back.boundingBox())!;
        const refresh = (await page.getByRole('group', { name: '데이터 갱신' }).boundingBox())!;
        expect(Math.abs((link.y + link.height / 2) - (refresh.y + refresh.height / 2))).toBeLessThan(2);
      }
    });
  });
}

test('no tab or app page scrolls the page sideways at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['', '/uptime', '/monitors/uptime_mock_store', '/infrastructure', '/logs', '/api', '/metrics',
    '/apps/observed_mock_checkout', '/apps/observed_mock_orders?tab=requests', '/apps/observed_mock_orders?tab=metrics']) {
    await page.goto(`./servers/${EDGE}${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await painted(page);
    await expect(page.getByText('불러오는 중', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
    expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth - element.clientWidth), path).toBeLessThanOrEqual(1);
  }
});

// 대상이 하나뿐인 탭의 원인 링크. 데모 데이터에는 이런 서버가 없어서 API를 가로챈다.
test.describe('the cause link on a tab with one target', () => {
  test.use({ baseURL: API_URL, viewport: DESKTOP });
  const at = '2026-11-01T00:00:00Z';

  async function serve(page: Page, apps: ObservedService[]) {
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const data = path === '/servers' ? [{ id: 's1', name: 'web-01', createdAt: at, updatedAt: at }]
        : path === '/observed-services' ? apps : [];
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
