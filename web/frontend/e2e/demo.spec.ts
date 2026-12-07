import { expect, test } from '@playwright/test';

test.describe('live demo', () => {
  test('visitor can open the dashboard without logging in', async ({ page }) => {
    await page.goto('./');

    await expect(page.getByRole('complementary').getByText('Live Demo', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: '개요', exact: true })).toBeVisible();
    // G안 개요: 요약 띠, 살펴볼 서버(서버 단위), 최근 장애, 업타임 모니터.
    await expect(page.getByRole('region', { name: '요약' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '살펴볼 서버' })).toBeVisible();
    await expect(page.locator('#attention').getByRole('link', { name: /payment-worker/ })).toBeVisible();
    await expect(page.getByRole('region', { name: '업타임 모니터' }).getByRole('listitem').first()).toBeVisible();
  });

  test('visitor can inspect logs for a Docker service', async ({ page }) => {
    await page.goto('./');

    // Docker 호스트도 서버다(ADR 0012). 컨테이너는 그 서버의 컨테이너 탭에 있다.
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '서버', exact: true }).click();
    await page.getByRole('link', { name: 'prod-server', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'prod-server' })).toBeVisible();
    await page.getByRole('tab', { name: /^컨테이너/ }).click();

    await page.getByRole('table', { name: '컨테이너 그리드' }).getByRole('link', { name: 'api', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'api' })).toBeVisible();
    // 상세 경로도 담긴 섹션에 속한다(navSections.ts) — 사이드바 활성 항목과 첫 크럼이 같은 섹션이다.
    await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '서버', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: '현재 위치' }).getByRole('link', { name: '서버', exact: true })).toBeVisible();

    await page.getByRole('tab', { name: '로그', exact: true }).click();
    await expect(page.getByText('Connection timeout to upstream: auth.internal:8080 after 5000ms').first()).toBeVisible();
  });

  test('trace jump keeps the Docker target and filters requests by trace ID', async ({ page }) => {
    await page.goto('./servers/agent_demo_01/containers/shop%3Aapi?tab=logs');
    // The row's summary line holds the message and its trace button (the row itself is not a button).
    const timeoutLog = page.getByText('Connection timeout to upstream: auth.internal:8080 after 5000ms', { exact: true }).first().locator('xpath=..');
    await expect(timeoutLog).toBeVisible();
    await timeoutLog.getByRole('button', { name: '트레이스', exact: true }).click();

    await expect(page.getByRole('dialog', { name: '트레이스 상세' })).toBeVisible();
    await page.getByRole('dialog', { name: '트레이스 상세' }).getByRole('button', { name: /^API 요청 \d+건 보기$/ }).click();

    await expect(page).toHaveURL(/\/servers\/agent_demo_01\/containers\/shop%3Aapi\?tab=requests&traceId=/);
    // The endpoint table lists the same paths, so match the request rows (their buttons open the trace).
    await expect(page.getByRole('button', { name: /^\/api\/v1\/auth\/login.* 트레이스 상세 열기, POST 200$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^\/api\/v1\/payments.* 트레이스 상세 열기/ })).toHaveCount(0);
  });

  test('alert rules use exact target identifiers from the URL', async ({ page }) => {
    await page.goto('./alerts?tab=rules&target=agent&agentId=agent_demo_01&serviceKey=shop%3Aapi');

    await expect(page.getByRole('status').filter({ hasText: '대상:' })).toContainText('api');
    await expect(page.getByText('Service Down', { exact: true })).toBeVisible();
    await expect(page.getByText('CPU 사용률 높음', { exact: true })).toHaveCount(0);

    await page.goto('./alerts?tab=rules&target=direct&serviceId=another-api');
    await expect(page.getByText('Service Down', { exact: true })).toHaveCount(0);
    // 대상에 걸린 규칙이 없으면 그 대상의 빈 상태다. `필터 해제`는 대상을 풀지 않아 아무 일도 하지 않았다(alerts#19).
    await expect(page.getByRole('heading', { name: '이 대상에 걸린 알림 규칙이 없습니다' })).toBeVisible();
    await page.getByRole('button', { name: '대상 해제' }).last().click();
    await expect(page.getByText('Service Down', { exact: true })).toBeVisible();
  });

  test('mobile keeps the primary destinations in the bottom navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');

    await expect(page.getByRole('combobox', { name: '데모 시나리오' })).toBeVisible();
    await expect(page.getByRole('link', { name: '개요', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: '서버', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: '알림', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '더보기', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: '더보기' })).toBeVisible();
    await expect(page.getByRole('link', { name: '더보기', exact: true })).toHaveAttribute('aria-current', 'page');
    // 사이드바가 없는 폭에서는 더보기가 하단 내비 밖의 섹션에 닿는 유일한 경로다.
    for (const section of ['환경 설정']) {
      await expect(page.getByRole('heading', { level: 2, name: section, exact: true })).toBeVisible();
    }
  });

  test('empty scenario explains how to start monitoring', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('combobox', { name: '데모 시나리오' }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.getByRole('option', { name: '첫 시작' }).click();

    await expect(page.getByText('아직 서버가 없습니다')).toBeVisible();
    // 시작은 서버 추가 하나다. Docker 호스트도 서버 추가에서 연결 방식으로 고른다.
    const empty = page.locator('section').filter({ hasText: '아직 서버가 없습니다' });
    await expect(empty.getByRole('link', { name: '서버 추가', exact: true })).toBeVisible();
    await expect(empty.getByRole('link', { name: 'Docker 연결', exact: true })).toHaveCount(0);
  });

  test('normal scenario shows that no action is needed', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('combobox', { name: '데모 시나리오' }).click();
    await page.getByRole('option', { name: '정상 운영' }).click();

    await expect(page.getByText('장애·확인 필요 없음', { exact: true })).toBeVisible();
    // 서버 목록도 같은 판정이다. 장애나 확인 필요인 서버가 없다.
    await page.getByRole('link', { name: '서버', exact: true }).first().click();
    const rows = page.getByRole('table', { name: '서버 목록' }).locator('tbody tr');
    await expect(rows.first()).toBeVisible();
    await expect(rows.filter({ hasText: /장애|확인 필요/ })).toHaveCount(0);
  });

  test('overview timeline lists outages from both history sources', async ({ page }) => {
    await page.goto('./');

    const timeline = page.getByRole('region', { name: '최근 장애' });
    await expect(timeline).toBeVisible();

    // An ongoing Docker outage and a resolved uptime episode, newest first.
    await expect(timeline.getByRole('link', { name: /payment-worker/ })).toBeVisible();
    await expect(timeline.getByText('시간 초과: 5000ms 안에 응답이 없습니다').first()).toBeVisible();

    // The server builds targetPath; following it must land on the real target.
    await timeline.getByRole('link', { name: /payment-worker/ }).click();
    await expect(page.getByRole('navigation', { name: '현재 위치' })).toContainText('payment-worker');
  });

  test('partial failure preserves successful overview regions', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('combobox', { name: '데모 시나리오' }).click();
    await page.getByRole('option', { name: '부분 수집 실패' }).click();

    await expect(page.getByText('일부 정보를 불러오지 못했습니다')).toBeVisible();
    // 성공한 영역이 남아 있는지를 요약 띠와 업타임 모니터로 확인한다. 이 시나리오는 앱 목록만 실패한다.
    await expect(page.getByRole('region', { name: '요약' })).toContainText(/\/ \d+/);
    await expect(page.getByRole('region', { name: '업타임 모니터' }).getByRole('listitem').first()).toBeVisible();
  });
});
