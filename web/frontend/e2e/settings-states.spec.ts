import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { copySecret } from './fixtures/copy';

// 환경 설정 첫 화면: 평소에는 값만 보이고, 줄을 펼쳐 바꾸고 저장한다. 결과·실패·대기는 그 줄이 말한다.
test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

const SETTINGS = {
  alerts: { consecutiveFailures: 5, ackNotify: true, followingRules: 7 },
  retention: { metrics: '30d', logs: '14d', apiRequestsDays: 14, spansDays: 7, otelMetricsDays: 7, systemMetrics: '7d', auditDays: 365, nextCleanupAt: new Date(new Date().setHours(24, 0, 0, 0)).toISOString() },
  system: { collectInterval: 45, runningCollectInterval: 45 },
};
const REFUSED = { status: 500, json: { success: false, error: { code: 'INTERNAL_ERROR' } } };

/** `fail.get`·`fail.put`을 켜면 그 요청이 실패한다. `puts`는 보낸 본문이다. */
async function open(page: Page, { role = 'admin', admins, settings = SETTINGS }: { role?: string; admins?: string[]; settings?: object } = {}, fail = { get: false, put: false }) {
  const puts: Record<string, object>[] = [];
  // 저장한 값은 다음 응답에 남는다. 화면은 저장한 뒤 응답을 그린다.
  const saved = structuredClone(settings) as Record<string, object>;
  await page.addInitScript((user) => localStorage.setItem('everyup_user', JSON.stringify(user)), { user_id: 1, username: 'admin', role, admins });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path !== '/settings') { await route.fulfill({ json: { success: true, data: [] } }); return; }
    const put = route.request().method() === 'PUT';
    if (put) puts.push(route.request().postDataJSON());
    if (put ? fail.put : fail.get) await route.fulfill(REFUSED);
    else {
      if (put) for (const [group, values] of Object.entries(puts.at(-1)!)) Object.assign(saved[group], values);
      await route.fulfill({ json: { success: true, data: saved } });
    }
  });
  await page.goto('./settings');
  return { puts, fail };
}
const row = (page: Page, name: RegExp) => page.locator('#main-content').getByRole('button', { name });
const discard = (page: Page) => page.getByRole('dialog', { name: /^저장하지 않고 .+까요\?$/ });
const unsaved = (page: Page) => page.getByRole('dialog', { name: /^저장하지 않고 .+까요\?$/ });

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
  await expect(page.getByRole('paragraph').filter({ hasText: '90일보다 오래된 감사 로그는 내일 00:00에 삭제되고 되돌릴 수 없습니다. 디스크 사용량은 바로 줄지 않습니다.' }).last()).toBeVisible();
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

// 환경변수로 정한 값은 바꿔 저장해도 다시 시작하면 되돌아간다. 값만 보이고 `다시 시작하면 새 주기가 적용됩니다`라고 말하지 않는다.
test('a value set by an environment variable is shown but cannot be changed', async ({ page }) => {
  // API로 60초를 저장했지만 지금도, 다시 시작한 뒤에도 환경변수의 45초다.
  await open(page, { settings: { ...SETTINGS, system: { collectInterval: 60, runningCollectInterval: 45 }, fromEnv: ['system.collectInterval', 'retention.logs'] } });
  const item = (name: string) => page.locator('#main-content').getByRole('listitem').filter({ hasText: name });
  await expect(item('EveryUp이 설치된 서버의 CPU·메모리 수집 주기')).toHaveText('EveryUp이 설치된 서버의 CPU·메모리 수집 주기환경 변수로 설정됨45초');
  await expect(item('로그환경 변수로')).toHaveText('로그환경 변수로 설정됨14일');
  await expect(item('환경 변수로 설정됨').getByRole('button')).toHaveCount(0);
  await expect(page.getByText('다시 시작하면')).toHaveCount(0);
  // 나머지는 그대로 바꾼다. 값의 오른쪽 끝은 한 줄에 선다.
  await expect(row(page, /^업타임 체크 기록 30일$/)).toBeVisible();
  const right = async (name: string, value: string) => { const box = await item(name).getByText(value, { exact: true }).boundingBox(); return box!.x + box!.width; };
  expect(await right('로그환경 변수로', '14일')).toBeCloseTo(await right('업타임 체크 기록', '30일'), 0);
});

