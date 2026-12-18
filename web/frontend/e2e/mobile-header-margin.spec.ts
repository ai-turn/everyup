import { expect, test } from '@playwright/test';

// 390px 상세 화면의 머리말(탭 줄 위)은 본문 좌우 16px 여백 안에 선다. 갱신 줄의 `자동` 글자가 여백선에 붙어 잘린 듯 보였다(2026-12-18).
// 본문 검색창의 자리 표시 글자는 잘리지 않는다(`예: connection r…`였다).
const EDGE = 'server_mock_edge_host_01';
const SCREENS = [
  `./servers/${EDGE}`, `./servers/${EDGE}/uptime`, `./servers/${EDGE}/infrastructure`, `./servers/${EDGE}/logs`, `./servers/${EDGE}/api`, `./servers/${EDGE}/metrics`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=logs`, `./servers/${EDGE}/apps/observed_mock_orders?tab=requests`,
  './servers/agent_demo_01/containers/shop%3Apayment-worker', './servers/agent_demo_01/containers/shop%3Apayment-worker?tab=logs',
  `./servers/${EDGE}/monitors/uptime_mock_store`,
];

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

for (const path of SCREENS) {
  test(`the header keeps the 16px side margins and placeholders fit at 390px: ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('#main-content h1').first()).toBeVisible();
    await expect(page.getByText('불러오는 중', { exact: true })).toHaveCount(0);
    const result = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      // 탭이 없는 모니터 페이지는 머리말(header)의 끝까지다.
      const tablist = document.querySelector('#main-content [role="tablist"]');
      const tabs = tablist ? tablist.getBoundingClientRect().top : document.querySelector('#main-content header')!.getBoundingClientRect().bottom;
      const over: string[] = [];
      // 머리말의 보이는 잎(글자·조작). 탭 줄 아래는 표·목록의 의도된 bleed가 있어 재지 않는다.
      for (const el of document.querySelectorAll<HTMLElement>('#main-content *')) {
        const box = el.getBoundingClientRect();
        if (box.bottom > tabs || box.width === 0 || box.height === 0 || el.closest('.sr-only')) continue;
        if (el.children.length > 0 && !el.matches('button, a, label, input')) continue;
        if (box.left < 16 - 0.5 || box.right > width - 16 + 0.5) over.push(`${el.tagName} "${(el.textContent ?? '').trim().slice(0, 20)}" ${Math.round(box.left)}–${Math.round(box.right)}`);
      }
      // 자리 표시 글자가 입력칸의 글자 자리보다 넓으면 잘린다.
      const cut: string[] = [];
      const canvas = document.createElement('canvas').getContext('2d')!;
      for (const input of document.querySelectorAll<HTMLInputElement>('#main-content input[placeholder]')) {
        const box = input.getBoundingClientRect();
        if (box.width === 0) continue;
        const style = getComputedStyle(input);
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (canvas.measureText(input.placeholder).width > room) cut.push(input.placeholder);
      }
      return { over, cut };
    });
    expect(result.over, '여백 밖으로 나간 머리말 요소').toEqual([]);
    expect(result.cut, '잘리는 자리 표시').toEqual([]);
  });
}
