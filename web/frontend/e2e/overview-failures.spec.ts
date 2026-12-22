import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 개요가 조회 실패·지연을 정상으로 말하지 않는다(UX 점검 H1, H2, M19). 실제 HTTP 실패는 API 앱으로 본다.
test.use({ baseURL: API_URL, viewport: { width: 1440, height: 1000 } });

const summary = (page: Page) => page.getByRole('region', { name: '요약' });
const refresh = (page: Page) => page.getByRole('group', { name: '데이터 갱신' });

test('when every request fails the overview says it cannot tell, not that all is well', async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path.startsWith('/auth')) { await route.fulfill({ json: { success: true, data: [] } }); return; }
    await route.fulfill({ status: 500, json: { success: false, error: { code: 'INTERNAL_ERROR', message: 'sql: database is locked' } } });
  });
  await page.goto('./');
  // 서버 목록과 함께 실패한 업타임도 영역 목록에 든다.
  await expect(page.getByText('서버 목록을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(page.getByText(/업타임[^.]* 정보는/)).toBeVisible();
  // 0이나 "없음"이 아니라 확인 불가다.
  const main = page.getByRole('main');
  for (const text of ['진행 중 장애 없음', '업타임 모니터 없음', '서버 0대', '장애 0', '모니터 0개']) await expect(main).not.toContainText(text);
  await expect(summary(page)).not.toContainText('/ 0');
  await expect(summary(page).getByText('확인 불가', { exact: true })).toHaveCount(4);
  await expect(page.getByRole('region', { name: '살펴볼 서버' })).toContainText('서버 상태를 불러오지 못해 확인할 수 없음');
  await expect(page.getByRole('region', { name: '업타임 모니터' })).toContainText('업타임 모니터를 불러오지 못해 확인할 수 없음');
  // 머리글도 방금 확인했다고 하지 않는다.
  await expect(refresh(page)).toContainText('갱신 실패');
  await expect(refresh(page)).not.toContainText('마지막 갱신');
});

test('a request with no answer ends in a retryable failure instead of an endless skeleton', async ({ page }) => {
  test.setTimeout(60_000);
  const state = await uptimeFixture(page);
  // 서버 목록이 끝내 응답하지 않는다. 클라이언트가 15초에 끊는다.
  state.holds.set('GET /servers', new Promise(() => {}));
  await page.goto('./servers');
  await expect(page.getByText('EveryUp 서버의 응답이 늦습니다. 잠시 후 다시 시도하세요.')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole('button', { name: '다시 시도' })).toBeVisible();
  // 다시 시도하면 응답한 서버로 정상 화면이 된다.
  state.holds.delete('GET /servers');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('link', { name: 'web-01', exact: true })).toBeVisible();
});

test('a failed 24-hour record query says so in place of every strip (one batch request for all monitors)', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.failures.set('GET /metrics/history', 500);
  await page.goto('./');
  const monitors = page.getByRole('region', { name: '업타임 모니터' });
  await expect(monitors.getByRole('link', { name: /Database/ })).toContainText('기록 확인 불가');
  await expect(monitors.getByRole('link', { name: /Public API/ })).toContainText('기록 확인 불가');
  await expect(page.getByText(/업타임 기록[^.]* 정보는/)).toBeVisible();
  await expect(refresh(page)).toContainText('갱신 실패');
  // 다시 시도해 성공하면 실패 표시가 사라지고 갱신 시각이 돌아온다.
  state.failures.clear();
  await page.getByRole('button', { name: '다시 시도' }).first().click();
  await expect(monitors).not.toContainText('기록 확인 불가');
  await expect(refresh(page)).toContainText(/^마지막 갱신 \d+초 전/);
});

test('the auto refresh switch has a visible name and its text toggles it', async ({ page }) => {
  await uptimeFixture(page);
  await page.goto('./');
  const toggle = page.getByRole('switch', { name: '자동 갱신(30초마다)' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await refresh(page).getByText('자동 갱신', { exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
});