test('only one row is open, and an unsaved choice is not dropped without asking', async ({ page }) => {
  const { puts } = await open(page);
  // config.json이나 환경변수로 넣은 목록 밖의 값도 선택지에 있다.
  await row(page, /^로그 14일$/).click();
  const logs = page.getByRole('group', { name: '로그 보존 기간', exact: true });
  await expect(logs.getByRole('button')).toHaveText(['1일', '3일', '7일', '14일', '30일']);
  await expect(logs.getByRole('button', { name: '14일' })).toHaveAttribute('aria-pressed', 'true');

  // 고르지 않았으면 묻지 않고 옮겨 간다.
  await row(page, /^업타임 장애로 기록할 연속 실패/).click();
  await expect(logs).toHaveCount(0);
  const failures = page.getByRole('group', { name: '업타임 장애로 기록할 연속 실패' });
  await failures.getByRole('button', { name: '2회' }).click();
  await expect(page.getByText('같은 횟수를 쓰는 알림 규칙 7개도 함께 바뀝니다.')).toBeVisible();

  // 골랐으면 다른 줄, Escape, 화면 이동이 모두 먼저 묻는다.
  await row(page, /^테마/).click();
  await unsaved(page).getByRole('button', { name: '계속 수정' }).click();
  await expect(failures.getByRole('button', { name: '2회' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '알림' }).click();
  await unsaved(page).getByRole('button', { name: '계속 수정' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await failures.getByRole('button', { name: '2회' }).focus();
  await page.keyboard.press('Escape');
  await unsaved(page).getByRole('button', { name: /^저장하지 않고/ }).click();
  await expect(failures).toHaveCount(0);
  await expect(row(page, /^업타임 장애로 기록할 연속 실패 5회$/)).toBeFocused();
  expect(puts).toEqual([]);
});

test('a failed save keeps the old value and can be retried in the row; the switch saves without opening', async ({ page }) => {
  const { puts, fail } = await open(page, {}, { get: false, put: true });
  await row(page, /^EveryUp이 설치된 서버의 CPU·메모리 수집 주기 45초$/).click();
  await page.getByRole('group', { name: 'EveryUp이 설치된 서버의 CPU·메모리 수집 주기' }).getByRole('button', { name: '5초', exact: true }).click();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '저장하지 못했습니다' })).toBeVisible();
  await expect(row(page, /^EveryUp이 설치된 서버의 CPU·메모리 수집 주기 45초$/)).toBeVisible();
  fail.put = false;
  await page.getByRole('button', { name: '다시 시도' }).click();
  // 수집 주기는 다시 시작해야 적용된다. 저장한 값과 지금 쓰는 값이 다르면 줄에 남는다.
  await expect(row(page, /^EveryUp이 설치된 서버의 CPU·메모리 수집 주기/)).toContainText('지금은 45초 간격입니다. EveryUp을 다시 시작하면 새 주기가 적용됩니다.');

  fail.put = true;
  const ack = page.getByRole('switch', { name: '누가 장애를 확인했는지 채널에 알리기' });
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
  await expect(main.getByRole('listitem').filter({ hasText: '누가 장애를 확인했는지 채널에 알리기' })).toContainText('켜짐');
  await expect(main.getByText('설정을 바꾸려면 관리자(이서연)에게 요청하세요.')).toBeVisible();
  await expect(main.getByRole('switch')).toHaveCount(0);
  // 남는 조작은 내 것 셋뿐이다.
  await expect(main.getByRole('button')).toHaveText(['로그아웃', '변경', /^테마/]);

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
  await discard(page).getByRole('button', { name: '계속 작성' }).click();
  await expect(dialog.getByLabel('현재 비밀번호')).toHaveValue('typed');
  await page.keyboard.press('Escape');
  await discard(page).getByRole('button', { name: '저장하지 않고 닫기' }).click();
  await expect(dialog).toHaveCount(0);
});

