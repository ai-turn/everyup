import { expect, test } from '@playwright/test';

// 320px 휴대폰의 첫 화면(2026-12-05 화면 점검). 본문 스크롤 영역은 overflow-x가 잘라 문서 넘침 검사(no-overflow)에 잡히지 않으므로,
// 보이는 글과 조작이 화면 오른쪽 끝 안에 있는지를 직접 잰다.
test.use({ viewport: { width: 320, height: 800 } });

test('every server status tab is on screen without scrolling', async ({ page }) => {
  await page.goto('./servers');
  const tabs = page.getByRole('group', { name: '상태 필터' }).getByRole('button');
  await expect(tabs.first()).toBeVisible();
  for (const tab of await tabs.all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
});

test('a phone server row puts the state word on the name line', async ({ page }) => {
  await page.goto('./servers');
  const row = page.getByRole('table', { name: '서버 목록' }).getByRole('row').filter({ hasText: 'edge-host-01' });
  const name = (await row.getByRole('link', { name: 'edge-host-01', exact: true }).boundingBox())!;
  const state = (await row.getByText('장애', { exact: true }).locator('visible=true').boundingBox())!;
  expect(Math.abs(state.y - name.y)).toBeLessThan(4);
  // 업타임은 띠와 함께 접힌다(§0).
  await expect(row.getByRole('img', { name: /24시간/ }).locator('visible=true')).toHaveCount(1);
});

test('a phone server row does not repeat a usage cause the metrics line already shows', async ({ page }) => {
  await page.goto('./servers');
  const row = page.getByRole('table', { name: '서버 목록' }).getByRole('row').filter({ hasText: 'batch-host-01' });
  await expect(row.getByText('CPU 76.1%').locator('visible=true')).toHaveCount(1);
});

test('overview rows stay inside the screen', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('list', { name: '업타임 모니터' })).toBeVisible();
  const outside = await page.locator('main li').evaluateAll((items) => items
    .map((item) => item.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.right > window.innerWidth + 0.5).length);
  expect(outside).toBe(0);
});
