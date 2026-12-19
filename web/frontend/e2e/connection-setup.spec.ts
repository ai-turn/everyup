import { expect, test } from '@playwright/test';
import { menuItem } from './fixtures/menu';

test('existing collector gains metrics from its Docker server', async ({ page }) => {
  // 수집 프로필은 Docker Collector가 있는 서버의 설정 가이드에서 바꾼다(ADR 0007, 0012).
  await page.goto('./servers/agent_demo_02');
  const guide = page.locator('section', { has: page.getByRole('heading', { name: 'Docker Collector 설정 가이드' }) });
  // 가이드의 버튼은 출처를 이름에 쓴다. 기능 탭의 `메트릭 연결`(앱의 OpenTelemetry)과 다른 흐름이다.
  await expect(page.getByRole('button', { name: '메트릭 연결', exact: true })).toHaveCount(0);
  await guide.getByRole('button', { name: 'Docker로 메트릭 수집', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: '메트릭 연결' });
  await chooser.getByRole('button', { name: '적용 명령 받기' }).click();
  const installer = page.getByRole('dialog', { name: '적용 명령' });
  await expect(installer.getByText('적용 명령 실행을 기다리는 중', { exact: true })).toBeVisible();
  await expect(installer.getByText(/사용: 컨테이너 상태, 로그, 메트릭/)).toBeVisible();
  await expect(installer.getByLabel('EveryUp 외부 연결 주소')).toHaveValue('https://monitor.example.com');
  await expect(installer.getByRole('button', { name: '설치 명령 복사' })).toBeEnabled();
  await expect(installer.getByText('Docker Collector 연결을 확인했습니다', { exact: true })).toHaveCount(0);
  await installer.getByRole('button', { name: '나중에 확인' }).click();
  await expect(guide.getByRole('button', { name: 'Docker로 메트릭 수집', exact: true })).toHaveCount(0);
  await expect(page.getByText(/사용: 컨테이너 상태, 로그, 메트릭/)).toBeVisible();
});

// 로그 연결은 서버의 로그 탭에서 한다(앱 로그 화면의 로그 연결 버튼은 없앴다). db-primary-01에는 로그 앱이 없다.
const LOGS_TAB = './servers/server_mock_db_primary_01/logs';

test('direct setup uses an external endpoint and waits for actual data', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('tabpanel').getByRole('button', { name: '로그 연결', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('앱 이름').fill('new-log-service');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  // 결과는 키와 수신 확인이 먼저고, 주소·적용 안내는 펼침 안이다.
  await dialog.locator('summary', { hasText: '앱에 설정하는 방법' }).click();
  await expect(dialog.getByLabel('EveryUp 외부 연결 주소')).toHaveValue('https://monitor.example.com');
  const env = dialog.locator('pre');
  await expect(env).toContainText('OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp');
  // A logs-only key refuses traces and metrics, so the SDK must not send them.
  await expect(env).toContainText('OTEL_TRACES_EXPORTER=none');
  await expect(env).toContainText('OTEL_METRICS_EXPORTER=none');
  await expect(env).not.toContainText('OTEL_LOGS_EXPORTER');
  // The key is shown once; a click on the backdrop asks first, like × and Escape.
  await page.mouse.click(5, 5);
  await page.getByRole('dialog', { name: 'API Key를 복사하지 않았습니다' }).getByRole('button', { name: '돌아가기' }).click();
  await expect(dialog.getByText('이 창을 닫으면 API Key를 다시 볼 수 없습니다.', { exact: false })).toBeVisible();
  const receipts = dialog.getByRole('region', { name: '데이터 수신 확인' });
  await expect(receipts).toContainText('로그');
  await expect(receipts).toContainText('수신 대기');
  await dialog.getByRole('button', { name: '처음 설정', exact: true }).click();
  await dialog.getByRole('combobox', { name: '앱 언어' }).click();
  await page.getByRole('option', { name: 'Go', exact: true }).click();
  await expect(dialog.getByRole('link', { name: 'Go SDK 시작 안내' })).toBeVisible();
  await dialog.getByLabel('EveryUp 외부 연결 주소').fill('http://localhost:3001');
  await expect(dialog.getByRole('button', { name: '환경 변수 복사' })).toBeDisabled();
});

// Docker Collector는 서버에 속한다(ADR 0012). 그 서버의 연결 대화 상자는 같은 서버 안의 일로 안내한다(연결 진입점 D1-A).
test('the connection dialogs of a Docker server point at its own Docker Collector', async ({ page }) => {
  // staging-api의 Docker Collector는 기본 수집(컨테이너 상태, 로그)이라 인프라와 API 요청을 모으지 않는다.
  await page.goto('./servers/agent_demo_02/api');
  await page.getByRole('tabpanel').getByRole('button', { name: 'API 요청 연결', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('이 서버에는 Docker Collector가 있습니다. 컨테이너로 도는 앱은 그것으로 연결하세요.');
  await page.getByRole('dialog').getByRole('button', { name: '취소', exact: true }).click();
  await page.goto('./servers/agent_demo_02/infrastructure');
  await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '인프라 연결' })).toContainText('설정 가이드에서 인프라를 더하면 따로 설치하지 않아도 됩니다.');
});

