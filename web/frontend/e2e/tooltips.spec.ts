import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';

test.describe('shared tooltip interactions', () => {
  test.use({ baseURL: API_URL });
  test.beforeEach(async ({ page }) => { await page.goto('/e2e/fixtures/tooltips.html'); });

  test('hover is delayed, remains hoverable and Escape dismisses without moving focus', async ({ page }) => {
    const trigger = page.getByRole('button', { name: '액션 0', exact: true });
    const hint = page.getByRole('tooltip');
    await trigger.hover();
    await expect(hint).toHaveCount(0);
    await expect(hint).toHaveText('공통 액션 도움말');
    await hint.hover();
    await expect(hint).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(hint).toHaveCount(0);
    await expect(trigger).not.toHaveAttribute('title');
    // Moving the mouse does not reset where Tab starts; after the hover steps Chromium sometimes
    // started after this button and focused the next one. A click on the empty corner starts Tab
    // from the top, before the trigger.
    await page.mouse.click(0, 0);
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await expect(hint).toBeVisible();
    const description = await trigger.getAttribute('aria-describedby');
    expect(description?.split(' ')).toContain('existing-description');
    expect(description?.split(' ')).toContain(await hint.getAttribute('id'));
    await page.keyboard.press('Escape');
    await expect(hint).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-describedby', 'existing-description');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: '액션 1', exact: true })).toBeVisible();
  });

  test('disabled hints, copy feedback and existing input refs work', async ({ page }) => {
    const hint = page.getByRole('tooltip');
    await page.getByRole('button', { name: '비활성 액션', exact: true }).hover();
    await expect(hint).toHaveText('입력 중에는 변경할 수 없습니다');
    await page.getByRole('button', { name: '입력 포커스', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '설정 값', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '값 복사', exact: true }).click();
    await page.mouse.move(0, 0);
    await page.getByRole('button', { name: '값 복사', exact: true }).hover();
    await expect(hint).toHaveText('복사했습니다');
    await expect(page.locator('[title]')).toHaveCount(0);
  });

  test('hints escape clipping, wrap long text and remain inside the viewport in both themes', async ({ page }, testInfo) => {
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 700 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => (document.documentElement.dataset.theme = value), theme);
        const trigger = page.getByRole('button', { name: '화면 가장자리 도움말', exact: true });
        await page.mouse.move(0, 0);
        await trigger.hover();
        const hint = page.getByRole('tooltip');
        await expect(hint).toHaveText('화면 가장자리 도움말');
        const rect = await hint.boundingBox();
        expect(rect!.x).toBeGreaterThanOrEqual(0);
        expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
        expect(rect!.y + rect!.height).toBeLessThanOrEqual(700);
        await page.screenshot({ path: testInfo.outputPath(`tooltip-edge-${width}-${theme}.png`) });
        await page.keyboard.press('Escape');
        await page.getByText('긴 경로 정보', { exact: true }).focus();
        await expect(hint).toContainText('긴 경로 /v1/payments/');
        expect((await hint.boundingBox())!.width).toBeLessThanOrEqual(Math.min(320, width - 16));
        await expect(hint).toBeVisible();
        await page.keyboard.press('Escape');
        await page.getByText('긴 경로 정보', { exact: true }).blur();
      }
    }
  });

  // 아이콘 버튼의 힌트는 이름(aria-label)과 같은 글자다. 설명으로 다시 이으면 낭독기가 같은 말을 두 번 읽었다.
  // 다른 글자의 힌트는 그대로 설명이다(맨 위 시험의 `액션 0`).
  test('a hint that repeats the trigger name is not linked again as its description', async ({ page }) => {
    const icon = page.getByRole('button', { name: '화면 가장자리 도움말' });
    await icon.hover();
    await expect(page.getByRole('tooltip')).toHaveText('화면 가장자리 도움말');
    await expect(icon).not.toHaveAttribute('aria-describedby', /.+/);
  });

  test('overflow hints appear only for truncated text and open by keyboard and touch', async ({ page }) => {
    const hint = page.getByRole('tooltip');
    const cut = page.getByText('payments-gateway-production-ap-northeast-2-primary-01', { exact: true });
    const whole = page.getByText('edge-01', { exact: true });
    const link = page.getByRole('link', { name: 'orders-api-production-01' });
    await expect(cut).toHaveAttribute('tabindex', '0');
    await expect(whole).not.toHaveAttribute('tabindex');
    await expect(link).not.toHaveAttribute('tabindex');
    await whole.hover();
    await page.waitForTimeout(600);
    await expect(hint).toHaveCount(0);
    await cut.focus();
    await expect(hint).toHaveText('payments-gateway-production-ap-northeast-2-primary-01');
    await page.keyboard.press('Escape');
    await link.focus();
    await expect(hint).toHaveText('orders-api-production-01');
    await page.keyboard.press('Escape');
    await link.blur();
    // 터치: hover가 없으므로 탭이 힌트를 열고, 다시 탭하면 닫는다.
    await cut.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
    await cut.dispatchEvent('click', { pointerType: 'touch' });
    await expect(hint).toHaveText('payments-gateway-production-ap-northeast-2-primary-01');
  });

  test('a native modal keeps its tooltip in the top layer and Escape closes the hint first', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: '대화상자 열기', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '설정 대화상자', exact: true });
    await dialog.getByRole('textbox').hover();
    await expect(dialog.getByRole('tooltip')).toHaveText('대화상자 안 도움말');
    await expect.poll(() => dialog.getByRole('tooltip').evaluate(element => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + 2));
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('tooltip-native-dialog.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });
});

test('application hint controls no longer render browser title attributes', async ({ page }) => {
  // 옛 API 요청, 메트릭 화면은 서버 목록과 서버 상세의 탭이 대신한다(서버는 src/mocks/SCENARIOS.md).
  for (const route of ['servers', 'servers/server_mock_edge_host_01/api', 'servers/server_mock_edge_host_01/uptime', 'logs', 'alerts', 'servers/server_mock_db_primary_01/metrics', 'settings']) {
    await page.goto(`./${route}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.locator('[title]')).toHaveCount(0);
  }
});
