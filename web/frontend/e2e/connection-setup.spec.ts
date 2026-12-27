import { expect, test } from '@playwright/test';
import { menuItem } from './fixtures/menu';
import { copySecret } from './fixtures/copy';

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
  await expect(installer.getByText(/선택: 컨테이너 상태, 로그, 메트릭/)).toBeVisible();
  await expect(installer.getByLabel('EveryUp 연결 주소')).toHaveValue('https://monitor.example.com');
  await expect(installer.getByRole('button', { name: '적용 명령 복사' })).toBeEnabled();
  await expect(installer.getByText('Docker Collector 연결을 확인했습니다', { exact: true })).toHaveCount(0);
  await installer.getByRole('button', { name: '나중에 확인' }).click();
  await expect(guide.getByRole('button', { name: 'Docker로 메트릭 수집', exact: true })).toHaveCount(0);
  await expect(page.getByText(/선택: 컨테이너 상태, 로그, 메트릭/)).toBeVisible();
});

// 앱 연결은 서버의 개요와 API 요청·로그·메트릭 탭에서 한다. 모두 같은 창이다. db-primary-01에는 메트릭만 보내는 catalog-worker가 있다.
const LOGS_TAB = './servers/server_mock_db_primary_01/logs';

test('connecting an app turns on all three data types at once and waits for actual data', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(3);
  await dialog.getByLabel('앱 이름').fill('new-app');
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  const env = dialog.getByRole('group', { name: '환경 변수', exact: true });
  await expect(env).toContainText('OTEL_SERVICE_NAME=new-app');
  await expect(env).toContainText('OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp');
  await expect(env).toContainText('Authorization=Bearer%20');
  await expect(env).not.toContainText('=none');
  const receipts = dialog.getByRole('region', { name: '데이터 수신 확인' });
  await expect(receipts.getByText('수신 대기', { exact: true })).toHaveCount(3);
  // 운영체제는 한 번만 고르고, 환경 변수와 실행 명령이 함께 바뀐다.
  await expect(dialog.getByRole('group', { name: '실행 명령' })).toContainText('. ./.env');
  await dialog.getByRole('button', { name: 'Windows', exact: true }).click();
  await expect(env).toContainText("$env:OTEL_SERVICE_NAME = 'new-app'");
  await expect(dialog.getByRole('group', { name: '실행 명령' })).not.toContainText('.env');
  // The key is shown once; a click on the backdrop asks first, like × and Escape.
  await page.mouse.click(5, 5);
  await page.getByRole('dialog', { name: '복사하지 않고 닫을까요?' }).getByRole('button', { name: '취소' }).click();
  await expect(dialog.getByText('이 창을 닫으면 API Key를 다시 볼 수 없습니다.', { exact: false })).toBeVisible();
});

