import { expect, test, type Locator, type Page } from '@playwright/test';

// 그래프의 한 시점(DESIGN.md §4.2). 메트릭의 큰 그래프는 metrics.spec.ts가, 화면별 링크의 대상은 momentTarget.test.ts가 본다.
const plot = (page: Page, title: string) => page.getByRole('group', { name: new RegExp(`^${title} 추이`) }).first();
const moment = (page: Page) => page.locator('[data-moment]');
const link = (page: Page, label: string) => moment(page).getByRole('link', { name: `이 시각의 ${label} 보기` });

async function at(target: Locator, x: number) {
  await expect(target.locator('svg').first()).toBeVisible({ timeout: 15_000 });
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { x: box.width * x, y: box.height / 2 };
}
/** 모든 그래프의 선이 가리키는 시각은 하나다. */
async function sharedTime(page: Page, lines: number) {
  const cursor = page.locator('[data-time-cursor]');
  await expect(cursor).toHaveCount(lines);
  const times = new Set(await cursor.evaluateAll((all) => all.map((line) => Number((line as HTMLElement).dataset.timeCursor))));
  expect(times.size).toBe(1);
  return [...times][0]!;
}
async function expectAround(target: Locator, time: number) {
  const query = new URL((await target.getAttribute('href'))!, 'http://localhost').searchParams;
  const [from, to] = [Date.parse(query.get('from')!), Date.parse(query.get('to')!)];
  expect(from).toBeLessThan(time);
  expect(to).toBeGreaterThanOrEqual(time);
  expect(to - from).toBeLessThan(60 * 60_000);
}

const SCREENS: { name: string; url: string; title: string; x: number; lines: number; links: string[]; href: RegExp }[] = [
  { name: 'infrastructure', url: './servers/agent_demo_01/infrastructure', title: 'CPU', x: 0.6, lines: 4, links: ['컨테이너', '로그', 'API 요청'], href: /\/servers\/agent_demo_01\/logs\?/ },
  { name: 'container infrastructure', url: './servers/agent_demo_01/containers/shop%3Aapi?tab=infra', title: '메모리', x: 0.5, lines: 6, links: ['로그', 'API 요청'], href: /\/containers\/shop%3Aapi\?tab=logs&/ },
  { name: 'database', url: './servers/server_mock_db_primary_01/databases?db=db_mock_orders', title: '디스크 읽기', x: 0.5, lines: 7, links: ['로그'], href: /\/servers\/server_mock_db_primary_01\/logs\?/ },
  { name: 'monitor', url: './servers/server_mock_edge_host_01/monitors/uptime_mock_checkout', title: '체크 응답 시간', x: 0.6, lines: 1, links: ['로그', 'API 요청'], href: /\/apps\/observed_mock_orders\?tab=logs&/ },
  { name: 'incident', url: './incidents/b-1', title: '메모리', x: 0.9, lines: 4, links: ['컨테이너', '로그'], href: /\/servers\/server_mock_db_primary_01\/logs\?/ },
  { name: 'overview', url: './', title: 'Checkout API 체크 응답 시간', x: 0.5, lines: 1, links: ['로그', 'API 요청'], href: /\/apps\/observed_mock_orders\?tab=logs&/ },
];

for (const { name, url, title, x, lines, links, href } of SCREENS) {
  test(`${name}: pressing a moment links to the data of that time`, async ({ page }) => {
    await page.goto(url);
    const target = plot(page, title);
    await target.click({ position: await at(target, x) });
    await expect(moment(page).getByRole('link')).toHaveText(links.map((label) => `이 시각의 ${label} 보기`));
    await expect(link(page, '로그')).toHaveAttribute('href', href);
    const time = await sharedTime(page, lines);
    for (const label of links) await expectAround(link(page, label), time);
    // 상자는 화면 밖으로 나가지 않는다.
    const box = (await moment(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);

    await link(page, '로그').click();
    await expect(page).toHaveURL(/from=[^&]+&to=/);
    await expect(page.getByRole('tab', { selected: true }).or(page.locator('[aria-current="page"]')).filter({ hasText: /^로그/ }).first()).toBeVisible();
  });
}

test('the keyboard reads a chart, pins with Enter and comes back with Escape', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/infrastructure');
  const target = plot(page, '네트워크');
  await at(target, 0.5);
  await target.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(target.locator('[aria-live]')).toContainText(/수신 .+송신 /);
  await page.keyboard.press('Enter');
  await expect(link(page, '로그')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(moment(page)).toHaveCount(0);
  await expect(target).toBeFocused();
});

test('dragging zooms a screen that follows the address, and not the overview', async ({ page }) => {
  const drag = async (target: Locator) => {
    const { y } = await at(target, 0.3);
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + y, { steps: 4 });
    await page.mouse.up();
  };
  await page.goto('./servers/server_mock_db_primary_01/databases?db=db_mock_orders');
  await drag(plot(page, '크기'));
  await expect(page).toHaveURL(/from=[^&]+&to=/);
  await expect(moment(page)).toHaveCount(0);

  await page.goto('./');
  await drag(plot(page, 'Checkout API 체크 응답 시간'));
  await expect(page).not.toHaveURL(/from=/);
});
