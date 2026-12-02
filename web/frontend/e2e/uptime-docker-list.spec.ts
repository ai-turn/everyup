import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { dockerService, uptimeFixture } from './fixtures/uptime';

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
  const table = page.getByRole('table', { name: '컨테이너 그리드' });
  for (const [name, label] of [['Fresh up', '정상'], ['Fresh down', '장애'], ['Paused Docker', '일시정지'], ['Waiting Docker', '확인 대기'], ['Delayed Docker', '수집 지연']]) {
    const row = table.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
    await expect(row.getByText(label, { exact: true })).toBeVisible();
  }
});

test('Uptime lists independent monitors only (ADR 0007)', async ({ page }) => {
  const state = await uptimeFixture(page);
  state.services = [dockerService(), dockerService({ key: 'worker', name: 'Liveness worker', checkType: 'docker', endpoint: '' })];
  await page.goto('./servers/server-1/uptime');
  const rows = page.getByRole('table', { name: '업타임 그리드' }).getByRole('row');

  await expect(rows.filter({ hasText: 'Public API' }).getByRole('cell', { name: 'HTTP', exact: true })).toBeVisible();
  await expect(rows.filter({ hasText: 'Public API' }).getByRole('cell', { name: '30초', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Docker API', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Liveness worker', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '상태로 거르기' }).getByRole('button')).toHaveText([/장애\s*0/, /정상\s*2/, /확인 대기\s*0/, /일시정지\s*0/]);
  await expect(page.getByRole('combobox', { name: '검사 출처' })).toHaveCount(0);
});

test('an empty server uptime tab shows its add prompt and the server list still holds the Docker server', async ({ page }) => {
  const state = await uptimeFixture(page); state.monitors = [];
  await page.goto('./servers/server-1/uptime');
  await expect(page.getByRole('heading', { name: '이 서버의 업타임 모니터를 추가하세요' })).toBeVisible();
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '서버', exact: true }).click();
  await expect(page.getByRole('table', { name: '서버 그리드' }).getByRole('link', { name: 'Production Docker', exact: true })).toBeVisible();
});

// 90일 이력을 불러오지 못하면 `90일 장애 0일`이 아니라 확인 불가와 다시 시도를 보인다.
test('Docker 90-day history failure reads as unknown, not zero outage days', async ({ page }) => {
  const state = await uptimeFixture(page); state.monitors = [];
  state.services = [dockerService()];
  state.responses.set('GET /agents/docker-host/setup-status', { connected: true, configApplied: true, profile: { kind: 'basic', capabilities: ['uptime'] }, signals: [] });
  state.failures.set('GET /agents/docker-host/uptime', 500);
  await page.goto('./servers/docker-host/containers');
  const outage = page.locator('dl > div').filter({ hasText: '90일 장애' }).locator('dd');
  await expect(outage).toHaveText('확인 불가');
  await expect(page.getByText(/^90일 이력을 불러오지 못했습니다/)).toBeVisible();

  state.failures.clear();
  state.responses.set('GET /agents/docker-host/uptime', [{ date: new Date().toLocaleDateString('sv-SE'), uptimePct: 99.9, healthyChecks: 999, totalChecks: 1000 }]);
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  // 실패가 한 번이라도 있는 날은 장애 일수에 든다(띠의 칸 색과 같은 기준).
  await expect(outage).toHaveText('1일');
});