test('an app that runs as a service needs only its service name and one command', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const connect = page.getByRole('dialog', { name: '앱 연결' });
  await connect.getByLabel('앱 이름').fill("it's billing");
  await connect.getByRole('button', { name: '.NET', exact: true }).click();
  await connect.getByRole('checkbox', { name: '메트릭', exact: true }).uncheck();
  await connect.getByRole('button', { name: '연결', exact: true }).click();
  const command = connect.getByRole('group', { name: '설치 명령', exact: true });
  await expect(connect.getByLabel('서비스 이름')).toBeFocused();
  await expect(connect.getByRole('button', { name: 'IIS', exact: true })).toHaveCount(0);
  await expect(connect.getByText('앱을 한 번 재시작합니다.', { exact: false })).toBeVisible();
  await expect(command).toHaveCount(0);
  await connect.getByLabel('서비스 이름').fill('billing api');
  await connect.getByLabel('서비스 이름').blur();
  await expect(connect.getByText('orders-api처럼 서비스 이름만 입력하세요')).toBeVisible();
  await connect.getByLabel('서비스 이름').fill('billing');
  await expect(command).toContainText(/sudo sh -s -- '\S+' app \S+ dotnet 'billing' 'it'\\''s billing' traces,logs$/);
  await connect.getByRole('button', { name: 'Windows', exact: true }).click();
  await connect.getByRole('button', { name: 'IIS', exact: true }).click();
  await connect.getByLabel('응용 프로그램 풀 이름').fill('Billing Pool');
  await expect(command).toContainText("-PoolName 'Billing Pool' -Language dotnet -AppName 'it''s billing' -Signals 'traces,logs'");
  await copySecret(connect.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await connect.getByRole('button', { name: '앱 보기', exact: true }).click();
  await expect(connect).toHaveCount(0);

  // 재발급하면 연결 단계를 새 키로 다시 보인다.
  await page.getByRole('tabpanel').getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  await page.getByRole('dialog', { name: /재발급할까요/ }).getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  const reissued = page.getByRole('dialog', { name: 'API Key 재발급', exact: true });
  await reissued.getByLabel('서비스 이름').fill('billing');
  await expect(reissued.getByRole('group', { name: '설치 명령', exact: true })).toContainText(/ app \S+ dotnet 'billing' /);
  await reissued.getByRole('button', { name: '터미널', exact: true }).click();
  await expect(reissued.getByRole('group', { name: '환경 변수', exact: true })).toContainText('OTEL_METRICS_EXPORTER=none');
  await copySecret(reissued.getByRole('button', { name: '환경 변수 복사', exact: true }));
  await reissued.getByRole('button', { name: '완료', exact: true }).click();
  await expect(reissued).toHaveCount(0);

  // 데이터를 더할 때는 키가 없는 명령이다.
  await page.getByRole('tab', { name: /^메트릭/ }).click();
  await page.getByRole('button', { name: '메트릭 연결', exact: true }).first().click();
  const attach = page.getByRole('dialog', { name: '메트릭 연결' });
  await attach.getByRole('button', { name: '연결', exact: true }).click();
  await expect(attach.getByRole('group', { name: '변경 명령' })).toContainText(/^curl .* signals \S+ traces,logs,metrics/);
  await expect(attach.getByRole('group', { name: '변경 명령' })).not.toContainText('API_KEY');
  await attach.getByRole('button', { name: '터미널', exact: true }).click();
  await expect(attach.getByRole('group', { name: '지울 환경 변수' })).toContainText('OTEL_METRICS_EXPORTER=none');
});

test('a Node.js app that PM2 runs gets one command for each system, and another one for more data', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const connect = page.getByRole('dialog', { name: '앱 연결' });
  await connect.getByLabel('앱 이름').fill('billing');
  await connect.getByRole('checkbox', { name: '메트릭', exact: true }).uncheck();
  await connect.getByRole('button', { name: '연결', exact: true }).click();
  await connect.getByRole('button', { name: 'PM2', exact: true }).click();
  await connect.getByLabel('PM2 앱 이름').fill('billing app');
  const command = connect.getByRole('group', { name: '설치 명령', exact: true });
  await expect(command).toContainText(/"pm2":"billing app","signals":"traces,logs"};'; curl .*\/collector\/pm2\.js'; } \| node -$/);
  await connect.getByRole('button', { name: 'Windows', exact: true }).click();
  await expect(command).toContainText(/\(irm '\S+\/collector\/pm2\.js'\) \| node -$/);
  await copySecret(connect.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await connect.getByRole('button', { name: '앱 보기', exact: true }).click();

  await page.getByRole('tab', { name: /^메트릭/ }).click();
  await page.getByRole('button', { name: '메트릭 연결', exact: true }).first().click();
  const attach = page.getByRole('dialog', { name: '메트릭 연결' });
  await attach.getByRole('button', { name: '연결', exact: true }).click();
  await attach.getByRole('button', { name: 'PM2', exact: true }).click();
  await expect(attach.getByRole('group', { name: '변경 명령' })).toContainText(/globalThis\.everyup=\{"app":"\S+","signals":"traces,logs,metrics"\};/);
});

test('a data type left out is turned off in the environment and has no receipt row', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('log-only');
  await dialog.getByRole('button', { name: 'Go', exact: true }).click();
  for (const name of ['API 요청', '로그', '메트릭']) await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByText('받을 데이터를 하나 이상 선택하세요', { exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: '로그', exact: true }).check();
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('group', { name: 'main.go', exact: true })).toContainText('setupOTel');
  await dialog.getByRole('button', { name: '터미널', exact: true }).click();
  // A logs-only key refuses traces and metrics, so the SDK must not send them.
  const env = dialog.getByRole('group', { name: '환경 변수', exact: true });
  await expect(env).toContainText('OTEL_TRACES_EXPORTER=none');
  await expect(env).toContainText('OTEL_METRICS_EXPORTER=none');
  await expect(env).not.toContainText('OTEL_LOGS_EXPORTER');
  await expect(dialog.getByRole('region', { name: '데이터 수신 확인' }).getByRole('listitem')).toHaveCount(1);
});

