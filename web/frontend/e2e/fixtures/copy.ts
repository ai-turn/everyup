import { expect, type Locator } from '@playwright/test';

/** 한 번만 보이는 값을 복사하고 끝난 표시까지 본다. 클립보드 쓰기는 비동기라, 끝나기 전에 창을 닫으면 복사하지 않았다는 확인 창이 뜬다. */
export async function copySecret(button: Locator) {
  await button.click();
  await expect(button.locator('[role="status"]')).toHaveText('복사했습니다');
}
