import { expect, test } from '@playwright/test';
import { THEMES } from '../src/contexts/themes';

// 테마 8종(tokens.css)과 선택 저장, 그리고 OS로 돌아가는 `시스템`. 기본값은 OS의 라이트/다크를 따르고, 고른 테마는 localStorage에 남는다.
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
  // 평소에는 지금 테마 이름만 보이고, 줄을 누르면 펼친다.
  const themeRow = page.getByRole('button', { name: /^테마/ });
  await expect(themeRow).toHaveText('테마이 브라우저에만 적용시스템 설정');
  await themeRow.click();
  // 첫 선택지는 `시스템 설정`(OS를 따른다)이고, 고른 적이 없으니 그것이 선택되어 있다.
  await expect(picker.getByRole('radio')).toHaveCount(THEMES.length + 1);
  await expect(picker.getByRole('radio', { name: '시스템 설정', exact: true })).toBeChecked();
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
  await picker.getByText('다크', { exact: true }).click();
  await picker.getByRole('radio', { name: '다크', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'latte');
  await picker.getByText('Catppuccin Mocha', { exact: true }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'mocha');
  await expect(themeRow).toContainText('Catppuccin Mocha');
  await themeRow.click();
  await expect(picker.getByRole('radio', { name: 'Catppuccin Mocha', exact: true })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('mocha');

  // `시스템 설정`은 저장한 선택을 지우고 OS로 돌아간다. OS 설정이 바뀌면 다시 따라간다.
  await picker.getByText('시스템 설정', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(picker.getByRole('radio', { name: '시스템 설정', exact: true })).toBeChecked();
});
