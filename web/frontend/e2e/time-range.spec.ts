import { expect, test, type Page } from '@playwright/test';

// 시간 고르기(DESIGN.md §4.16): 끌어서 확대하기, 달력, 주소. 계산은 timeRange.test.ts가 본다.
const HOST = './servers/server_mock_edge_host_01';
const plot = (page: Page) => page.locator('[data-plot*=","]').first();
const range = (page: Page) => page.getByRole('group', { name: '기간' });
/** 그래프의 가로 30%에서 60%까지 끈다. 놓지는 않는다. */
async function drag(page: Page) {
  const box = (await plot(page).boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.3, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 4 });
}

test('dragging a chart zooms every chart, follows to another tab, and goes back', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure`);
  await expect(plot(page)).toBeVisible();
  await drag(page);
  // 함께 놓인 그래프에도 띠가 있고, Esc는 취소한다.
  await expect(page.locator('[data-zoom-band]')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('[data-zoom-band]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/from=/);

  await drag(page);
  await page.mouse.up();
  await expect(page).toHaveURL(/from=[^&]+Z&to=[^&]+Z/);
  await expect(page.getByRole('banner').getByText('지난 시간', { exact: true })).toBeVisible();
  await expect(page.getByRole('switch', { name: '자동 갱신' })).not.toBeChecked();
  const zoomed = new URL(page.url()).search;

  await page.getByRole('tab', { name: /^로그/ }).or(page.getByRole('link', { name: /^로그/ })).first().click();
  await expect(page).toHaveURL(/\/logs/);
  expect(new URL(page.url()).searchParams.get('from')).toBe(new URLSearchParams(zoomed).get('from'));
  await page.goBack();
  await expect(page).toHaveURL(/\/infrastructure\?from=/);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(range(page).getByRole('button', { name: '6시간' })).toHaveAttribute('aria-pressed', 'true');
});

test('the calendar picks a past time and says why a wrong one does not apply', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure`);
  await page.getByRole('button', { name: '다른 시간 고르기' }).click();
  const calendar = page.getByRole('dialog', { name: '기간 고르기' });
  await calendar.getByLabel('시작').fill('2026-12-05T21:30');
  await calendar.getByLabel('끝').fill('2026-12-05T21:00');
  await calendar.getByRole('button', { name: '적용' }).click();
  await expect(calendar.getByRole('alert')).toHaveText('끝은 시작보다 늦어야 합니다');
  await calendar.getByLabel('끝').fill('2026-12-05T22:20');
  await calendar.getByRole('button', { name: '적용' }).click();
  await expect(calendar).toHaveCount(0);
  await expect(page.getByRole('button', { name: /12월 5일 21:30 ~ 22:20, 다른 시간 고르기/ })).toBeVisible();
  // 옮기는 길이는 보고 있는 길이다.
  await page.getByRole('button', { name: '이전 50분' }).click();
  await expect(page.getByRole('button', { name: /12월 5일 20:40 ~ 21:30/ })).toBeVisible();
});

test('a link to a past time opens that time, and turning on auto refresh returns to now', async ({ page }) => {
  await page.goto(`${HOST}/infrastructure?from=2026-12-05T12:30:00Z&to=2026-12-05T13:20:00Z`);
  const cpu = page.locator('section, article, div').filter({ has: page.getByRole('heading', { name: 'CPU' }) }).last();
  await expect(cpu).toBeVisible();
  await expect(page.getByRole('banner').getByText('지난 시간', { exact: true })).toBeVisible();
  // 지금 값은 없다.
  await expect(page.locator('main').getByText('현재', { exact: true })).toHaveCount(0);
  await page.getByRole('switch', { name: '자동 갱신' }).click();
  await expect(page).toHaveURL(/range=50m/);
  await expect(page.locator('main').getByText('현재', { exact: true }).first()).toBeVisible();
});

