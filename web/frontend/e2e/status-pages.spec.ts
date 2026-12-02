import { expect, test } from '@playwright/test';

// 상태 페이지(목업 §1·§3.2). 데모에는 공개된 페이지 하나(/status/demo, 모니터 셋)가 있다(src/mocks/statusPages.ts).
// 편집은 메모리에만 남아 새로 불러오면 사라지므로, 편집기 흐름과 공개 페이지는 따로 연다.

test('settings opens the only status page straight in the editor, and edits reach the preview', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./settings');
  await page.getByRole('main').getByRole('link', { name: /상태 페이지/ }).click();
  // 페이지가 하나면 목록을 건너뛴다.
  await expect(page).toHaveURL(/\/settings\/status-pages\/1$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Acme 커머스' })).toBeVisible();
  const preview = page.getByRole('img', { name: '공개 페이지 미리보기' });
  await expect(preview.getByText('Powered by')).toBeVisible();

  // 이름은 미리보기에 바로, 저장은 잠깐 뒤에.
  await page.getByLabel('페이지 이름').fill('Acme 상태');
  await expect(preview.getByText('Acme 상태', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /저장됨 \d\d:\d\d/ })).toBeVisible();

  // 고르지 않은 모니터를 체크하면 표시 이름이 EveryUp 안의 이름으로 채워지고, 고친 이름이 미리보기에 나온다.
  const unchecked = page.getByRole('checkbox', { name: / 공개$/ }).and(page.locator(':not(:checked)')).first();
  const label = (await unchecked.getAttribute('aria-label'))!.replace(/ 공개$/, '');
  await unchecked.check();
  const display = page.getByLabel(`${label} 표시 이름`);
  await expect(display).toHaveValue(label);
  await display.fill('새 공개 이름');
  await expect(preview.getByText('새 공개 이름')).toBeVisible();

  // 구역 제목은 맨 위에 생기고 미리보기의 목록 머리가 된다.
  await page.getByRole('button', { name: '구역 제목' }).click();
  await page.getByRole('textbox', { name: '구역 제목' }).first().fill('결제');
  await expect(preview.getByText('결제', { exact: true })).toBeVisible();

  // 손잡이에서 방향키로 순서를 바꾼다.
  const grips = page.getByRole('button', { name: /순서 바꾸기/ });
  const first = await grips.first().getAttribute('aria-label');
  await grips.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(grips.nth(1)).toHaveAttribute('aria-label', first!);
  await expect(grips.nth(1)).toBeFocused();

  // 잘못된 주소는 저장하지 않고 칸 아래에서 말한다.
  await page.getByLabel('주소').fill('Bad slug');
  await expect(page.getByText('저장 안 됨')).toBeVisible();
  await expect(page.getByText(/영문 소문자·숫자·하이픈 1~40자/)).toBeVisible();
  await page.getByLabel('주소').fill('acme');
  await expect(page.getByRole('status').filter({ hasText: /저장됨/ })).toBeVisible();
  await expect(page.getByText(/\/status\/acme · 공개/)).toBeVisible();

  // 배지 조각은 공개 페이지로 링크한다.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: /배지 Markdown 복사/ }).first().click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^\[!\[.+ 상태\]\(http.+\/status\/acme\/badge\/.+\/status\.svg\)\]\(http.+\/status\/acme\) \[!\[.+ 업타임\]/);
});

test('the public page shows the summary, 90 days on a wide screen and 45 on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./status/demo');
  await expect(page.getByRole('heading', { level: 1, name: 'Acme 커머스' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText(/시스템/);
  await expect(page.getByRole('heading', { name: '업타임' })).toBeVisible();
  await expect(page.getByText('90일 전').first()).toBeVisible();
  await expect(page.getByText('Powered by')).toBeVisible();
  // 데모의 주간 점검(상태 페이지 표시)은 다음 회차 한 번만 나온다.
  await expect(page.getByRole('heading', { name: '예정된 점검' })).toBeVisible();
  await expect(page.getByText('주간 재시작', { exact: true })).toHaveCount(1);
  await expect(page).toHaveTitle('Acme 커머스 상태');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('45일 전').first()).toBeVisible();
  await expect(page.getByText('90일 전').first()).toBeHidden();
  // 띠는 좁은 폭에서 앞의 45칸을 숨긴다.
  const bar = page.getByRole('img', { name: /최근 90일 일별 업타임/ }).first();
  await expect(bar.locator('span:visible')).toHaveCount(45);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a page set to the visitor's preference follows ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('./status/demo');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
  });
}

// 미리보기 서버는 /status/*를 되쓰지만 GitHub Pages는 정적이다. 빌드에 들어간 정적 사본을 직접 요청해, 되쓰기 없이도
// /status/demo가 상태 번들로 열리는지 본다(사본이 없으면 미리보기는 앱의 index.html을 돌려준다).
test('the demo build ships /status/demo as a static page for GitHub Pages', async ({ request }) => {
  const res = await request.get('./status/demo/index.html');
  expect(res.status()).toBe(200);
  expect(await res.text()).toMatch(/\/everyup\/demo\/assets\/status-[^"]+\.js/);
});

test('an unknown or unpublished page says it cannot be found', async ({ page }) => {
  await page.goto('./status/nope');
  await expect(page.getByRole('heading', { name: '상태 페이지를 찾을 수 없습니다' })).toBeVisible();
});
