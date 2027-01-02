import type { Page } from '@playwright/test';

// 서버의 로그·API 요청·메트릭 탭 맨 위의 범위 줄(DESIGN.md §4.7). 대상이 둘 이상이면 대상 선택기(공용 Select, combobox)가 있다.
// 기본은 `전체`이고 선택지는 `이름 · 앱|컨테이너`다.
export const appScope = (page: Page) => page.locator('[data-app-scope]');
export const logTargetPicker = (page: Page) => appScope(page).getByRole('combobox', { name: '로그 대상', exact: true });
export const requestTargetPicker = (page: Page) => appScope(page).getByRole('combobox', { name: 'API 요청 대상', exact: true });

export async function pickLogTarget(page: Page, name: string) {
  await logTargetPicker(page).click();
  await page.getByRole('option', { name, exact: true }).click();
}

export async function pickRequestTarget(page: Page, name: string) {
  await requestTargetPicker(page).click();
  await page.getByRole('option', { name, exact: true }).click();
}

export const metricTargetPicker = (page: Page) => page.getByRole('combobox', { name: '메트릭 대상' });

export async function pickMetricTarget(page: Page, name: string | RegExp) {
  await metricTargetPicker(page).click();
  await page.getByRole('option', { name, exact: typeof name === 'string' }).click();
}
