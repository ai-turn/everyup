import { expect, test, type Locator, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// 겹침 순서(DESIGN.md §7): 패널·모달(z-overlay) < 명령 팔레트·확인 대화 상자(네이티브 <dialog>, 맨 위 층, 나중에 연 것이 위) < 토스트.
// 위에 있다는 것은 포인터가 닿는다는 뜻이라, 클릭과 그 자리의 맨 위 요소로 잰다.

const openPalette = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('everyup:command-palette')));
  const palette = page.getByRole('dialog', { name: '검색' });
  await palette.getByRole('combobox').fill('앱 로그');
  return palette.getByRole('option', { name: /^앱 로그/ }).first();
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
    await expect(page.getByRole('dialog', { name: '알림 규칙 추가' })).toBeVisible();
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

test.describe('toasts', () => {
  test.use({ baseURL: API_URL, viewport: { width: 1440, height: 900 } });

  // 모달 밖은 inert라 떠 있는 토스트는 읽히지도 눌리지도 않고 창을 덮었다(DESIGN.md §7, 소유자 결정 10). 창 안의 문단으로 보인다.
  test('a failed save shows inside the modal dialog it came from and stays until the dialog closes', async ({ page }) => {
    const state = await uptimeFixture(page);
    await page.goto('./servers/server-1/uptime');
    await page.getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
    await dialog.getByRole('textbox', { name: '이름', exact: true }).fill('HTTP Probe');
    await dialog.getByRole('textbox', { name: 'URL', exact: true }).fill('https://probe.example.com/health');
    state.failures.set('POST /services', 500);
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    const failure = dialog.getByRole('alert').filter({ hasText: 'EveryUp 데이터베이스 오류로 처리하지 못했습니다.' });
    await expect(failure).toBeVisible();
    expect(await onTop(failure)).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: 'EveryUp 데이터베이스 오류' })).toHaveCount(0);
    // 다시 실패하면 줄이 쌓이지 않고 바뀐다.
    await dialog.getByRole('button', { name: '추가', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(1);
    // 입력이 남은 창의 ×는 Escape와 같이 먼저 묻는다.
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' }).getByRole('button', { name: '버리고 닫기' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('EveryUp 데이터베이스 오류로 처리하지 못했습니다.')).toHaveCount(0);
  });

  // 닫을 때까지 남는 실패 토스트가 넓은 규칙 패널의 왼쪽 아래 입력 칸을 덮었다. 패널 안의 실패는 패널 문단이고, 먼저 떠 있던 것은 패널을 닫으면 돌아온다.
  test('failures never cover the alert rule panel and are not lost', async ({ page }) => {
    const state = await uptimeFixture(page);
    const rule = { id: 'r1', name: 'CPU 과부하', type: 'resource', metric: 'cpu', operator: 'gt', threshold: 90, duration: 5, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    state.responses.set('GET /alert-rules', [rule]);
    state.responses.set('GET /notification-history/stats', null);
    state.failures.set('GET /alert-rules/r1', 500);
    state.failures.set('POST /alert-rules', 500);
    await page.goto('./alerts?tab=rules');
    const message = 'EveryUp 데이터베이스 오류로 처리하지 못했습니다.';
    const floating = page.locator('.toast-layer').getByRole('paragraph').filter({ hasText: message });

    // 규칙을 불러오지 못하면 패널이 스스로 닫힌다. 그 까닭은 떠 있는 토스트로 남는다.
    await page.getByRole('row', { name: /CPU 과부하/ }).getByRole('button', { name: / 수정$/ }).click();
    await expect(floating).toBeVisible();

    await page.getByRole('button', { name: '규칙 추가' }).click();
    const panel = page.getByRole('dialog', { name: '알림 규칙 추가' });
    await expect(panel).toBeVisible();
    await expect(floating).toBeHidden();
    await panel.getByRole('textbox', { name: '규칙 이름' }).fill('새 규칙');
    await panel.getByRole('button', { name: '추가', exact: true }).click();
    const failure = panel.getByRole('alert').filter({ hasText: message });
    await expect(failure).toBeVisible();
    expect(await onTop(failure)).toBe(true);
    expect(await onTop(panel.getByRole('button', { name: '추가', exact: true }))).toBe(true);

    await panel.getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' }).getByRole('button', { name: '버리고 닫기' }).click();
    await expect(panel).toHaveCount(0);
    await expect(floating).toHaveCount(1);
    await expect(floating).toBeVisible();
  });

  // 빈 숫자 칸이 NaN이면 브라우저가 입력에 쓸 때 경고했다.
  test('picking the metric category leaves the threshold empty without a console warning', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (entry) => { if (entry.text().includes('NaN')) warnings.push(entry.text()); });
    await uptimeFixture(page);
    await page.goto('./alerts?tab=rules');
    await page.getByRole('button', { name: '규칙 추가' }).first().click();
    const panel = page.getByRole('dialog', { name: '알림 규칙 추가' });
    const categories = panel.getByRole('group', { name: '카테고리' });
    await categories.getByRole('button', { name: '메트릭' }).click();
    await expect(panel.getByRole('spinbutton', { name: '임계값' })).toHaveValue('');
    await categories.getByRole('button', { name: '업타임' }).click();
    await panel.locator('#rule-duration').fill('');
    await categories.getByRole('button', { name: '메트릭' }).click();
    await categories.getByRole('button', { name: '업타임' }).click();
    await expect(panel).not.toContainText('NaN');
    expect(warnings).toEqual([]);
  });
});
