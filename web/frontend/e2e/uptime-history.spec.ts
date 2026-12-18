import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });
// 서머타임을 지나는 시간대(America/New_York)의 날짜 칸은 historyDays.test.ts가 본다. 여기서는 키보드·hover 캡션을 본다.
for (const timezoneId of ['Asia/Seoul']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId, viewport: { width: 375, height: 812 } });
    test('[13] calendar days, boundaries, status counts and keyboard/hover match across DST', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-05-01T12:00:00Z') });
      const state = await uptimeFixture(page);
      state.responses.set('GET /services/http-monitor/uptime', { percentage: 88.75, days: [
        { date: '2026-01-31', uptime: 0 }, { date: '2026-02-01', uptime: 0 },
        { date: '2026-03-01', uptime: 99.4 }, { date: '2026-03-08', uptime: 99.5 },
        { date: '2026-04-30', uptime: 50 }, { date: '2026-05-01', uptime: 100 }, { date: '2026-05-02', uptime: 0 },
      ] });
      await page.goto('./servers/server-1/monitors/http-monitor');
      const overview = page.locator('section').filter({ has: page.getByRole('heading', { name: '업타임', exact: true }) });
      const strip = overview.getByRole('slider', { name: /최근 90일/ });
      const days = strip.locator(':scope > div');
      const bars = days.locator('span');
      await expect(bars).toHaveCount(90);
      // 색과 함께 높이가 결과를 말한다(SLOT_CLASS): 절반 이상 실패 > 일부 실패 > 정상 > 기록 없음.
      const shapes = [[0, /h-full bg-uptime-fail/], [1, /h-0\.5 bg-wait/], [28, /h-11\/14 bg-attn/], [35, /h-11\/14 bg-attn/], [88, /h-11\/14 bg-attn/], [89, /h-4\/7 bg-uptime-ok/]] as const;
      for (const [index, shape] of shapes) await expect(bars.nth(index)).toHaveClass(shape);
      await expect(overview.getByText('일부 실패 3일, 절반 이상 실패 1일', { exact: true })).toBeVisible();
      await expect(overview.getByText('88.75%', { exact: true })).toBeVisible();
      // 화면 낭독기는 slider의 aria-valuetext로, 눈은 띠 아래 줄로 같은 날을 읽는다.
      const caption = overview.locator('[data-day-caption]');
      await strip.focus(); await strip.press('Home');
      await expect(strip).toHaveAttribute('aria-valuetext', '2월 1일 업타임 0.0%');
      await expect(caption).toHaveText('2월 1일 업타임 0.0%');
      await strip.press('ArrowRight');
      await expect(strip).toHaveAttribute('aria-valuetext', '2월 2일 기록 없음');
      await strip.press('End');
      await expect(strip).toHaveAttribute('aria-valuetext', '5월 1일 업타임 100.0%');
      await strip.press('ArrowLeft');
      await expect(strip).toHaveAttribute('aria-valuetext', '4월 30일 업타임 50.0%');
      await days.nth(28).hover();
      await expect(caption).toHaveText('3월 1일 업타임 99.4%');
      expect(await caption.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    });
  });
}

test('[13] zero history is explicitly unknown rather than zero uptime', async ({ page }) => {
  const state = await uptimeFixture(page); state.history = { percentage: 0, days: [] };
  state.summary = { ...state.summary!, totalChecks: 0, failedChecks: 0, successfulChecks: 0, uptime: 0 };
  await page.goto('./servers/server-1/monitors/http-monitor');
  const overview = page.locator('section').filter({ has: page.getByRole('heading', { name: '업타임', exact: true }) });
  await expect(page.locator('dl > div').filter({ hasText: '30일 업타임' }).locator('dd')).toHaveText('-');
  await expect(page.locator('dl > div').filter({ hasText: '24시간 업타임' }).locator('dd')).toHaveText('-');
  const strip = overview.getByRole('slider', { name: /최근 90일/ }); await strip.focus();
  await expect(strip).toHaveAttribute('aria-valuetext', /기록 없음$/);
  await expect(overview.getByText('기록 0/90일', { exact: true })).toBeVisible();
});
