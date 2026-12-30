import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { dockerService, uptimeFixture } from './fixtures/uptime';

// 사이드바와 그 정의(navSections.ts)를 읽는 곳들: 하단 내비, 더보기, 명령 팔레트, 경로 표시(설계 6.1, 6.6).
const EDGE = 'server_mock_edge_host_01'; // edge-host-01, 로그 앱 checkout-api(observed_mock_checkout)

const mainNav = (page: Page) => page.getByRole('navigation', { name: '주 메뉴' });
const crumbs = (page: Page) => page.getByRole('navigation', { name: '현재 위치', exact: true });
const OLD_MENUS = ['업타임', '로그', '인프라', 'API 요청', '메트릭'];
// 환경 설정 아래의 하위 항목(사이드바·더보기).
// 순서는 환경 설정 홈의 `관리` 목록과 같다.
const SETTINGS_PAGES: [string, RegExp][] = [
  ['사용자', /\/settings\/users$/],
  ['API 토큰', /\/settings\/api-tokens$/],
  ['감사 로그', /\/settings\/audit$/],
  ['점검 시간', /\/settings\/maintenance$/],
];

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the sidebar lists servers instead of the capability menus and Docker environments', async ({ page }) => {
    await page.goto('./');
    const links = mainNav(page).getByRole('link');
    // 서버 링크의 이름에는 서버 수가 붙는다. 장애 수는 서버 상태 묶음이 말하므로 개요에는 배지가 없다. Docker 환경은 서버다(ADR 0012). 환경 설정의 하위 항목은 접혀 있다.
    await expect(links).toHaveText(['개요', /^서버(13대)?$/, '알림', '버전', '환경 설정']);
    for (const menu of OLD_MENUS) await expect(mainNav(page).getByRole('link', { name: menu, exact: true })).toHaveCount(0);
    // 묶음 이름은 `메뉴` 하나다(DESIGN.md §3.4).
    await expect(mainNav(page).getByText('모니터링 대상', { exact: true })).toHaveCount(0);
    await expect(mainNav(page).getByText('관리', { exact: true })).toHaveCount(0);
    await expect(mainNav(page).getByText('메뉴', { exact: true })).toBeVisible();
    await expect(mainNav(page).getByText('모아 보기', { exact: true })).toHaveCount(0);
  });

  test('the sidebar counts servers by state like the list, and each count opens the filtered list', async ({ page }) => {
    // 서버 데이터를 읽지 않는 화면에서도 센다.
    await page.goto('./settings');
    const states = page.getByRole('navigation', { name: '서버 상태' }).getByRole('link');
    await expect(states).toHaveText(['장애2대', '확인 필요3대', '정상6대', '대기2대']);
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveText('서버13대');
    for (const [index, label] of ['장애', '확인 필요', '정상', '대기'].entries()) {
      await states.nth(index).click();
      const tab = page.getByRole('group', { name: '상태 필터' }).getByRole('button', { name: new RegExp(`^${label}`) });
      await expect(tab).toHaveAttribute('aria-pressed', 'true');
      const count = (await tab.innerText()).match(/\d+/)![0];
      await expect(states.nth(index)).toHaveText(`${label}${count}대`);
      await expect(page.getByRole('table', { name: '서버 목록' }).locator('tbody tr')).toHaveCount(Number(count));
      // 거른 목록도 위치는 `서버`다.
      await expect(page.locator('aside a[aria-current="page"]')).toHaveText('서버13대');
    }
  });

  test('the settings sub-items expand elsewhere from the chevron, and collapse on moving to another menu or reloading', async ({ page }) => {
    await page.goto('./');
    const toggle = mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' });
    const subItems = page.locator(`#${await toggle.getAttribute('aria-controls')}`).getByRole('link');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(subItems).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(subItems).toHaveText(SETTINGS_PAGES.map(([label]) => label));
    // 펼치기는 이동이 아니다.
    await expect(mainNav(page).locator('a[aria-current="page"]')).toHaveText('개요');

    await mainNav(page).getByRole('link', { name: '알림', exact: true }).click();
    await expect(page).toHaveURL(/\/alerts/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(subItems).toHaveCount(0);

    // 펼친 것은 남기지 않는다: 새로 열면 주소가 정한다.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    // 다른 화면에서 펼쳐 하위 페이지로 바로 가면 펼친 채이고, 뒤로 나오면 접히며 포커스는 접힌 링크에 남지 않는다.
    await toggle.click();
    await subItems.filter({ hasText: 'API 토큰' }).click();
    await expect(page).toHaveURL(/\/settings\/api-tokens$/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // 화면이 뜨기 전에 뒤로 가는 경우는 다음 테스트가 본다.
    await expect(page.locator('#main-content').getByRole('heading', { name: 'API 토큰', level: 1 })).toBeVisible();
    await subItems.filter({ hasText: 'API 토큰' }).focus();
    await page.goBack();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#main-content')).toBeFocused();
  });

  // 라우터는 화면을 다 불러온 뒤에야 위치를 바꾼다. 그 전에 돌아오면 앱에게는 떠난 적이 없어 하위 메뉴가 펼친 채 남았다.
  test('going back, or on to the same menu, before a settings page has loaded collapses the sub-items', async ({ page }) => {
    await page.route(/\/ApiTokensPage-[^/]*\.js/, () => { /* 끝내 오지 않는 화면 */ });
    await page.goto('./alerts');
    const toggle = mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' });
    const alerts = mainNav(page).getByRole('link', { name: '알림', exact: true });
    for (const leave of [() => page.goBack(), () => alerts.click()]) {
      await toggle.click();
      await mainNav(page).getByRole('link', { name: 'API 토큰' }).click();
      await expect(page).toHaveURL(/\/settings\/api-tokens$/);
      await expect(alerts).toHaveAttribute('aria-current', 'page');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await leave();
      await expect(page).toHaveURL(/\/alerts$/);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
  });

  test('sub-items collapsed inside settings stay collapsed there, and settings is marked as current', async ({ page }) => {
    await page.goto('./settings/users');
    const toggle = mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' });
    const settings = mainNav(page).getByRole('link', { name: '환경 설정', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(settings).not.toHaveAttribute('aria-current');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(settings).toHaveAttribute('aria-current', 'page');

    await settings.click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/users$/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(settings).toHaveAttribute('aria-current', 'page');

    // 나갔다 들어오면 다시 펼친다.
    await mainNav(page).getByRole('link', { name: '개요', exact: true }).click();
    await expect(mainNav(page).locator('a[aria-current="page"]')).toHaveText('개요');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await settings.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  test('moving to another screen from the sidebar puts focus on the body, but a focused tab keeps it', async ({ page }) => {
    await page.goto('./');
    const body = page.locator('#main-content');
    await expect(mainNav(page)).toBeVisible();
    // 첫 화면은 포커스를 옮기지 않는다: 첫 Tab은 본문 바로가기다.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: '본문 바로가기' })).toBeFocused();

    await mainNav(page).getByRole('link', { name: /^서버/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/servers$/);
    await expect(body).toBeFocused();

    // 서버 상세의 탭은 경로로 바뀌지만 포커스는 누른 탭에 남는다.
    await page.goto(`./servers/${EDGE}`);
    const tab = page.getByRole('tab', { name: /^업타임/ });
    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/uptime$`));
    await expect(tab).toBeFocused();
  });

  test('the chevron works from the keyboard, and collapsed sub-items are not in the tab order', async ({ page }) => {
    await page.goto('./servers');
    const settings = mainNav(page).getByRole('link', { name: '환경 설정', exact: true });
    const toggle = mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' });
    await settings.focus();
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    // 접혀 있으면 펼치기 버튼 다음 Tab은 하위 항목으로 가지 않는다.
    await page.keyboard.press('Tab');
    await expect(mainNav(page).locator(':focus')).toHaveCount(0);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(mainNav(page).getByRole('link', { name: '사용자', exact: true })).toBeFocused();

    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('the settings label opens the settings home and expands the sub-items', async ({ page }) => {
    await page.goto('./servers');
    await mainNav(page).getByRole('link', { name: '환경 설정', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' })).toHaveAttribute('aria-expanded', 'true');
    await expect(mainNav(page).getByRole('link', { name: '점검 시간', exact: true })).toBeVisible();
  });

  test('a settings sub-page expands the sub-items so the current one shows', async ({ page }) => {
    await page.goto('./settings/api-tokens');
    await expect(mainNav(page).getByRole('button', { name: '환경 설정 하위 메뉴' })).toHaveAttribute('aria-expanded', 'true');
    await expect(mainNav(page).getByRole('link', { name: 'API 토큰', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('each settings page opens from the sidebar, which marks only that sub-item as current', async ({ page }) => {
    await page.goto('./settings');
    const settings = mainNav(page).getByRole('link', { name: '환경 설정', exact: true });
    await expect(settings).toHaveAttribute('aria-current', 'page');
    for (const [label, url] of SETTINGS_PAGES) {
      await mainNav(page).getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL(url);
      await expect(mainNav(page).locator('a[aria-current="page"]')).toHaveText(label);
      // 첫 크럼은 여전히 환경 설정이다(담김 관계).
      await expect(crumbs(page).getByRole('listitem').first()).toHaveText('환경 설정');
    }
    await settings.click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(mainNav(page).locator('a[aria-current="page"]')).toHaveText('환경 설정');
  });

  test('a Docker service detail is inside the servers section', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveAttribute('aria-current', 'page');
    await expect(crumbs(page).getByRole('listitem').first()).toHaveText('서버');
  });

  test('a server detail is inside the servers section', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/uptime/uptime_mock_checkout`);
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveAttribute('aria-current', 'page');
    await expect(mainNav(page).locator('a[aria-current="page"]')).toHaveCount(1);
    await expect(crumbs(page).getByRole('listitem').first()).toHaveText('서버');
    await expect(crumbs(page)).toHaveText(/^서버.*edge-host-01.*Checkout API$/);
    await crumbs(page).getByRole('link', { name: '서버', exact: true }).click();
    await expect(page).toHaveURL(/\/servers$/);
  });

  test('the server list leads to all logs, which stays in the servers section', async ({ page }) => {
    await page.goto('./servers');
    await page.getByRole('link', { name: '전체 로그', exact: true }).click();
    await expect(page).toHaveURL(/\/logs$/);
    await expect(page.getByRole('heading', { level: 1, name: '전체 로그' })).toBeVisible();
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveAttribute('aria-current', 'page');
    await expect(crumbs(page)).toHaveText(/^서버.*전체 로그$/);
    // 앱은 서버 화면에서 연결한다.
    await expect(page.getByRole('button', { name: '앱 연결', exact: true })).toHaveCount(0);
  });

  test('all logs adds up to the overview count, shows the server of each app and opens the app in its server', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('link', { name: '오류 로그 · 24시간', exact: true })).toBeVisible();
    const total = (await page.getByRole('region', { name: '요약' }).innerText()).match(/오류 로그[^\n]*\s+([\d,]+)\s*건/)?.[1];
    expect(total).toBeTruthy();
    await page.getByRole('link', { name: '오류 로그 · 24시간', exact: true }).click();
    await expect(page.getByText(`최근 24시간 · 오류 ${total}건`, { exact: true })).toBeVisible();
    const grid = page.getByRole('table', { name: '앱과 컨테이너 표' });
    await expect(grid.locator('a[href*="/containers/"]').first()).toBeVisible();
    await expect(grid.getByRole('columnheader', { name: '24시간 추이' })).toBeVisible();
    const row = grid.locator('tbody tr').filter({ has: page.getByRole('link', { name: 'checkout-api', exact: true }) });
    await expect(row).toContainText('서버 edge-host-01');
    await row.getByRole('link', { name: 'checkout-api', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/apps/observed_mock_checkout\\?tab=logs&range=24h$`));
    await expect(page.getByRole('heading', { level: 1, name: 'checkout-api' })).toBeVisible();
  });

  test('a list opened with 더 보기 is still open after going back', async ({ page }) => {
    await page.goto('./logs');
    const patterns = page.getByRole('table', { name: '자주 발생한 오류·경고' }).locator('tbody');
    await expect(patterns).toHaveCount(5);
    await page.getByRole('button', { name: /^\d+개 더 보기$/ }).click();
    await expect(patterns).not.toHaveCount(5);
    const opened = await patterns.count();
    await patterns.last().getByRole('link').click();
    await expect(page).toHaveURL(/pattern=/);
    await page.goBack();
    await expect(patterns).toHaveCount(opened);
  });

  test('a link that swaps the tab under itself moves the focus into the new tab', async ({ page }) => {
    await page.goto('./alerts?tab=channels');
    await page.getByRole('link', { name: /^실패 \d+/ }).first().press('Enter');
    await expect(page).toHaveURL(/tab=history/);
    await expect(page.getByRole('tabpanel')).toBeFocused();
  });

  test('the other screens are fetched before their menu is pressed', async ({ page }) => {
    const alerts = page.waitForResponse(/\/assets\/AlertsPage-.*\.js/);
    await page.goto('./');
    await alerts;
  });

  test('a trace opened in an app jumps to the same app in the same server', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/logs/observed_mock_orders`);
    await page.getByRole('tabpanel').getByRole('button', { name: '트레이스', exact: true }).first().click();
    const trace = page.getByRole('dialog', { name: '트레이스 상세' });
    await trace.getByRole('button', { name: /^API 요청 \d+건 보기$/ }).click();
    await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/apps/observed_mock_orders\\?tab=requests&traceId=[0-9a-f]+&range=6h#all-requests$`));
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveAttribute('aria-current', 'page');
  });

  test('all logs names the server of each recurring pattern', async ({ page }) => {
    await page.goto('./logs');
    const patterns = page.locator('section', { has: page.getByRole('heading', { name: '자주 발생한 오류·경고' }) });
    const checkout = patterns.getByRole('row').filter({ has: page.getByRole('link', { name: /checkout-api/ }) }).first();
    await expect(checkout).toContainText('서버 edge-host-01');
  });

  test('the command palette finds servers and all logs, not the old menus', async ({ page }) => {
    await page.goto('./alerts');
    await page.getByRole('button', { name: /^검색/ }).click();
    const palette = page.getByRole('dialog', { name: '검색' });
    const input = palette.getByRole('combobox', { name: '검색' });
    await input.fill('서버');
    await expect(palette.getByRole('option', { name: '서버', exact: true })).toBeVisible();
    await input.fill('');
    for (const menu of OLD_MENUS) await expect(palette.getByRole('option', { name: menu, exact: true })).toHaveCount(0);
    await expect(palette.getByRole('option', { name: /^전체 로그/ })).toBeVisible();
    await input.fill('서버');
    await palette.getByRole('option', { name: '서버', exact: true }).click();
    await expect(page).toHaveURL(/\/servers$/);
    await expect(page.getByRole('table', { name: '서버 목록' })).toBeVisible();
  });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the bottom navigation holds overview, servers and alerts, the rest is under more', async ({ page }) => {
    await page.goto('./');
    const bottom = page.getByRole('navigation', { name: '하단 메뉴' });
    await expect(bottom.getByRole('link')).toHaveText([/^개요/, '서버', '알림', '더보기']);
    await bottom.getByRole('link', { name: '서버', exact: true }).click();
    await expect(page).toHaveURL(/\/servers$/);
    await expect(bottom.getByRole('link', { name: '서버', exact: true })).toHaveAttribute('aria-current', 'page');

    await bottom.getByRole('link', { name: '더보기', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: '더보기' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['전체 로그', '버전', '환경 설정']);
    // 환경 설정의 하위 페이지는 사이드바와 같은 순서로 그 아래에 있다.
    const sub = page.getByRole('list', { name: '환경 설정 하위 메뉴' }).getByRole('link');
    await expect(sub).toHaveText(SETTINGS_PAGES.map(([label]) => label));
    await sub.filter({ hasText: '감사 로그' }).click();
    await expect(page).toHaveURL(/\/settings\/audit$/);
    await expect(bottom.getByRole('link', { name: '더보기', exact: true })).toHaveAttribute('aria-current', 'page');
  });
});

// capability-menus.spec.ts를 옮긴 것: Docker 환경만 연결한 설치에서 서버 화면은 비어 있고, Docker 서비스가 끼어들지 않는다(ADR 0007).
test.describe('Docker-only setup', () => {
  test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

  test('the servers section is empty and leaves Docker services out', async ({ page }) => {
    const state = await uptimeFixture(page);
    state.monitors = [];
    state.services = [dockerService()];
    state.responses.set('GET /servers', []);
    // 개발 서버는 /api를 백엔드로 넘기므로 클라이언트 라우팅으로 들어간다.
    await page.goto('./');
    await mainNav(page).getByRole('link', { name: /^서버/ }).click();
    await expect(page.getByRole('heading', { name: '아직 서버가 없습니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Docker API', exact: true })).toHaveCount(0);

    // 서버 목록이 비었거나 불러오지 못해도 머리말에 전체 로그가 있다. 명령 팔레트로도 들어간다.
    await page.getByRole('button', { name: /^검색/ }).first().click();
    await page.getByRole('dialog', { name: '검색' }).getByRole('option', { name: /^전체 로그/ }).click();
    await expect(page.getByRole('heading', { name: '아직 받은 로그가 없습니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Docker API', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '서버 목록 보기', exact: true })).toHaveAttribute('href', /\/servers$/);
  });
});

// 서버 이름은 보조 정보다. 서버 목록을 불러오지 못해도 앱과 그 서버 주소의 링크는 보인다.
test.describe('all logs without server names', () => {
  test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

  test('the sidebar shows unknown server counts when the servers cannot be loaded, and follows the list when it recovers', async ({ page }) => {
    const state = await uptimeFixture(page);
    state.failures.set('GET /servers', 500);
    await page.goto('./servers');
    const states = page.getByRole('navigation', { name: '서버 상태' }).getByRole('link');
    await expect(states).toHaveText(['장애-확인 불가', '확인 필요-확인 불가', '정상-확인 불가', '대기-확인 불가']);
    state.failures.clear();
    await page.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(states.first()).toHaveText(/^장애\d+대$/);
    await expect(mainNav(page).getByRole('link', { name: /^서버/ })).toHaveText('서버2대');
  });

  test('a failed server lookup leaves the app list and its server links', async ({ page }) => {
    const state = await uptimeFixture(page);
    const at = new Date().toISOString();
    state.responses.set('GET /observed-services', [{ id: 'app-1', name: 'billing-api', serverId: 'server-1', signals: ['logs'], isActive: true, logLevelFilter: ['error', 'warn', 'info'], lastSeenAt: at, createdAt: at, updatedAt: at }]);
    state.failures.set('GET /servers', 500);
    await page.goto('./');
    await mainNav(page).getByRole('link', { name: /^서버/ }).click();
    // 서버 목록이 비었거나 불러오지 못해도 머리말에 전체 로그가 있다. 명령 팔레트로도 들어간다.
    await page.getByRole('button', { name: /^검색/ }).first().click();
    await page.getByRole('dialog', { name: '검색' }).getByRole('option', { name: /^전체 로그/ }).click();
    await expect(page.getByRole('heading', { name: '로그를 불러오지 못했습니다' })).toHaveCount(0);
    const link = page.getByRole('table', { name: '앱과 컨테이너 표' }).getByRole('link', { name: 'billing-api', exact: true });
    await expect(link).toHaveAttribute('href', /\/servers\/server-1\/apps\/app-1\?tab=logs&range=24h$/);
    expect(state.requests.some((request) => request.method === 'GET' && request.path === '/servers')).toBe(true);
  });
});
