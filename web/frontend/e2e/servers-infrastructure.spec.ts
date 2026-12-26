import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { menuItem } from './fixtures/menu';

// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다. mock은 쓰기 요청을 메모리에 반영하지만
// page.goto는 앱을 새로 띄워 그 메모리를 버린다. 변경 뒤에는 앱 안에서(뒤로 가기, 링크) 이동한다.
const EDGE = 'server_mock_edge_host_01';
const EMPTY = 'server_mock_staging_empty';
const panel = (page: Page) => page.getByRole('tabpanel');

// 리소스 이름이 서버 이름과 같으면 패널 제목(h2)은 스크린리더에만 있는 "인프라"다.
const infraHeading = (page: Page) => panel(page).getByRole('heading', { level: 2, name: '인프라', exact: true });

test('a server with infrastructure shows usage trends and connection info', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/infrastructure`);
  await expect(infraHeading(page)).toBeAttached();
  const memory = panel(page).locator('section', { has: page.getByRole('heading', { name: '메모리', exact: true }) });
  await expect(memory.getByRole('group', { name: /메모리 추이/ })).toBeVisible();
  const disk = panel(page).locator('section', { has: page.getByRole('heading', { name: '디스크', exact: true }) });
  await expect(disk.getByText('마운트 /')).toBeVisible();
  // 연결 정보는 접혀 있다.
  await panel(page).locator('summary', { hasText: '연결 정보' }).click();
  await expect(panel(page).getByText('API Key', { exact: true })).toBeVisible();
  await expect(panel(page).getByText('OpenTelemetry Collector', { exact: true })).toBeVisible();
  // 연결 중지는 드문 조작이라 더보기에 있다.
  await expect(panel(page).getByRole('button', { name: '연결 중지' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: '더보기' }).click();
  await expect(page.getByRole('menuitem', { name: '연결 중지' })).toBeVisible();
  await page.keyboard.press('Escape');
  // 서버 이름이 유일한 h1이고, 새로고침은 머리말에만 있다.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(panel(page).getByRole('button', { name: '새로고침' })).toHaveCount(0);
});

test('an address with a target id goes to the first screen of the tab', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/infrastructure/infra_mock_edge_01`);
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/infrastructure$`));
  await expect(infraHeading(page)).toBeAttached();
});

test('connecting infrastructure to an empty server shows the setup once and then the detail', async ({ page }) => {
  await page.goto(`./servers/${EMPTY}/infrastructure`);
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 인프라를 연결하세요' })).toBeVisible();
  await panel(page).getByRole('button', { name: '인프라 연결' }).click();
  const dialog = page.getByRole('dialog', { name: '인프라 연결' });
  // 리소스는 서버마다 하나라 이름을 묻지 않고 서버 이름을 쓴다.
  await expect(dialog.getByLabel('인프라 이름')).toHaveCount(0);
  await dialog.getByRole('button', { name: '연결', exact: true }).click();

  await expect(dialog.getByText('인프라를 연결할 준비가 되었습니다')).toBeVisible();
  // 처음 보이는 방식은 Linux이고 붙여 넣을 명령 하나뿐이다. Windows도 명령 하나이고, Docker로 바꾸면 설정 파일과 API Key가 나온다.
  const copyCommand = dialog.getByRole('button', { name: '설치 명령 복사' });
  await expect(copyCommand).toBeFocused();
  await expect(dialog.getByText(/collector\/install\.sh.*\| sudo sh -s -- /)).toBeVisible();
  await dialog.getByRole('button', { name: 'Windows', exact: true }).click();
  await expect(dialog.getByText(/collector\/install\.ps1.* -ApiKey /)).toBeVisible();
  await dialog.getByRole('button', { name: 'Docker', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'API Key 복사' })).toBeVisible();
  await expect(copyCommand).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Linux', exact: true }).click();
  // 서버 데이터를 다시 불러와 본문이 바뀌어도 한 번만 볼 수 있는 안내는 닫히지 않는다.
  // 대화 상자가 모달이라 새로고침을 누를 수 없다. 자동 갱신이 다시 보일 때 한 번 도는 것을 이용한다.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(infraHeading(page)).toBeAttached();
  await expect(dialog.getByText('인프라를 연결할 준비가 되었습니다')).toBeVisible();

  // 키를 복사하기 전에 닫으려 하면 한 번 묻는다. 돌아가면 키가 그대로 있다.
  await dialog.getByRole('button', { name: '인프라 보기' }).click();
  const unsaved = page.getByRole('dialog', { name: 'API Key를 복사하지 않았습니다' });
  await unsaved.getByRole('button', { name: '돌아가기' }).click();
  await expect(unsaved).toHaveCount(0);
  await copyCommand.click();
  await dialog.getByRole('button', { name: '인프라 보기' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/servers/${EMPTY}/infrastructure$`));
  await expect(infraHeading(page)).toBeAttached();
  await expect(panel(page).getByRole('heading', { name: '첫 메트릭을 기다리는 중입니다' })).toBeVisible();
  // 서버 이름으로 만들었으므로 상태 줄에 리소스 이름을 따로 적지 않는다.
  await expect(panel(page).getByText('staging-empty', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '인프라를 연결했습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();
});

