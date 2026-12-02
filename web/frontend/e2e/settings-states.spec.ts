import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';

// UX 점검 M14: 환경 설정의 요약 줄은 조회 실패를 빈 목록(`아직 없습니다`, `지난 24시간 0건`)으로 보이지 않는다.
test.use({ baseURL: API_URL });

test('failed settings lookups say so instead of looking empty, and recover on retry', async ({ page }) => {
  let fail = true;
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 1, username: 'admin', role: 'admin' })));
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const watched = path === '/status-pages' || path === '/maintenance-windows' || path === '/audit';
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

  for (const title of ['상태 페이지를 불러오지 못했습니다', '점검 시간을 불러오지 못했습니다', '감사 로그를 불러오지 못했습니다']) {
    await expect(page.getByRole('alert').filter({ hasText: title })).toBeVisible();
  }
  await expect(page.getByText(/^아직 없습니다/)).toHaveCount(0);
  await expect(page.getByText('지난 24시간 0건', { exact: true })).toHaveCount(0);
  await expect(page.getByText('예정된 점검 없음', { exact: true })).toHaveCount(0);

  fail = false;
  for (const title of ['상태 페이지를', '점검 시간을', '감사 로그를']) {
    await page.getByRole('alert').filter({ hasText: title }).getByRole('button', { name: '다시 시도' }).click();
  }
  await expect(page.getByText(/^아직 없습니다/)).toBeVisible();
  await expect(page.getByText('예정된 점검 없음', { exact: true })).toBeVisible();
  await expect(page.getByText('지난 24시간 0건', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
