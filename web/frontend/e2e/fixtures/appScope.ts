import type { Page } from '@playwright/test';

// 서버의 로그·API 요청·메트릭 탭 맨 위의 앱 범위 줄(DESIGN.md §4.7). 앱이 둘 이상이면 앱 선택(공용 Select, combobox)이 있다.
export const appScope = (page: Page) => page.locator('[data-app-scope]');
export const appPicker = (page: Page) => appScope(page).getByRole('combobox', { name: '앱' });

export async function pickApp(page: Page, name: string | RegExp) {
  await appPicker(page).click();
  await page.getByRole('option', { name }).click();
}

/** 앱 선택의 선택지 글자. 목록을 열어 읽고 닫는다. */
export async function appOptions(page: Page): Promise<string[]> {
  await appPicker(page).click();
  const names = await page.getByRole('option').allInnerTexts();
  await page.keyboard.press('Escape');
  return names.map((name) => name.trim());
}
