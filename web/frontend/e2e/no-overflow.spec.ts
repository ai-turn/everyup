import { expect, test, type Page } from '@playwright/test';

// 스크롤바는 기본으로 생기지 않는다(DESIGN.md §3.9). 주요 화면을 1280px에서, 대표 화면을 390px에서 열고
// 1) 문서가 가로로 넘치지 않는지, 2) 스크롤하도록 표시하지 않은 요소(data-scroll-x / data-scroll-y)가 넘쳐 스크롤되지 않는지 본다.
// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.
const EDGE = 'server_mock_edge_host_01';
const ROUTES = [
  './',
  './servers',
  './servers/new',
  `./servers/${EDGE}`,
  `./servers/${EDGE}/uptime`,
  `./servers/${EDGE}/infrastructure`,
  `./servers/${EDGE}/logs`,
  `./servers/${EDGE}/api`,
  `./servers/${EDGE}/metrics`,
  `./servers/${EDGE}/monitors/uptime_mock_store`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=logs`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=requests`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=metrics`,
  './servers/agent_demo_01',
  './servers/agent_demo_01/containers/shop%3Aapi',
  './logs',
  './alerts?tab=rules',
  './alerts?tab=history',
  './alerts?tab=channels',
  './alerts/channels/new',
  './settings',
  './settings/maintenance',
  './settings/users',
  './settings/users/new',
  './settings/api-tokens',
  './settings/audit',
  `./servers/server_mock_mail_relay/monitors/uptime_mock_smtp`,
];
const DESKTOP = { width: 1280, height: 800 };
// Phone: one smoke test over the representative screens (desktop-first product).
const PHONE = { width: 390, height: 844 };
const PHONE_ROUTES = ['./', './servers', `./servers/${EDGE}`, `./servers/${EDGE}/monitors/uptime_mock_store`, './alerts?tab=rules', './settings'];

/** 넘쳐서 스크롤되는 요소. 스크롤하도록 표시한 축은 뺀다. 허용치는 없다: 서버 상태 탭의 세로 스크롤바는 1px(38 > 37)이었다. */
function overflowing(page: Page) {
  return page.evaluate(() => {
    const name = (el: Element) => {
      const label = el.getAttribute('aria-label') ?? el.id;
      return `${el.tagName.toLowerCase()}${label ? `[${label}]` : ''}.${String(el.className).trim().split(/\s+/).slice(0, 6).join('.')}`;
    };
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) found.push(`document: ${root.scrollWidth} > ${root.clientWidth}`);
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      const style = getComputedStyle(el);
      const scrolls = (value: string) => value === 'auto' || value === 'scroll';
      if (scrolls(style.overflowX) && el.scrollWidth > el.clientWidth && !el.hasAttribute('data-scroll-x')) {
        found.push(`x ${name(el)}: ${el.scrollWidth} > ${el.clientWidth}`);
      }
      if (scrolls(style.overflowY) && el.scrollHeight > el.clientHeight && !el.hasAttribute('data-scroll-y')) {
        found.push(`y ${name(el)}: ${el.scrollHeight} > ${el.clientHeight}`);
      }
    }
    return found;
  });
}

// 서버 추가 패널(밀기)이 열리면 목록이 440px(2xl부터 560px) 줄어든다. 표는 목록 폭에 맞춰 열을 접는다(§4.5). `./servers/new`(폼)는 ROUTES에 있고,
// 여기서는 더 긴 Docker Collector 설치 단계를 연다.

test.describe(`${DESKTOP.width}px server add panel`, () => {
  test.use({ viewport: DESKTOP, colorScheme: 'light' });

  test('the Docker Collector install step has no unplanned scrollbar', async ({ page }) => {
    await page.goto('./servers/new');
    const panel = page.getByRole('dialog', { name: '서버 추가' });
    await panel.getByRole('textbox', { name: '이름' }).fill('cache-01');
    await panel.getByRole('radio', { name: /^Docker Collector 설치/ }).check();
    await panel.getByRole('button', { name: '서버 추가', exact: true }).click();
    await expect(panel.getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
    await expect(page.getByRole('table', { name: '서버 목록' }).getByRole('link', { name: 'cache-01', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => overflowing(page), { timeout: 3000 }).toEqual([]);
  });
});

// 사이드바의 환경 설정 하위 항목은 하위 페이지에서 저절로 펼쳐진다. 펼친 채로도 낮은 노트북 화면(1280×768, 데모 상자 포함)에서 nav가 스크롤하지 않는다(DESIGN.md §3.4).
test.describe('1280x768 sidebar', () => {
  test.use({ viewport: { width: 1280, height: 768 }, colorScheme: 'light' });

  test('the menu with the settings sub-items fits without scrolling', async ({ page }) => {
    await page.goto('./settings/audit');
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    await expect(nav.getByRole('link', { name: '감사 로그', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await nav.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    await expect.poll(() => overflowing(page), { timeout: 3000 }).toEqual([]);
  });
});

async function expectNoOverflow(page: Page, route: string) {
  await page.goto(route);
  // 데이터가 그려진 뒤에 잰다: 제목이 있고, 불러오는 중인 자리(뼈대 SkeletonBase·aria-busy)가 없다.
  await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
  await expect(page.locator('#main-content [data-skeleton], #main-content [aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => overflowing(page), { timeout: 3000, message: route }).toEqual([]);
}

test.describe(`${DESKTOP.width}px`, () => {
  test.use({ viewport: DESKTOP, colorScheme: 'light' });
  for (const route of ROUTES) {
    test(`${route} has no unplanned scrollbar`, async ({ page }) => expectNoOverflow(page, route));
  }
});

test.describe(`${PHONE.width}px`, () => {
  test.use({ viewport: PHONE, colorScheme: 'light' });
  test('representative screens have no unplanned scrollbar', async ({ page }) => {
    for (const route of PHONE_ROUTES) await expectNoOverflow(page, route);
  });
});