test('a silent server connection asks about the command, the service and the address, not about an app', async ({ page }) => {
  await page.clock.install();
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const app = page.getByRole('dialog', { name: '앱 연결' });
  await app.getByLabel('앱 이름').fill('nginx');
  await app.getByRole('button', { name: '로그 파일 · 시스템 로그', exact: true }).click();
  await app.getByRole('button', { name: '연결', exact: true }).click();
  const receipt = page.getByRole('region', { name: '데이터 수신 확인' });
  const questions = ['설치 명령이 끝나고 Done.이 표시됐나요?', 'otelcol-contrib 서비스가 실행 중인가요?', '연결할 서버에서 EveryUp 주소에 접속할 수 있나요?'];
  await expect(app.getByLabel('파일 경로')).toBeFocused();
  await page.clock.fastForward(121_000);
  await expect(app.locator('ol li')).toHaveText(questions);
  await expect(app).not.toContainText('http/protobuf');
  await page.goto('./servers/server_mock_staging_empty/infrastructure');
  await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
  await page.getByRole('dialog', { name: '인프라 연결' }).getByRole('button', { name: '연결', exact: true }).click();
  await expect(receipt).toBeVisible();
  await page.clock.fastForward(121_000);
  await expect(receipt.locator('ol li')).toHaveText(questions);
  await expect(receipt).not.toContainText('http/protobuf');
  await page.getByRole('button', { name: 'Docker', exact: true }).click();
  await expect(receipt).toContainText('everyup-collector 컨테이너가 실행 중인가요?');
});

test('server logs need no data types and give one command once the log is named', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('nginx');
  await dialog.getByRole('button', { name: '로그 파일 · 시스템 로그', exact: true }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: '연결', exact: true }).click();
  await expect(dialog.getByRole('region', { name: '데이터 수신 확인' }).getByRole('listitem')).toHaveCount(1);
  const command = dialog.getByRole('group', { name: '설치 명령', exact: true });
  await expect(dialog.getByLabel('파일 경로')).toBeFocused();
  await expect(command).toHaveCount(0);
  await dialog.getByLabel('파일 경로').fill('logs/access.log');
  await dialog.getByLabel('파일 경로').blur();
  await expect(dialog.getByText('/로 시작하는 전체 경로를 입력하세요')).toBeVisible();
  await expect(command).toHaveCount(0);
  await dialog.getByLabel('파일 경로').fill('/var/log/nginx/*.log');
  await expect(command).toContainText(/sudo sh -s -- '\S+' logs \S+ '\/var\/log\/nginx\/\*\.log'$/);
  await dialog.getByRole('button', { name: 'Windows', exact: true }).click();
  await dialog.getByRole('button', { name: 'Windows 이벤트 로그', exact: true }).click();
  await dialog.getByLabel('이벤트 로그 이름').fill('Application\nSystem');
  await expect(command).toContainText("-EventLog 'Application','System'");
});