test('server connection offers direct targets only', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('tabpanel').getByRole('button', { name: '로그 연결', exact: true }).click();
  const dialog = page.getByRole('dialog');
  // Container stdout logs are the Docker Collector's job, not this dialog's. db-primary-01 already has one (agent_demo_05),
  // so the dialog names it instead of linking to the install.
  // 설명은 적용 범위 펼침 안이다.
  await dialog.locator('summary', { hasText: '적용 범위' }).click();
  await expect(dialog.getByText(/^컨테이너가 stdout으로 내보내는 로그는 이 서버의 Docker Collector가 수집합니다\./)).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Docker Collector' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '기존 앱', exact: true }).click();
  await dialog.getByRole('combobox', { name: '앱' }).click();
  await expect(page.getByRole('option', { name: /Docker|prod-server/ })).toHaveCount(0);
  // Only services that do not send logs yet can take them on.
  await expect(page.getByRole('option', { name: 'catalog-worker' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'checkout-api' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Docker Collector 설치' })).toHaveCount(0);
});

test('instrumentation requires explicit targets and invalidates changed previews', async ({ page }) => {
  await page.goto('./agents/agent_demo_01');
  await (await menuItem(page, '상세 수집 설정', 'Docker Collector 관리')).click();
  const dialog = page.getByRole('dialog', { name: '상세 수집 설정' });
  await expect(dialog.getByRole('button', { name: '변경 사항 확인' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'api 상세 수집' }).check();
  await dialog.getByRole('button', { name: '변경 사항 확인' }).click();
  await expect(dialog.getByText('재시작 대상: api', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '서버 변경 미리보기 복사' })).toBeVisible();
  await expect(dialog.locator('pre')).toContainText('--report=');
  await expect(dialog.locator('pre')).toContainText("'api=node'");
  await expect(dialog.getByRole('region', { name: '상세 수집 적용 결과' })).toContainText('서버에서 명령 실행 대기');
  await dialog.getByRole('checkbox', { name: 'api 상세 수집' }).uncheck();
  await expect(dialog.getByRole('button', { name: '안전 적용 명령 복사' })).toHaveCount(0);
});

test('mobile infrastructure setup stays within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // 데모: payments-api 서버에는 인프라가 없어 연결 안내가 보인다.
  await page.goto('./servers/server_mock_payments_api/infrastructure');
  await page.getByRole('button', { name: '인프라 연결', exact: true }).click();
  // 서버 탭의 대화 상자는 이름을 묻지 않는다(서버 이름을 쓴다). 첫 화면의 마지막 조작이 보이는지 본다.
  await expect(page.getByRole('dialog', { name: '인프라 연결' }).getByRole('button', { name: '연결', exact: true })).toBeVisible();
  const bounds = await page.getByRole('dialog').boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
});

// 연결 진입점 정리(2026-11-22): Docker Collector의 상태는 한 판정이고, 설치 명령은 설치 전에만 주 조작이다.
test('a Docker server reads the same in the list, its header and its guide', async ({ page }) => {
  // staging-api는 Docker Collector가 한 번도 보고하지 않았다(버전이 없다).
  await page.goto('./servers');
  const row = (name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
  await expect(row('staging-api').getByText('Docker Collector 설치 대기', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.goto('./servers/agent_demo_02');
  await expect(page.getByText('설치 대기', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('수집 중', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '설치 명령 보기', exact: true }).first()).toBeVisible();
  // 설치한 환경은 설치하라고 하지 않는다. 다시 설치는 Docker Collector 관리 메뉴에 있다.
  await page.goto('./servers/agent_demo_01');
  await expect(page.getByText(/^Docker Collector · 컨테이너 \d+개$/).first()).toBeVisible();
  await expect(page.getByText(/설치 대기/)).toHaveCount(0);
  await (await menuItem(page, '다시 설치', 'Docker Collector 관리')).click();
  await expect(page.getByRole('dialog', { name: 'Docker Collector 설치' })).toBeVisible();
});

test('every connection dialog states its scope before it issues anything', async ({ page }) => {
  // 인프라: 이 서버 하나, OpenTelemetry Collector 실행. 이 서버나 이름이 같은 서버에 Docker Collector가 없으면 Docker 안내를 붙이지 않는다
  // (다른 서버에 Collector가 있다는 것만으로 모든 연결 창에 가정형 문장이 붙었다).
  await page.goto('./servers/server_mock_staging_empty/infrastructure');
  await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
  const infra = page.getByRole('dialog', { name: '인프라 연결' });
  // 접힌 줄에 요약, 결과가 달라지는 한 문장(키는 한 번만)은 접지 않고 버튼 앞에 둔다.
  await expect(infra.getByText('이 서버 · OpenTelemetry Collector 실행', { exact: true })).toBeVisible();
  await expect(infra.getByText('API Key는 한 번만 표시됩니다.', { exact: true })).toBeVisible();
  await expect(infra.getByText(/Docker Collector/)).toHaveCount(0);
  await infra.getByRole('button', { name: '취소', exact: true }).click();
  // 업타임: 설치할 것이 없다.
  await page.goto('./servers/server_mock_staging_empty/uptime');
  await page.getByRole('tabpanel').getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '업타임 모니터 추가' }).getByText('이 모니터 하나 · 설치 없음', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // Docker 기능: 서버의 Docker Collector 전체, 적용 명령 한 번.
  await page.goto('./servers/agent_demo_02');
  await page.getByRole('button', { name: 'Docker로 메트릭 수집', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '메트릭 연결' }).getByText('Docker Collector 전체 · 적용 명령 한 번', { exact: true })).toBeVisible();
});
