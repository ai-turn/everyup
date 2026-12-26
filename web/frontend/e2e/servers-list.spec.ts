import { expect, test, type Page } from '@playwright/test';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.
const table = (page: Page) => page.getByRole('table', { name: '서버 목록' });
const dataRows = (page: Page) => table(page).locator('tbody tr');
const rowOf = (page: Page, name: string) => dataRows(page).filter({ has: page.getByRole('link', { name, exact: true }) });

async function chooseScenario(page: Page, label: string) {
  await page.getByRole('combobox', { name: '데모 시나리오' }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

test('server list puts the failing server first with its cause', async ({ page }) => {
  await page.goto('./servers');
  await expect(page.getByRole('heading', { level: 1, name: '서버', exact: true })).toBeAttached();
  const first = dataRows(page).first();
  await expect(first.getByRole('link', { name: 'edge-host-01', exact: true })).toBeVisible();
  await expect(first.getByRole('cell').nth(1)).toContainText('장애');
  await expect(first.getByRole('cell').nth(1)).toContainText('응답 없음');

  // 사용률이 경고 기준을 넘은 서버는 확인 필요이고 원인에 그 항목이 보인다.
  await expect(rowOf(page, 'db-primary-01').getByRole('cell').nth(1)).toContainText('확인 필요');
  await expect(rowOf(page, 'db-primary-01').getByRole('cell').nth(1)).toContainText('메모리 84.6%');

  // 대상이 없는 서버는 대기이고, 수치는 0이 아니라 빈 칸이다. 연결 줄(`연결한 대상 없음`)이 까닭을 말하고, 칸에는 화면 낭독기용 글자만 있다.
  const empty = rowOf(page, 'staging-empty');
  await expect(empty.getByRole('cell').nth(1)).toContainText('대기');
  const blank = (cell: ReturnType<Page['locator']>) => cell.locator(':scope > :not(.sr-only)');
  // 열: 서버 | 상태 | 24시간 | 업타임 · 90일 | 오류 로그 | CPU | 메모리 | 디스크(증상이 원인보다 앞, DESIGN.md §4.5).
  await expect(empty.getByRole('cell').nth(5)).toHaveText('미연결');
  await expect(blank(empty.getByRole('cell').nth(5))).toHaveCount(0);
  await expect(empty.getByText('연결 전')).toHaveCount(0);

  // 업타임만 쓰는 서버는 인프라·로그 칸을 비우고 이름 아래에 한 번만 적는다(칸마다 `연결 전` 상자를 두지 않는다).
  const mail = rowOf(page, 'Mail relay');
  await expect(mail.getByRole('cell').first()).toContainText('로그·인프라 미연결');
  await expect(blank(mail.getByRole('cell').nth(5))).toHaveCount(0);

  // Docker 서버의 오류 로그는 `-`(값을 아직 모름)가 아니라 `집계 제외`다: 이 열은 직접 연결한 앱의 로그만 센다(§2.8). 숫자 열에 링크를 두지 않는다.
  const dockerLogs = rowOf(page, 'prod-server').getByRole('cell').nth(4);
  await expect(dockerLogs).toHaveText('집계 제외, Docker Collector 로그는 이 열에 집계하지 않습니다');
  await expect(dockerLogs.getByRole('link')).toHaveCount(0);
  await expect(rowOf(page, 'prod-server').getByText('-', { exact: true })).toHaveCount(0);

  // 그룹은 없다(ADR 0013).
  await expect(first.getByRole('cell').first()).not.toContainText('Production');
});

test('search finds servers by their targets and keeps the query in the address', async ({ page }) => {
  await page.goto('./servers');
  await expect(dataRows(page).first()).toBeVisible();
  // 모니터 Orders PostgreSQL의 주소에만 있는 값이다. 같은 서버의 앱 이름에는 없다.
  await page.getByRole('textbox', { name: '서버, 앱, 모니터 검색' }).fill('orders-db');
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText('batch-host-01');
  await expect(dataRows(page).first()).toContainText('Orders PostgreSQL');
  await expect(page).toHaveURL(/[?&]q=orders-db/);

  await page.getByRole('textbox', { name: '서버, 앱, 모니터 검색' }).fill('no-such-target');
  await expect(page.getByText("검색어 'no-such-target'에 맞는 서버가 없습니다")).toBeVisible();
  await page.getByRole('button', { name: '필터 해제', exact: true }).click();
  await expect(dataRows(page)).toHaveCount(13);
});

test('the search box follows the address when it changes from outside', async ({ page }) => {
  await page.goto('./servers?q=orders-db');
  const search = page.getByRole('textbox', { name: '서버, 앱, 모니터 검색' });
  await expect(search).toHaveValue('orders-db');
  await expect(dataRows(page)).toHaveCount(1);
  // 같은 화면에서 q가 없는 주소로 이동한다(뒤로 가기·링크와 같은 경로).
  await page.evaluate(() => {
    window.history.pushState(null, '', window.location.pathname);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(search).toHaveValue('');
  await expect(dataRows(page)).toHaveCount(13);
});

// 그룹은 없어졌다(ADR 0013). 옛 그룹 필터 주소는 서버를 숨기지 않는다.
test('an old group filter in the address does not hide servers', async ({ page }) => {
  await page.goto('./servers?group=project_mock_backoffice');
  await expect(page.getByRole('combobox', { name: /그룹/ })).toHaveCount(0);
  await expect(dataRows(page)).toHaveCount(13);
});

test('status summary and connection filter narrow the list', async ({ page }) => {
  await page.goto('./servers');
  const chips = page.getByRole('group', { name: '상태 필터' });
  const down = chips.getByRole('button', { name: /장애/ });
  // 칩은 키보드로도 고른다.
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(down).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(down).toHaveAttribute('aria-pressed', 'false');
  await down.click();
  await expect(down).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/[?&]status=error/);
  // 직접 연결한 서버와 Docker 서버(컨테이너 장애)가 함께 나온다.
  await expect(dataRows(page)).toHaveCount(2);
  await expect(dataRows(page).first()).toContainText('edge-host-01');
  await expect(rowOf(page, 'prod-server')).toContainText('payment-worker');
  await down.click();
  await expect(down).toHaveAttribute('aria-pressed', 'false');
  await expect(page).not.toHaveURL(/status=/);
  await expect(dataRows(page)).toHaveCount(13);

  await page.getByRole('combobox', { name: '연결 방식 필터' }).click();
  await page.getByRole('option', { name: 'Docker Collector', exact: true }).click();
  await expect(page).toHaveURL(/[?&]connection=docker/);
  await expect(dataRows(page)).toHaveCount(5);
  // 칩의 개수는 연결 방식과 검색을 따른다(상태 선택은 따르지 않는다).
  await expect(chips.getByRole('button', { name: /장애/ })).toHaveText(/장애\s*1$/);
  // db-primary-01(확인 필요)은 Docker Collector agent_demo_05를 합쳐 Docker 서버이기도 하다.
  await expect(chips.getByRole('button', { name: /확인 필요/ })).toHaveText(/확인 필요\s*2$/);
  await expect(chips.getByRole('button', { name: /정상/ })).toHaveText(/정상\s*1$/);
});

test('the connection filter splits Docker servers from directly connected ones', async ({ page }) => {
  await page.goto('./servers');
  const connection = page.getByRole('combobox', { name: '연결 방식 필터' });
  await connection.click();
  await page.getByRole('option', { name: 'Docker Collector', exact: true }).click();
  await expect(page).toHaveURL(/[?&]connection=docker/);
  await expect(dataRows(page)).toHaveCount(5);
  await expect(rowOf(page, 'edge-host-01')).toHaveCount(0);
  await connection.click();
  await page.getByRole('option', { name: '직접 연결', exact: true }).click();
  await expect(rowOf(page, 'prod-server')).toHaveCount(0);
  await expect(rowOf(page, 'edge-host-01')).toBeVisible();
  // 대상이 없는 서버는 어느 연결 방식도 아니다.
  await expect(rowOf(page, 'staging-empty')).toHaveCount(0);
  await page.getByRole('textbox', { name: '서버, 앱, 모니터 검색' }).fill('no-such-target');
  await page.getByRole('button', { name: '필터 해제', exact: true }).click();
  await expect(page).not.toHaveURL(/connection=/);
  await expect(dataRows(page)).toHaveCount(13);
});

test('partial failure keeps the rows and says what is missing', async ({ page }) => {
  await page.goto('./servers');
  await chooseScenario(page, '부분 수집 실패');
  await expect(page.getByText('일부 정보를 불러오지 못했습니다')).toBeVisible();
  await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible();
  await expect(rowOf(page, 'edge-host-01')).toBeVisible();
  await expect(dataRows(page)).toHaveCount(13);
  // 앱 목록이 실패했으므로 앱만 가진 서버의 오류 로그는 알 수 없다.
  // 앱만 가진 inventory-api는 앱 목록이 빠지면 확인할 수 있는 대상이 없어 대기다. 대상이 없다고 단정하지 않고 까닭을 적는다.
  const inventory = rowOf(page, 'inventory-api');
  await expect(inventory.getByRole('cell').nth(1)).toHaveText('대기앱 확인 불가');
  // 조회에 실패한 칸은 빈 칸(해당 없음)이나 `-`(데이터 없음)와 다른 표시다.
  const failedCell = inventory.getByRole('cell').nth(4);
  await expect(failedCell).toHaveText('확인 불가');
  // 실패 칸은 Tab 지점이라 키보드·터치로도 까닭을 연다(값이 있는 칸은 아니다).
  await expect(failedCell.locator('[tabindex="0"]')).toHaveCount(1);
  await failedCell.locator('[aria-hidden="true"]').first().hover();
  await expect(page.getByRole('tooltip')).toHaveText('확인 불가');
});

test('empty scenario guides adding a server', async ({ page }) => {
  await page.goto('./servers');
  await chooseScenario(page, '설치 직후');
  const empty = page.getByRole('heading', { name: '아직 서버가 없습니다' });
  await expect(empty).toBeVisible();
  // 첫 서버는 안내 바로 아래에서 추가한다. 머리말의 버튼이 이 자리로 옮겨 와 추가 버튼은 여전히 하나다.
  await expect(page.getByRole('link', { name: '서버 추가', exact: true })).toHaveAttribute('href', /\/servers\/new$/);
});

// 연결한 대상이 없는 열은 자리를 차지하지 않는다: Docker만 거르면 업타임 열이 빠지고 원인과 연결 줄이 잘리지 않는다.
test('a column no listed server uses gives its room to the cause', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('./servers');
  await expect(table(page).getByRole('columnheader', { name: '업타임 · 90일' })).toBeVisible();
  await page.goto('./servers?connection=docker');
  await expect(rowOf(page, 'prod-server')).toBeVisible();
  await expect(table(page).getByRole('columnheader')).toHaveText(['서버', '상태', '오류 로그 · 24시간']);
  await expect(rowOf(page, 'prod-server').getByRole('cell').nth(1)).toContainText('payment-worker 응답 없음');
  const cut = await table(page).locator('p.truncate:visible').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth).length);
  expect(cut).toBe(0);
});

// 원인은 상태 열이 있는 폭에서 늘 끝까지 읽힌다: 1280·1366에서 사용률 원인이 사라졌고, 1440·1920에서 긴 원인이 두 줄에서 잘렸다.
test('the status column tells the whole cause at every desktop width', async ({ page }) => {
  await page.goto('./servers');
  for (const width of [1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [server, cause] of [['batch-host-01', 'CPU 76.1%(기준 70%)'], ['db-primary-01', '메모리 84.6%(기준 70%)'], ['prod-server', /payment-worker 응답 없음, .*payment gateway timeout/]] as const) {
      const text = rowOf(page, server).getByRole('cell').nth(1).getByText(cause);
      await expect(text, `${server} at ${width}px`).toBeVisible();
      await expect.poll(() => text.evaluate((el) => el.scrollHeight - el.clientHeight), { message: `${server} cut at ${width}px` }).toBe(0);
    }
  }
});
