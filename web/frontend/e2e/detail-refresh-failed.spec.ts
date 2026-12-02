import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 모니터·컨테이너 상세의 갱신 표시도 개요·서버 상세와 같은 규칙이다: 갱신에 실패하면 `갱신 실패`와 마지막으로 성공한 시각.
test.use({ baseURL: API_URL, viewport: { width: 1440, height: 1000 } });

const status = (page: Page) => page.getByRole('group', { name: '데이터 갱신' });

async function failRefresh(page: Page, fail: () => void) {
  await expect(status(page)).toContainText(/^마지막 확인 \d+초 전/);
  fail();
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(status(page)).toContainText(/갱신 실패.*마지막 확인 \d+초 전/);
}

test('a monitor page says its refresh failed and keeps the last successful time', async ({ page }) => {
  const state = await uptimeFixture(page);
  await page.goto('./servers/server-1/monitors/http-monitor');
  await failRefresh(page, () => state.failures.set('GET /services', 500));
  state.failures.clear();
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await expect(status(page)).not.toContainText('갱신 실패');
});

test('a container page says its refresh failed and keeps the last successful time', async ({ page }) => {
  const state = await uptimeFixture(page);
  await page.goto('./servers/docker-host/containers/shop%3Aapi');
  await failRefresh(page, () => state.failures.set('GET /agents/services/all', 500));
});