test('an app connected through server logs gets the same steps when its key is reissued', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const connect = page.getByRole('dialog', { name: '앱 연결' });
  await connect.getByLabel('앱 이름').fill('nginx');
  await connect.getByRole('button', { name: '로그 파일 · 시스템 로그', exact: true }).click();
  await connect.getByRole('button', { name: '연결', exact: true }).click();
  await connect.getByLabel('파일 경로').fill('/var/log/nginx/*.log');
  await copySecret(connect.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await connect.getByRole('button', { name: '앱 보기', exact: true }).click();
  // 창 뒤의 서버 화면도 같은 안내를 보인다. 앱 화면으로 옮긴 뒤에 읽는다.
  await expect(connect).toHaveCount(0);
  await expect(page.getByText('설치 명령을 다시 보려면 API Key를 재발급하세요.')).toBeVisible();
  await expect(page.getByText('명령을 실행한 뒤에 기록된 로그부터 수집합니다.')).toBeVisible();
  await expect(page.getByText('환경 변수')).toHaveCount(0);
  await page.getByRole('tabpanel').getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  await page.getByRole('dialog', { name: /재발급할까요/ }).getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  const reissued = page.getByRole('dialog', { name: 'API Key 재발급', exact: true });
  await expect(reissued.getByLabel('파일 경로')).toBeFocused();
  await expect(reissued).not.toContainText('환경 변수');
  await reissued.getByLabel('파일 경로').fill('/var/log/nginx/*.log');
  await expect(reissued.getByRole('group', { name: '설치 명령', exact: true })).toContainText(/sudo sh -s -- '\S+' logs \S+ '/);
  await copySecret(reissued.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await reissued.getByRole('button', { name: '완료', exact: true }).click();
  await expect(reissued).toHaveCount(0);
});

test('a systemd service is connected without changing or restarting the app', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const connect = page.getByRole('dialog', { name: '앱 연결' });
  await connect.getByLabel('앱 이름').fill('billing');
  await connect.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(connect.getByText('자동 수집을 선택하면', { exact: false })).toBeVisible();
  await connect.getByRole('button', { name: '자동 수집', exact: true }).click();
  await expect(connect.getByText('1000MB', { exact: false })).toBeVisible();
  await expect(connect.getByRole('checkbox', { name: '메트릭', exact: true })).toHaveCount(0);
  await expect(connect.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await connect.getByRole('checkbox', { name: 'API 요청', exact: true }).uncheck();
  await connect.getByRole('button', { name: '연결', exact: true }).click();
  await expect(connect.getByLabel('서비스 이름')).toBeFocused();
  await expect(connect.getByText('앱은 재시작하지 않습니다.', { exact: false })).toBeVisible();
  await expect(connect.getByRole('button', { name: 'Windows', exact: true })).toHaveCount(0);
  await connect.getByLabel('서비스 이름').fill('billing');
  await expect(connect.getByRole('group', { name: '설치 명령', exact: true })).toContainText(/sudo sh -s -- '\S+' auto \S+ 'billing' 'billing' logs$/);
  await copySecret(connect.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await connect.getByRole('button', { name: '앱 보기', exact: true }).click();
  await expect(connect).toHaveCount(0);

  await page.getByRole('tabpanel').getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: /재발급할까요/ });
  await expect(confirm).toContainText('이 앱의 로그는 서버에 보관되고');
  await confirm.getByRole('button', { name: 'API Key 재발급', exact: true }).click();
  const reissued = page.getByRole('dialog', { name: 'API Key 재발급', exact: true });
  await reissued.getByLabel('서비스 이름').fill('billing');
  await expect(reissued.getByRole('group', { name: '설치 명령', exact: true })).toContainText(/ auto \S+ 'billing' /);
  await copySecret(reissued.getByRole('button', { name: '설치 명령 복사', exact: true }));
  await reissued.getByRole('button', { name: '완료', exact: true }).click();
  await expect(reissued).toHaveCount(0);

  // API 요청은 서버의 명령으로 더하고, 메트릭은 앱에 설정해야 한다.
  await page.getByRole('tab', { name: /^API 요청/ }).click();
  await page.getByRole('button', { name: 'API 요청 연결', exact: true }).first().click();
  const attach = page.getByRole('dialog', { name: 'API 요청 연결' });
  await expect(attach.getByText('이 앱만 · 변경 명령 1회 실행')).toBeVisible();
  await attach.getByRole('button', { name: '연결', exact: true }).click();
  await expect(attach.getByRole('group', { name: '변경 명령' })).toContainText(/^curl .* signals \S+ traces,logs/);
  await attach.getByRole('button', { name: 'API 요청 보기', exact: true }).click();
  await page.getByRole('tab', { name: /^메트릭/ }).click();
  await page.getByRole('button', { name: '메트릭 연결', exact: true }).first().click();
  const metrics = page.getByRole('dialog', { name: '메트릭 연결' });
  await metrics.getByRole('button', { name: '연결', exact: true }).click();
  await expect(metrics.getByText('앱에 OpenTelemetry를 설정해야 들어옵니다.', { exact: false })).toBeVisible();
  await expect(metrics.getByRole('group', { name: '변경 명령' })).toHaveCount(0);
});

// Docker Collector는 서버에 속한다(ADR 0012). 그 서버의 연결 대화 상자는 같은 서버 안의 일로 안내한다(연결 진입점 D1-A).
test('the connection dialogs of a Docker server point at its own Docker Collector', async ({ page }) => {
  // staging-api의 Docker Collector는 기본 수집(컨테이너 상태, 로그)이라 인프라와 API 요청을 모으지 않는다.
  await page.goto('./servers/agent_demo_02/infrastructure');
  await page.getByRole('tabpanel').getByRole('button', { name: '인프라 연결', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '인프라 연결' })).toContainText('이 서버에 설치된 Docker Collector로 인프라를 수집할 수 있습니다.');
  await page.goto('./servers/agent_demo_02/api');
  await page.getByRole('tabpanel').getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await expect(dialog).toContainText('컨테이너로 실행하는 앱은 상세 수집 설정에서 연결하세요.');
  await dialog.getByRole('button', { name: '상세 수집 설정', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '상세 수집 설정' })).toBeVisible();
});

