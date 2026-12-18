import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';

// 서버 추가는 서버 목록 옆의 밀기 패널이다(DESIGN.md §7). 목록은 옆에 남아 계속 쓸 수 있고, 새 서버는 만들자마자 목록에 나타난다.
// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.
const panel = (page: Page) => page.getByRole('dialog', { name: '서버 추가' });
const serverRow = (page: Page, name: string) => page.getByRole('table', { name: '서버 목록' }).locator('tbody tr', { has: page.getByRole('link', { name, exact: true }) });

test.use({ viewport: { width: 1440, height: 900 } });

test('the add panel pushes the list aside, keeps it usable and closes back to the trigger', async ({ page }) => {
  await page.goto('./servers');
  const main = page.locator('#main-content');
  const before = (await main.boundingBox())!.width;
  const trigger = page.getByRole('link', { name: '서버 추가', exact: true });
  await trigger.click();
  await expect(page).toHaveURL(/\/servers\/new$/);
  await expect(panel(page)).toBeVisible();
  // 오버레이가 아니다: 스크림이 없고 목록이 패널 폭(1440에서 440px)만큼 줄어든다.
  await expect.poll(async () => before - (await main.boundingBox())!.width).toBe(440);
  await expect(panel(page)).not.toHaveAttribute('aria-modal', 'true');
  await expect(panel(page).getByRole('textbox', { name: '이름' })).toBeFocused();
  // 바닥 버튼은 내용이 짧아도 패널 바닥에 붙는다(하단 고정 바).
  const cancel = (await panel(page).getByRole('button', { name: '취소' }).boundingBox())!;
  expect(cancel.y + cancel.height).toBeGreaterThan(900 - 24);

  // 열린 동안에도 목록을 거를 수 있다. 필터는 주소에 남고 패널은 그대로다.
  await page.getByRole('textbox', { name: '서버 또는 대상 검색' }).fill('edge');
  await expect(page).toHaveURL(/\/servers\/new\?q=edge$/);
  await expect(serverRow(page, 'edge-host-01')).toBeVisible();
  await expect(serverRow(page, 'prod-server')).toHaveCount(0);
  await expect(panel(page)).toBeVisible();

  // Escape는 포커스가 패널 안에 있을 때 닫고, 연 버튼으로 포커스를 돌려준다. 필터는 남는다.
  await panel(page).getByRole('textbox', { name: '이름' }).press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/servers\?q=edge$/);
  await expect(trigger).toBeFocused();
});

test('a new server appears in the list and the panel ends with a link to it', async ({ page }) => {
  await page.goto('./servers');
  await page.getByRole('link', { name: '서버 추가', exact: true }).click();
  const name = panel(page).getByRole('textbox', { name: '이름' });
  const submit = panel(page).getByRole('button', { name: '서버 추가', exact: true });
  // 비어 있거나 공백뿐인 이름은 입력 아래의 오류로 막는다(브라우저 말풍선이 아니다, UI/UX 점검 A5).
  await submit.click();
  await expect(name).toHaveAccessibleDescription('서버 이름을 입력하세요');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await name.fill('   ');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  await submit.click();
  await expect(name).toHaveAccessibleDescription('서버 이름을 입력하세요');
  await expect(panel(page).locator('form')).toHaveAttribute('novalidate', '');

  await name.fill('new-box');
  await submit.click();
  // 결과는 패널 안에만 있다. 토스트는 패널 제목·닫기와 목록의 새 행을 덮어서 띄우지 않는다.
  await expect(panel(page).getByRole('status')).toContainText('new-box 서버를 추가했습니다');
  await expect(page.getByText('서버를 만들었습니다')).toHaveCount(0);
  await expect(serverRow(page, 'new-box')).toContainText('연결한 대상 없음');

  await panel(page).getByRole('link', { name: '서버 보기' }).click();
  await expect(page).toHaveURL(/\/servers\/server_mock_[^/]+$/);
  await expect(page.getByRole('heading', { level: 1, name: 'new-box' })).toBeVisible();
  await expect(page.getByText('아직 연결한 기능이 없습니다')).toBeVisible();
  await expect(page.getByRole('tabpanel')).toBeFocused();
});

