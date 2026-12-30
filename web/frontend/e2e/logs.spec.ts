import { expect, test } from '@playwright/test';

test.describe('logs page', () => {
  test('lists apps and containers and a recurring error opens its own logs', async ({ page }) => {
    await page.goto('./logs?view=card');

    const cards = page.locator('section', { has: page.getByRole('heading', { name: '앱과 컨테이너', exact: true }) }).getByRole('link');
    await expect(cards.filter({ hasText: 'checkout-api' })).toContainText('Connection timeout to upstream service: auth.internal:8080 after 5000ms');
    // 개요의 `오류 로그`와 수가 같도록 컨테이너도 함께 보인다.
    await expect(cards.filter({ hasText: 'payment-worker' })).toHaveAttribute('href', /\/containers\/shop%3Apayment-worker\?tab=logs&range=24h$/);

    // 반복 패턴은 상위 5개만 먼저 보인다 — 이 패턴은 그 아래라 펼친다.
    const pattern = page.getByRole('table', { name: '자주 발생한 오류·경고' }).getByRole('row').filter({ hasText: 'Connection timeout to upstream service' });
    await expect(pattern).toHaveCount(0);
    await page.getByRole('button', { name: /개 더 보기$/ }).click();
    await expect(pattern.getByRole('cell', { name: '3회' })).toBeVisible();
    await pattern.getByRole('link', { name: /Connection timeout to upstream service/ }).click();
    await expect(page).toHaveURL(/\/servers\/server_mock_edge_host_01\/apps\/observed_mock_checkout\?tab=logs&range=24h&pattern=/);
    await expect(page.getByRole('button', { name: '선택한 패턴만' })).toBeVisible();

    await page.getByRole('button', { name: '선택한 패턴만' }).click();
    await expect(page).not.toHaveURL(/pattern=/);
  });
});
