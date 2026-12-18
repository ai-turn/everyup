import { expect, test, type Page } from '@playwright/test';

// 잘림 시스템(DESIGN.md §4.5 열 역할, §7 툴팁). 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.

/** 표 칸 밖으로 그려진 글자. 칸은 overflow: visible이라 넘침 검사(no-overflow.spec)로는 잡히지 않는다. */
function spilledCells(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('td')].flatMap((td) => {
    const cell = td.getBoundingClientRect();
    if (!cell.width) return [];
    const spill = [...td.querySelectorAll('*')].find((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && (box.right > cell.right + 1 || box.left < cell.left - 1);
    });
    return spill ? [`${td.cellIndex}: ${spill.textContent?.slice(0, 30)}`] : [];
  }));
}

/** 말줄임된 글자 가운데 키보드로 닿을 수 없는 것(자기 Tab 지점도, 감싼 링크·버튼도 없다). */
function unreachableTruncation(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#main-content *')].flatMap((el) => {
    const style = getComputedStyle(el);
    if (style.textOverflow !== 'ellipsis' && style.webkitLineClamp === 'none') return [];
    if (!el.getBoundingClientRect().width || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)) return [];
    return el.tabIndex >= 0 || el.closest('a[href], button') ? [] : [el.textContent?.slice(0, 40) ?? ''];
  }));
}

async function settle(page: Page, route: string) {
  await page.goto(route);
  await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
  await expect(page.locator('#main-content [data-skeleton], #main-content [aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('320px', () => {
  test.use({ viewport: { width: 320, height: 800 }, colorScheme: 'light' });

  for (const route of ['./servers', './servers/server_mock_edge_host_01', './servers/agent_demo_01', './settings/users', './settings/api-tokens', './settings/audit']) {
    test(`${route}: cells do not overlap and truncated text stays reachable`, async ({ page }) => {
      await settle(page, route);
      await expect.poll(() => spilledCells(page), { timeout: 3000 }).toEqual([]);
      expect(await unreachableTruncation(page)).toEqual([]);
    });
  }

  test('the server list keeps the uptime strip and figure under the name', async ({ page }) => {
    await settle(page, './servers');
    const row = page.getByRole('table', { name: '서버 목록' }).getByRole('row').filter({ hasText: 'edge-host-01' });
    await expect(row.getByRole('img', { name: /24시간/ })).toBeVisible();
    await expect(row.getByText(/^업타임 \d+\.\d{2}%$/)).toBeVisible();
  });

  test('the server name is never cut in the detail header', async ({ page }) => {
    await settle(page, './servers/agent_demo_02');
    const title = page.getByRole('heading', { level: 1, name: 'staging-api' });
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis')).toBe(true);
  });
});

test.describe('1280px', () => {
  test.use({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });

  // 업타임은 마지막으로 숨는 수치 열이다(DESIGN.md §0 업타임은 늘 보인다). 1280(목록 약 1000px)에서는 디스크가 먼저 접힌다.
  test('the uptime column outlasts disk', async ({ page }) => {
    await settle(page, './servers');
    const table = page.getByRole('table', { name: '서버 목록' });
    await expect(table.getByRole('columnheader', { name: '업타임 · 24시간' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: '디스크' })).toBeHidden();
  });

  // 기준선의 이름은 선 위 HTML 이름표다(곡선을 피해 자리를 고른다). recharts 라벨(SVG 글자)은 곡선에 덮여 쓰지 않는다.
  test('chart threshold names sit on their line as HTML labels', async ({ page }) => {
    await settle(page, './servers/server_mock_edge_host_01');
    await expect(page.locator('.recharts-reference-line text')).toHaveCount(0);
    // 바깥 섹션(인프라)도 CPU 제목을 품으므로 가장 안쪽인 카드를 고른다.
    const cpu = page.locator('section').filter({ has: page.getByRole('heading', { name: 'CPU', exact: true }) }).last();
    await expect(cpu.getByText('확인 필요 70%')).toBeVisible();
  });
});

test.describe('768px touch', () => {
  test.use({ viewport: { width: 768, height: 900 }, colorScheme: 'light', hasTouch: true, isMobile: true });

  // 터치에는 hover가 없다. 잘린 원인을 탭하면 힌트가 열리고, 같은 탭이 행 링크로 넘어가 서버 화면을 열지 않는다.
  // 태블릿 폭이다: 휴대폰에서는 원인이 이름 칸의 전체 폭을 써서 두 줄 안에 들어가고(잘리지 않으면 힌트도 없다), 좁은 상태 칸은 태블릿부터 있다.
  test('tapping a clamped cause opens its hint instead of the row', async ({ page }) => {
    await settle(page, './servers');
    const cause = page.getByRole('table', { name: '서버 목록' }).locator('p[tabindex="0"]').first();
    const text = await cause.textContent();
    await cause.tap();
    await expect(page.getByRole('tooltip')).toHaveText(text!);
    await expect(page).toHaveURL(/\/servers$/);
  });
});