test('typing in a second field or in the list keeps focus where it is', async ({ page }) => {
  // 예전에는 다시 그릴 때마다 useOverlay가 포커스를 이름 칸으로 끌어가, 설명에 친 `abc`가 설명=`a`, 이름=`bc`로 나뉘었다.
  await page.goto('./servers/new');
  const name = panel(page).getByRole('textbox', { name: '이름' });
  const description = panel(page).getByRole('textbox', { name: /^설명/ });
  await expect(name).toBeFocused();
  await description.click();
  await description.pressSequentially('abc');
  await expect(description).toHaveValue('abc');
  await expect(description).toBeFocused();
  await expect(name).toHaveValue('');

  // 비모달이라 옆 목록의 검색도 그대로 쓴다.
  const search = page.getByRole('textbox', { name: '서버 또는 대상 검색' });
  await search.click();
  await search.pressSequentially('edge');
  await expect(search).toHaveValue('edge');
  await expect(search).toBeFocused();
  await expect(name).toHaveValue('');
});

test('a taken name is shown under the name field', async ({ page }) => {
  await page.goto('./servers/new');
  // 서버 이름은 전체에서 하나다. 대소문자와 앞뒤 공백은 따지지 않는다.
  await expect(panel(page).getByRole('combobox', { name: '그룹' })).toHaveCount(0);
  const name = panel(page).getByRole('textbox', { name: '이름' });
  await name.fill(' Edge-Host-01 ');
  await panel(page).getByRole('button', { name: '서버 추가', exact: true }).click();
  // 오류 사전과 같은 말이고 다음에 할 일까지 말한다.
  await expect(panel(page).getByText('같은 이름의 서버가 이미 있습니다. 다른 이름을 입력하세요.', { exact: true })).toBeVisible();
  await expect(name).toHaveValue(' Edge-Host-01 ');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription(/같은 이름의 서버가 이미 있습니다/);
  await expect(name).toBeFocused();
  await expect(page).toHaveURL(/\/servers\/new$/);
});

test('Docker Collector is installed inside the panel while the new row waits in the list', async ({ page }) => {
  // `/servers/new`는 패널이 열린 목록이다(북마크, 옛 링크).
  await page.goto('./servers/new');
  await expect(page.getByRole('table', { name: '서버 목록' })).toBeVisible();
  await panel(page).getByRole('textbox', { name: '이름' }).fill('cache-01');
  await panel(page).getByRole('radio', { name: /^Docker Collector 설치/ }).check();
  // 수집 범위도 같은 폼에서 고른다(설치 대화 상자의 첫 단계).
  await expect(panel(page).getByText('수집 범위', { exact: true })).toBeVisible();
  await panel(page).getByRole('button', { name: '서버 추가', exact: true }).click();

  await expect(panel(page)).toContainText('서버 cache-01에 Docker Collector를 설치합니다.');
  await expect(panel(page).getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Docker Collector 연결을 기다리는 중' })).toBeVisible();
  // 대화 상자를 따로 띄우지 않는다.
  await expect(page.getByRole('dialog', { name: 'Docker Collector 설치' })).toHaveCount(0);
  await expect(serverRow(page, 'cache-01')).toContainText('Docker Collector 설치 대기');

  // 나중에 연결: 패널을 닫아도 서버는 목록에 남는다.
  await panel(page).getByRole('button', { name: '나중에 확인' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/servers$/);
  await expect(serverRow(page, 'cache-01')).toBeVisible();
});

test('a custom range with nothing on says so on submit instead of a dead button', async ({ page }) => {
  await page.goto('./servers/new');
  await panel(page).getByRole('textbox', { name: '이름' }).fill('cache-09');
  await panel(page).getByRole('radio', { name: /^Docker Collector 설치/ }).check();
  await panel(page).getByRole('button', { name: '사용자 지정', exact: true }).click();
  const uptime = panel(page).getByRole('switch', { name: '컨테이너 상태 수집' });
  await uptime.click();
  await panel(page).getByRole('button', { name: '서버 추가', exact: true }).click();
  // 오류는 휴대폰에서 화면 밖일 수 있어 포커스를 첫 스위치로 옮긴다. 서버는 만들지 않는다.
  await expect(panel(page).getByRole('alert')).toHaveText('수집할 기능을 하나 이상 켜세요');
  await expect(uptime).toBeFocused();
  await expect(serverRow(page, 'cache-09')).toHaveCount(0);
  await uptime.click();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});

test('leaving the servers page with typed input asks first, and an empty panel just closes', async ({ page }) => {
  await page.goto('./servers/new');
  const alerts = page.getByRole('complementary').getByRole('link', { name: /^알림/ }).or(page.getByRole('navigation').getByRole('link', { name: /^알림/ })).first();
  await panel(page).getByRole('textbox', { name: '이름' }).fill('half-typed');
  await alerts.click();
  const confirm = page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '계속 입력' }).click();
  await expect(page).toHaveURL(/\/servers\/new$/);
  await expect(panel(page).getByRole('textbox', { name: '이름' })).toHaveValue('half-typed');

  await alerts.click();
  await confirm.getByRole('button', { name: '버리고 이동' }).click();
  await expect(page).toHaveURL(/\/alerts$/);

  await page.goto('./servers/new');
  await expect(panel(page)).toBeVisible();
  await alerts.click();
  await expect(page).toHaveURL(/\/alerts$/);
  await expect(page.getByRole('dialog', { name: '입력한 내용을 버릴까요?' })).toHaveCount(0);
});

