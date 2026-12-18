import { expect, test, type Locator, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL, reducedMotion: 'reduce' });

async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

/** 바뀐 입력이 남은 창을 닫으려 하면 뜨는 확인에서 버린다. 처음 포커스는 안전한 `계속 입력`이다. */
async function discardDraft(page: Page) {
  const ask = page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' });
  await expect(ask.getByRole('button', { name: '계속 입력' })).toBeFocused();
  await ask.getByRole('button', { name: '버리고 닫기' }).click();
}

test('[16] add/edit/delete dialogs trap focus and return it to their keyboard trigger', async ({ page }) => {
  await uptimeFixture(page); await page.goto('./servers/server-1/uptime');
  const add = page.getByRole('button', { name: '업타임 모니터 추가', exact: true });
  await tabTo(page, add); await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
  await expect(dialog).toBeVisible();
  for (const key of ['Tab', 'Shift+Tab', ...Array(12).fill('Tab'), ...Array(12).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  const type = dialog.getByRole('combobox', { name: /^방식/ });
  // APG select-only combobox: 닫힌 상자의 화살표는 목록을 열기만 하고(값은 그대로), 열린 목록의 화살표는 가리킴만 옮기며
  // Enter가 고른다. Escape는 목록만 닫고 대화 상자는 남는다. Tab은 고르지 않고 닫는다.
  await tabTo(page, type); await page.keyboard.press('ArrowDown');
  await expect(type).toHaveAttribute('aria-expanded', 'true');
  const listbox = page.getByRole('listbox');
  const pointed = () => type.evaluate((element) => document.getElementById(element.getAttribute('aria-activedescendant') ?? '')?.textContent);
  expect(await pointed()).toBe(await type.textContent());
  await expect(dialog.getByRole('textbox', { name: '호스트', exact: true })).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  expect(await pointed()).not.toBe(await type.textContent());
  await page.keyboard.press('Escape');
  await expect(listbox).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '호스트', exact: true })).toHaveCount(0);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Tab');
  await expect(listbox).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: '호스트', exact: true })).toHaveCount(0);
  await type.focus();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: '호스트', exact: true })).toBeVisible();
  await expect(type).toBeFocused();
  await expect(type).toHaveAttribute('aria-expanded', 'false');
  // A hover hint can coexist with keyboard focus on the Select. Its first
  // Escape belongs to the hint, so make that state explicit instead of timing it.
  await dialog.getByRole('button', { name: '닫기', exact: true }).hover();
  await expect(dialog.getByRole('tooltip')).toHaveText('닫기');
  await expect(type).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('tooltip')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  // 방식을 바꾼 창이라 Escape는 먼저 묻는다(× · 바깥 클릭과 같은 길). 버리면 닫히고 포커스는 연 버튼으로 돌아간다.
  await page.keyboard.press('Escape');
  await discardDraft(page);
  await expect(dialog).toHaveCount(0); await expect(add).toBeFocused();
  const target = page.getByRole('link', { name: 'Public API', exact: true });
  await tabTo(page, target); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Public API', exact: true })).toBeVisible();
  const edit = page.getByRole('button', { name: '수정', exact: true });
  await tabTo(page, edit); await page.keyboard.press('Enter');
  const editDialog = page.getByRole('dialog', { name: '업타임 모니터 수정' });
  // 대화 상자가 열리며 받은 첫 포커스에는 힌트를 띄우지 않는다: 첫 Escape가 힌트에 먹히지 않고 대화 상자를 닫는다.
  await expect(editDialog.getByRole('button', { name: '닫기', exact: true })).toBeFocused();
  await expect(editDialog.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(editDialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  // 삭제는 더보기 메뉴의 마지막 항목이다(DESIGN.md §4.1 상세 헤더). 메뉴는 첫 항목에 포커스를 두고, 위 화살표는 끝으로 돈다.
  const more = page.getByRole('button', { name: '더보기', exact: true });
  await tabTo(page, more); await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: '삭제', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: /모니터를 삭제할까요\?$/ });
  await expect(confirm.getByRole('button', { name: '취소', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(confirm.getByRole('button', { name: '모니터 삭제', exact: true })).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  // 대화 상자가 닫히면 포커스는 사라진 메뉴 항목이 아니라 더보기 버튼으로 돌아온다.
  await expect(confirm).toHaveCount(0); await expect(more).toBeFocused();
});

test('[16] Escape reaches the add dialog when no child overlay is open, and asks before dropping the change', async ({ page }) => {
  await uptimeFixture(page); await page.goto('./servers/server-1/uptime');
  await page.mouse.move(0, 0);
  const add = page.getByRole('button', { name: '업타임 모니터 추가', exact: true });
  await tabTo(page, add); await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '업타임 모니터 추가' });
  const type = dialog.getByRole('combobox', { name: /^방식/ });
  await tabTo(page, type);
  for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await page.keyboard.press(key);
  await expect(dialog.getByRole('textbox', { name: '호스트', exact: true })).toBeVisible();
  await expect(type).toBeFocused();
  await expect(type).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await discardDraft(page);
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
});

test('[16] mobile keyboard focus remains above bottom navigation and charts are single stops', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await uptimeFixture(page); await page.goto('./servers/server-1/monitors/http-monitor');
  await expect(page.getByRole('heading', { name: 'Public API', exact: true })).toBeVisible();
  const history = page.getByRole('slider', { name: /최근 90일/ });
  const response = page.getByRole('application', { name: /응답 시간 추이/ });
  // Each chart is one stop: the 90-day strip, then the outage history's three filters (same uptime block), then the response
  // card's period picker (its title row, DESIGN.md §4.2) and the response chart.
  await tabTo(page, history); await page.keyboard.press('End');
  for (const name of ['전체', '장애 구간', '실패한 체크']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('group', { name: '장애 이력 구분' }).getByRole('button', { name, exact: true })).toBeFocused();
  }
  for (const name of ['1시간', '6시간', '24시간']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('group', { name: '기간' }).getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab'); await expect(response).toBeFocused();
  await page.keyboard.press('Home'); await page.keyboard.press('End');
  // Measure the real bottom navigation; a guessed height would hide a focus ring it covers.
  const bottomNav = page.getByRole('navigation', { name: '하단 메뉴' });
  await expect(bottomNav).toBeVisible();
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    await expect.poll(async () => {
      const navTop = (await bottomNav.boundingBox())!.y;
      return page.evaluate((bottom) => {
        const element = document.activeElement as HTMLElement;
        if (!element.closest('main')) return true;
        const rect = element.getBoundingClientRect();
        return rect.bottom <= bottom + 1 && rect.top >= 0;
      }, navTop);
    }).toBe(true);
  }
});
