import { expect, test } from '@playwright/test';

test.describe('shared tabs', () => {
  test('arrow, Home and End keys move focus and selection', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
    const tabs = page.getByRole('tablist', { name: '컨테이너 데이터' }).getByRole('tab');
    await expect(tabs).toHaveCount(6);
    const last = tabs.nth(5);

    await tabs.first().click();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'false');

    await page.keyboard.press('End');
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeFocused();

    // 끝에서 오른쪽으로 가면 처음으로 돌아간다.
    await page.keyboard.press('ArrowRight');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.first()).toBeFocused();

    await page.keyboard.press('ArrowLeft');
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeFocused();

    await page.keyboard.press('Home');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.first()).toBeFocused();
  });

  test('only the selected tab is in the tab order', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
    const tabs = page.getByRole('tablist', { name: '컨테이너 데이터' }).getByRole('tab');
    await tabs.nth(2).click();

    await expect(tabs.nth(2)).toHaveAttribute('tabindex', '0');
    for (const index of [0, 1, 3, 4, 5]) {
      await expect(tabs.nth(index)).toHaveAttribute('tabindex', '-1');
      // 그리지 않은 패널을 가리키지 않는다.
      await expect(tabs.nth(index)).not.toHaveAttribute('aria-controls');
    }
    // 패널은 선택된 탭과 연결된다.
    const panelId = await tabs.nth(2).getAttribute('aria-controls');
    await expect(page.locator(`[id="${panelId}"]`)).toHaveAttribute('role', 'tabpanel');
  });

  test('a narrow tab strip shows where more tabs are, and a revealed tab leaves its neighbour peeking', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('./servers/server_mock_edge_host_01/infrastructure');
    const list = page.getByRole('tablist', { name: '서버 기능' });
    await expect(list).toBeVisible();
    // 첫 탭의 글자는 서버 이름(h1)과 같은 세로선에 선다(탭 px-4만큼 줄을 펼친다).
    const h1 = await page.getByRole('heading', { level: 1 }).boundingBox();
    const first = await list.getByRole('tab').first().evaluate((tab) => {
      const range = document.createRange();
      range.selectNodeContents(tab.firstChild!);
      return range.getBoundingClientRect().left;
    });
    expect(Math.abs(first - h1!.x)).toBeLessThanOrEqual(1);

    // 오른쪽에 탭이 더 있으면 꺾쇠가 보인다.
    const more = list.locator('xpath=..').locator('svg.lucide-chevron-right');
    await expect(more).toBeVisible();

    // 마지막 탭을 고르면 앞 탭이 32px 엿보이고, 오른쪽 꺾쇠는 사라지고 왼쪽 꺾쇠가 생긴다.
    await list.getByRole('tab', { name: /메트릭/ }).click();
    await expect(more).toHaveCount(0);
    await expect(list.locator('xpath=..').locator('svg.lucide-chevron-left')).toBeVisible();
    const scrolled = await list.evaluate((el) => el.scrollLeft);
    expect(scrolled).toBeGreaterThan(0);
  });
});
