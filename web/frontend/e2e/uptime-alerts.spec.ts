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