test('a press picks one interval and a drag zooms', async ({ page }) => {
  await page.goto(`${HOST}/api`);
  await expect(plot(page)).toBeVisible();
  const box = (await plot(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
  await expect(page).toHaveURL(/[?&]at=\d+/);
  await expect(page).not.toHaveURL(/from=/);
  await drag(page);
  await page.mouse.up();
  await expect(page).toHaveURL(/from=/);
  await expect(page).not.toHaveURL(/[?&]at=/);
});

test('the time picked on a CPU chart leads through the containers to that container\'s logs', async ({ page }) => {
  const DOCKER = './servers/agent_demo_01';
  await page.goto(`${DOCKER}/infrastructure`);
  await expect(plot(page)).toBeVisible();
  await drag(page);
  await page.mouse.up();
  await expect(page).toHaveURL(/from=[^&]+Z&to=[^&]+Z/);
  const picked = new URL(page.url()).searchParams;
  const sameTime = () => expect.poll(() => { const now = new URL(page.url()).searchParams; return [now.get('from'), now.get('to')]; }).toEqual([picked.get('from'), picked.get('to')]);

  // 컨테이너 탭: CPU와 메모리는 그 시간의 평균이고 평균이 높은 순이다.
  await page.getByRole('link', { name: 'CPU 컨테이너별로 보기' }).click();
  await expect(page).toHaveURL(/\/containers\?sort=cpu&from=/);
  await sameTime();
  await expect(page.getByText(/CPU와 메모리는 .+의 평균/)).toBeVisible();
  const rows = page.getByRole('table', { name: '컨테이너 표' }).locator('tbody tr');
  await expect(rows.first().getByText(/^최대 [\d.]+%$/).filter({ visible: true })).toBeVisible();

  // 컨테이너: 개요의 카드와 로그가 그 시간의 것이고, 로그 탭도 같은 시간이다.
  await rows.first().getByRole('link').first().click();
  await expect(page).toHaveURL(/\/containers\/[^/?]+\?from=/);
  await sameTime();
  await expect(page.getByRole('heading', { name: '고른 시간의 로그' })).toBeVisible();
  await expect(page.getByText('값은 고른 시간의 평균이고, 선은 추이입니다')).toBeVisible();
  await page.getByRole('tab', { name: '로그', exact: true }).click();
  await expect(page).toHaveURL(/tab=logs/);
  await sameTime();

  // 서버의 로그 탭에서 고른 컨테이너를 열어도 같은 시간이고, `지금 값 보기`는 지금으로 돌아간다.
  await page.goto(`${DOCKER}/logs?${picked}`);
  await page.getByRole('region', { name: '대상별 로그' }).getByRole('button', { name: /^shop\/api/ }).click();
  await sameTime();
  await page.getByRole('link', { name: '컨테이너 정보', exact: true }).click();
  await expect(page).toHaveURL(/\/containers\/[^/?]+\?tab=logs/);
  await sameTime();
  await page.goto(`${DOCKER}/containers?${picked}`);
  await page.getByRole('button', { name: '지금 값 보기' }).click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(page.getByText(/CPU와 메모리는/)).toHaveCount(0);
});

// 기간 버튼은 탭 줄의 오른쪽 끝 한 자리다. 기간이 없는 탭으로 옮겨도 탭과 본문은 움직이지 않는다.
for (const [name, url, tabs] of [
  ['server', './servers/server_mock_db_primary_01', ['개요', 'DB', '메트릭']],
  ['app', './servers/server_mock_edge_host_01/apps/observed_mock_orders?tab=requests', ['API 요청', '트레이스', '로그', '메트릭']],
  ['container', './servers/agent_demo_01/containers/shop%3Aapi', ['개요', 'API 요청', '트레이스', '로그', '메트릭', '인프라']],
] as const) {
  test(`the range stays at the end of the tab row on every ${name} tab`, async ({ page }) => {
    await page.goto(url);
    const places = new Set<string>();
    for (const label of tabs) {
      const tab = page.getByRole('tab', { name: new RegExp(`^${label}`) });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const ranged = !(name === 'server' && label === '개요');
      await expect(range(page)).toHaveCount(ranged ? 1 : 0);
      if (label === '로그') await expect(range(page).getByRole('button', { name: '24시간' })).toHaveAttribute('aria-pressed', 'true');
      const row = page.getByRole('group', { name: `${label} 탭 조작` });
      if (ranged) {
        const box = (await row.boundingBox())!;
        places.add(`기간 ${Math.round(box.x + box.width)},${Math.round(box.y)}`);
      }
      places.add(`본문 ${Math.round((await page.getByRole('tabpanel').boundingBox())!.y)}`);
    }
    expect([...places]).toHaveLength(2);
  });
}
