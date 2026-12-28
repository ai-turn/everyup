import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 옛 기능별 메뉴·Docker 환경·그룹의 주소는 서버 화면으로 바뀐다(설계 6.2, ADR 0012·0013). 이미 보낸 알림과 북마크의 링크가 이 경로로 온다.
// 옛 주소를 새 주소로 바꾸는 규칙은 serverPaths.test.ts와 legacyDestination.test.ts가 본다. 여기서는 실제 이동을 대표로 본다.
// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.

test('an old address looks up its target, keeps the query and hash, and replaces itself in the history', async ({ page }) => {
  await page.goto('./servers');
  await page.goto('./logs/observed_mock_checkout?range=6h&pattern=abc#latest');
  await expect(page).toHaveURL(/\/servers\/server_mock_edge_host_01\/apps\/observed_mock_checkout\?tab=logs&range=6h&pattern=abc#latest$/);
  await expect(page.getByRole('heading', { level: 1, name: 'checkout-api' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/servers$/);
  // 로그 알림의 링크는 알린 레벨과, 알린 시각이 들어가는 가장 짧은 기간으로 연다.
  await page.goto(`./logs/observed_mock_checkout?at=${encodeURIComponent(new Date(Date.now() - 600_000).toISOString())}&level=error`);
  await expect(page).toHaveURL(/\/apps\/observed_mock_checkout\?tab=logs&level=error&range=1h$/);
  await expect(page.getByRole('group', { name: '레벨 필터' }).locator('[aria-pressed=true]')).not.toHaveText('전체');
  // Docker Collector 전체에 건 API 요청 규칙의 알림은 옛 주소를 거치지 않는다. 숫자인 `at`은 차트에서 고른 구간이라 남는다.
  await page.goto(`./servers/server_mock_edge_host_01/api?at=${encodeURIComponent(new Date(Date.now() - 600_000).toISOString())}`);
  await expect(page).toHaveURL(/\/servers\/server_mock_edge_host_01\/api\?range=1h$/);
  await expect(page.getByRole('button', { name: '1시간', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // 옛 `Docker 연결`은 Docker 환경 목록을 거쳐 Docker Collector 설치를 고른 서버 추가로 연다.
  await page.goto('./environments?connect=docker');
  await expect(page).toHaveURL(/\/servers\/new\?connection=docker$/);
  await expect(page.getByRole('radio', { name: /^Docker Collector 설치/ })).toBeChecked();
});

test.describe('against the API', () => {
  test.use({ baseURL: API_URL });

  test('a 404 is not found, a failed lookup offers a retry', async ({ page }) => {
    const state = await uptimeFixture(page);
    state.failures.set('GET /services/gone', 404);
    await page.goto('./uptime/gone');
    await expect(page.getByRole('heading', { level: 1, name: '업타임 모니터를 찾을 수 없습니다' })).toBeVisible();
    await expect(page.getByRole('button', { name: '다시 시도' })).toHaveCount(0);
    await page.getByRole('link', { name: '서버 목록 보기', exact: true }).click();
    await expect(page).toHaveURL(/\/servers$/);

    state.failures.set('GET /services/http-monitor', 500);
    await page.goto('./uptime/http-monitor?range=6h');
    await expect(page.getByRole('heading', { level: 1, name: '업타임 모니터를 불러오지 못했습니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: '서버 목록 보기', exact: true })).toHaveCount(0);
    state.failures.delete('GET /services/http-monitor');
    await page.getByRole('button', { name: '다시 시도' }).click();
    await expect(page).toHaveURL(/\/servers\/server-1\/monitors\/http-monitor\?range=6h$/);
  });
});
