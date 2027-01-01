import { expect, test } from '@playwright/test';

// DB 탭에서 느려진 때와 그 쿼리를 찾는 길. 계산은 databases.test.ts가 본다.
test('sorts and opens a query, zooms a chart, and goes back', async ({ page }) => {
  await page.goto('./servers/server_mock_db_primary_01');
  await page.getByRole('link', { name: 'orders-db' }).click();
  await expect(page).toHaveURL(/\/databases\?db=db_mock_orders$/);
  await expect(page.getByRole('heading', { name: '지금 막힌 쿼리 2개' })).toBeVisible();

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
  // 지금 막힌 것은 어느 시간을 보고 있어도 남는다. 사라지면 방금 끈 그래프가 위로 밀린다.
  await expect(page.getByRole('heading', { name: '지금 막힌 쿼리 2개' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/db=db_mock_orders&sort=avg&query=812$/);
  await expect(page.getByRole('heading', { name: '지금 막힌 쿼리 2개' })).toBeVisible();
  await expect(queries.getByText(/customer_email에 인덱스가 있는지/)).toBeVisible();
});

test('a past time keeps what is blocked now up to date and out of the history', async ({ page }) => {
  await page.clock.install();
  const now = Date.now(), at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  await page.goto(`./servers/server_mock_db_primary_01/databases?db=db_mock_orders&from=${at(240)}&to=${at(1)}`);
  const card = page.getByRole('region', { name: '지금 막힌 쿼리' });
  const elapsed = card.getByText(/째 · products 테이블$/);
  await page.clock.runFor(2_000);
  const before = await elapsed.textContent();
  // 범위에 지금 막힌 것과 풀린 것이 모두 들어 있다. 기록에는 풀린 것만 있다.
  await expect(page.getByRole('table', { name: '막힌 쿼리 기록' }).locator('tbody tr')).toHaveCount(1);
  await page.clock.runFor(31_000);
  await expect(elapsed).not.toHaveText(before!);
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
