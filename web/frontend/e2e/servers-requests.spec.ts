import { expect, test, type Page } from '@playwright/test';
import { appScope, logTargetPicker, pickRequestTarget, requestTargetPicker } from './fixtures/appScope';

// 서버의 API 요청 탭은 로그 탭처럼 처음에 모든 앱과 컨테이너의 요청을 함께 보인다(DESIGN.md §4.7).
const EDGE = 'server_mock_edge_host_01'; // checkout-api, orders-api. 컨테이너 없음
const PROD = 'agent_demo_01';            // 컨테이너 shop/api, shop/payment-worker, postgres. 앱 없음
const panel = (page: Page) => page.getByRole('tabpanel').first();
const chart = (page: Page) => panel(page).getByRole('group', { name: /^요청 추이/ });
const box = (page: Page) => panel(page).getByRole('region', { name: '대상별 요청' });
const figures = (page: Page) => panel(page).getByRole('status').filter({ hasText: 'p95' }).first();
const tab = (page: Page, name: RegExp) => page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name });

// 앱을 하나 더 연결한 Docker 서버까지 세 종류의 서버가 같은 것을 같은 순서로 보인다.
async function connectApp(page: Page) {
  await appScope(page).getByRole('button', { name: '앱 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('batch-app');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '터미널', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await page.getByRole('button', { name: '복사하지 않고 닫기' }).click();
}

for (const [kind, server, targets] of [
  ['apps', EDGE, ['전체', 'checkout-api · 앱', 'orders-api · 앱']],
  ['containers', PROD, ['전체', 'shop/payment-worker · 컨테이너', 'shop/api · 컨테이너', 'postgres · 컨테이너']],
  ['both', PROD, ['전체', 'batch-app · 앱', 'shop/payment-worker · 컨테이너', 'shop/api · 컨테이너', 'postgres · 컨테이너']],
] as const) {
  test(`a server with ${kind} shows all its requests in the same order`, async ({ page }) => {
    await page.goto(`./servers/${server}/api`);
    if (kind === 'both') await connectApp(page);
    await expect(requestTargetPicker(page)).toHaveText('전체');
    await expect(figures(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText(['요청 추이', '대상별 요청', '오류 유형', 'Endpoint', '전체 요청']);
    await expect(box(page).getByRole('button')).toHaveCount(targets.length - 1);
    for (const table of ['오류 유형 목록', 'Endpoint 목록', 'API 요청 목록']) {
      await expect(panel(page).getByRole('table', { name: table }).getByRole('columnheader', { name: '대상' })).toBeVisible();
    }
    await requestTargetPicker(page).click();
    await expect(page.getByRole('option')).toHaveCount(targets.length);
    for (const name of targets) await expect(page.getByRole('option', { name, exact: true })).toBeVisible();
  });
}

test('the target box narrows to a target that follows to the logs and back', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/api`);
  const list = panel(page).getByRole('table', { name: 'API 요청 목록' });
  await expect(list).toContainText('orders-api');
  await box(page).getByRole('button', { name: /^checkout-api/ }).press('Enter');
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/api\\?app=observed_mock_checkout$`));
  await expect(requestTargetPicker(page)).toHaveText('checkout-api · 앱');
  await expect(requestTargetPicker(page)).toBeFocused();
  await expect(box(page)).toHaveCount(0);
  await expect(list).toContainText('/checkout/');
  await expect(list).not.toContainText('/v1/orders');
  await tab(page, /^로그/).click();
  await expect(logTargetPicker(page)).toHaveText('checkout-api · 앱');
  await tab(page, /^API 요청/).click();
  await expect(requestTargetPicker(page)).toHaveText('checkout-api · 앱');
  await pickRequestTarget(page, '전체');
  await expect(box(page)).toBeVisible();
});

test('a press on the chart narrows everything below it, also after a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date()); // 데모의 요청 시각은 지금을 따라 움직인다.
  await page.goto(`./servers/${EDGE}/api`);
  await expect(chart(page)).toBeVisible();
  const plot = chart(page).locator('.recharts-wrapper').first();
  await expect(plot).toHaveCSS('cursor', 'pointer');
  const area = (await plot.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await expect(page.getByText('누르면 이 구간의 요청만 표시합니다', { exact: true })).toBeVisible();
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
  await expect(page).toHaveURL(/[?&]at=\d+/);
  const count = panel(page).getByText(/^조건에 맞는 요청 \d+건$/);
  await expect(count).toBeVisible();
  const picked = await count.innerText();
  // 대상별 요청의 수치도 그 구간의 것이다: 대상들의 요청을 더하면 차트 머리의 요청 수다.
  await expect(box(page)).toContainText('선택한 구간');
  const inBox = (await box(page).getByRole('button').allInnerTexts()).map((text) => Number(text.match(/요청\s*([\d,]+)/)?.[1].replace(',', '') ?? 0));
  const inChart = (await panel(page).getByRole('group', { name: '선택한 구간' }).innerText()).match(/요청\s*([\d,]+)/)![1];
  expect(inBox.reduce((sum, n) => sum + n, 0)).toBe(Number(inChart.replace(',', '')));
  await page.reload();
  await expect(panel(page).getByRole('group', { name: '선택한 구간' })).toBeVisible();
  await expect(count).toHaveText(picked);
  await panel(page).getByRole('button', { name: '구간 선택 해제' }).click();
  await expect(box(page)).toContainText('기간 전체');
});

test('a row opens its own target\'s requests, and all of them open under that target', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/api`);
  const endpoints = panel(page).getByRole('table', { name: 'Endpoint 목록' });
  await endpoints.getByRole('button', { name: 'POST /checkout/sessions 최근 요청' }).click();
  const own = panel(page).getByRole('table', { name: 'POST /checkout/sessions 최근 요청' });
  await expect(own.locator('tbody tr')).toHaveCount(5);
  const all = panel(page).getByRole('button', { name: /^요청 \d+건 모두 보기$/ });
  const count = (await all.innerText()).match(/\d+/)![0];
  await all.click();
  await expect(requestTargetPicker(page)).toHaveText('checkout-api · 앱');
  await expect(panel(page).getByText(`조건에 맞는 요청 ${count}건`, { exact: true })).toBeVisible();
  // 다른 대상으로 옮기면 그 앱의 Endpoint로 거른 조건은 남지 않는다.
  await pickRequestTarget(page, 'orders-api · 앱');
  await expect(page).not.toHaveURL(/pathTemplate/);
});

test('a container that serves no requests says so', async ({ page }) => {
  await page.goto(`./servers/${PROD}/api?container=postgres`);
  await expect(requestTargetPicker(page)).toHaveText('postgres · 컨테이너');
  await expect(panel(page).getByText('이 기간에 받은 API 요청이 없습니다')).toBeVisible();
  await expect(appScope(page).getByRole('link', { name: '컨테이너 정보' })).toHaveAttribute('href', /\/containers\/postgres\?tab=requests$/);
});
