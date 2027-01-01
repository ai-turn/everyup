import { expect, test, type Page } from '@playwright/test';

// 확인 처리와 반복 알림(팀 기능 4). 데모의 결제 모니터는 attention 시나리오에서 진행 중인 장애가 하나 있고(src/services/mockRouter.ts),
// 확인 상태는 그 탭의 메모리에만 있다.

test.use({ viewport: { width: 1440, height: 900 } });

const MONITOR = './servers/server_mock_edge_host_01/monitors/uptime_mock_checkout';
const header = (page: Page) => page.getByRole('main');
const card = (page: Page) => page.getByRole('region', { name: '장애 현황' });

test('a down monitor says how long, since when and why once: in the outage card', async ({ page }) => {
  await page.goto(MONITOR);
  await expect(card(page).getByText('6분', { exact: true })).toBeVisible();
  await expect(page.locator('[data-chart-label]').getByText('업타임 장애 · 6분')).toBeVisible();
  // 이어진 시간은 카드와 차트의 이름표에만, 시작 시각과 원인은 카드에만 있다(2026-12-25: 한 화면에 네 번까지 나왔다).
  // 갱신 시각과 차트 축도 `분`을 쓰므로 지속 시간은 글자로 정확히 찾는다.
  const main = page.getByRole('main');
  await expect(main.getByText(/(^|· )6분(째|$)/)).toHaveCount(2);
  const started = (await card(page).getByText(/\d{2}:\d{2}:\d{2}부터$/).innerText()).match(/\d{2}:\d{2}:\d{2}/)![0];
  await expect(main.getByText(started.slice(0, 5) + ' 시작')).toHaveCount(0);
  await expect(main.getByText(started)).toHaveCount(1);
  await expect(main.getByText(/시간 초과: 5000ms/)).toHaveCount(1);
  await expect(main.getByText('이번 장애 외에는 90일 동안 기록이 없습니다', { exact: true })).toBeVisible();
  // 아래 줄은 장애로 판정한 때가 아니라 첫 실패 체크의 앞뒤를 같은 길이로 견주고, 칸은 윗줄의 원인·알림과 같은 자리에서 시작한다.
  await expect(card(page).getByText(/^직전 (\d+)분 → 첫 실패 후 \1분$/)).toBeVisible();
  await expect(card(page).locator('dd').filter({ hasText: /^\d+\.\d% → \d+\.\d%$/ })).toHaveCount(3);
  const left = async (label: string) => (await card(page).locator('dt', { hasText: label }).boundingBox())!.x;
  expect(await left('API 오류율')).toBe(await left('원인'));
  expect(await left('CPU')).toBe(await left('알림'));
  await card(page).getByRole('link', { name: '오류 로그' }).click();
  await expect(page).toHaveURL(/range=1h&level=error$/);
});

test('one monitor header action acknowledges the outage and focuses the withdrawal action', async ({ page }) => {
  await page.goto(MONITOR);
  await expect(card(page)).toContainText('담당자없음');
  await expect(card(page)).toContainText('Ops Telegram, #incidents Slack · 10분마다 반복');
  await expect(header(page).getByRole('button', { name: '확인 처리', exact: true })).toHaveCount(1);

  await header(page).getByRole('button', { name: '확인 처리', exact: true }).click();
  await expect(card(page)).toContainText(/담당자데모 관리자\d{2}:\d{2}, EveryUp 화면/);
  await expect(header(page).getByRole('button', { name: '확인 처리', exact: true })).toHaveCount(0);
  await expect(card(page).getByText(/확인 처리로 중지/)).toBeVisible();
  const withdraw = card(page).getByRole('button', { name: '확인 처리 취소', exact: true });
  await expect(withdraw).toBeFocused();
  await withdraw.click();
  await expect(header(page).getByRole('button', { name: '확인 처리', exact: true })).toBeFocused();
  await expect(card(page)).toContainText('담당자없음');
});

