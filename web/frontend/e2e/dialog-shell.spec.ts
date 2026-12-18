import { expect, test, type Locator, type Page } from '@playwright/test';

// 모달 대화 상자의 틀(index.css `dialog:modal`, DESIGN.md §7): 창은 화면을 넘지 않고, 머리와 바닥 줄은 제자리이며
// 본문(.modal-body)만 스크롤한다. 2026-12-06까지 인프라 연결 창은 넘친 부분에 닿을 수 없었고(한 번만 보이는 실행 명령),
// 업타임 창의 저장 버튼은 390px·200% 확대에서 화면 밖에 있었다.
const EMPTY = 'server_mock_staging_empty';
const EDGE = 'server_mock_edge_host_01';
// 휴대폰과 1280×720의 200% 확대(CSS 640×360).
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 640, height: 360 }];

async function expectInViewport(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  const { height } = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

/** 창 자체는 스크롤하지 않는다(본문만 스크롤한다). */
async function expectShellOnly(dialog: Locator) {
  expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test('the uptime dialog keeps its buttons on screen and scrolls its form', async ({ page }) => {
      await page.goto(`./servers/${EDGE}/uptime`);
      // 휴대폰(640px 미만)에서는 추가 버튼이 탭 줄의 조작 자리가 아니라 목록의 검색 옆이다.
      await page.locator('#main-content').getByRole('button', { name: '업타임 모니터 추가' }).click();
      const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
      await dialog.getByText('고급', { exact: true }).click();
      // 빈 이름으로 제출해 오류 문구까지 늘린다.
      await dialog.getByRole('button', { name: '추가', exact: true }).click();
      await expectInViewport(page, dialog);
      await expectShellOnly(dialog);
      await expectInViewport(page, dialog.getByRole('button', { name: '추가', exact: true }));
      await expectInViewport(page, dialog.getByRole('heading', { name: '업타임 모니터 추가' }));
      const body = dialog.locator('.modal-body');
      expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    });

    test('the infrastructure setup result can be scrolled to its run command', async ({ page }) => {
      await page.goto(`./servers/${EMPTY}/infrastructure`);
      await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결' }).click();
      const dialog = page.getByRole('dialog', { name: '인프라 연결' });
      await dialog.getByRole('button', { name: '연결', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'API Key 복사' })).toBeVisible();
      await expectInViewport(page, dialog);
      await expectInViewport(page, dialog.getByRole('button', { name: '인프라 보기' }));
      const run = dialog.getByRole('button', { name: '실행 명령 복사' });
      await expectShellOnly(dialog);
      await run.scrollIntoViewIfNeeded();
      await expectInViewport(page, run);
      await expectInViewport(page, dialog.getByRole('button', { name: '인프라 보기' }));
    });

    test('the API token dialogs keep their only submit and close buttons on screen', async ({ page }) => {
      await page.goto('./settings/api-tokens');
      await page.getByRole('button', { name: '토큰 추가' }).click();
      const create = page.getByRole('dialog', { name: '토큰 추가' });
      await expectInViewport(page, create.getByRole('button', { name: '추가', exact: true }));
      await create.getByLabel('이름').fill('ci-nightly');
      await create.getByRole('button', { name: '추가', exact: true }).click();
      // 한 번만 보이는 토큰 창의 바닥: 주 버튼 `토큰 복사`와 보조 `닫기`가 화면 안에 있다.
      const created = page.getByRole('dialog', { name: 'ci-nightly 토큰' });
      await expectInViewport(page, created);
      await expectShellOnly(created);
      await expectInViewport(page, created.getByRole('button', { name: '토큰 복사' }));
      await expectInViewport(page, created.getByRole('button', { name: '닫기', exact: true }).last());
    });
  });
}
