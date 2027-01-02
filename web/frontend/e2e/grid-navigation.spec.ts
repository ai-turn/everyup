import { expect, test, type Locator } from '@playwright/test';

const menus = [
  // 옛 업타임 목록은 서버 업타임 탭의 모니터 목록이 대신한다(모니터가 둘인 서버).
  ['servers/server_mock_edge_host_01/uptime', '업타임 모니터'],
  ['logs', '앱과 컨테이너 표'],
  // 옛 인프라, API 요청, 메트릭 목록은 서버 목록이 대신한다.
  ['servers', '서버 목록'],
  // 옛 Docker 환경 목록과 상세의 서비스 표는 서버 목록과 Docker 서버의 컨테이너 탭이 대신한다(ADR 0012).
  ['servers/agent_demo_01/containers', '컨테이너 표'],
] as const;

async function blankCorner(row: Locator) {
  const box = await row.boundingBox();
  if (!box) throw new Error('Row is not visible');
  return { x: box.width - 8, y: box.height - 8 };
}

// 같은 행 링크 처리(tableRowLinkHandlers)를 쓰는 표들이라 뷰포트마다 한 테스트에서 화면을 돈다.
for (const width of [1440]) {
  test(`${width}px list rows open their detail from row whitespace and keep native link navigation`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 1000 });
    for (const [route, label] of menus) {
      await page.goto(`./${route}?origin=row-test`);
      const listUrl = page.url();
      const table = page.getByRole('table', { name: label, exact: true });
      const row = table.getByRole('row').filter({ has: page.getByRole('link') }).first();
      const link = row.getByRole('link').first();
      const destination = await link.getAttribute('href');
      await expect(row, route).toHaveCSS('cursor', 'pointer');
      await row.click({ position: await blankCorner(row) });
      await expect(page).toHaveURL(new URL(destination!, listUrl).href);
      await page.goBack();
      await expect(page).toHaveURL(listUrl);
      await expect(table).toBeVisible();
      await link.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new URL(destination!, listUrl).href);
      await page.goBack();
      await expect(page).toHaveURL(listUrl);
    }
  });
}

for (const mode of ['modifier', 'middle'] as const) {
  test(`${mode} click on row whitespace opens the actual detail in a new tab`, async ({ page }) => {
    // 본문이 스크롤되면 Chromium은 가운데 클릭을 자동 스크롤로 쓰고 auxclick을 보내지 않는다. 서버 목록 전체가 들어가는 높이로 연다.
    await page.setViewportSize({ width: 1440, height: 2000 });
    await page.goto('./servers');
    const listUrl = page.url();
    const table = page.getByRole('table', { name: '서버 목록', exact: true });
    const row = table.getByRole('row').filter({ has: page.getByRole('link') }).first();
    const link = row.getByRole('link').first();
    const destination = new URL((await link.getAttribute('href'))!, listUrl).href;
    const position = await blankCorner(row);
    const [popup] = await Promise.all([
      page.waitForEvent('popup', { timeout: 5000 }),
      row.click({ position, ...(mode === 'middle' ? { button: 'middle' as const } : { modifiers: ['ControlOrMeta' as const] }) }),
    ]);
    await expect(popup).toHaveURL(destination);
    await expect(page).toHaveURL(listUrl);
    await popup.close();
  });
}

test('dragging row text selects it without opening the detail', async ({ page }) => {
  await page.goto('./servers/agent_demo_01/containers');
  const listUrl = page.url();
  const row = page.getByRole('table', { name: '컨테이너 표', exact: true }).getByRole('row').filter({ has: page.getByRole('link', { name: 'shop/payment-worker', exact: true }) });
  const subtitle = row.locator('td').first().locator('p').first();
  const box = await subtitle.boundingBox();
  if (!box) throw new Error('Subtitle is not visible');
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('ghcr.io');
  await expect(page).toHaveURL(listUrl);
});
