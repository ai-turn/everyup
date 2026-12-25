import { expect, test } from '@playwright/test';

// 자정이 지난 뒤의 장애는 오늘 칸에 들어간다. UTC로 하루를 나눴을 때는 0시부터 9시까지 어제 칸이 실패이고 오늘 칸이 비었다.
test.use({ timezoneId: 'Asia/Seoul' });

for (const [name, url, strip] of [
  ['monitor', './servers/server_mock_edge_host_01/monitors/uptime_mock_checkout', /^최근 90일 일별 업타임/],
  ['container', './servers/agent_demo_01/containers/shop%3Apayment-worker', /^최근 90일 일별 응답률/],
] as const) {
  test(`an outage at half past midnight falls on today (${name})`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-26T00:30:00+09:00'));
    await page.goto(url);
    const days = page.getByRole('slider', { name: strip });
    await expect(days).toHaveAttribute('aria-valuetext', /^12월 26일 (업타임|응답률) \d+(\.\d+)?%/);
    await expect(days).not.toHaveAttribute('aria-valuetext', / 100.00%/);
    await expect(page.locator('[data-day-caption]')).toHaveText('일부 실패 1일');
    await days.press('ArrowLeft');
    await expect(days).toHaveAttribute('aria-valuetext', /^12월 25일 (업타임|응답률) 100.00%/);
  });
}
