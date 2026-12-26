import { expect, test } from '@playwright/test';
import { menuItem } from './fixtures/menu';
import { API_URL } from './fixtures/ports';
import { uptimeFixture } from './fixtures/uptime';

// Docker Collector 설치(통합 3단계, ADR 0012): 기존 서버에 설치하고, 서버당 인프라를 수집할 Collector는 하나다. 서버 구성은 src/mocks/SCENARIOS.md.
const connectable = (page: import('@playwright/test').Page) => page.getByRole('region', { name: '연결할 수 있는 기능' });

test('an existing server installs a Docker Collector from its overview', async ({ page }) => {
  await page.goto('./servers/server_mock_staging_empty');
  await page.getByRole('button', { name: 'Docker Collector 설치', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Docker Collector 설치' });
  // 설치할 서버는 제목 옆에 있다(본문 문장 대신).
  await expect(dialog.getByRole('heading', { name: 'Docker Collector 설치 · staging-empty' })).toBeVisible();
  // 이 서버에는 OpenTelemetry Collector 인프라가 없어 고를 출처가 없다.
  await expect(dialog.getByRole('group', { name: '인프라를 수집할 Collector' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '설치 명령 받기', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
  // 같은 서버가 Docker Collector를 갖는다. 새 서버를 만들지 않는다.
  await expect(page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^컨테이너/ })).toBeVisible();
  await expect(connectable(page).getByRole('button', { name: 'Docker Collector 설치' })).toHaveCount(0);
});

test('installing on a server with an OpenTelemetry Collector asks which host metrics to keep', async ({ page }) => {
  // batch-host-01은 OpenTelemetry Collector로 인프라를 받는다.
  await page.goto('./servers/server_mock_batch_host_01');
  await connectable(page).getByRole('button', { name: 'Docker Collector 설치' }).click();
  const dialog = page.getByRole('dialog', { name: 'Docker Collector 설치' });
  const source = dialog.getByRole('group', { name: '인프라를 수집할 Collector' });
  await expect(source).toBeVisible();
  const add = dialog.getByRole('button', { name: '설치 명령 받기', exact: true });
  // 고르지 않고 누르면 설치하지 않고 이유를 적은 뒤 첫 선택지로 보낸다(꺼진 버튼은 왜 꺼졌는지 말하지 않는다).
  await add.click();
  await expect(source).toHaveAccessibleDescription('인프라를 수집할 Collector를 선택하세요.');
  await expect(source.getByRole('radio', { name: /^Docker Collector/ })).toBeFocused();
  // 기본 수집은 인프라를 모으지 않아 고를 것이 없다.
  await dialog.getByRole('button', { name: '기본', exact: true }).click();
  await expect(source).toHaveCount(0);
  await dialog.getByRole('button', { name: '전체', exact: true }).click();
  await source.getByRole('radio', { name: /^OpenTelemetry Collector/ }).check();
  await add.click();
  await expect(dialog.getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
});

// 새 서버의 설치는 서버 추가 패널 안에서 한다(server-add-panel.spec.ts).

test.describe('against the API', () => {
  test.use({ baseURL: API_URL });

  test('connecting an OpenTelemetry Collector to a Docker server that collects host metrics chooses one source', async ({ page }) => {
    const state = await uptimeFixture(page);
    await page.goto('./servers/docker-host/infrastructure');
    await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '인프라 연결' });
    const submit = dialog.getByRole('button', { name: '연결', exact: true });
    // 출처를 고르지 않고 누르면 이유를 적고 첫 선택지로 보낸다(꺼진 버튼은 왜 꺼졌는지 말하지 않는다).
    await submit.click();
    await expect(dialog.getByRole('group', { name: '인프라를 수집할 Collector' })).toHaveAccessibleDescription('인프라를 수집할 Collector를 선택하세요.');
    await expect(dialog.getByRole('radio', { name: /^Docker Collector/ })).toBeFocused();
    expect(state.requests.some((request) => request.method === 'POST' && request.path === '/infrastructure-resources')).toBe(false);
    // Docker Collector를 남기면 아무것도 만들지 않고 닫는다.
    await dialog.getByRole('radio', { name: /^Docker Collector/ }).check();
    await dialog.getByRole('button', { name: 'Docker Collector 유지' }).click();
    await expect(dialog).toHaveCount(0);
    expect(state.requests.some((request) => request.method === 'POST' && request.path === '/infrastructure-resources')).toBe(false);

    await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
    await dialog.getByRole('radio', { name: /^OpenTelemetry Collector/ }).check();
    await dialog.getByRole('button', { name: '연결', exact: true }).click();
    await expect.poll(() => state.requests.find((request) => request.method === 'POST' && request.path === '/infrastructure-resources')?.body)
      .toMatchObject({ serverId: 'docker-host', infrastructure: 'otel' });
  });

  test('adding host metrics to a Docker Collector next to an OpenTelemetry Collector switches the source', async ({ page }) => {
    const state = await uptimeFixture(page);
    const at = new Date().toISOString();
    state.responses.set('GET /agents', [{ id: 'docker-host', name: 'Production Docker', serverId: 'docker-host', version: '0.3.0', lastSeenAt: at, createdAt: at, updatedAt: at, profile: { kind: 'basic', capabilities: ['uptime', 'logs'] } }]);
    state.responses.set('GET /infrastructure-resources', [{ id: 'otel-1', name: 'Production Docker', serverId: 'docker-host', adapter: 'otel-collector', isActive: true, lastSeenAt: at, createdAt: at, updatedAt: at }]);
    state.responses.set('GET /agents/docker-host/setup-status', { connected: true, configApplied: true, profile: { kind: 'basic', capabilities: ['uptime', 'logs'] }, signals: [] });
    // 이미 받는 인프라는 설정 가이드가 더하라고 하지 않는다. 출처를 바꾸는 길은 인프라 탭의 더보기다.
    await page.goto('./servers/docker-host');
    await expect(page.getByRole('button', { name: 'Docker로 인프라 수집', exact: true })).toHaveCount(0);
    await page.goto('./servers/docker-host/infrastructure');
    await (await menuItem(page.getByRole('tabpanel'), 'Docker Collector 수집으로 변경')).click();
    const dialog = page.getByRole('dialog', { name: '인프라 연결' });
    await expect(dialog).toContainText('OpenTelemetry Collector 연결을 중지합니다');
    await dialog.getByRole('button', { name: 'Docker Collector로 바꾸고 적용 명령 받기' }).click();
    await expect.poll(() => state.requests.find((request) => request.method === 'PUT' && request.path === '/agents/docker-host/profile')?.query).toBe('?infrastructure=docker');
  });
});
