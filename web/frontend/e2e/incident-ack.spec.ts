import { expect, test, type Page } from '@playwright/test';

// 장애 확인과 반복 알림(팀 기능 4). 데모의 결제 모니터는 attention 시나리오에서 진행 중인 장애가 하나 있고(src/services/mockRouter.ts),
// 확인 상태는 그 탭의 메모리에만 있다.

test.use({ viewport: { width: 1440, height: 900 } });

const MONITOR = './servers/server_mock_edge_host_01/monitors/uptime_mock_checkout';
const header = (page: Page) => page.getByRole('main');
const history = (page: Page) => page.locator('table').filter({ has: page.getByRole('columnheader', { name: '확인' }) });

test('one monitor header action acknowledges the outage and focuses the withdrawal action', async ({ page }) => {
  await page.goto(MONITOR);
  await expect(header(page).getByText('맡은 사람 없음').first()).toBeVisible();
  // 반복 알림 상태는 상태 줄이 아니라 접힌 모니터 정보에 있다.
  await header(page).locator('summary', { hasText: '모니터 정보' }).click();
  await expect(header(page).getByText('10분마다, 0/6회 보냄')).toBeVisible();
  await expect(history(page).getByText('맡은 사람 없음')).toBeVisible();
  await expect(header(page).getByRole('button', { name: '장애 확인', exact: true })).toHaveCount(1);

  await header(page).getByRole('button', { name: '장애 확인', exact: true }).click();
  // "데모 관리자"는 받침이 없어 "가"다.
  await expect(header(page).getByText(/^데모 관리자가 \d{2}:\d{2}에 확인$/)).toBeVisible();
  await expect(header(page).getByText('맡은 사람 없음')).toHaveCount(0);
  await expect(header(page).getByText(/확인으로 중지/)).toBeVisible();
  const row = history(page).getByRole('row').filter({ hasText: '장애 진행 중' });
  await expect(row).toContainText('데모 관리자');
  await expect(row).toContainText('화면에서');
  const withdraw = header(page).getByRole('button', { name: '해제', exact: true });
  await expect(withdraw).toBeFocused();
  await withdraw.click();
  await expect(header(page).getByRole('button', { name: '장애 확인', exact: true })).toBeFocused();
  await expect(header(page).getByText('맡은 사람 없음').first()).toBeVisible();
});

test('the open outage shows its record: start, the alert sent, then who acknowledged it', async ({ page }) => {
  await page.goto(MONITOR);
  const record = page.getByRole('region', { name: '이번 장애의 기록' });
  await expect(record.getByText('장애 시작')).toBeVisible();
  await expect(record.getByText('알림 보냄')).toBeVisible();
  await expect(record.getByText(/Ops Telegram, #incidents Slack · 규칙/)).toBeVisible();
  await header(page).getByRole('button', { name: '장애 확인', exact: true }).click();
  await expect(record.getByText('데모 관리자가 확인')).toBeVisible();
  await expect(record.getByText('화면에서, 반복 알림 중지')).toBeVisible();
  await expect(record.getByText('확인 알림 보냄')).toBeVisible();
});

test('the alert link acknowledges and lands on the monitor', async ({ page }) => {
  // 앱을 한 번 연 뒤 링크 주소로 들어온다(데모의 확인 상태는 새로 불러오면 처음으로 돌아가므로 같은 문서 안에서 이동한다).
  await page.goto('./incidents/1001?ack=1');
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);
  await expect(page.getByRole('status').filter({ hasText: '확인했습니다. 반복 알림을 멈춥니다' })).toBeVisible();
  await expect(header(page).getByText(/^데모 관리자가 \d{2}:\d{2}에 확인$/)).toBeVisible();
  await expect(history(page).getByRole('row').filter({ hasText: '장애 진행 중' })).toContainText('알림 링크');
});

test('the alert link page shows how it went wrong: the record and the trend', async ({ page }) => {
  await page.goto('./incidents/1001');
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout API' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '이번 장애의 기록' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '체크 응답 시간' })).toBeVisible();
  await expect(page.getByRole('link', { name: '대상 보기' })).toHaveAttribute('href', /\/monitors\/uptime_mock_checkout\?range=1h$/);
  // 자원 규칙 위반은 그 호스트의 인프라 추세다.
  await page.goto('./incidents/b-1');
  await expect(page.getByText('규칙 메모리 80% 초과')).toBeVisible();
  await expect(page.getByText('확인 필요', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('기준 초과 시작')).toBeVisible();
  await expect(page.getByRole('heading', { name: '이번 장애의 기록' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '호스트 인프라' })).toBeVisible();
  await expect(page.locator('.response-outage')).toHaveCount(4);
  await page.getByRole('button', { name: '24시간', exact: true }).click();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a firing rule and its delivery link to the target and the incident', async ({ page }) => {
  await page.goto('./alerts?tab=rules');
  const rules = page.getByRole('table', { name: '알림 규칙 표' });
  // 발동 중인 규칙이 맨 위이고 최근에 발동한 것부터다: 업타임 다운 → 컨테이너 장애 → 오류율 → 메모리.
  for (const [index, name] of ['Checkout API 다운', '컨테이너 장애', 'Order API error rate', '메모리 80% 초과'].entries()) {
    await expect(rules.getByRole('row').nth(index + 1)).toContainText(name);
    await expect(rules.getByRole('row').nth(index + 1)).toContainText('발동 중');
  }
  await expect(rules.getByRole('row').nth(5)).not.toContainText('발동 중');
  await expect(rules.getByRole('row').nth(4).getByRole('link', { name: /db-primary-01/ })).toHaveAttribute('href', /\/servers\/[^/]+\/infrastructure$/);

  await page.getByRole('tab', { name: /^발송 이력/ }).click();
  const incident = page.getByRole('link', { name: '메모리 80% 초과', exact: true }).first();
  await expect(incident).toHaveAttribute('href', /\/incidents\/b-1$/);
  await incident.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/incidents\/b-1$/);
});

test('an unknown incident link says so', async ({ page }) => {
  await page.goto('./incidents/999?ack=1');
  await expect(page.getByRole('heading', { name: '장애를 찾을 수 없습니다' })).toBeVisible();
  await expect(page.getByRole('link', { name: '발송 이력 보기' })).toHaveAttribute('href', /alerts\?tab=history$/);
});

test('the rule form folds repeat alerts under step 3 with a one-line summary', async ({ page }) => {
  await page.goto('./alerts?tab=rules');
  await page.getByRole('button', { name: '규칙 추가' }).first().click();
  const panel = page.getByRole('dialog', { name: '알림 규칙 추가' });
  const fold = panel.locator('details').filter({ hasText: '반복 알림' });
  await expect(fold.locator('summary')).toContainText('끔');
  await fold.locator('summary').click();
  await fold.getByRole('switch', { name: '확인될 때까지 다시 보내기' }).click();
  await expect(fold.locator('summary')).toContainText('확인할 때까지 10분마다, 최대 6회');
  await fold.getByLabel('최대 횟수').fill('0');
  await expect(fold.locator('summary')).toContainText('확인할 때까지 10분마다, 복구될 때까지');
});

// 로그인 전이나 세션이 끝난 채 연 링크가 로그인 뒤 돌아오는 것은 src/utils/loginReturn.test.ts가 본다. e2e 앱은 데모 모드라 로그인이 없다.
