import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { deferred, monitor, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

for (const type of ['http', 'tcp'] as const) {
  test(`[08] ${type} edit preserves hidden settings and recovers from failed saves`, async ({ page }) => {
    const state = await uptimeFixture(page);
    state.monitors = [monitor('custom', { name: 'Custom', type, url: type === 'http' ? 'https://custom.example.com' : 'custom.example.com', port: type === 'tcp' ? 6443 : undefined, method: 'HEAD', expectedStatus: 204, isActive: false, status: 'unknown', interval: 45, timeout: 3200 })];
    await page.goto('./servers/server-1/uptime/custom');
    await page.getByRole('button', { name: '수정', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '업타임 모니터 수정' });
    const name = dialog.getByRole('textbox', { name: '이름', exact: true });
    await expect(name).toHaveValue('Custom');
    await expect(dialog.getByRole('combobox', { name: '방식' })).toBeDisabled();
    await expect(dialog.getByRole('textbox', { name: type === 'http' ? 'URL' : '호스트', exact: true })).toHaveValue(state.monitors[0].url);
    if (type === 'tcp') await expect(dialog.getByRole('spinbutton', { name: '포트', exact: true })).toHaveValue('6443');
    await expect(dialog.getByRole('spinbutton', { name: '확인 주기 (초, 5 이상)' })).toHaveValue('45');
    await expect(dialog.getByRole('spinbutton', { name: '타임아웃 (초, 0.1 이상)' })).toHaveValue('3.2');
    await name.fill('Discard');
    await dialog.getByRole('button', { name: '취소' }).click();
    expect(state.requests.filter((request) => request.method === 'PUT')).toHaveLength(0);
    await page.getByRole('button', { name: '수정', exact: true }).click();
    await expect(name).toHaveValue('Custom');
    await name.fill('Renamed');
    const gate = deferred();
    state.holds.set('PUT /services/custom', gate.promise);
    state.failures.set('PUT /services/custom', 500);
    const save = dialog.getByRole('button', { name: '저장', exact: true });
    try {
      await save.click();
      await expect(save).toHaveAttribute('aria-busy', 'true');
      // 저장 중에도 칸을 끄지 않는다(포커스가 body로 떨어졌다). 대신 진행 중인 저장 버튼이 포커스를 지킨다.
      await expect(save).toBeFocused();
      gate.resolve(); state.holds.clear();
      await expect(save).toBeEnabled();
      await expect(name).toHaveValue('Renamed');
      await expect(page.getByRole('heading', { name: 'Custom', exact: true })).toBeVisible();
      state.failures.clear();
      await save.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Renamed', exact: true })).toBeVisible();
      const writes = state.requests.filter((request) => request.method === 'PUT');
      expect(writes).toHaveLength(2);
      expect(writes[1].body).toEqual({
        name: 'Renamed', serverId: 'server-1', type, interval: 45, timeout: 3200, method: 'HEAD', expectedStatus: 204, isActive: false,
        // HTTP는 고급 설정 전체를 보낸다. PUT은 설정을 통째로 바꾸므로 빈 값이 곧 "없음"이다.
        ...(type === 'http'
          ? { url: 'https://custom.example.com', headers: {}, body: '', keyword: '', keywordMode: 'contains', keywordCaseSensitive: false }
          : { host: 'custom.example.com', port: 6443 }),
      });
    } finally { gate.resolve(); }
  });
}