test('the outage card unfolds its record: start, the alert sent, then who acknowledged it', async ({ page }) => {
  await page.goto(MONITOR);
  await expect(card(page).getByText('장애 시작')).toHaveCount(0);
  // 버튼은 기록을 받은 뒤에 나온다. 그때부터 펼쳐도 칸이 움직이지 않아야 한다.
  await expect(card(page).getByRole('button', { name: '기록 2건 보기' })).toBeVisible();
  const columns = () => card(page).locator('dt').evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().x));
  const closed = await columns();
  await card(page).getByRole('button', { name: '기록 2건 보기' }).click();
  await expect(card(page).getByRole('button', { name: '기록 접기' })).toBeVisible();
  expect(await columns()).toEqual(closed);
  await expect(card(page).getByText('장애 시작')).toBeVisible();
  await expect(card(page).getByText('알림 발송')).toBeVisible();
  await expect(card(page).getByText(/Ops Telegram, #incidents Slack · 규칙/)).toBeVisible();
  await header(page).getByRole('button', { name: '확인 처리', exact: true }).click();
  await expect(card(page).getByText('데모 관리자가 확인 처리')).toBeVisible();
  await expect(card(page).getByText('EveryUp 화면, 반복 알림 중지')).toBeVisible();
  await expect(card(page).getByText('확인 처리 알림 발송')).toBeVisible();
  await card(page).getByRole('button', { name: '기록 접기' }).click();
  await expect(card(page).getByText('장애 시작')).toHaveCount(0);
});

test('the alert link acknowledges and lands on the monitor', async ({ page }) => {
  // 앱을 한 번 연 뒤 링크 주소로 들어온다(데모의 확인 상태는 새로 불러오면 처음으로 돌아가므로 같은 문서 안에서 이동한다).
  await page.goto('./incidents/1001?ack=1');
  await expect(page).toHaveURL(/\/monitors\/uptime_mock_checkout$/);
  await expect(page.getByRole('status').filter({ hasText: '장애를 확인 처리했습니다. 반복 알림을 중지합니다.' })).toBeVisible();
  await expect(card(page)).toContainText(/담당자데모 관리자\d{2}:\d{2}, 알림 링크/);
});

