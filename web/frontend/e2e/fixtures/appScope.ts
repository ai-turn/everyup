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

// 서버의 로그 탭은 앱과 컨테이너를 함께 고른다. 기본은 `전체`이고 선택지는 `이름 · 앱|컨테이너`다.
export const logTargetPicker = (page: Page) => appScope(page).getByRole('combobox', { name: '로그 대상' });

export async function pickLogTarget(page: Page, name: string) {
  await logTargetPicker(page).click();
  await page.getByRole('option', { name, exact: true }).click();
}

// 서버 메트릭 탭은 앱 선택 대신 대상 선택(공용 Select, 기본 `전체`, 선택지는 `이름 · 앱|컨테이너`)이다.
export const metricTargetPicker = (page: Page) => page.getByRole('combobox', { name: '메트릭 대상' });

export async function pickMetricTarget(page: Page, name: string | RegExp) {
  await metricTargetPicker(page).click();
  await page.getByRole('option', { name, exact: typeof name === 'string' }).click();
}
