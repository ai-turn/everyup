import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import type { ConnectedAgent, Server, TimelineIncident } from '../src/services/api';

test.use({ baseURL: API_URL });

const incident: TimelineIncident = {
  source: 'uptime',
  targetName: 'Storefront',
  targetPath: '/servers/server-1/uptime/storefront',
  startedAt: '2026-10-16T00:00:00Z',
  endedAt: '2026-10-16T00:42:00Z',
  durationSec: 2520,
  active: false,
  message: 'HTTP 503 from origin',
};

interface OverviewApiState {
  failed: boolean;
  incidents: TimelineIncident[];
  beforeTimelineResponse?: () => Promise<void>;
}

async function mockOverviewApi(page: Page, state: OverviewApiState) {
  await page.route('**/api/v1/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/v1/incidents/timeline') {
      await state.beforeTimelineResponse?.();
      await route.fulfill(state.failed ? {
        status: 503,
        json: { success: false, error: { code: 'INTERNAL_ERROR', message: 'Timeline unavailable' } },
      } : {
        json: { success: true, data: state.incidents },
      });
      return;
    }

    // Docker 환경 하나만 있는 설치다. Docker 환경은 같은 ID의 서버다(ADR 0012, `GET /servers?include=docker`).
    const now = new Date().toISOString();
    const agents: ConnectedAgent[] = [{ id: 'overview-test', name: 'prod-server', serverId: 'overview-test', version: '0.3.0', lastSeenAt: now, createdAt: now, updatedAt: now }];
    const servers: Server[] = [{ id: 'overview-test', name: 'prod-server', createdAt: now, updatedAt: now }];
    const data = pathname === '/api/v1/agents' ? agents : pathname === '/api/v1/servers' ? servers : [];
    await route.fulfill({ json: { success: true, data } });
  });
}

test('timeline fetch failure stays unknown and recovers on retry', async ({ page }) => {
  const state = { failed: true, incidents: [incident] };
  await mockOverviewApi(page, state);
  await page.goto('./');

  const timeline = page.getByRole('region', { name: '최근 장애' });
  await expect(page.getByText('일부 정보를 불러오지 못했습니다')).toBeVisible();
  await expect(timeline.getByText('장애 이력을 불러오지 못했습니다', { exact: true })).toBeVisible();
  await expect(timeline.getByText('7일, 확인 불가', { exact: true })).toBeAttached();
  await expect(timeline).not.toContainText('최근 7일 장애 없음');
  await expect(timeline).not.toContainText('중단 없이 동작했습니다');
  await expect(page.getByRole('region', { name: '요약' })).toContainText('/ 1');

  state.failed = false;
  // 다시 시도는 페이지 위 배너 하나다(섹션 안에 같은 버튼을 두지 않는다).
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(timeline.getByRole('link', { name: /Storefront/ })).toBeVisible();
  await expect(timeline.getByText('7일간 1건', { exact: true })).toBeAttached();
  await expect(timeline.getByRole('status')).toHaveCount(0);
  await expect(page.getByText('일부 정보를 불러오지 못했습니다')).toHaveCount(0);
});

for (const retryFails of [true, false]) {
  test(`retry shares pending feedback and unlocks after ${retryFails ? 'failure' : 'success'}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const state: OverviewApiState = { failed: true, incidents: [incident] };
    await mockOverviewApi(page, state);
    await page.goto('./');
    const retries = page.getByRole('button', { name: '다시 시도', exact: true });
    await expect(retries).toHaveCount(1);
    const initialWidths = await retries.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
    let releaseResponse = () => {};
    const pendingResponse = new Promise<void>((resolve) => { releaseResponse = resolve; });
    let requests = 0;
    state.beforeTimelineResponse = async () => { requests++; await pendingResponse; };

    try {
      await retries.first().click();
      await expect.poll(() => requests).toBe(1);
      for (const retry of await retries.all()) {
        await expect(retry).toBeDisabled();
        await expect(retry).toHaveAttribute('aria-busy', 'true');
        await expect(retry).toHaveText('다시 시도');
        const bounds = await retry.boundingBox();
        await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
      }
      const pendingWidths = await retries.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
      expect(pendingWidths).toEqual(initialWidths);
      await page.getByRole('button', { name: '새로고침', exact: true }).click();
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(requests).toBe(1);
      await expect(page.getByRole('region', { name: '요약' })).toBeVisible();
      state.failed = retryFails;
      releaseResponse();

      if (retryFails) {
        for (const retry of await retries.all()) {
          await expect(retry).toBeEnabled();
          await expect(retry).not.toHaveAttribute('aria-busy');
        }
        state.failed = false;
        await retries.last().click();
      }
      await expect(page.getByRole('region', { name: '최근 장애' }).getByRole('link', { name: /Storefront/ })).toBeVisible();
      await expect(retries).toHaveCount(0);
      expect(requests).toBe(retryFails ? 2 : 1);
    } finally {
      releaseResponse();
    }
  });
}

test('successful empty timeline reports recorded history without promising uptime', async ({ page }) => {
  await mockOverviewApi(page, { failed: false, incidents: [] });
  await page.goto('./');

  const timeline = page.getByRole('region', { name: '최근 장애' });
  await expect(timeline.getByText('최근 7일 장애 없음', { exact: true })).toBeVisible();
  await expect(timeline.getByText('7일간 0건', { exact: true })).toBeAttached();
  await expect(timeline.getByRole('status')).toHaveCount(0);
  await expect(timeline).not.toContainText('중단 없이 동작했습니다');
});

test('failed refresh labels retained timeline records as previous data', async ({ page }) => {
  const state = { failed: false, incidents: [incident] };
  await mockOverviewApi(page, state);
  await page.goto('./');

  const timeline = page.getByRole('region', { name: '최근 장애' });
  await expect(timeline.getByRole('link', { name: /Storefront/ })).toBeVisible();
  state.failed = true;
  await page.getByRole('button', { name: '새로고침', exact: true }).click();

  await expect(timeline.getByRole('status')).toContainText('이전에 불러온 기록입니다. 최신 기록은 확인할 수 없습니다.');
  await expect(timeline.getByRole('link', { name: /Storefront/ })).toBeVisible();
  await expect(timeline.getByText('7일, 확인 불가', { exact: true })).toBeAttached();
  await expect(page.getByText('장애·확인 필요 없음', { exact: true })).toBeVisible();

  state.failed = false;
  state.incidents = [];
  // 다시 시도는 페이지 위 배너 하나다(섹션 안에 같은 버튼을 두지 않는다).
  await page.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(timeline.getByRole('status')).toHaveCount(0);
  await expect(timeline.getByRole('link')).toHaveCount(0);
  await expect(timeline.getByText('7일간 0건', { exact: true })).toBeAttached();
});
