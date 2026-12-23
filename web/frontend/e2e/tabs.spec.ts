import { expect, test } from '@playwright/test';

test.describe('shared tabs', () => {
  test('arrow, Home and End keys move focus and selection', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers/shop%3Aapi');
    const tabs = page.getByRole('tablist', { name: '컨테이너 데이터' }).getByRole('tab');
    // 데이터 종류는 서버 탭과 같은 순서다(DESIGN.md §3.11).
    await expect(tabs).toHaveText([/^개요/, /^API 요청/, /^트레이스/, /^로그/, /^메트릭/, /^호스트 인프라/]);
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

});
