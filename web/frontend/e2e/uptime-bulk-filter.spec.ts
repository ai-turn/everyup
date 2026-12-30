import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { monitor, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

async function threeMonitors(page: import('@playwright/test').Page) {
  const state = await uptimeFixture(page);
  state.monitors = [
    monitor('up-monitor', { name: 'Up API' }),
    monitor('down-monitor', { name: 'Down API', status: 'unhealthy' }),
    monitor('paused-monitor', { name: 'Paused API', isActive: false, status: 'unknown' }),
  ];
  return state;
}

const rowNames = (page: import('@playwright/test').Page) =>
  page.getByRole('table', { name: '업타임 모니터' }).locator('tbody a[data-row-link]');

test('summary counts filter the list by state and keep it in the URL', async ({ page }) => {
  await threeMonitors(page);
  await page.goto('./servers/server-1/uptime');
  const down = page.getByRole('group', { name: '상태 필터' }).getByRole('button', { name: /장애/ });
  await down.click();
  await expect(down).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/status=down/);
  await expect(rowNames(page)).toHaveText(['Down API']);
  await page.reload();
  await expect(rowNames(page)).toHaveText(['Down API']);
  await down.click();
  await expect(rowNames(page)).toHaveCount(3);
  await expect(page).not.toHaveURL(/status=/);
});

// 일시정지한 모니터가 맨 아래로 내려가면 같은 자리를 다시 눌렀을 때 다른 모니터가 멈췄다.
test('a paused monitor stays in its row and in the filter until the filter changes', async ({ page }) => {
  await threeMonitors(page);
  await page.goto('./servers/server-1/uptime?status=down');
  const chip = (name: RegExp) => page.getByRole('group', { name: '상태 필터' }).getByRole('button', { name });
  await page.getByRole('button', { name: 'Down API 일시정지' }).click();
  await expect(page.getByText('Down API 모니터를 일시정지했습니다')).toBeVisible();
  await expect(chip(/장애/)).toHaveText(/0$/);
  await expect(rowNames(page)).toHaveText(['Down API']);
  await expect(page.getByRole('button', { name: 'Down API 재개' })).toBeEnabled();
  await chip(/장애/).click();
  await expect(rowNames(page)).toHaveText(['Up API', 'Down API', 'Paused API']);
});

test('bulk pause only touches selected active monitors', async ({ page }) => {
  const state = await threeMonitors(page);
  await page.goto('./servers/server-1/uptime?view=card');
  await page.getByRole('checkbox', { name: 'Up API 선택' }).check();
  await page.getByRole('checkbox', { name: 'Paused API 선택' }).check();
  const bar = page.getByRole('region', { name: '선택한 모니터 작업' });
  await expect(bar).toContainText('2개 선택');
  await bar.getByRole('button', { name: '일시정지' }).click();
  await expect(bar).toHaveCount(0);
  const puts = state.requests.filter((request) => request.method === 'PUT');
  expect(puts.map((request) => [request.path, request.body?.isActive])).toEqual([['/services/up-monitor', false]]);
});

test('card bulk delete confirms and only deletes selected monitors visible in the filter', async ({ page }) => {
  const state = await threeMonitors(page);
  await page.goto('./servers/server-1/uptime?view=card');
  await page.getByRole('checkbox', { name: 'Paused API 선택' }).check();
  // Filtered out of view → dropped from the bulk selection.
  await page.getByRole('group', { name: '상태 필터' }).getByRole('button', { name: /장애/ }).click();
  await expect(page.getByRole('region', { name: '선택한 모니터 작업' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Down API 선택' }).check();
  await page.getByRole('region', { name: '선택한 모니터 작업' }).getByRole('button', { name: '삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '모니터 1개를 삭제할까요?' });
  await expect(dialog).toContainText('Down API');
  await dialog.getByRole('button', { name: '모니터 삭제', exact: true }).click();
  await expect.poll(() => state.requests.filter((request) => request.method === 'DELETE').map((request) => request.path)).toEqual(['/services/down-monitor']);
});
