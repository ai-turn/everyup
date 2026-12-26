import { expect, test } from '@playwright/test';

// 인프라 메뉴 점검(plans/infra-menu-ux-evaluation-results.md)에서 고친 동작. 서버 구성은 src/mocks/SCENARIOS.md를 따른다.
// 옛 인프라 목록(사용률 순 정렬)은 서버 목록이 대신한다. 상태가 나쁜 순서와 사용률 원인은 servers-list.spec.ts가 확인한다.

test('infrastructure detail shows that host\'s own values in the chart headers', async ({ page }) => {
  await page.goto('./servers/server_mock_db_primary_01/infrastructure');
  const memory = page.locator('section', { has: page.getByRole('heading', { name: '메모리', exact: true }) });
  await expect(memory.getByText('84.6%')).toBeVisible();
  // 상태는 연결 여부(연결 활성)가 아니라 수집한 값으로 말한다. 서버 탭에서는 서버 목록과 같은 판정이다.
  // 그 원인은 바로 아래 메모리 카드가 말하므로, 카드가 한 줄로 서는 좁은 폭에서만 상태 줄에 있다.
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('메모리 84.6%(기준 70%)', { exact: true })).toBeHidden();
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(panel.getByText('메모리 84.6%(기준 70%)', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(panel.getByText(/^마지막 수신/)).toBeVisible();
  await expect(page.getByText('연결 활성')).toHaveCount(0);
  // 차트 머리는 서버 상태와 같은 말(확인 필요)을 쓰고, 그 기준선(70%)은 선 위 이름표로 알림 규칙 선과 따로 그린다.
  await expect(memory.getByText('확인 필요', { exact: true })).toBeVisible();
  await expect(memory.getByText('확인 필요 70%', { exact: true })).toBeVisible();

  // 툴팁은 마우스 전용이라, 키보드로 고른 시점의 값은 차트 아래 글로 읽힌다.
  await memory.getByRole('group', { name: /메모리 추이/ }).focus();
  await page.keyboard.press('End');
  await expect(memory.getByText(/사용률 84\.6%/)).toBeVisible();
});
