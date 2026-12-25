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
  await expect(page.getByRole('table', { name: '알림 규칙 표' }).getByText('채널 없음', { exact: true })).toBeVisible();
  await notice.getByRole('button', { name: '채널 추가' }).click();
  await expect(page.getByRole('dialog', { name: '채널 추가' })).toBeVisible();
});

test('failed loads say 확인 불가 in the tab names and a retry instead of zeros (H5)', async ({ page }) => {
  const state = await alerts(page, { channels: [channel] });
  state.failures.set('GET /alert-rules', 500);
  state.failures.set('GET /notification-history/stats', 500);
  await page.goto('./alerts?tab=channels');
  // 채널 탭에 있어도 규칙 탭 이름이 실패를 말한다. 개수는 화면에 그리지 않고 탭 이름에만 담는다(DESIGN §4.6).
  await expect(tab(page, '알림 규칙')).toHaveText('알림 규칙, 확인 불가');
  await expect(tab(page, '알림 채널')).toHaveText('알림 채널, 1개');

  await tab(page, '발송 이력').click();
  await expect(page.getByRole('alert').filter({ hasText: '7일 발송 요약을 불러오지 못했습니다' })).toBeVisible();
  await expect(page.getByText('성공 (7일)')).toHaveCount(0);

  state.failures.delete('GET /notification-history/stats');
  await page.getByRole('button', { name: '요약 다시 시도' }).click();
  await expect(page.getByText('성공 (7일)')).toBeVisible();
});

test('a failed channel list is reported on the rules tab, not shown as "no channels" (H5)', async ({ page }) => {
  const state = await alerts(page);
  state.failures.set('GET /notifications', 500);
  await page.goto('./alerts?tab=rules');
  await expect(page.getByRole('alert').filter({ hasText: '알림 채널을 불러오지 못했습니다' })).toBeVisible();
  await expect(page.getByRole('table', { name: '알림 규칙 표' }).getByText('확인 불가')).toBeVisible();
  await expect(page.getByText('알림 채널이 없어 알림을 보내지 않습니다')).toHaveCount(0);
  await expect(tab(page, '알림 채널')).toContainText('확인 불가');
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
  // 채널 탭의 추가 버튼은 머리말 하나다(빈 상태에 같은 버튼을 두지 않는다, 2026-12-18).
  await expect(page.getByRole('button', { name: '채널 추가' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: '추가', exact: true })).toHaveCount(0);
});

test('a failed delivery explains the cause in Korean (L14)', async ({ page }) => {
  const failed: NotificationHistory = { id: 1, channelId: 'c1', channelName: '운영 Slack', channelType: 'slack', alertType: 'resource', message: 'CPU 92%', status: 'failed', errorMessage: 'Webhook delivery timeout', retryCount: 3, createdAt: at };
  await alerts(page, { channels: [channel], history: [failed] });
  await page.goto('./alerts?tab=history');
  await expect(page.getByText('채널이 제때 응답하지 않았습니다. 채널 주소와 네트워크를 확인하세요 · 3회 재시도')).toBeVisible();
  await expect(page.getByText('Webhook delivery timeout')).toHaveCount(0);
});

