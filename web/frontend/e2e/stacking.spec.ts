import { expect, test, type Locator, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 겹침 순서(DESIGN.md §7): 패널·모달(z-overlay) < 명령 팔레트(z-palette) < 확인 대화 상자(네이티브 <dialog>, 맨 위 층) < 토스트.
// 위에 있다는 것은 포인터가 닿는다는 뜻이라, 클릭과 그 자리의 맨 위 요소로 잰다.

const openPalette = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('everyup:command-palette')));
  const palette = page.getByRole('dialog', { name: '검색' });
  await palette.getByRole('textbox').fill('전체 로그');
  return palette.getByRole('option', { name: /^전체 로그/ }).first();
};

/** 요소 한가운데의 맨 위 요소가 그 요소 안에 있는가. */
const onTop = (locator: Locator) => locator.evaluate((element) => {
  const box = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
});

test.describe('wide', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the command palette opens above the alert rule panel and takes a mouse pick', async ({ page }) => {
    await page.goto('./alerts?tab=rules');
    await page.getByRole('button', { name: '규칙 추가' }).click();
    await expect(page.getByRole('dialog', { name: '새 알림 규칙' })).toBeVisible();
    const option = await openPalette(page);
    expect(await onTop(option)).toBe(true);
    await option.click();
    await expect(page).toHaveURL(/\/logs$/);
  });

  test('the command palette opens above the server add push panel and takes a mouse pick', async ({ page }) => {
    await page.goto('./servers/new');
    await expect(page.getByRole('dialog', { name: '서버 추가' })).toBeVisible();
    const option = await openPalette(page);
    expect(await onTop(option)).toBe(true);
    await option.click();
    await expect(page).toHaveURL(/\/logs$/);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the command palette opens above the full-screen server add sheet', async ({ page }) => {
    await page.goto('./servers/new');
    await expect(page.getByRole('dialog', { name: '서버 추가' })).toHaveAttribute('aria-modal', 'true');
    const option = await openPalette(page);
    expect(await onTop(option)).toBe(true);
    await option.click();
    await expect(page).toHaveURL(/\/logs$/);
  });
});

test.describe('toasts', () => {
  test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

  test('a failed save toast shows above the modal dialog it came from', async ({ page }) => {
    const state = await uptimeFixture(page);
    await page.goto('./servers/server-1/uptime');
    await page.getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
    await dialog.getByRole('textbox', { name: '이름', exact: true }).fill('HTTP Probe');
    await dialog.getByRole('textbox', { name: 'URL', exact: true }).fill('https://probe.example.com/health');
    state.failures.set('POST /services', 500);
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    const toast = page.getByRole('status').filter({ hasText: 'EveryUp 데이터베이스 오류로 처리하지 못했습니다.' });
    await expect(toast).toBeVisible();
    await expect(dialog).toBeVisible();
    // 모달이 열려 있으면 밖의 요소는 inert라 elementFromPoint로 잴 수 없다. 화면의 픽셀이 토스트 바탕색인지 본다:
    // 대화 상자 배경(스크림 + 흐림) 아래에 깔렸다면 회색으로 덮인다.
    const bar = toast.locator('..');
    await expect(bar).toHaveCSS('opacity', '1');
    const box = (await bar.boundingBox())!;
    const shot = await page.screenshot({ clip: { x: box.x + box.width - 10, y: box.y + 4, width: 1, height: 1 } });
    const [painted, expected] = await bar.evaluate(async (element, png) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d')!;
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      context.drawImage(image, 0, 0);
      const pixel = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return [pixel, Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)];
    }, shot.toString('base64'));
    painted.forEach((channel, i) => expect(Math.abs(channel - expected[i]), `${painted} vs ${expected}`).toBeLessThanOrEqual(6));
  });
});
