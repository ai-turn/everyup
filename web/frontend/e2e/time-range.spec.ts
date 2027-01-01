import { expect, test, type Page } from '@playwright/test';

// 시간 고르기(DESIGN.md §4.16): 끌어서 확대하기, 달력, 주소. 계산은 timeRange.test.ts가 본다.
const HOST = './servers/server_mock_edge_host_01';
const plot = (page: Page) => page.locator('[data-plot*=","]').first();
const range = (page: Page) => page.getByRole('group', { name: '기간' });
/** 그래프의 가로 30%에서 60%까지 끈다. 놓지는 않는다. */
async function drag(page: Page) {
  const box = (await plot(page).boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.3, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 4 });
}

test('dragging a chart zooms every chart, follows to another tab, and goes back', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure`);
  await expect(plot(page)).toBeVisible();
  await drag(page);
  // 함께 놓인 그래프에도 띠가 있고, Esc는 취소한다.
  await expect(page.locator('[data-zoom-band]')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('[data-zoom-band]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/from=/);

  await drag(page);
  await page.mouse.up();
  await expect(page).toHaveURL(/from=[^&]+Z&to=[^&]+Z/);
  await expect(page.getByRole('banner').getByText('지난 시간 보는 중')).toBeVisible();
  await expect(page.getByRole('switch', { name: '자동 갱신' })).not.toBeChecked();
  const zoomed = new URL(page.url()).search;

  await page.getByRole('tab', { name: /^로그/ }).or(page.getByRole('link', { name: /^로그/ })).first().click();
  await expect(page).toHaveURL(/\/logs/);
  expect(new URL(page.url()).searchParams.get('from')).toBe(new URLSearchParams(zoomed).get('from'));
  await page.goBack();
  await expect(page).toHaveURL(/\/infrastructure\?from=/);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(range(page).getByRole('button', { name: '6시간' })).toHaveAttribute('aria-pressed', 'true');
});

test('the calendar picks a past time and says why a wrong one does not apply', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure`);
  await page.getByRole('button', { name: '다른 시간 고르기' }).click();
  const calendar = page.getByRole('dialog', { name: '기간 고르기' });
  await calendar.getByLabel('시작').fill('2026-12-05T21:30');
  await calendar.getByLabel('끝').fill('2026-12-05T21:00');
  await calendar.getByRole('button', { name: '적용' }).click();
  await expect(calendar.getByRole('alert')).toHaveText('끝은 시작보다 늦어야 합니다');
  await calendar.getByLabel('끝').fill('2026-12-05T22:20');
  await calendar.getByRole('button', { name: '적용' }).click();
  await expect(calendar).toHaveCount(0);
  await expect(page.getByRole('button', { name: /12월 5일 21:30 ~ 22:20, 다른 시간 고르기/ })).toBeVisible();
  // 옮기는 길이는 보고 있는 길이다.
  await page.getByRole('button', { name: '이전 50분' }).click();
  await expect(page.getByRole('button', { name: /12월 5일 20:40 ~ 21:30/ })).toBeVisible();
});

test('a link to a past time opens that time, and turning on auto refresh returns to now', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure?from=2026-12-05T12:30:00Z&to=2026-12-05T13:20:00Z`);
  const cpu = page.locator('section, article, div').filter({ has: page.getByRole('heading', { name: 'CPU' }) }).last();
  await expect(cpu).toBeVisible();
  await expect(page.getByRole('banner').getByText('지난 시간 보는 중')).toBeVisible();
  // 지금 값은 없다.
  await expect(page.locator('main').getByText('현재', { exact: true })).toHaveCount(0);
  await page.getByRole('switch', { name: '자동 갱신' }).click();
  await expect(page).toHaveURL(/range=50m/);
  await expect(page.locator('main').getByText('현재', { exact: true }).first()).toBeVisible();
});

test('a press picks one interval and a drag zooms', async ({ page }) => {
  await page.goto(`${HOST}/api`);
  await expect(plot(page)).toBeVisible();
  const box = (await plot(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
  await expect(page).toHaveURL(/[?&]at=\d+/);
  await expect(page).not.toHaveURL(/from=/);
  await drag(page);
  await page.mouse.up();
  await expect(page).toHaveURL(/from=/);
  await expect(page).not.toHaveURL(/[?&]at=/);
});