test('deleting a channel says which rules lose it and which then go to every channel (alerts#18)', async ({ page }) => {
  const backup: NotificationChannel = { ...channel, id: 'c2', name: '백업 Telegram', type: 'telegram' };
  const only = { ...rule, id: 'r2', name: 'Slack 전용', channelIds: ['c1'] };
  const both = { ...rule, id: 'r3', name: '둘 다', channelIds: ['c1', 'c2'] };
  await alerts(page, { channels: [channel, backup], rules: [rule, only, both] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./alerts?tab=channels');
  await page.getByRole('button', { name: '운영 Slack 삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '운영 Slack 채널을 삭제할까요?' });
  await expect(dialog).toContainText('규칙 2개에서 빠집니다. 이 채널만 쓰던 규칙 1개는 켜진 채널 전체로 보내게 됩니다.');
  await expect(dialog.getByRole('button', { name: '채널 삭제' })).toBeVisible();
});

test('a rule saved without its required target ties the error to the target box (alerts#30)', async ({ page }) => {
  await alerts(page, { channels: [channel] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./alerts?tab=rules');
  await page.getByRole('button', { name: '규칙 추가', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '알림 규칙 추가' });
  await panel.getByRole('button', { name: 'API 요청', exact: true }).click();
  await panel.getByLabel('규칙 이름').fill('결제 오류');
  await page.locator('button[type="submit"][form="alert-rule-form"]').click();
  const target = panel.getByRole('combobox', { name: '대상' });
  // 첫 오류 칸(대상)으로 포커스가 가고, 오류 문장이 그 칸의 설명이다.
  await expect(target).toBeFocused();
  await expect(target).toHaveAttribute('aria-invalid', 'true');
  await expect(target).toHaveAccessibleDescription('대상을 선택하세요');
});

test('a container dropped by the certificate metric asks for a target instead of widening to every monitor', async ({ page }) => {
  const state = await alerts(page, { channels: [channel] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./alerts?tab=rules');
  await page.getByRole('button', { name: '규칙 추가', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '알림 규칙 추가' });
  const target = panel.getByRole('combobox', { name: '대상' });
  const save = page.locator('button[type="submit"][form="alert-rule-form"]');
  await target.click();
  await page.getByRole('option', { name: 'Production Docker / Docker API' }).click();
  await panel.getByLabel('규칙 이름').fill('인증서');
  await panel.getByRole('button', { name: '인증서 남은 기간', exact: true }).click();
  await expect(target).toHaveText('대상 선택');
  await expect(panel.getByText('대상을 고르면 조건이 여기에 보입니다.')).toBeVisible();
  // 지표를 되돌려도 `전체`가 되지 않는다.
  await panel.getByRole('button', { name: 'HTTP 상태', exact: true }).click();
  await expect(target).toHaveText('대상 선택');
  await save.click();
  await expect(target).toBeFocused();
  await expect(target).toHaveAccessibleDescription('대상을 선택하세요');
  expect(state.requests.filter((request) => request.method === 'POST' && request.path === '/alert-rules')).toHaveLength(0);
  // `전체`를 직접 고르면 그대로 저장한다.
  await target.click();
  await page.getByRole('option', { name: '전체 업타임 대상' }).click();
  await expect(target).not.toHaveAttribute('aria-invalid', 'true');
  await save.click();
  await expect.poll(() => state.requests.find((request) => request.method === 'POST' && request.path === '/alert-rules')?.body)
    .toMatchObject({ agentId: null, serviceKey: null, serviceId: null });

  // 서버 보고 끊김은 연산자·임계값·쿨다운 없이 시간만 정한다.
  await page.getByRole('button', { name: '규칙 추가' }).first().click();
  await panel.getByRole('button', { name: '인프라', exact: true }).click();
  await panel.getByRole('button', { name: '보고 끊김', exact: true }).click();
  await expect(target).toHaveText('모든 서버');
  await expect(panel.getByLabel('임계값')).toHaveCount(0);
  await expect(panel.getByLabel('쿨다운 (초)')).toHaveCount(0);
  await panel.getByLabel('규칙 이름').fill('서버 끊김');
  const minutes = panel.getByLabel('보고가 없는 시간 (분)');
  await expect(minutes).toHaveValue('5');
  await minutes.fill('1');
  await save.click();
  await expect(minutes).toHaveAccessibleDescription(/2~60 사이로 입력하세요/);
  await minutes.fill('10');
  await save.click();
  await expect.poll(() => state.requests.filter((request) => request.method === 'POST' && request.path === '/alert-rules')[1]?.body)
    .toMatchObject({ type: 'resource', metric: 'no_report', duration: 10, agentId: null });
});