// xl(80rem) 미만은 밀지 않고 전면 시트다(DESIGN.md §7). 1024~1279px에서 밀면 사이드바와 패널 사이에 목록이 232px만 남아 잘렸다.
// 시트가 열린 동안 뒤의 본문은 inert다: 화면 낭독기가 가려진 목록을 읽지 않는다. 닫으면 풀린다.
for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1200, height: 800 }]) {
  test.describe(`below xl ${viewport.width}`, () => {
    test.use({ viewport });

    test('the panel is a full-screen sheet over an inert page', async ({ page }) => {
      await page.goto('./servers/new');
      await expect(panel(page)).toHaveAttribute('aria-modal', 'true');
      const box = (await panel(page).boundingBox())!;
      expect(box).toMatchObject({ x: 0, y: 0, ...viewport });
      await expect(page.locator('#main-content')).toHaveJSProperty('inert', true);
      await panel(page).getByRole('button', { name: '닫기', exact: true }).click();
      await expect(panel(page)).toHaveCount(0);
      await expect(page.locator('#main-content')).toHaveJSProperty('inert', false);
    });
  });
}

test.describe('against the API', () => {
  test.use({ baseURL: API_URL });

  test('the panel shows the connection and the list row updates once the Docker Collector reports', async ({ page }) => {
    const at = new Date().toISOString();
    const servers: { id: string; name: string; createdAt: string; updatedAt: string }[] = [{ id: 's1', name: 'web-01', createdAt: at, updatedAt: at }];
    const agents: Record<string, unknown>[] = [];
    let reporting = false;
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api/v1', '');
      const method = request.method();
      const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });
      if (method === 'POST' && path === '/servers') {
        const server = { id: 's-new', name: (request.postDataJSON() as { name: string }).name, createdAt: at, updatedAt: at };
        servers.push(server);
        return ok(server);
      }
      if (method === 'POST' && path === '/agents') {
        const body = request.postDataJSON() as { name: string; profile: unknown; serverId: string };
        agents.push({ id: 's-new', name: body.name, serverId: body.serverId, profile: { kind: 'basic', capabilities: ['uptime', 'logs'] }, lastSeenAt: at, createdAt: at, updatedAt: at });
        return ok({ id: 's-new', name: body.name, profile: body.profile, joinCode: 'evup_join_fixture', expiresAt: new Date(Date.now() + 600_000).toISOString() });
      }
      const live = () => agents.map((agent) => (reporting ? { ...agent, version: '0.3.0', lastSeenAt: new Date().toISOString() } : agent));
      if (path === '/servers') return ok(servers);
      if (path === '/agents') return ok(live());
      if (path === '/agents/s-new/setup-status') {
        return ok({ connected: reporting, configApplied: reporting, profile: { kind: 'basic', capabilities: ['uptime', 'logs'] }, signals: [] });
      }
      if (path === '/settings/connection') return ok({ publicUrl: 'https://monitor.example.com' });
      return ok([]);
    });

    await page.goto('./servers');
    await page.getByRole('link', { name: '서버 추가', exact: true }).click();
    await panel(page).getByRole('textbox', { name: '이름' }).fill('cache-02');
    await panel(page).getByRole('radio', { name: /^Docker Collector 설치/ }).check();
    await panel(page).getByRole('button', { name: '서버 추가', exact: true }).click();
    await expect(panel(page).getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
    await expect(serverRow(page, 'cache-02')).toContainText('Docker Collector 설치 대기');

    // 서버에서 설치 명령을 실행했다. 패널의 자동 확인(5초)이나 `연결 확인`이 연결을 알아채고 목록을 다시 불러온다.
    reporting = true;
    await panel(page).getByRole('button', { name: '연결 확인' }).click();
    await expect(panel(page).getByRole('status').filter({ hasText: 'Docker Collector 연결을 확인했습니다' })).toBeVisible();
    await expect(serverRow(page, 'cache-02')).not.toContainText('설치 대기');
    await panel(page).getByRole('link', { name: '서버 보기' }).click();
    await expect(page).toHaveURL(/\/servers\/s-new$/);
  });

  test('a failed Docker Collector is shown in the panel and can be retried without making the server again', async ({ page }) => {
    const at = new Date().toISOString();
    const servers: { id: string; name: string; createdAt: string; updatedAt: string }[] = [];
    let agentAttempts = 0;
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api/v1', '');
      const method = request.method();
      const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });
      if (method === 'POST' && path === '/servers') {
        const server = { id: 's-new', name: (request.postDataJSON() as { name: string }).name, createdAt: at, updatedAt: at };
        servers.push(server);
        return ok(server);
      }
      if (method === 'POST' && path === '/agents') {
        agentAttempts += 1;
        if (agentAttempts === 1) return route.fulfill({ status: 500, json: { success: false, error: { code: 'INTERNAL', message: 'boom' } } });
        const body = request.postDataJSON() as { name: string; profile: unknown };
        return ok({ id: 's-new', name: body.name, profile: body.profile, joinCode: 'evup_join_fixture', expiresAt: new Date(Date.now() + 600_000).toISOString() });
      }
      if (path === '/servers') return ok(servers);
      if (path === '/agents/s-new/setup-status') return ok({ connected: false, configApplied: false, signals: [] });
      if (path === '/settings/connection') return ok({ publicUrl: 'https://monitor.example.com' });
      return ok([]);
    });

    await page.goto('./servers/new');
    await panel(page).getByRole('textbox', { name: '이름' }).fill('cache-03');
    await panel(page).getByRole('radio', { name: /^Docker Collector 설치/ }).check();
    await panel(page).getByRole('button', { name: '서버 추가', exact: true }).click();

    // 실패는 패널 안에 남고(사라지는 토스트가 아니다) 성공 안내는 보이지 않는다.
    const failure = panel(page).getByRole('alert').filter({ hasText: 'Docker Collector를 만들지 못했습니다' });
    await expect(failure).toBeVisible();
    await expect(failure).toContainText('cache-03 서버는 추가했습니다');
    await expect(panel(page).getByText('서버를 추가했습니다')).toHaveCount(0);
    await expect(page.getByText('서버를 만들었습니다')).toHaveCount(0);
    // 포커스는 결과로 옮겨 와 Escape가 계속 패널을 닫을 수 있다.
    await expect(panel(page).locator(':focus')).toHaveCount(1);

    // 다시 시도는 서버를 또 만들지 않고 Collector만 만든다.
    await panel(page).getByRole('button', { name: '다시 시도' }).click();
    await expect(panel(page).getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
    await expect(failure).toHaveCount(0);
    expect(agentAttempts).toBe(2);
    expect(servers).toHaveLength(1);
  });
});
