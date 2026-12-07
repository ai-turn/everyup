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
    // 관리 줄의 실패는 ListRowError(role=status)다: 네 줄이 한꺼번에 alert로 끼어들지 않는다.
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
  await expect(page.getByRole('link', { name: /사용자 관리/ })).toBeVisible();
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
