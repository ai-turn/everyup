import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { AlertRule, NotificationChannel, NotificationHistory, NotificationStats } from '../src/services/api';
import { uptimeFixture } from './fixtures/uptime';

// UX 점검 B2(2026-12-02): 알림 화면의 첫 실행·조회 실패·빈 상태. H4·H5·M12·L4·L11·L14.
test.use({ baseURL: API_URL });

const at = new Date().toISOString();
const rule: AlertRule = { id: 'r1', name: 'CPU 과부하', type: 'resource', metric: 'cpu', operator: 'gt', threshold: 90, duration: 180, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: at, updatedAt: at };
const channel: NotificationChannel = { id: 'c1', name: '운영 Slack', type: 'slack', config: '{}', isEnabled: true, createdAt: at };
const stats: NotificationStats = { totalSent: 3, totalFailed: 1, successRate: 75, byChannel: {}, byAlertType: {} };

async function alerts(page: Page, { rules = [rule], channels = [] as NotificationChannel[], history = [] as NotificationHistory[] } = {}) {
  const state = await uptimeFixture(page);
  state.responses.set('GET /alert-rules', rules);
  state.responses.set('GET /notifications', channels);
  state.responses.set('GET /notifications/health', []);
  state.responses.set('GET /notification-history', { items: history, total: history.length });
  state.responses.set('GET /notification-history/stats', stats);
  return state;
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });

test('with no channels the rules tab says nothing will be sent and offers to add one (H4)', async ({ page }) => {
  await alerts(page);
  await page.goto('./alerts?tab=rules');
  const notice = page.getByRole('status').filter({ hasText: '알림 채널이 없어 알림을 보내지 않습니다' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('table', { name: '알림 규칙 그리드' }).getByText('채널 없음', { exact: true })).toBeVisible();
  await notice.getByRole('button', { name: '채널 추가' }).click();
  await expect(page.getByRole('dialog', { name: '채널 추가' })).toBeVisible();
});

test('the type chips start at the left edge under the search box (L11)', async ({ page }) => {
  await alerts(page, { channels: [channel] });
  await page.goto('./alerts?tab=rules');
  const title = await page.getByRole('heading', { level: 1, name: '알림' }).boundingBox();
  const search = await page.getByRole('textbox', { name: '규칙 이름 또는 대상 검색' }).boundingBox();
  const chips = await page.getByRole('group', { name: '유형으로 거르기' }).boundingBox();
  expect(Math.abs(chips!.x - title!.x)).toBeLessThan(2);
  expect(chips!.y).toBeGreaterThan(search!.y + search!.height);
});

test('failed loads show "-" in the tab counts and a retry instead of zeros (H5)', async ({ page }) => {
  const state = await alerts(page, { channels: [channel] });
  state.failures.set('GET /alert-rules', 500);
  state.failures.set('GET /notification-history/stats', 500);
  await page.goto('./alerts?tab=channels');
  // 채널 탭에 있어도 규칙 탭 머리가 실패를 말한다.
  await expect(tab(page, '알림 규칙')).toHaveText('알림 규칙-불러오지 못함');
  await expect(tab(page, '알림 채널')).toHaveText('알림 채널1');

  await tab(page, '발송 이력').click();
  await expect(tab(page, '발송 이력')).toContainText('불러오지 못함');
  await expect(page.getByRole('alert').filter({ hasText: '7일 발송 요약을 불러오지 못했습니다' })).toBeVisible();
  await expect(page.getByText('발송 (7일)')).toHaveCount(0);

  state.failures.delete('GET /notification-history/stats');
  await page.getByRole('button', { name: '요약 다시 시도' }).click();
  await expect(page.getByText('발송 (7일)')).toBeVisible();
});

test('a failed channel list is reported on the rules tab, not shown as "no channels" (H5)', async ({ page }) => {
  const state = await alerts(page);
  state.failures.set('GET /notifications', 500);
  await page.goto('./alerts?tab=rules');
  await expect(page.getByRole('alert').filter({ hasText: '알림 채널을 불러오지 못했습니다' })).toBeVisible();
  await expect(page.getByRole('table', { name: '알림 규칙 그리드' }).getByText('확인 불가')).toBeVisible();
  await expect(page.getByText('알림 채널이 없어 알림을 보내지 않습니다')).toHaveCount(0);
  await expect(tab(page, '알림 채널')).toContainText('불러오지 못함');
});

test('empty history says what collects there and why nothing does without channels (M12)', async ({ page }) => {
  await alerts(page);
  await page.goto('./alerts?tab=history');
  await expect(page.getByText('최근 7일 동안 보낸 알림이 없습니다')).toBeVisible();
  await expect(page.getByText('알림 채널이 없어 규칙이 발동해도 보내지 않습니다.')).toBeVisible();
  await page.getByRole('button', { name: '채널 추가' }).click();
  await expect(page.getByRole('dialog', { name: '채널 추가' })).toBeVisible();
});

test('empty lists name what the button adds (L4)', async ({ page }) => {
  await alerts(page, { rules: [] });
  await page.goto('./alerts?tab=rules');
  await expect(page.getByRole('button', { name: '규칙 추가' })).toHaveCount(2);
  await tab(page, '알림 채널').click();
  await expect(page.getByRole('button', { name: '채널 추가' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: '추가', exact: true })).toHaveCount(0);
});

test('a failed delivery explains the cause in Korean (L14)', async ({ page }) => {
  const failed: NotificationHistory = { id: 1, channelId: 'c1', channelName: '운영 Slack', channelType: 'slack', alertType: 'resource', message: 'CPU 92%', status: 'failed', errorMessage: 'Webhook delivery timeout', retryCount: 3, createdAt: at };
  await alerts(page, { channels: [channel], history: [failed] });
  await page.goto('./alerts?tab=history');
  await expect(page.getByText('채널이 제때 응답하지 않았습니다 · 3회 재시도')).toBeVisible();
  await expect(page.getByText('Webhook delivery timeout')).toHaveCount(0);
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a failed rule list shows "-" in the tab and no "no rules" state (H5)', async ({ page }) => {
    const state = await alerts(page);
    state.failures.set('GET /alert-rules', 500);
    await page.goto('./alerts?tab=rules');
    await expect(tab(page, '알림 규칙')).toContainText('불러오지 못함');
    await expect(page.getByText('등록된 알림 규칙이 없습니다')).toHaveCount(0);
    await expect(page.getByText('알림 채널이 없어 알림을 보내지 않습니다')).toBeVisible();
  });
});