// 1년을 보관해도 화면과 CSV는 90일까지만 꺼낼 수 있었다.
test('a year of retention can be viewed and exported, and a broken download says so', async ({ page }) => {
  const asked: string[] = [];
  let broken = true;
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path.startsWith('/audit')) asked.push(`${path} ${url.searchParams.get('period')}`);
    if (path === '/audit/export') {
      if (broken) await route.abort('connectionreset');
      else await route.fulfill({ status: 200, contentType: 'text/csv', headers: { 'X-Audit-Count': '12345' }, body: '\uFEFF시각\n' });
      return;
    }
    const data = path === '/settings' ? { alerts: {}, retention: { metrics: '30d', logs: '7d', auditDays: 365 }, system: {} }
      : path === '/audit' ? { events: [{ id: 1, actorKind: 'user', userId: 1, username: 'admin', kind: 'auth', action: 'auth.login', createdAt: new Date().toISOString() }], total: 12345, actors: [] } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./settings/audit');
  await page.getByRole('combobox', { name: '기간' }).click();
  await page.getByRole('option', { name: '지난 1년' }).click();
  await expect(page).toHaveURL(/period=365d/);
  await expect(page.getByText(/지난 1년 12,345건 중/)).toBeVisible();

  await page.getByRole('button', { name: 'CSV 내보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'EveryUp 서버에 연결하지 못했습니다' })).toHaveCount(1);
  await expect(page.getByText('감사 로그 12,345건을 CSV로 내보냈습니다')).toHaveCount(0);
  broken = false;
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV 내보내기' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^everyup-audit-/);
  await expect(page.getByText('감사 로그 12,345건을 CSV로 내보냈습니다').first()).toBeVisible();
  expect(asked).toContain('/audit/export 365d');
});

// EVERYUP_PUBLIC_URL이 비면 경로만 복사됐다. 지금 접속한 주소를 붙이고, 설정값이 있으면 그것을 쓴다.
test('an invite link carries the address the admin is on, unless a public address is configured', async ({ page }) => {
  let url = '';
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const user = { id: 2, username: 'b@acme.dev', name: 'B', role: 'viewer', status: 'invited', last_login_at: null, invite_expires_at: null, created_at: '' };
    const data = path === '/users/2/link' ? { kind: 'invite', path: '/invite/tok', url, expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString() }
      : path === '/users' ? [user] : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./settings/users');
  const dialog = page.getByRole('dialog', { name: '초대 링크', exact: true });
  const reissue = async () => {
    await page.getByRole('button', { name: 'B 더보기' }).click();
    await page.getByRole('menuitem', { name: '초대 링크 다시 만들기' }).click();
  };
  await reissue();
  await expect(dialog.getByLabel('초대 링크', { exact: true })).toHaveText(new URL('/invite/tok', page.url()).href);
  await expect(dialog.getByText('이 컴퓨터에서만 열리는 주소입니다.', { exact: false })).toBeVisible();
  await copySecret(dialog.getByRole('button', { name: '링크 복사' }));
  await dialog.getByRole('button', { name: '닫기' }).last().click();

  url = 'https://up.acme.dev/invite/tok';
  await reissue();
  await expect(dialog.getByLabel('초대 링크', { exact: true })).toHaveText(url);
  await expect(dialog.getByText('이 컴퓨터에서만 열리는 주소입니다.', { exact: false })).toHaveCount(0);
});

// 기간을 바꾼 뒤에 이전 기간의 응답이 늦게 오면, 새 기간 문구 아래 이전 기간의 목록이 남았다.
test('a late audit log response for the previous period does not replace the current list', async ({ page }) => {
  await open(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/api\/v1\/audit\?/, async (route) => {
    const old = route.request().url().includes('period=7d');
    if (old) await held;
    const event = { id: 1, actorKind: 'user', userId: 1, username: 'admin', kind: 'server', action: 'server.create', target: old ? 'late-host' : 'current-host', createdAt: new Date().toISOString() };
    await route.fulfill({ json: { success: true, data: { events: [event], total: 1, actors: [] } } });
  });
  await page.goto('./settings/audit');
  await page.getByRole('combobox', { name: '기간' }).click();
  await page.getByRole('option', { name: '지난 30일' }).click();
  await expect(page.getByText('current-host')).toBeVisible();
  const late = page.waitForResponse(/period=7d/);
  release();
  await (await late).finished();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
  await expect(page.getByText('current-host')).toBeVisible();
  await expect(page.getByText('late-host')).toHaveCount(0);
});
