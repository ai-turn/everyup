import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { deferred, dockerService, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });

test('[01 audit] Docker environment states paused, unseen and delayed snapshots apart', async ({ page }) => {
  const state = await uptimeFixture(page); state.monitors = [];
  state.services = [
    dockerService({ key: 'fresh-up', name: 'Fresh up' }),
    dockerService({ key: 'fresh-down', name: 'Fresh down', healthy: false }),
    dockerService({ key: 'paused', name: 'Paused Docker', silenced: true }),
    dockerService({ key: 'waiting', name: 'Waiting Docker', seen: false, observedAt: '' }),
    dockerService({ key: 'delayed', name: 'Delayed Docker', observedAt: new Date(Date.now() - 3_600_000).toISOString() }),
  ];
  // The setup panel reads a status object; the fixture answers unknown paths with [].
  state.responses.set('GET /agents/docker-host/setup-status', { connected: true, configApplied: true, profile: { kind: 'basic', capabilities: ['uptime'] }, signals: [] });
  // Docker Collector checks live in the containers tab of their Docker server, not on Uptime (ADR 0007, 0012).
  await page.goto('./servers/docker-host/containers');
  const table = page.getByRole('table', { name: '컨테이너 표' });
  for (const [name, label] of [['Fresh up', '정상'], ['Fresh down', '장애'], ['Paused Docker', '일시정지'], ['Waiting Docker', '확인 대기'], ['Delayed Docker', '수신 끊김']]) {
    const row = table.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
    await expect(row.getByText(label, { exact: true })).toBeVisible();
  }
});

test('Uptime lists independent monitors only (ADR 0007)', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.services = [dockerService(), dockerService({ key: 'worker', name: 'Liveness worker', checkType: 'docker', endpoint: '' })];
  await page.goto('./servers/server-1/uptime');
  const rows = page.getByRole('table', { name: '업타임 모니터' }).getByRole('row');

  const publicApi = rows.filter({ has: page.getByRole('link', { name: 'Public API' }) });
  await expect(publicApi.getByRole('cell', { name: /Public API.*https:/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Docker API', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Liveness worker', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '상태 필터' }).getByRole('button')).toHaveText([/장애\s*0/, /정상\s*2/, /확인 대기\s*0/, /일시정지\s*0/]);
  await expect(page.getByRole('combobox', { name: '검사 출처' })).toHaveCount(0);
});

test('an empty server uptime tab shows its add prompt and the server list still holds the Docker server', async ({ page }) => {
  const state = await uptimeFixture(page); state.monitors = [];
  await page.goto('./servers/server-1/uptime');
  await expect(page.getByRole('heading', { name: '업타임 모니터를 추가하세요' })).toBeVisible();
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: /^서버/ }).click();
  await expect(page.getByRole('table', { name: '서버 목록' }).getByRole('link', { name: 'Production Docker', exact: true })).toBeVisible();
});

// 90일 이력을 불러오지 못하면 날 수가 아니라 실패 문구와 다시 시도를 보인다.
test('Docker 90-day history failure reads as unknown, not zero outage days', async ({ page }) => {
  const state = await uptimeFixture(page); state.monitors = [];
  state.services = [dockerService()];
  state.responses.set('GET /agents/docker-host/setup-status', { connected: true, configApplied: true, profile: { kind: 'basic', capabilities: ['uptime'] }, signals: [] });
  state.failures.set('GET /agents/docker-host/uptime', 500);
  await page.goto('./servers/docker-host/containers');
  await expect(page.getByText(/^90일 이력을 불러오지 못했습니다/)).toBeVisible();
  await expect(page.getByText(/일부 실패 \d+일/)).toHaveCount(0);

  state.failures.clear();
  state.responses.set('GET /agents/docker-host/uptime', [{ date: new Date().toLocaleDateString('sv-SE'), uptimePct: 99.9, healthyChecks: 999, totalChecks: 1000 }]);
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  // 실패가 한 번이라도 있는 날은 일부 실패로 센다(띠의 칸 색과 같은 기준).
  await expect(page.getByText(/일부 실패 1일$/)).toBeVisible();
});

test('container CPU and memory arrive after the list, and a failure or an older Docker Collector is told once', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.services = [dockerService({ key: 'api', name: 'api', memoryLimit: 1024 ** 3 }), dockerService({ key: 'web', name: 'web' })];
  const usage = 'GET /agents/docker-host/container-usage';
  const line = (now: number) => ({ now, values: Array.from({ length: 24 }, () => now) });
  state.responses.set(usage, { cores: 4, memoryTotal: 8 * 1024 ** 3, containers: [{ serviceName: 'api', cpu: line(1), memory: line(0.95 * 1024 ** 3) }] });
  const gate = deferred(); state.holds.set(usage, gate.promise);
  const table = page.getByRole('table', { name: '컨테이너 표' });
  const api = table.getByRole('row').filter({ has: page.getByRole('link', { name: 'api', exact: true }) });
  try {
    // 값이 늦어도 목록은 먼저 보인다.
    await page.goto('./servers/docker-host/containers');
    await expect(api.getByText('정상', { exact: true })).toBeVisible();
    await expect(api.getByText('한도 1 GB').filter({ visible: true })).toBeVisible();
    await expect(api.getByText('25.0', { exact: true }).filter({ visible: true })).toHaveCount(0);
  } finally { gate.resolve(); }
  await expect(api.getByText('25.0', { exact: true }).filter({ visible: true })).toBeVisible();

  // 갱신이 실패해도 앞에 받은 값은 남는다.
  state.failures.set(usage, 500);
  const refreshed = page.waitForResponse((response) => response.url().endsWith('/container-usage'));
  await page.getByRole('button', { name: '새로고침', exact: true }).click();
  await refreshed;
  await expect(api.getByText('25.0', { exact: true }).filter({ visible: true })).toBeVisible();

  // 코어 수도 값도 보내지 않는 옛 Docker Collector면 업데이트 안내가 한 번 보인다.
  state.failures.clear();
  state.responses.set(usage, { cores: 0, memoryTotal: 0, containers: [] });
  await page.reload();
  await expect(page.getByRole('tabpanel').getByText(/^Docker Collector를 업데이트하면 .*다시 설치/)).toHaveCount(1);
});