test('moving infrastructure skips servers that have one and opens it on the new server', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/infrastructure`);
  await (await menuItem(panel(page), '다른 서버로 옮기기')).click();
  const dialog = page.getByRole('dialog', { name: '다른 서버로 옮기기' });
  await expect(dialog.getByRole('radio', { name: /^db-primary-01/ })).toBeDisabled();
  await expect(dialog.getByRole('radio', { name: /^batch-host-01/ })).toBeDisabled();
  await expect(dialog.getByRole('radio', { name: /^edge-host-01/ })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'payments-api' }).check();
  await dialog.getByRole('button', { name: '옮기기' }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/servers\/server_mock_payments_api\/infrastructure$/);
  await expect(page.getByRole('heading', { level: 1, name: 'payments-api' })).toBeVisible();
  await expect(infraHeading(page)).toBeAttached();
  // 리소스 이름이 서버 이름과 다르면 상태 줄에 함께 적는다.
  await expect(panel(page).getByText('edge-host-01', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '인프라 리소스를 옮겼습니다' })).toBeVisible();
  await expect(panel(page)).toBeFocused();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/infrastructure$`));
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 인프라를 연결하세요' })).toBeVisible();
});

test('deleting infrastructure returns the tab to the connect prompt', async ({ page }) => {
  await page.goto(`./servers/${EDGE}/infrastructure`);
  await (await menuItem(panel(page), '삭제')).click();
  await page.getByRole('dialog', { name: /인프라를 삭제할까요\?$/ }).getByRole('button', { name: '인프라 삭제' }).click();
  await expect(panel(page).getByRole('heading', { level: 2, name: '이 서버의 인프라를 연결하세요' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/servers/${EDGE}/infrastructure$`));
  await expect(panel(page)).toBeFocused();
});

// 수집이 끊겼거나 아직 수신 전인 리소스는 데모 데이터에 없으므로 API를 가로챈다.
test.describe('collection states outside the demo data', () => {
  test.use({ baseURL: API_URL });
  const at = '2026-11-01T00:00:00Z';
  const resource = (changes: Record<string, unknown>) => ({
    id: 'r1', name: 'web-01', serverId: 's1', isActive: true, apiKeyMasked: 'evup_****0001', adapter: 'otel-collector', createdAt: at, updatedAt: at, ...changes,
  });

  async function serve(page: Page, infra: Record<string, unknown>) {
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const data = path === '/servers' ? [{ id: 's1', name: 'web-01', createdAt: at, updatedAt: at }]
        : path === '/infrastructure-resources' ? [infra] : [];
      await route.fulfill({ json: { success: true, data } });
    });
  }

  // 수집 지연·연결 중지와 사용률 기준 문구는 serverStatus.test.ts의 infrastructurePanelStatus가 본다. 여기서는 상태 줄에 연결되는지만 본다.
  for (const [name, changes, label, reason] of [
    ['not received yet', {}, '확인 필요', '수신 대기'],
  ] as const) {
    test(`a resource that has ${name} says why without repeating the state`, async ({ page }) => {
      await serve(page, resource(changes));
      await page.goto('./servers/s1/infrastructure');
      const status = panel(page).getByText(label, { exact: true });
      await expect(status).toBeVisible();
      await expect(panel(page).getByText(reason, { exact: true })).toBeVisible();
      await expect(panel(page).getByText('데이터 확인 필요')).toHaveCount(0);
    });
  }
});
