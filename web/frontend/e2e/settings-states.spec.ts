import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';

// UX 점검 M14: 환경 설정의 요약 줄은 조회 실패를 빈 목록(`예정된 점검 없음`, `지난 24시간 0건`)으로 보이지 않는다.
test.use({ baseURL: API_URL });

test('failed settings lookups say so instead of looking empty, and recover on retry', async ({ page }) => {
  let fail = true;
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const watched = path === '/maintenance-windows' || path === '/audit' || path === '/users';
    if (watched && fail) {
      await route.fulfill({ status: 500, json: { success: false, error: { code: 'INTERNAL_ERROR' } } });
      return;
    }
    const data = path === '/settings'
      ? { alerts: { consecutiveFailures: 3 }, retention: { metrics: '30d', logs: '7d' }, system: { collectInterval: 15 } }
      : path === '/audit' ? { events: [], total: 0, actors: [] } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./settings');

  for (const title of ['점검 시간을 불러오지 못했습니다', '감사 로그를 불러오지 못했습니다', '사용자를 불러오지 못했습니다']) {
    // 관리 줄의 실패는 role=status다: 네 줄이 한꺼번에 alert로 끼어들지 않는다.
    await expect(page.getByRole('status').filter({ hasText: title })).toBeVisible();
  }
  await expect(page.getByText('지난 24시간 0건', { exact: true })).toHaveCount(0);
  await expect(page.getByText('예정된 점검 없음', { exact: true })).toHaveCount(0);

  fail = false;
  for (const title of ['점검 시간을', '감사 로그를', '사용자를']) {
    await page.getByRole('status').filter({ hasText: title }).getByRole('button', { name: '다시 시도' }).click();
  }
  await expect(page.getByText('예정된 점검 없음', { exact: true })).toBeVisible();
  await expect(page.getByText('지난 24시간 0건', { exact: true })).toBeVisible();
  await expect(page.locator('#main-content').getByRole('link', { name: /^사용자/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '불러오지 못했습니다' })).toHaveCount(0);
});

// 설정 조회가 실패한 채 기본값 조작부를 그리면, 클릭 한 번이 옆 설정까지 기본값으로 덮어썼다(로그 보존 30일 → 3일).
test('settings that failed to load cannot be changed, and a change sends only that field', async ({ page }) => {
  let fail = true;
  const puts: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/settings' && route.request().method() === 'PUT') puts.push(route.request().postDataJSON());
    if (path === '/settings' && fail) {
      await route.fulfill({ status: 500, json: { success: false, error: { code: 'INTERNAL_ERROR' } } });
      return;
    }
    const data = path === '/settings'
      ? { alerts: { consecutiveFailures: 5, ackNotify: false }, retention: { metrics: '30d', logs: '30d', auditDays: 365 }, system: { collectInterval: 60 } }
      : path === '/audit' ? { events: [], total: 0, actors: [] } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./settings');

  await expect(page.getByRole('alert').filter({ hasText: '일부 설정을 불러오지 못했습니다' })).toBeVisible();
  await expect(page.getByText('지금 값을 불러오지 못해 바꿀 수 없습니다', { exact: false })).toHaveCount(2);
  for (const name of ['메트릭 보존 기간', '로그 보존 기간', '연속 실패 횟수']) await expect(page.getByRole('group', { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: '확인 알림' })).toHaveCount(0);

  fail = false;
  await page.getByRole('alert').filter({ hasText: '일부 설정을' }).getByRole('button', { name: '다시 시도' }).click();
  const metrics = page.getByRole('group', { name: '메트릭 보존 기간' });
  await expect(metrics.getByRole('button', { name: '30일' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: '로그 보존 기간', exact: true }).getByRole('button', { name: '30일' })).toHaveAttribute('aria-pressed', 'true');

  await metrics.getByRole('button', { name: '90일' }).click();
  await expect.poll(() => puts).toEqual([{ retention: { metrics: '90d' } }]);
});

// 보존 기간을 줄이면 그보다 오래된 데이터가 그날 자정에 지워진다. 줄일 때만 저장 전에 묻고, 늘리면 바로 저장한다(DESIGN.md §6).
test('shortening a retention period asks first; lengthening saves right away', async ({ page }) => {
  const puts: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/settings' && route.request().method() === 'PUT') puts.push(route.request().postDataJSON());
    const data = path === '/settings'
      ? { alerts: { consecutiveFailures: 3, ackNotify: true }, retention: { metrics: '30d', logs: '7d', auditDays: 365 }, system: { collectInterval: 15 } }
      : path === '/audit' ? { events: [], total: 0, actors: [] } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('./settings');

  const audit = page.getByRole('group', { name: '감사 로그 보존 기간' });
  // 이웃한 메트릭 줄과 같은 표기다(365일이 아니라 1년).
  await expect(audit.getByRole('button', { name: '1년' })).toHaveAttribute('aria-pressed', 'true');
  await audit.getByRole('button', { name: '90일' }).click();
  const confirm = page.getByRole('dialog', { name: '감사 로그 보존 기간을 90일로 줄일까요?' });
  await expect(confirm).toContainText('90일보다 오래된 데이터는 오늘 자정에 삭제되고 되돌릴 수 없습니다.');
  await confirm.getByRole('button', { name: '취소' }).click();
  await expect(confirm).toBeHidden();
  await expect(audit.getByRole('button', { name: '1년' })).toHaveAttribute('aria-pressed', 'true');
  expect(puts).toEqual([]);

  await audit.getByRole('button', { name: '90일' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '90일로 줄이기' }).click();
  await expect.poll(() => puts).toEqual([{ retention: { auditDays: 90 } }]);
  await expect(audit.getByRole('button', { name: '90일' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('group', { name: '로그 보존 기간', exact: true }).getByRole('button', { name: '30일' }).click();
  await expect.poll(() => puts).toEqual([{ retention: { auditDays: 90 } }, { retention: { logs: '30d' } }]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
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
  await dialog.getByRole('button', { name: '링크 복사' }).click();
  await dialog.getByRole('button', { name: '닫기' }).last().click();

  url = 'https://up.acme.dev/invite/tok';
  await reissue();
  await expect(dialog.getByLabel('초대 링크', { exact: true })).toHaveText(url);
  await expect(dialog.getByText('이 컴퓨터에서만 열리는 주소입니다.', { exact: false })).toHaveCount(0);
});
