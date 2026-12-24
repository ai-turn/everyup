import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';

// 환경 설정 첫 화면: 평소에는 값만 보이고, 줄을 펼쳐 바꾸고 저장한다. 결과·실패·대기는 그 줄이 말한다.
test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

const SETTINGS = {
  alerts: { consecutiveFailures: 5, ackNotify: true },
  retention: { metrics: '30d', logs: '14d', auditDays: 365 },
  system: { collectInterval: 45, runningCollectInterval: 45 },
};
const REFUSED = { status: 500, json: { success: false, error: { code: 'INTERNAL_ERROR' } } };

/** `fail.get`·`fail.put`을 켜면 그 요청이 실패한다. `puts`는 보낸 본문이다. */
async function open(page: Page, { role = 'admin', admins }: { role?: string; admins?: string[] } = {}, fail = { get: false, put: false }) {
  const puts: unknown[] = [];
  await page.addInitScript((user) => localStorage.setItem('everyup_user', JSON.stringify(user)), { user_id: 1, username: 'admin', role, admins });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path !== '/settings') { await route.fulfill({ json: { success: true, data: [] } }); return; }
    const put = route.request().method() === 'PUT';
    if (put) puts.push(route.request().postDataJSON());
    if (put ? fail.put : fail.get) await route.fulfill(REFUSED);
    else await route.fulfill({ json: { success: true, data: SETTINGS } });
  });
  await page.goto('./settings');
  return { puts, fail };
}
const row = (page: Page, name: RegExp) => page.locator('#main-content').getByRole('button', { name });
const discard = (page: Page) => page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' });

// 설정 조회가 실패한 채 기본값 조작부를 그리면, 클릭 한 번이 옆 설정까지 기본값으로 덮어썼다(로그 보존 30일 → 3일).
test('settings that failed to load cannot be changed, and a change sends only that field', async ({ page }) => {
  const { puts, fail } = await open(page, {}, { get: true, put: false });
  const alert = page.getByRole('alert').filter({ hasText: '설정을 불러오지 못했습니다' });
  await expect(alert).toBeVisible();
  await expect(page.getByText('업타임 체크 기록')).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);
  // 내 계정은 서버 설정과 무관해 그대로 쓴다.
  await expect(page.getByRole('button', { name: '비밀번호 변경' })).toBeVisible();

  fail.get = false;
  await alert.getByRole('button', { name: '다시 시도' }).click();
  await row(page, /^업타임 체크 기록 30일$/).click();
  await page.getByRole('group', { name: '업타임 체크 기록 보존 기간' }).getByRole('button', { name: '90일' }).click();
  expect(puts).toEqual([]);
  await page.getByRole('button', { name: '저장', exact: true }).click();

  // 저장하면 접히고, 줄이 새 값을 말하고, 포커스가 그 줄로 돌아온다. 저장 키는 예전 그대로 metrics다.
  await expect(row(page, /^업타임 체크 기록 90일$/)).toBeFocused();
  await expect(row(page, /^업타임 체크 기록/)).toHaveAttribute('aria-expanded', 'false');
  await expect(row(page, /^업타임 체크 기록/)).toContainText('저장됨');
  await expect(page.getByRole('status').filter({ hasText: '저장했습니다: 업타임 체크 기록 보존 기간 90일' })).toHaveCount(1);
  expect(puts).toEqual([{ retention: { metrics: '90d' } }]);
});

// 보존 기간을 줄이면 그보다 오래된 데이터가 다음 정리에서 지워진다. 저장 전에 무엇이 지워지는지 말하고 버튼이 결과를 말한다(DESIGN.md §6).
test('shortening a retention period says what is deleted before it saves; cancelling keeps the value', async ({ page }) => {
  const { puts } = await open(page);
  await row(page, /^감사 로그 1년$/).click();
  await page.getByRole('group', { name: '감사 로그 보존 기간' }).getByRole('button', { name: '90일' }).click();
  await expect(page.getByRole('paragraph').filter({ hasText: '90일보다 오래된 감사 로그는 서버 시간으로 다음 자정에 삭제되고 되돌릴 수 없습니다.' }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: '저장', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '취소' }).click();
  await expect(row(page, /^감사 로그 1년$/)).toBeFocused();
  expect(puts).toEqual([]);

  await row(page, /^감사 로그 1년$/).click();
  await page.getByRole('group', { name: '감사 로그 보존 기간' }).getByRole('button', { name: '90일' }).click();
  await page.getByRole('button', { name: '90일로 줄이기' }).click();
  await expect(row(page, /^감사 로그 90일$/)).toBeVisible();
  expect(puts).toEqual([{ retention: { auditDays: 90 } }]);
});

