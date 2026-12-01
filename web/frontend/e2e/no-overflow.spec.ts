import { expect, test, type Page } from '@playwright/test';

// 스크롤바는 기본으로 생기지 않는다(DESIGN.md §3.9). 주요 화면을 표준 뷰포트 네 개에서 열고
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
  `./servers/server_mock_mail_relay/monitors/uptime_mock_smtp`,
  './settings/status-pages/1',
  './status/demo',
];
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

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

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport, colorScheme: 'light' });

    for (const route of ROUTES) {
      test(`${route} has no unplanned scrollbar`, async ({ page }) => {
        await page.goto(route);
        // 데이터가 그려진 뒤에 잰다: 제목이 있고, 불러오는 중인 자리(뼈대 SkeletonBase·aria-busy)가 없다.
        // 장애 모양의 animate-pulse는 뼈대가 아니라서 bg-border로 가른다.
        await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
        await expect(page.locator('#main-content .animate-pulse.bg-border, #main-content [aria-busy="true"]')).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(() => overflowing(page), { timeout: 3000 }).toEqual([]);
      });
    }
  });
}
