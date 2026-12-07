import { expect, test } from '@playwright/test';

test('visitor can explore service-specific telemetry', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  // 앱은 자기 페이지가 있고 그 h1이 앱 이름이다(옛 서버 탭 주소는 넘어간다). 서버는 src/mocks/SCENARIOS.md를 따른다.
  await page.goto('./servers/server_mock_edge_host_01/logs/observed_mock_orders');
  await expect(page.getByRole('heading', { level: 1, name: 'orders-api' })).toBeVisible();
  await expect(page.getByText('orders-api: inventory.internal deadline exceeded after 1032ms', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Checkout session created', { exact: false })).toHaveCount(0);
  await page.goto('./servers/server_mock_inventory_api/api');
  await page.getByRole('table', { name: 'API 요청을 보내는 앱' }).getByRole('link', { name: 'inventory-api' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'inventory-api' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^\/v1\/inventory\/4200 트레이스 상세 열기, POST 200$/ })).toBeVisible();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await expect(page.getByText('48건 중 26~48', { exact: true })).toBeVisible();
  await page.goto('./servers/server_mock_staging_host_01/monitors/uptime_mock_docs');
  await expect(page.getByRole('heading', { level: 1, name: 'Documentation' })).toBeVisible();
  expect(errors).toEqual([]);
});
