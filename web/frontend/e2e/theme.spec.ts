import { expect, test } from '@playwright/test';
import { THEMES } from '../src/contexts/themes';

// 테마 8종(tokens.css)과 선택 저장. 기본값은 OS의 라이트/다크를 따르고, 고른 테마는 localStorage에 남는다.
// 선택은 환경 설정의 "화면" 섹션에서만 한다.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`without a saved choice the theme follows the OS ${colorScheme} preference`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
  });
}

test('the sidebar has no theme picker', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: '테마' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '테마' })).toHaveCount(0);
});

test('settings switches every theme by radio and the choice survives a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./settings');
  const picker = page.getByRole('radiogroup', { name: '테마', exact: true });
  await expect(picker.getByRole('radio')).toHaveCount(THEMES.length);
  // body는 background-color를 0.3s 전환하므로 중간값이 잡힌다. 전환되지 않는 토큰 값을 읽는다.
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  const seen = new Set<string>();
  for (const { label, value: theme } of THEMES) {
    // 라디오는 시각적으로 숨겨져 있어 라벨을 누른다.
    await picker.getByText(label, { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(picker.getByRole('radio', { name: label, exact: true })).toBeChecked();
    seen.add(await bg());
  }
  // 테마마다 바탕색이 다르다 — 토큰이 실제로 바뀌었다는 뜻이다.
  expect(seen.size).toBe(THEMES.length);
  // 키보드: 선택된 라디오에서 방향키로 다음 테마(Latte)로 넘어간다.
  await picker.getByText('라이트', { exact: true }).click();
  await picker.getByRole('radio', { name: '라이트', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'latte');
  await picker.getByText('Catppuccin Mocha', { exact: true }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'mocha');
  await expect(picker.getByRole('radio', { name: 'Catppuccin Mocha', exact: true })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('mocha');
});
