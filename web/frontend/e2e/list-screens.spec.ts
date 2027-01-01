import { expect, test, type Page } from '@playwright/test';

// 목록 화면의 공통 규칙(DESIGN.md §3.4 메뉴 첫 화면의 제목, §4.5 목록 필터의 공통 규칙). 데모 데이터는 src/mocks/SCENARIOS.md.
const crumbs = (page: Page) => page.getByRole('navigation', { name: '현재 위치' });
const chips = (page: Page, name = '상태 필터') => page.getByRole('group', { name });

test.describe('the title of a menu screen is said once', () => {
  test('desktop: the top bar is the path, the body h1 is the title, and the status tab says the count', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // G안: 메뉴 첫 화면의 경로는 `EveryUp / 서버`, 제목은 본문 h1이다. 서버 수는 제목이 아니라 상태 탭이 말한다.
    await page.goto('./servers');
    await expect(crumbs(page)).toHaveText(/^EveryUp\/서버$/);
    await expect(page.getByRole('heading', { level: 1, name: '서버', exact: true })).toBeVisible();
    await expect(chips(page).getByRole('button', { name: /^전체\s*13$/ })).toBeVisible();
    await page.goto('./alerts');
    await expect(crumbs(page)).toHaveText(/^EveryUp\/알림$/);
    await expect(page.getByRole('heading', { level: 1, name: '알림', exact: true })).toBeVisible();
    // 상세의 크럼은 섹션부터 시작한다.
    await page.goto('./servers/server_mock_edge_host_01');
    await expect(crumbs(page)).toHaveText(/^서버\/edge-host-01$/);
  });

});

test.describe('summaries are filter chips whose counts follow the other filters', () => {
  test('alert rules: the status chips follow the selected rule type', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./alerts?tab=rules');
    const status = chips(page);
    await expect(status.getByRole('button', { name: /^발동 중/ })).toBeVisible();
    await page.getByRole('combobox', { name: '유형', exact: true }).click();
    await page.getByRole('option', { name: '인프라', exact: true }).click();
    await expect(page.getByRole('table', { name: '알림 규칙 표' }).locator('tbody tr')).toHaveCount(7);
    const firing = status.getByRole('button', { name: /^발동 중/ });
    const count = Number((await firing.textContent())!.match(/(\d+)$/)![1]);
    await firing.click();
    await expect(page.getByRole('table', { name: '알림 규칙 표' }).locator('tbody tr')).toHaveCount(count);
  });

  // 끈 규칙이 바로 아래로 내려가면 같은 자리를 다시 눌렀을 때 다른 규칙이 꺼졌다.
  test('alert rules: a switched rule stays put, and each tab keeps its own conditions in the URL', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./alerts?tab=rules');
    const rows = page.getByRole('table', { name: '알림 규칙 표' }).locator('tbody tr');
    const firing = chips(page).getByRole('button', { name: /^발동 중/ });
    const count = Number((await firing.textContent())!.match(/(\d+)$/)![1]);
    await firing.click();
    await expect(rows).toHaveCount(count);
    const toggle = rows.first().getByRole('switch');
    const name = (await toggle.getAttribute('aria-label'))!;
    await toggle.click();
    await expect(page.getByRole('status').filter({ hasText: `${name} 규칙을 껐습니다` })).toBeAttached();
    await expect(firing).toHaveText(new RegExp(`${count - 1}$`));
    await expect(rows).toHaveCount(count);
    await toggle.click();
    await expect(page.getByRole('status').filter({ hasText: `${name} 규칙을 켰습니다` })).toBeAttached();
    await expect(rows.first().getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('tab', { name: /^발송 이력/ }).click();
    await expect(page).not.toHaveURL(/status=/);
    await page.getByRole('combobox', { name: '기간', exact: true }).click();
    await page.getByRole('option', { name: '최근 30일', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('combobox', { name: '기간', exact: true })).toHaveText('최근 30일');
    await page.goBack();
    await expect(page).toHaveURL(/tab=rules&status=firing/);
    await expect(firing).toHaveAttribute('aria-pressed', 'true');
  });

  test('notification history: status chips count the filtered history', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./alerts?tab=history');
    const failed = chips(page).getByRole('button', { name: /^실패/ });
    await expect(failed).toHaveText(/실패\s*\d+$/);
    const count = Number((await failed.textContent())!.match(/(\d+)$/)![1]);
    // 칩의 라벨은 행의 상태 라벨과 같다.
    await expect(chips(page).getByRole('button', { name: /^성공/ })).toBeVisible();
    await failed.click();
    const rows = page.getByRole('table', { name: '발송 이력 표' }).locator('tbody tr').filter({ hasText: '실패' });
    await expect(rows).toHaveCount(count);
  });
});


test('channel counts open the matching rules and failed deliveries', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./alerts?tab=channels');
  const channel = page.getByRole('row').filter({ hasText: 'Ops Telegram' });
  const rules = channel.getByRole('link', { name: /^규칙 / });
  const count = Number((await rules.textContent())!.match(/\d+/)![0]);
  await rules.click();
  await expect(page).toHaveURL(/tab=rules&channel=/);
  await expect(page.getByRole('table', { name: '알림 규칙 표' }).locator('tbody tr')).toHaveCount(count);

  await page.goto('./alerts?tab=channels');
  await channel.getByRole('link', { name: /^실패 / }).click();
  await expect(page).toHaveURL(/tab=history&channel=.*&status=failed/);
  await expect(chips(page).getByRole('button', { name: /^실패/ })).toHaveAttribute('aria-pressed', 'true');
});