test('an app name already on the server leads to that app and turns on what it does not send', async ({ page }) => {
  await page.goto(LOGS_TAB);
  await page.getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  // Container stdout logs are the Docker Collector's job. db-primary-01 already has one (agent_demo_05), so the dialog does not offer the install.
  await expect(dialog.getByRole('button', { name: 'Docker Collector 설치' })).toHaveCount(0);
  // 다른 서버의 앱 이름은 쓸 수 있다.
  await dialog.getByLabel('앱 이름').fill('checkout-api');
  await expect(dialog.getByText('이 서버에 이미 있는 앱입니다.')).toHaveCount(0);
  await dialog.getByLabel('앱 이름').fill(' Catalog-Worker ');
  await expect(dialog.getByText('이 서버에 이미 있는 앱입니다.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'catalog-worker 열기' })).toBeVisible();
  await dialog.getByRole('button', { name: 'API 요청, 로그 연결', exact: true }).click();
  // 키는 그대로 쓴다. 지울 줄과 켠 데이터의 수신 확인만 보인다.
  await expect(dialog.getByRole('heading', { name: 'catalog-worker에 API 요청, 로그를 연결했습니다' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: '지울 환경 변수' })).toContainText('OTEL_LOGS_EXPORTER=none');
  await expect(dialog.getByRole('region', { name: '데이터 수신 확인' }).getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: '앱 보기', exact: true }).click();
  await expect(page).toHaveURL(/\/servers\/server_mock_db_primary_01\/apps\/observed_mock_catalog$/);
  await expect(page.getByRole('heading', { level: 1, name: 'catalog-worker' })).toBeVisible();
});

test('instrumentation requires explicit targets and invalidates changed previews', async ({ page }) => {
  await page.goto('./agents/agent_demo_01');
  await (await menuItem(page, '상세 수집 설정', 'Docker Collector 관리')).click();
  const dialog = page.getByRole('dialog', { name: '상세 수집 설정' });
  await expect(dialog.getByRole('button', { name: '변경 사항 확인' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'shop/api 상세 수집' }).check();
  await dialog.getByRole('button', { name: '변경 사항 확인' }).click();
  await expect(dialog.getByText('재시작 대상: shop/api', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '변경 미리보기 명령 복사' })).toBeVisible();
  await expect(dialog.locator('pre')).toContainText('--report=');
  await expect(dialog.locator('pre')).toContainText("'api=node'");
  await expect(dialog.getByRole('region', { name: '상세 수집 적용 결과' })).toContainText('서버에서 명령 실행 대기');
  await dialog.getByRole('checkbox', { name: 'shop/api 상세 수집' }).uncheck();
  await expect(dialog.getByRole('button', { name: '적용 명령 복사' })).toHaveCount(0);
});

test('detailed collection on a scope that receives no app data asks for API requests instead of showing a command', async ({ page }) => {
  await page.goto('./servers/agent_demo_02');
  await (await menuItem(page, '상세 수집 설정', 'Docker Collector 관리')).click();
  const dialog = page.getByRole('dialog', { name: '상세 수집 설정' });
  await expect(dialog.getByRole('heading', { name: '수집 범위에 API 요청을 추가하세요' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '변경 사항 확인' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'API 요청 연결' }).click();
  await expect(page.getByRole('dialog', { name: /^API 요청 연결/ })).toBeVisible();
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
  await expect(infra.getByText('이 서버만 · OpenTelemetry Collector 실행 필요', { exact: true })).toBeVisible();
  await expect(infra.getByText('API Key는 한 번만 표시됩니다.', { exact: true })).toBeVisible();
  await expect(infra.getByText(/Docker Collector/)).toHaveCount(0);
  await infra.getByRole('button', { name: '취소', exact: true }).click();
  // 업타임: 설치할 것이 없다.
  await page.goto('./servers/server_mock_staging_empty/uptime');
  await page.getByRole('tabpanel').getByRole('button', { name: '업타임 모니터 추가', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '업타임 모니터 추가' }).getByText('이 모니터만 · 설치 없음', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // Docker 기능: 서버의 Docker Collector 전체, 적용 명령 한 번.
  await page.goto('./servers/agent_demo_02');
  await page.getByRole('button', { name: 'Docker로 메트릭 수집', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '메트릭 연결' }).getByText('이 서버의 Docker Collector · 적용 명령 1회 실행', { exact: true })).toBeVisible();
});
