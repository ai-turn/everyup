import { expect, test } from '@playwright/test';

// 누를 수 있는 곳(DESIGN.md §3.6): 개요의 수치 카드와 발송 이력의 행은 보이는 전체가 한 곳으로 간다.
test('each overview figure leads to what it counts', async ({ page }) => {
  const summary = page.getByRole('region', { name: '요약' });
  for (const [label, url] of [['진행 중 장애', /\/servers\?status=error$/], ['최저 업타임 · 90일', /\/servers\/[^/]+\/monitors\/[^/]+$/], ['오류 로그 · 24시간', /\/logs$/]] as const) {
    await page.goto('./');
    const card = summary.locator('[data-layout-card]').filter({ has: page.getByRole('link', { name: label, exact: true }) });
    // 라벨이 아니라 카드의 오른쪽 아래 빈 자리를 누른다.
    const box = (await card.boundingBox())!;
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
    await expect(page).toHaveURL(url);
  }
});

test('a figure with nothing behind it is not a link', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('everyup_demo_scenario', 'normal'));
  await page.goto('./');
  const summary = page.getByRole('region', { name: '요약' });
  await expect(summary).toContainText('진행 중 장애0건');
  await expect(summary.getByRole('link', { name: '진행 중 장애' })).toHaveCount(0);
});

test('a sent alert leads to its outage, its container or its metric at that time', async ({ page }) => {
  const row = (text: string) => page.getByRole('table', { name: '발송 이력 표' }).getByRole('row').filter({ hasText: text }).first();
  const open = async (text: string) => {
    await page.goto('./alerts?tab=history');
    await row(text).getByRole('time').click();
  };
  await open('시간 초과: 5000ms');
  await expect(page).toHaveURL(/\/incidents\/1001$/);

  await open('컨테이너 상태가 비정상입니다');
  await expect(page).toHaveURL(/\/containers\/shop%3Apayment-worker\?range=1h$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('payment-worker');

  // 이 앱에서 처음부터 크게 보이는 메트릭은 기준을 넘은 메모리다. 링크가 고른 메트릭이 그 자리에 온다.
  await open('queue.messages.pending 값이 104건입니다');
  await expect(page).toHaveURL(/tab=metrics&metric=queue\.messages\.pending&metricUnit=.+&range=6h$/);
  await expect(page.getByRole('tabpanel').getByRole('heading', { name: '대기 중인 메시지' })).toBeVisible();

  // 장애로 가는 행의 대상 이름은 알린 시각의 대상 화면으로 간다.
  await page.goto('./alerts?tab=history');
  await row('최근 5분의 오류율이').getByRole('link', { name: /orders-api/ }).click();
  await expect(page).toHaveURL(/\/apps\/observed_mock_orders\?tab=requests&range=1h$/);
});
