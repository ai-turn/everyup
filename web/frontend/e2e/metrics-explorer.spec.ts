import { expect, test } from '@playwright/test';
import { API_URL } from './fixtures/ports';
import { metricsFixture } from './fixtures/metrics';

// 서버 화면의 메트릭 탭. 이 서버에는 메트릭 앱이 둘이라 주소에 앱을 둔다.
const detail = `${API_URL}servers/server-1/metrics/metrics-service`;
const name = 'http.server.request.duration';

test('series beyond the default six can be selected and restored with the same distribution filters', async ({ page }) => {
  const state = await metricsFixture(page);
  state.points.set(name, Array.from({ length: 8 }, (_, index) => ({ id: index, metricName: name, metricType: 'histogram', unit: 's', attributes: { instance: `worker-${index}`, code: index % 2 ? '1' : 1 }, value: index + 1, createdAt: state.service.createdAt })));
  await page.goto(`${detail}?metric=${name}&keep=value`);
  // 펼친 그래프 안에서 조작한다. 다른 카드에도 선이 있다.
  const big = page.locator('[data-metric-open]');
  await expect(big.locator('.recharts-line')).toHaveCount(6);
  // 조건은 눌러야 보인다.
  await expect(big.getByRole('button', { name: /^시리즈 선택/ })).toHaveCount(0);
  await big.getByRole('button', { name: '필터', exact: true }).click();
  await big.getByRole('button', { name: /^시리즈 선택/ }).click();
  const choices = page.getByLabel('시리즈 목록').getByRole('button');
  await expect(choices).toHaveCount(8);
  const first = choices.filter({ hasText: 'worker-0' });
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  const seventh = choices.filter({ hasText: 'worker-6' });
  await expect(seventh).toBeEnabled();
  await seventh.click();
  await expect(seventh).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/metricSeries=/);
  await page.reload();
  await big.getByRole('button', { name: '필터 (1)', exact: true }).click();
  await big.getByRole('button', { name: /^시리즈 선택/ }).click();
  await expect(seventh).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/keep=value/);
  // 펼친 그래프의 조회(시리즈를 고른 것). 보드도 격자 차트를 읽어서 마지막 /query가 그것일 수 있다.
  const query = state.reads.filter(read => read.path.endsWith('/query') && read.series).at(-1)!;
  await expect.poll(() => state.reads.filter(read => read.path.endsWith('/quantiles')).at(-1)?.series).toBe(query.series);
  const distribution = state.reads.filter(read => read.path.endsWith('/quantiles')).at(-1)!;
  expect([distribution.from, distribution.to, distribution.attributes]).toEqual([query.from, query.to, query.attributes]);

  await page.getByRole('button', { name: /^Attribute 필터/ }).click();
  await page.getByRole('textbox', { name: 'Attribute key' }).fill('code');
  await page.getByRole('textbox', { name: '값', exact: true }).fill('1');
  await page.getByRole('button', { name: '필터 적용', exact: true }).click();
  await expect(big.locator('.recharts-line')).toHaveCount(4);
  await expect(page).not.toHaveURL(/metricSeries=/);
  await expect(page).toHaveURL(/metricAttributes=/);
  const filtered = state.reads.filter(read => read.path.endsWith('/query')).at(-1)!;
  expect(JSON.parse(filtered.attributes!)).toEqual({ code: '1' });
  await page.getByRole('button', { name: 'code 필터 제거', exact: true }).click();
  await expect(big.locator('.recharts-line')).toHaveCount(6);
});

test('sum rate mode survives reload, shows gaps for resets and explains legacy metadata', async ({ page }) => {
  const state = await metricsFixture(page);
  const counter = 'jobs.completed';
  state.names.push({ metricName: counter, metricType: 'sum', unit: '1', lastAt: state.service.createdAt });
  const now = Date.parse(state.service.createdAt);
  state.points.set(counter, [100, 130, 10, 50].map((value, index) => ({ id: index, metricName: counter, metricType: 'sum', unit: '1', attributes: { worker: 'a' }, value, temporality: 2, isMonotonic: true, startTimeUnixNano: (now - (index < 2 ? 60_000 : 25_000)) * 1_000_000, createdAt: new Date(now - (3 - index) * 10_000).toISOString() })));
  await page.goto(`${detail}?metric=${counter}`);
  const big = page.locator('[data-metric-open]');
  await big.getByRole('button', { name: '필터', exact: true }).click();
  await page.getByRole('button', { name: '초당 증가량', exact: true }).click();
  await expect(page).toHaveURL(/metricMode=rate/);
  await expect(big.getByText('/s', { exact: true }).first()).toBeVisible();
  await big.getByRole('button', { name: /정보$/ }).click();
  // 첫 포인트는 견줄 앞 값이 없을 뿐이라 세지 않는다. 재시작한 하나만이다.
  await expect(page.getByText(/포인트 1개는 증가량을 계산하지 않았습니다/)).toBeVisible();
  await page.reload();
  await big.getByRole('button', { name: '필터 (1)', exact: true }).click();
  await expect(page.getByRole('button', { name: '초당 증가량', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // 시작 정보가 없는 옛 데이터.
  state.points.set(counter, state.points.get(counter)!.map(point => ({ ...point, startTimeUnixNano: 0 })));
  await page.reload();
  await expect(big.getByText(/초당 증가량을 계산할 수 없습니다/)).toBeVisible();
  await big.getByRole('button', { name: '필터 (1)', exact: true }).click();
  await big.getByRole('button', { name: '원본 값', exact: true }).click();
  await expect(big.locator('.recharts-line:not(.chart-hero-glow)')).toHaveCount(1);
});
