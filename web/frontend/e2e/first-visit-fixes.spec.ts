import { expect, test } from '@playwright/test';

const payment = './servers/agent_demo_01/containers/shop%3Apayment-worker';

for (const scenario of ['정상 운영', '장애 있음']) {
  test(`${scenario} demo collection preserves its intended status after three minutes`, async ({ page }) => {
    await page.clock.install();
    await page.goto('./');
    await page.getByRole('combobox', { name: '데모 시나리오' }).click();
    await page.getByRole('option', { name: scenario, exact: true }).click();
    const status = scenario === '정상 운영' ? page.getByRole('region', { name: '요약' }).filter({ hasText: /진행 중 장애0건/ }).filter({ hasNotText: /장애 \d+대|확인 필요/ }) : page.getByRole('region', { name: '요약' }).filter({ hasText: /장애 2대, 확인 필요 3대/ });
    await expect(status).toBeVisible();
    await page.clock.fastForward(180_000);
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(status).toBeVisible();
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: /^서버/ }).click();
    await page.getByRole('link', { name: /^개요/ }).click();
    await expect(status).toBeVisible();
  });
}

test('first-start creation stays visible and identifies the simulated installation', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('combobox', { name: '데모 시나리오' }).click();
  await page.getByRole('option', { name: '설치 직후', exact: true }).click();
  // Docker 호스트도 서버 추가에서 시작한다(ADR 0012): 이름을 정하고 연결 방식으로 Docker Collector 설치를 고른다.
  await page.locator('section').filter({ hasText: '아직 서버가 없습니다' })
    .getByRole('link', { name: '서버 추가', exact: true }).click();
  await page.getByRole('textbox', { name: '이름' }).fill('first-visit-example');
  await page.getByRole('radio', { name: /^Docker Collector 설치/ }).check();
  await page.getByRole('button', { name: '서버 추가', exact: true }).click();
  // 설치는 같은 패널 안에서 이어지고, 옆 목록에 새 서버가 설치 대기로 나타난다.
  const panel = page.getByRole('dialog', { name: '서버 추가' });
  await expect(panel).toContainText('서버 first-visit-example에 Docker Collector를 설치합니다.');
  await expect(panel.getByText(/예시 설치 화면입니다/)).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByRole('link', { name: '실제 설치 방법 보기' })).toHaveAttribute('href', /guide\/quickstart/);
  await panel.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'first-visit-example' })).toContainText('Docker Collector 설치 대기');
});

test('a nested trace button opens with Enter and Space and restores focus', async ({ page }) => {
  await page.goto(`${payment}?tab=logs`);
  const trace = page.getByRole('button', { name: '트레이스', exact: true }).first();
  const dialog = page.getByRole('dialog', { name: '트레이스 상세' });
  for (const key of ['Enter', 'Space']) {
    await trace.focus();
    await trace.press(key);
    await expect(dialog, key).toBeVisible();
    await dialog.getByRole('button', { name: '트레이스 상세 닫기', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trace, key).toBeFocused();
  }
});
