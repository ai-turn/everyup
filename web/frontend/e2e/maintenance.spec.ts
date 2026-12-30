import { expect, test, type Page } from '@playwright/test';

// 점검 시간(목업 §2): 환경 설정의 요약 줄 → 하위 페이지 → 추가 → 모니터 상세의 "점검 중"과 장애 이력의 점검 행.
// 데모(mock)의 점검은 예정된 매주 재시작 하나와 지난 메일 릴레이 점검 하나다(src/mocks/maintenance.ts).

// 앱 안에서 주소를 바꾼다. mock의 변경(추가한 점검)이 남는다.
async function goWithinApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState(null, '', `${window.location.pathname.replace(/\/settings.*$/, '')}${to}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

test('a maintenance window added in settings shows on the monitor as 점검 중', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '점검 시간', exact: true }).click();
  await expect(page.getByRole('heading', { name: '점검 시간', level: 1 })).toBeVisible();
  const tabs = page.getByRole('group', { name: '점검 구분' });
  await expect(tabs.getByRole('button', { name: /^진행 중·예정\s*1$/ })).toHaveAttribute('aria-pressed', 'true');
  // 꺼지는 알림의 범위를 말하고 모니터 수는 적지 않는다: 모니터가 없는 서버도 끌 알림이 있다.
  await expect(page.getByRole('table', { name: '점검 시간' })).toContainText('서버의 모든 알림 끔');
  await expect(page.getByRole('table', { name: '점검 시간' })).toContainText('주간 재시작');
  await expect(page.getByRole('table', { name: '점검 시간' })).toContainText('매주 일요일 03:00 ~ 03:30');

  await page.getByRole('button', { name: '점검 추가' }).click();
  const dialog = page.getByRole('dialog', { name: '점검 추가' });
  // 비운 채 추가하면 이름과 대상을 묻는다.
  await dialog.getByRole('button', { name: '점검 추가' }).click();
  await expect(dialog.getByText('이름을 입력하세요', { exact: true })).toBeVisible();
  await expect(dialog.getByText('대상을 하나 이상 선택하세요', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('이름')).toBeFocused();

  await dialog.getByLabel('이름').fill('DB 엔진 업그레이드');
  // 이름을 채우면 다음 오류는 맨 뒤의 대상이다. 포커스가 그 묶음으로 가고 오류 문장이 보인다.
  await dialog.getByRole('button', { name: '점검 추가' }).click();
  await expect(dialog.getByRole('group', { name: '대상', exact: true })).toBeFocused();
  await expect(dialog.getByText('대상을 하나 이상 선택하세요', { exact: true })).toBeInViewport();
  // 대상은 그룹 전환으로 한 그룹씩 보인다. 처음은 서버다.
  const kinds = dialog.getByRole('group', { name: '대상 종류' });
  await expect(kinds.getByRole('button', { name: /^서버 \d+$/ })).toHaveAttribute('aria-pressed', 'true');
  const silence = dialog.getByRole('checkbox', { name: /점검 중 알림 끄기/ });
  await dialog.getByRole('checkbox', { name: 'batch-host-01' }).check();
  await expect(silence).toHaveAccessibleName(/선택한 서버의 업타임, 컨테이너, CPU·메모리·디스크, 로그, API 요청, 메트릭 알림을 모두 끕니다/);
  // 고른 서버의 모니터는 체크된 채 잠긴다.
  await kinds.getByRole('button', { name: /^업타임 모니터 \d+$/ }).click();
  const included = dialog.getByRole('checkbox', { name: /batch-host-01에 포함/ }).first();
  await expect(included).toBeChecked();
  await expect(included).toBeDisabled();
  await kinds.getByRole('button', { name: /^서버 \d+$/ }).click();
  await dialog.getByRole('checkbox', { name: 'batch-host-01' }).uncheck();
  await kinds.getByRole('button', { name: /^업타임 모니터 \d+$/ }).click();
  await dialog.getByRole('checkbox', { name: /Storefront/ }).check();
  await expect(dialog.getByText('업타임 모니터 1개 선택', { exact: true })).toBeVisible();
  const now = new Date();
  await dialog.getByLabel('시작').fill(localInput(new Date(now.getTime() - 20 * 60_000)));
  await dialog.getByLabel('종료').fill(localInput(new Date(now.getTime() + 100 * 60_000)));
  await expect(dialog.getByText(/, 2시간/)).toBeVisible();
  await expect(silence).toBeChecked();
  await expect(silence).toHaveAccessibleName(/선택한 업타임 모니터의 알림만 끕니다/);
  await dialog.getByRole('button', { name: '점검 추가' }).click();
  await expect(dialog).toBeHidden();

  // 결과는 창이 닫힌 뒤에도 읽을 만큼 떠 있다(전에는 창과 함께 0.2초 만에 사라졌다).
  const toast = page.locator('.toast-layer').getByText('점검을 추가했습니다').first();
  await expect(toast).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(toast).toBeVisible();

  // 진행 중과 예정은 한 표이고 진행 중이 먼저다.
  await expect(tabs.getByRole('button', { name: /^진행 중·예정\s*2$/ })).toHaveAttribute('aria-pressed', 'true');
  const table = page.getByRole('table', { name: '점검 시간' });
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').first()).toContainText('DB 엔진 업그레이드');
  await expect(table.locator('tbody tr').first()).toContainText('모니터 1개의 알림 끔');
  await expect(table).toContainText('DB 엔진 업그레이드');
  await expect(table).toContainText(/진행 중, \d\d:\d\d부터 \(남은 시간/);
  await expect(table).toContainText('Storefront');

  // 모니터 상세: 상태는 대기의 점선 동그라미에 "점검 중", 그 옆에 회차·이름과 알림 꺼짐.
  await goWithinApp(page, '/servers/server_mock_edge_host_01/monitors/uptime_mock_store');
  await expect(page.getByRole('heading', { name: 'Storefront', level: 1 })).toBeVisible();
  await expect(page.getByText('점검 중', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/\d\d:\d\d ~ (\d+월 \d+일 )?\d\d:\d\d, DB 엔진 업그레이드/).first()).toBeVisible();
  await expect(page.getByText('알림 꺼짐', { exact: true })).toBeVisible();
  const history = page.locator('section').filter({ has: page.getByRole('heading', { name: '이력', exact: true }) });
  await expect(history.locator('tbody tr').filter({ hasText: 'DB 엔진 업그레이드' })).toContainText('진행 중');

  // 머리말의 `점검 수정`은 그 점검의 수정 창을 연다(모니터의 `수정`과 이름이 겹치지 않게).
  await page.getByRole('link', { name: '점검 수정', exact: true }).first().click();
  const edit = page.getByRole('dialog', { name: '점검 수정' });
  await expect(edit.getByLabel('이름')).toHaveValue('DB 엔진 업그레이드');
  await edit.getByRole('button', { name: '취소' }).click();

  // `지금 끝내기`는 묻지 않고 끝내고, 점검은 지난 점검에 남는다.
  await table.getByRole('button', { name: 'DB 엔진 업그레이드 더보기' }).click();
  await expect(page.getByRole('menuitem').first()).toHaveText('지금 끝내기');
  await page.getByRole('menuitem', { name: '지금 끝내기' }).click();
  await expect(page.locator('.toast-layer').getByText('점검을 끝냈습니다').first()).toBeVisible();
  await expect(table).not.toContainText('DB 엔진 업그레이드');
  await tabs.getByRole('button', { name: /^지난 점검/ }).click();
  await expect(table).toContainText('DB 엔진 업그레이드');
});

test('past windows are read-only and can be made again; weekly windows show the next run', async ({ page }) => {
  await page.goto('./settings/maintenance');
  const tabs = page.getByRole('group', { name: '점검 구분' });
  await tabs.getByRole('button', { name: /^지난 점검/ }).click();
  // 탭은 주소에 남아 새로고침해도 그대로다.
  await expect(page).toHaveURL(/tab=past/);
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: '메일 릴레이 인증서 교체' });
  await row.getByRole('button', { name: /더보기/ }).click();
  await expect(page.getByRole('menuitem', { name: '수정' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: '다시 만들기' }).click();
  const dialog = page.getByRole('dialog', { name: '점검 다시 만들기' });
  await expect(dialog.getByLabel('이름')).toHaveValue('메일 릴레이 인증서 교체');
  // 모니터만 미리 골랐으면 모니터 그룹으로 열리고, 요약 줄이 고른 대상을 말한다.
  await expect(dialog.getByText('업타임 모니터 1개 선택', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /Mail relay smtp/ })).toBeChecked();
  await dialog.getByRole('group', { name: '대상 종류' }).getByRole('button', { name: /^서버 \d+$/ }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Mail relay', exact: true })).not.toBeChecked();
  await expect(dialog.getByText(/, 30분$/)).toBeVisible();

  await dialog.getByRole('group', { name: '반복' }).getByRole('button', { name: '매주' }).click();
  await dialog.getByRole('group', { name: '요일' }).getByRole('button', { name: '일' }).click();
  await expect(dialog.getByText(/다음 점검 \d+월 \d+일\s03:00/)).toBeVisible();
  // 시작과 종료가 같으면 도움말이 `1일`이라 하지 않고, 저장하려 하면 고칠 일을 말한 뒤 종료 칸으로 간다.
  // 시작을 옮기면 길이를 지켜 종료도 옮긴다.
  await dialog.getByLabel('시작').fill('05:00');
  await expect(dialog.getByLabel('종료')).toHaveValue('06:00');
  await dialog.getByLabel('시작').fill('03:00');
  await dialog.getByLabel('종료').fill('03:00');
  await expect(dialog.getByText(/, 1일/)).toHaveCount(0);
  await dialog.getByRole('button', { name: '점검 추가' }).click();
  await expect(dialog.getByLabel('종료')).toHaveAccessibleDescription('종료 시각을 시작 시각과 다르게 설정하세요');
  await expect(dialog.getByLabel('종료')).toBeFocused();
  await expect(dialog.getByLabel('시작')).not.toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('종료').fill('04:00');
  await dialog.getByRole('button', { name: '점검 추가' }).click();
  await expect(dialog).toBeHidden();
  // 지난 탭에서 만들어도 새 점검이 있는 탭으로 간다.
  await expect(tabs.getByRole('button', { name: /^진행 중·예정/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('table', { name: '점검 시간' }).getByRole('row').filter({ hasText: '메일 릴레이 인증서 교체' })).toContainText('매주 일요일 03:00 ~ 04:00');
});

test('a read-only account cannot open the edit dialog from a link', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ user_id: 2, username: 'viewer@example.com', name: '정도윤', role: 'viewer' })));
  await page.goto('./settings/maintenance?edit=maintenance_mock_weekly');
  await expect(page.getByRole('table', { name: '점검 시간' })).toContainText('주간 재시작');
  await expect(page.getByText('읽기 전용 계정은 점검을 수정할 수 없습니다. 관리자에게 요청하세요.').first()).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/maintenance$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /점검 추가|더보기/ })).toHaveCount(0);
});
