import { expect, test } from '@playwright/test';

// DB 탭에서 느려진 때와 그 쿼리를 찾는 길. 계산은 databases.test.ts가 본다.
test('sorts and opens a query, zooms a chart, and goes back', async ({ page }) => {
  await page.goto('./servers/server_mock_db_primary_01');
  await page.getByRole('link', { name: 'orders-db' }).click();
  await expect(page).toHaveURL(/\/databases\?db=db_mock_orders$/);
  await expect(page.getByRole('heading', { name: '막힌 쿼리 2개' })).toBeVisible();

  await page.getByRole('button', { name: /평균 시간/ }).click();
  const queries = page.getByRole('table', { name: '평균 시간이 긴 쿼리' });
  await expect(queries.getByRole('row').nth(1)).toContainText('date_trunc');
  // 줄의 어디를 눌러도 펼쳐진다.
  await queries.getByText('customer_email', { exact: false }).first().click();
  await expect(queries.getByText(/customer_email에 인덱스가 있는지/)).toBeVisible();
  await expect(page).toHaveURL(/sort=avg&query=812/);

  const plot = page.locator('[data-plot*=","]').first();
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page).toHaveURL(/from=.+to=/);
  await expect(page.getByText('초당 쿼리 · 평균')).toBeVisible();
  // 지난 시간에는 지금 막힌 것을 보이지 않는다.
  await expect(page.getByRole('heading', { name: '막힌 쿼리 2개' })).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/db=db_mock_orders&sort=avg&query=812$/);
  await expect(page.getByRole('heading', { name: '막힌 쿼리 2개' })).toBeVisible();
  await expect(queries.getByText(/customer_email에 인덱스가 있는지/)).toBeVisible();
});

test('adds the first DB of a server and keeps the dialog open on its command', async ({ page }) => {
  await page.goto('./servers/server_mock_edge_host_01/databases');
  await page.getByRole('button', { name: 'DB 추가' }).click();
  const dialog = page.getByRole('dialog', { name: 'DB 추가' });
  await expect(dialog.getByRole('radio', { name: /^Redis/ })).toBeChecked();
  await dialog.getByRole('button', { name: '추가', exact: true }).click();
  // 본문이 빈 상태에서 기다리는 화면으로 바뀌어도 창은 명령으로 이어진다.
  await expect(dialog.getByText(/db 'db_mock_added_1' 'redis'/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '연결 명령 복사' })).toBeFocused();
  await dialog.getByRole('button', { name: '닫기' }).last().click();
  await expect(page.getByRole('heading', { name: '첫 값을 기다리는 중입니다' })).toBeVisible();
});

test('adds a DB in a container with the command for its Docker Collector', async ({ page }) => {
  await page.goto('./servers/agent_demo_03/databases');
  await page.getByRole('button', { name: 'DB 추가' }).click();
  const dialog = page.getByRole('dialog', { name: 'DB 추가' });
  await expect(dialog.getByRole('radio', { name: /redis 컨테이너/ })).toBeChecked();
  await dialog.getByRole('button', { name: '추가', exact: true }).click();
  await expect(dialog.getByText(/agents\/database\.sh.* db 'db_mock_added_1' 'redis' 'redis'/)).toBeVisible();
  await dialog.getByRole('button', { name: '닫기' }).last().click();
  await page.getByText('연결 정보').click();
  await expect(page.getByText('redis 컨테이너', { exact: true })).toBeVisible();
});
