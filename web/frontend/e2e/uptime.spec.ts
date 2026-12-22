import { expect, test } from '@playwright/test';

test('uptime response chart shows realistic samples, an outage and keyboard tooltips', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_store');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: '체크 응답 시간', exact: true }) });
  // 기간은 머리말의 기간 선택이 정한다(대상 상세의 틀).
  await expect(page.getByRole('group', { name: '기간' }).getByRole('button', { name: '6시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.recharts-line:not(.chart-hero-glow) .recharts-line-curve')).toBeVisible();
  await expect(card.locator('.response-outage')).toHaveCount(1);
  // 장애가 있으면 실패 수가 왼쪽 큰 수치이고, 성공한 응답 평균과 p95가 그 오른쪽이다(실패 왼쪽, 지연 오른쪽).
  const terms = card.locator('[data-response-average] dt');
  await expect(terms).toHaveText([/^체크 [\d,]+회 중 실패$/, '성공한 응답 평균', 'p95']);
  await expect(card.locator('[data-response-failed]')).toHaveText('17');
  await expect(card.locator('[data-response-average] dd').nth(1)).toContainText('ms');
  const plot = card.getByRole('application', { name: /체크 응답 시간 추이/ });
  await plot.focus(); await plot.press('ArrowRight');
  await expect(card.locator('[data-response-tooltip]')).toContainText('평균 응답');
  await expect(page.getByRole('heading', { name: '장애 이력', exact: true })).toBeVisible();
});

test('24-hour response chart shows the full p95 line label', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./servers/server_mock_edge_host_01/monitors/uptime_mock_checkout?range=24h');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: '체크 응답 시간', exact: true }) });
  const label = card.locator('[data-chart-label] > span').filter({ hasText: /^p95$/ });
  await expect(label).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const width = await label.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return { available: element.getBoundingClientRect().width, required: text.getBoundingClientRect().width };
  });
  expect(width.available).toBeGreaterThanOrEqual(width.required);
});