test('the alert link page shows how it went wrong: the record and the trend', async ({ page }) => {
  await page.goto('./incidents/1001');
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout API' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '이번 장애의 기록' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '체크 응답 시간' })).toBeVisible();
  await expect(page.getByRole('link', { name: '모니터 보기' })).toHaveAttribute('href', /\/monitors\/uptime_mock_checkout\?range=1h$/);
  // 자원 규칙 위반은 그 호스트의 인프라 추이다.
  await page.goto('./incidents/b-1');
  await expect(page.getByText('규칙 메모리 80% 초과')).toBeVisible();
  await expect(page.getByText('확인 필요', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('확인 필요 시작')).toBeVisible();
  await expect(page.getByRole('heading', { name: '이번 장애의 기록' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '호스트 인프라' })).toBeVisible();
  await expect(page.locator('.response-outage')).toHaveCount(4);
  // 띠는 넘은 지표를 말하고, 규칙 이름은 상태 줄에만 있다.
  await expect(page.locator('[data-chart-label]').getByText(/^메모리 기준 초과 · /)).toHaveCount(4);
  await expect(page.getByRole('main').getByText(/메모리 80% 초과/)).toHaveCount(1);
  await page.getByRole('button', { name: '24시간', exact: true }).click();
  await expect(page.getByRole('button', { name: '24시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\/incidents\/[^/?]+\?range=24h$/);
  // 디스크 남은 시간 규칙은 가장 많이 찬 디스크가 아니라 알린 디스크의 사용률이고, 속도를 계산한 6시간을 보인다.
  await page.goto('./incidents/b-3');
  await expect(page.getByRole('button', { name: '6시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-layout-card]').filter({ has: page.getByRole('group', { name: /^디스크 추이/ }) })).toContainText(/마운트 \/data.*약 12시간 뒤 가득 참\(시간당 14\.0\sGB 증가\)현재66\.4%/);
  // API 요청 규칙 위반은 그 앱의 요청 추이와 오류 유형이고, 오류 유형은 그 자리에서 펼쳐지며, 모두 보기가 그 오류로 거른 요청을 연다.
  await page.goto('./incidents/b-2');
  await expect(page.locator('[data-chart-label]').getByText(/기준 초과 · /).first()).toBeVisible();
  await page.getByRole('table', { name: /오류 유형/ }).getByRole('button').first().click();
  // 데모의 실패한 요청은 트레이스까지 이어진다.
  await page.getByRole('table', { name: /최근 요청$/ }).first().getByRole('button', { name: /트레이스 상세 열기, POST 503$/ }).first().click();
  await expect(page.getByRole('dialog', { name: '트레이스 상세' })).toContainText('inventory.internal deadline exceeded');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^요청 \d+건 모두 보기$/ }).first().click();
  await expect(page).toHaveURL(/\/apps\/observed_mock_orders\?tab=requests&range=1h&.*status=/);
  // 거른 목록에서 시작한다. 뒤로·앞으로 가기로 열면 목록으로 끌어 내리지 않는다.
  const heading = page.getByRole('heading', { name: '전체 요청' });
  await expect(heading).toBeFocused();
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(150);
  await page.goBack();
  await expect(page.getByRole('table', { name: /오류 유형/ })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('table', { name: 'API 요청 목록' })).toBeVisible();
  await expect(heading).not.toBeFocused();
});

test('a firing rule and its delivery link to the target and the incident', async ({ page }) => {
  await page.goto('./alerts?tab=rules');
  const rules = page.getByRole('table', { name: '알림 규칙 표' });
  // 발동 중인 규칙이 맨 위이고 최근에 발동한 것부터다: DB → 업타임 장애 → 컨테이너 장애 → 오류율 → 메모리 → 디스크.
  for (const [index, name] of ['DB 확인 필요', 'Checkout API 장애', '컨테이너 장애', 'Order API error rate', '메모리 80% 초과', '디스크가 곧 가득 참'].entries()) {
    await expect(rules.getByRole('row').nth(index + 1)).toContainText(name);
    await expect(rules.getByRole('row').nth(index + 1)).toContainText('발동 중');
  }
  await expect(rules.getByRole('row').nth(7)).not.toContainText('발동 중');
  await expect(rules.getByRole('row').nth(5).getByRole('link', { name: /db-primary-01/ })).toHaveAttribute('href', /\/servers\/[^/]+\/infrastructure$/);

  await page.getByRole('tab', { name: /^발송 이력/ }).click();
  // 채널 여럿에 보낸 알림도 한 줄이다.
  await expect(page.getByRole('table', { name: '발송 이력 표' }).getByRole('row').filter({ hasText: 'Checkout API 장애' })).toContainText(/Ops Telegram\s*#incidents Slack/);
  const incident = page.getByRole('link', { name: '메모리 80% 초과', exact: true }).first();
  await expect(incident).toHaveAttribute('href', /\/incidents\/b-1$/);
  await incident.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/incidents\/b-1$/);

  // DB 규칙의 장애는 그 DB가 선택된 DB 탭으로 이어진다.
  await page.goto('./incidents/b-4');
  await expect(page.getByText(/^막힌 쿼리 2개, \d+분째\(막고 있는 사용자: admin\)$/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'DB 추이' }).getByRole('group', { name: /^접속 수 추이/ })).toBeVisible();
  await page.getByRole('link', { name: 'DB 보기' }).click();
  await expect(page).toHaveURL(/\/databases\?db=db_mock_orders/);
  await expect(page.getByRole('heading', { name: '지금 막힌 쿼리 2개' })).toBeVisible();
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
  await fold.getByRole('switch', { name: '확인 처리할 때까지 다시 보내기' }).click();
  await expect(fold.locator('summary')).toContainText('확인 처리할 때까지 10분마다, 최대 6회');
  await fold.getByLabel('최대 횟수').fill('0');
  await expect(fold.locator('summary')).toContainText('확인 처리할 때까지 10분마다, 횟수 제한 없음');
});

// 로그인 전이나 세션이 끝난 채 연 링크가 로그인 뒤 돌아오는 것은 src/utils/loginReturn.test.ts가 본다. e2e 앱은 데모 모드라 로그인이 없다.
