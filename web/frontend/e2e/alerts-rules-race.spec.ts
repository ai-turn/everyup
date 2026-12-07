import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { AlertRule } from '../src/services/api';
import { deferred, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

const rule = (id: string): AlertRule => ({ id, name: `규칙 ${id}`, threshold: 100, type: 'service', metric: 'response_time', operator: 'gt', duration: 0, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });

// 수정 버튼은 규칙 전체를 다시 읽는다. 먼저 누른 규칙의 응답이 늦게 오면 나중에 연 규칙의 폼을 덮거나 닫으면 안 된다.
for (const outcome of ['success', 'failure'] as const) {
  test(`a late ${outcome} for an abandoned edit does not touch the newer edit form`, async ({ page }) => {
    const state = await uptimeFixture(page);
    state.responses.set('GET /alert-rules', [rule('a'), rule('b')]);
    state.responses.set('GET /alert-rules/a', rule('a'));
    state.responses.set('GET /alert-rules/b', rule('b'));
    state.responses.set('GET /notification-history/stats', null);
    const held = deferred();
    state.holds.set('GET /alert-rules/a', held.promise);
    if (outcome === 'failure') state.failures.set('GET /alert-rules/a', 500);

    await page.goto('./alerts?tab=rules');
    const grid = page.getByRole('table', { name: '알림 규칙 그리드' });
    await grid.getByRole('row', { name: /규칙 a/ }).getByRole('button', { name: / 수정$/ }).click();
    const panel = page.getByRole('dialog', { name: '알림 규칙 수정' });
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    await grid.getByRole('row', { name: /규칙 b/ }).getByRole('button', { name: / 수정$/ }).click();
    await expect(page.locator('#rule-name')).toHaveValue('규칙 b');

    const late = page.waitForResponse((res) => res.url().endsWith('/alert-rules/a'));
    held.resolve();
    await late;
    // 늦은 응답이 반영될 시간을 준 뒤에도 폼은 b 그대로다.
    await page.waitForTimeout(200);
    await expect(panel).toBeVisible();
    await expect(page.locator('#rule-name')).toHaveValue('규칙 b');

    // 패널 바깥(스크림)을 누르면 닫히고, 연 버튼으로 포커스가 돌아온다.
    await page.mouse.click(20, 300);
    await expect(panel).toBeHidden();
    await expect(grid.getByRole('row', { name: /규칙 b/ }).getByRole('button', { name: / 수정$/ })).toBeFocused();
  });
}
