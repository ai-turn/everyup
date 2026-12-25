import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { AlertRule } from '../src/services/api';
import { dockerService, uptimeFixture } from './fixtures/uptime';

test.use({ baseURL: API_URL });
const rule = (id: string, threshold: number, fields: Partial<AlertRule> = {}): AlertRule => ({ id, name: id, threshold, type: 'service', metric: 'response_time', operator: 'gt', duration: 0, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...fields });

// 어떤 규칙이 기준선이 되는지(켜짐, 같은 대상, 같은 지표)는 alertTarget.test.ts의 thresholdRules가 직접 연결 대상과 Docker 대상 모두에 대해 본다.
// 여기서는 인코딩된 Docker 키가 차트와 규칙 탭 링크까지 이어지는지 본다.
test('[15] agent thresholds include only enabled rules for the exact target and metric', async ({ page }) => {
  const state = await uptimeFixture(page);
  const serviceKey = 'shop%2Fapi'; state.services = [dockerService({ key: serviceKey })];
  const fields = { agentId: 'docker-host', serviceKey };
  state.responses.set('GET /alert-rules', [
    rule('Exact', 111, fields), rule('Disabled', 333, { ...fields, isEnabled: false }),
    rule('Global', 444), rule('Other target', 555, { agentId: 'other', serviceKey }),
    rule('Other metric', 666, { ...fields, metric: 'cpu' }),
  ]);
  state.responses.set(`GET /agents/docker-host/services/${encodeURIComponent(serviceKey)}/response-history`, { points: [{ time: new Date().toISOString(), latencyMs: 100, total: 1, uptimePct: 100 }] });
  await page.goto(`./servers/docker-host/containers/${encodeURIComponent(serviceKey)}`);
  await expect(page.getByText('경고 알림 > 111\u00a0ms', { exact: true })).toBeVisible();
  for (const threshold of [333, 444, 555, 666]) await expect(page.getByText(`경고 알림 > ${threshold}\u00a0ms`, { exact: true })).toHaveCount(0);
  // The detail hands off to the rules tab filtered to this target.
  // 대상 상세는 모두 알림 규칙이 머리말의 주 조작이다(DESIGN.md §4.7 대상 상세의 틀).
  const entry = page.getByRole('link', { name: '알림 규칙', exact: true });
  await entry.click();
  const query = new URL(page.url()).searchParams;
  expect(query.get('target')).toBe('agent');
  expect(query.get('agentId')).toBe('docker-host');
  expect(query.get('serviceKey')).toBe(serviceKey);
  expect(query.get('tab')).toBe('rules');
  await expect(page.getByText('Exact', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Other target', { exact: true })).toHaveCount(0);
});

// 채널보다 먼저 추가했거나 규칙을 지운 모니터는 장애가 나도 조용하다. 상세가 그 사실을 말하고 그 자리에서 켠다.
test('a monitor no enabled rule covers says so and turns its alert on', async ({ page }) => {
  const state = await uptimeFixture(page);
  const monitor = state.monitors[0];
  const off = rule('Off', 400, { metric: 'http_status', operator: 'gte', serviceId: monitor.id, isEnabled: false });
  state.responses.set('GET /alert-rules', [off]);
  await page.goto(`./servers/server-1/monitors/${monitor.id}`);
  await expect(page.getByText('장애 알림 없음', { exact: true })).toBeVisible();
  // 꺼 둔 규칙이 있으면 새로 만들지 않고 그 규칙을 켠다.
  state.responses.set('POST /alert-rules/Off/toggle', { id: 'Off', isEnabled: true });
  await page.route('**/alert-rules/Off/toggle', async (route) => { state.responses.set('GET /alert-rules', [{ ...off, isEnabled: true }]); await route.fallback(); });
  await page.getByRole('button', { name: '알림 켜기', exact: true }).click();
  await expect(page.getByText('장애 알림 없음', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '일시정지', exact: true })).toBeFocused();
  expect(state.requests.filter((request) => request.method === 'POST').map((request) => request.path)).toEqual(['/alert-rules/Off/toggle']);
});

test('the add dialog keeps the outage alert on without a channel and says when alerts start', async ({ page }) => {
  await uptimeFixture(page);
  await page.goto('./servers/server-1/uptime');
  await page.getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
  const box = page.getByRole('dialog', { name: '업타임 모니터 추가' }).getByRole('checkbox', { name: /장애가 생기면 알림/ });
  await expect(box).toBeChecked();
  await expect(page.getByText('켜진 알림 채널이 없습니다. 채널을 추가하면 그때부터 알림이 옵니다.', { exact: true })).toBeVisible();
});