test('only one row is open, and an unsaved choice is not dropped without asking', async ({ page }) => {
  const { puts } = await open(page);
  // config.json이나 환경변수로 넣은 목록 밖의 값도 선택지에 있다.
  await row(page, /^로그 14일$/).click();
  const logs = page.getByRole('group', { name: '로그 보존 기간', exact: true });
  await expect(logs.getByRole('button')).toHaveText(['1일', '3일', '7일', '14일', '30일']);
  await expect(logs.getByRole('button', { name: '14일' })).toHaveAttribute('aria-pressed', 'true');

  // 고르지 않았으면 묻지 않고 옮겨 간다.
  await row(page, /^장애로 기록할 연속 실패/).click();
  await expect(logs).toHaveCount(0);
  const failures = page.getByRole('group', { name: '장애로 기록할 연속 실패' });
  await failures.getByRole('button', { name: '2회' }).click();

  // 골랐으면 다른 줄, Escape, 화면 이동이 모두 먼저 묻는다.
  await row(page, /^테마/).click();
  await discard(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(failures.getByRole('button', { name: '2회' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '알림' }).click();
  await discard(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await failures.getByRole('button', { name: '2회' }).focus();
  await page.keyboard.press('Escape');
  await discard(page).getByRole('button', { name: '버리고 닫기' }).click();
  await expect(failures).toHaveCount(0);
  await expect(row(page, /^장애로 기록할 연속 실패 5회$/)).toBeFocused();
  expect(puts).toEqual([]);
});

test('a failed save keeps the old value and can be retried in the row; the switch saves without opening', async ({ page }) => {
  const { puts, fail } = await open(page, {}, { get: false, put: true });
  await row(page, /^EveryUp 서버 수집 주기 45초$/).click();
  await page.getByRole('group', { name: 'EveryUp 서버 수집 주기' }).getByRole('button', { name: '5초', exact: true }).click();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '저장하지 못했습니다' })).toBeVisible();
  await expect(row(page, /^EveryUp 서버 수집 주기 45초$/)).toBeVisible();
  fail.put = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  // 수집 주기는 다시 시작해야 적용된다. 저장한 값과 지금 쓰는 값이 다르면 줄에 남는다.
  await expect(row(page, /^EveryUp 서버 수집 주기/)).toContainText('지금은 45초 간격입니다. EveryUp을 다시 시작하면 바뀝니다.');

  fail.put = true;
  const ack = page.getByRole('switch', { name: '장애를 확인하면 채널에 알리기' });
  await ack.click();
  const failed = page.getByRole('alert').filter({ hasText: '저장하지 못했습니다' });
  await expect(failed).toBeVisible();
  await expect(ack).toHaveAttribute('aria-checked', 'true');
  fail.put = false;
  await failed.getByRole('button', { name: '다시 시도' }).click();
  await expect(ack).toHaveAttribute('aria-checked', 'false');
  await expect(failed).toHaveCount(0);
  expect(puts.at(-1)).toEqual({ alerts: { ackNotify: false } });
});

test('a read-only account sees values without controls, and who to ask', async ({ page }) => {
  await open(page, { role: 'viewer', admins: ['이서연'] });
  const main = page.locator('#main-content');
  await expect(main.getByRole('listitem').filter({ hasText: '업타임 체크 기록' })).toContainText('30일');
  await expect(main.getByRole('listitem').filter({ hasText: '장애를 확인하면 채널에 알리기' })).toContainText('켜짐');
  await expect(main.getByText('설정을 바꾸려면 관리자(이서연)에게 요청하세요')).toBeVisible();
  await expect(main.getByRole('switch')).toHaveCount(0);
  // 남는 조작은 내 것 둘뿐이다.
  await expect(main.getByRole('button')).toHaveText(['변경', /^테마/]);

  // 하위 화면은 사이드바와 휴대폰의 더보기에서만 간다. 읽기 전용 계정도 점검 시간에 닿는다.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./more');
  await expect(page.getByRole('list', { name: '환경 설정 하위 메뉴' }).getByRole('link')).toHaveText(['점검 시간']);
});

test('the password dialog asks before dropping typed text on Escape', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '비밀번호 변경' }).click();
  const dialog = page.getByRole('dialog', { name: '비밀번호 변경' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: '비밀번호 변경' }).click();
  await dialog.getByLabel('현재 비밀번호').fill('typed');
  await page.keyboard.press('Escape');
  await discard(page).getByRole('button', { name: '계속 입력' }).click();
  await expect(dialog.getByLabel('현재 비밀번호')).toHaveValue('typed');
  await page.keyboard.press('Escape');
  await discard(page).getByRole('button', { name: '버리고 닫기' }).click();
  await expect(dialog).toHaveCount(0);
});
