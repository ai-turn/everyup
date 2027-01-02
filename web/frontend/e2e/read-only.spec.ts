import { expect, test } from '@playwright/test';

// 읽기 전용 계정에게는 쓸 수 없는 폼을 열지 않는다. 버튼을 숨겨도 주소(북마크, 알림의 링크)로 올 수 있다. 서버의 거절은 RoleGuard 시험이 본다.
test('a read-only account opening a form by its address lands on the list', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 3, username: 'jiho', name: '박지호', role: 'viewer', admins: ['이서연'] })));
  for (const [address, tab] of [
    ['./alerts/channels/new', '알림 채널'],
    ['./alerts/channels/1/edit', '알림 채널'],
    ['./alerts?tab=channels&edit=1', '알림 채널'],
    ['./alerts?new=metric&metricName=http.server.request.duration', '알림 규칙'],
  ]) {
    await page.goto(address);
    await expect(page.getByRole('tab', { name: tab }), address).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel').getByRole('table'), address).toBeVisible();
    await expect(page, address).not.toHaveURL(/edit|new=/);
    await expect(page.getByRole('dialog'), address).toHaveCount(0);
  }

  await page.goto('./servers/server_mock_batch_host_01/metrics');
  await expect(page.locator('[data-metrics-board] [data-target-panel]')).toBeVisible();
  await expect(page.getByRole('link', { name: '알림 규칙 추가' })).toHaveCount(0);
});
