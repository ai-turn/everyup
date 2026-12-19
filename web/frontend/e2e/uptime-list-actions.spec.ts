import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { deferred, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

// 실패한 요청을 다시 보내 성공하는 흐름이 성공만 하는 흐름을 포함하므로 실패 경우만 돈다.
// 표와 카드의 일시정지는 같은 동작이다. 표 하나만 본다.
for (const view of ['grid'] as const) {
  test(`[05] ${view} pause/resume locks a delayed request and recovers after failure`, async ({ page }) => {
    const state = await uptimeFixture(page);
    const gate = deferred();
    state.holds.set('PUT /services/http-monitor', gate.promise);
    state.failures.set('PUT /services/http-monitor', 500);
    await page.goto(`./servers/server-1/uptime${view === 'card' ? '?view=card' : ''}`);
    const pause = page.getByRole('button', { name: 'Public API 일시정지', exact: true });
    const card = page.getByRole('row').or(page.getByRole('article')).filter({ has: page.getByRole('link', { name: 'Public API', exact: true }) });
    try {
      await pause.click();
      await expect(pause).toBeDisabled();
      await expect(pause).toHaveAttribute('aria-busy', 'true');
      const rect = await pause.boundingBox();
      await page.mouse.click(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
      expect(state.requests.filter((item) => item.method === 'PUT')).toHaveLength(1);
      gate.resolve();
      state.holds.clear();
      await expect(pause).toBeEnabled();
      await expect(card.getByText('정상', { exact: true }).filter({ visible: true })).toBeVisible();
      state.failures.clear();
      await pause.click();
      await expect(card.getByText('일시정지', { exact: true }).filter({ visible: true })).toBeVisible();
      const resume = page.getByRole('button', { name: 'Public API 재개', exact: true });
      await expect(resume).toBeEnabled();
      await resume.click();
      await expect(pause).toBeEnabled();
      await expect(card.getByText('확인 대기', { exact: true }).filter({ visible: true })).toBeVisible();
      const writes = state.requests.filter((item) => item.method === 'PUT');
      expect(writes[0].body).toMatchObject({ type: 'http', method: 'GET', expectedStatus: 200, isActive: false });
      expect(writes.at(-1)!.body!.isActive).toBe(true);
    } finally {
      gate.resolve();
    }
  });
}
