import { expect, test, type Page } from '@playwright/test';
import { copySecret } from './fixtures/copy';

// 사용자·역할(팀 기능 1). 데모의 사용자 목록은 메모리에만 있어(src/mocks/users.ts) 새로 불러오면 초대가 사라진다.
// 그래서 초대 링크는 페이지를 다시 불러오지 않고 앱 안에서 연다(history + popstate, 라우터가 그대로 받는다).

test.use({ viewport: { width: 1440, height: 900 } });

const panel = (page: Page) => page.getByRole('dialog', { name: '사용자 초대' });

async function openInApp(page: Page, path: string) {
  // 데모 앱은 /everyup/demo/ 아래에 있다. 링크의 경로(`/invite/…`)를 그 아래로 붙인다.
  const url = new URL(`.${path}`, page.url().replace(/(\/everyup\/demo\/).*$/, '$1'));
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, url.pathname);
}

test('an admin invites a viewer, the invitee accepts, and the app turns read-only for them', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '사용자', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/users$/);
  const table = page.getByRole('table', { name: '사용자 목록' });
  await expect(table.getByText('데모 관리자')).toBeVisible();

  // 초대는 대화 상자다. 링크는 한 번 보이고, 목록에 `초대됨` 행이 바로 생긴다.
  await page.getByRole('button', { name: '사용자 초대' }).click();
  await panel(page).getByLabel('이름').fill('정도윤');
  await panel(page).getByLabel('이메일').fill('doyun@example.com');
  await expect(panel(page).getByRole('radio', { name: /읽기 전용/ })).toBeChecked();
  await panel(page).getByRole('button', { name: '사용자 초대' }).click();
  const link = panel(page).getByLabel('초대 링크', { exact: true });
  // 데모에는 공개 주소가 없다: 지금 연 주소(하위 경로 포함)를 붙이고, 127.0.0.1이라 남이 열 수 없다고 말한다.
  await expect(link).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/everyup\/demo\/invite\/demo-invite-/);
  await expect(panel(page).getByText('이 컴퓨터에서만 열리는 주소입니다.', { exact: false })).toBeVisible();
  const row = table.getByRole('row', { name: /정도윤/ });
  await expect(row).toContainText('초대됨');
  await expect(row).toContainText('3일 남음');
  const path = `/invite/${(await link.textContent())!.split('/invite/')[1]}`;
  // 복사하기 전에 닫으면 한 번 묻는다(× 닫기도 같은 길이다).
  await panel(page).getByRole('button', { name: '닫기' }).first().click();
  const uncopied = page.getByRole('dialog', { name: '초대 링크를 복사하지 않았습니다' });
  await uncopied.getByRole('button', { name: '취소' }).click();
  await copySecret(panel(page).getByRole('button', { name: '링크 복사' }));
  await panel(page).getByRole('button', { name: '닫기' }).last().click();
  await expect(panel(page)).toHaveCount(0);

  // 초대받은 사람: 이름을 고치고 비밀번호를 정하면 그 계정으로 들어간다.
  await openInApp(page, path);
  await expect(page.getByRole('heading', { name: '초대 수락' })).toBeVisible();
  await expect(page.getByText('doyun@example.com')).toBeVisible();
  await page.getByLabel('비밀번호', { exact: true }).fill('short');
  await page.getByLabel('비밀번호 확인').fill('short');
  await page.getByRole('button', { name: '초대 수락' }).click();
  await expect(page.getByText('8자 이상 입력하세요')).toBeVisible();
  // 첫 오류 칸으로 포커스가 간다(DESIGN §6).
  await expect(page.getByLabel('비밀번호', { exact: true })).toBeFocused();
  await page.getByLabel('비밀번호', { exact: true }).fill('doyun-password');
  await page.getByLabel('비밀번호 확인').fill('doyun-password');
  await page.getByRole('button', { name: '초대 수락' }).click();

  // 읽기 전용 계정: 사이드바 계정 줄이 역할을 말한다.
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByText('정도윤')).toBeVisible();
  await expect(sidebar.getByText('읽기 전용')).toBeVisible();

  // 목록의 추가 버튼과 행 메뉴는 없다.
  await sidebar.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: /^서버/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /서버/ })).toBeVisible();
  await expect(page.getByRole('link', { name: '서버 추가' })).toHaveCount(0);

  // 인프라 연결 정보: 서버가 거절하는 연결 중지·키 재발급은 자리째 없다.
  await page.getByRole('link', { name: 'edge-host-01', exact: true }).click();
  await page.getByRole('tablist', { name: '서버 기능' }).getByRole('tab', { name: /^인프라/ }).click();
  await page.getByRole('tabpanel').locator('summary', { hasText: '연결 정보' }).click();
  await expect(page.getByRole('tabpanel').getByText('API Key', { exact: true })).toBeVisible();
  for (const label of ['연결 중지', '키 재발급']) await expect(page.getByRole('tabpanel').getByRole('button', { name: label })).toHaveCount(0);

  // 연결 안내: 누를 버튼이 없으니 `연결을 누르면`을 말하지 않고, 관리자가 하면 보인다고 말한다(DESIGN §4.11).
  await openInApp(page, '/servers/server_mock_staging_empty/infrastructure');
  await expect(page.getByRole('tabpanel').getByRole('heading', { level: 2, name: '아직 연결한 인프라가 없습니다' })).toBeVisible();
  await expect(page.getByRole('tabpanel')).toContainText('관리자가 연결하면 여기에 표시됩니다.');
  // 서버 개요도 연결·설치 버튼 대신 같은 안내다.
  await openInApp(page, '/servers/server_mock_staging_empty');
  await expect(page.getByRole('tabpanel')).toContainText('관리자가 기능을 연결하면 여기에 표시됩니다.');
  await expect(page.getByRole('tabpanel').getByRole('link', { name: /연결|추가/ })).toHaveCount(0);

  // 사이드바의 환경 설정 하위 항목: 관리자 전용(사용자·API 토큰·감사 로그)은 없다.
  const nav = sidebar.getByRole('navigation', { name: '주 메뉴' });
  await nav.getByRole('button', { name: '환경 설정 하위 메뉴' }).click();
  await expect(nav.getByRole('link', { name: '점검 시간', exact: true })).toBeVisible();
  for (const label of ['사용자', 'API 토큰', '감사 로그']) await expect(nav.getByRole('link', { name: label, exact: true })).toHaveCount(0);

  // 환경 설정: 값만 보이고 누구에게 요청할지 말한다. 모든 계정 삭제는 없다.
  await sidebar.getByRole('link', { name: /환경 설정/ }).click();
  await expect(page.getByText(/^설정을 바꾸려면 관리자.*에게 요청하세요\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: '모든 계정 삭제' })).toHaveCount(0);
  await expect(page.locator('#main-content').getByRole('switch')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '비밀번호 변경' })).toBeVisible();

  // 알림: 규칙·채널의 수정·삭제·테스트와 추가는 없다(서버가 거절한다). 스위치는 켜짐·꺼짐을 보이되 꺼진 채 이유를 말한다.
  await openInApp(page, '/alerts');
  const rules = page.getByRole('main');
  await expect(rules.getByRole('switch').first()).toHaveAttribute('aria-disabled', 'true');
  await expect(rules.getByRole('button', { name: /수정|삭제/ })).toHaveCount(0);
  await rules.getByRole('switch').first().hover();
  await expect(page.getByRole('tooltip')).toContainText('읽기 전용 계정으로는 변경할 수 없습니다');

  // 주소로 와도 사용자 화면은 열리지 않는다.
  await openInApp(page, '/settings/users');
  await expect(page).toHaveURL(/\/settings$/);
  await openInApp(page, '/settings/api-tokens');
  await openInApp(page, '/settings/audit');
  await expect(page).toHaveURL(/\/settings$/);
  // 서버 추가도 폼을 채우기 전에 목록으로 돌려보낸다(관리자 전용 화면과 같다).
  await openInApp(page, '/servers/new');
  await expect(page).toHaveURL(/\/servers$/);
  await expect(page.getByRole('dialog', { name: '서버 추가' })).toHaveCount(0);
});

test('row menus follow the account state, and the admin cannot lock themself out', async ({ page }) => {
  await page.goto('./settings/users');
  const table = page.getByRole('table', { name: '사용자 목록' });

  // 내 행: 역할·비활성화·삭제는 꺼져 있고 이유가 붙는다.
  await table.getByRole('button', { name: '데모 관리자 더보기' }).click();
  await expect(page.getByRole('menuitem', { name: /비활성화/ })).toHaveAttribute('aria-disabled', 'true');
  // 꺼진 항목도 화살표로 멈추고, 그 이유를 키보드로 볼 수 있다.
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: '삭제' })).toBeFocused();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // 역할 바꾸기는 대화 상자다.
  await table.getByRole('button', { name: '박지호 더보기' }).click();
  await page.getByRole('menuitem', { name: '역할 바꾸기' }).click();
  const dialog = page.getByRole('dialog', { name: '박지호 님의 역할' });
  await dialog.getByRole('radio', { name: /관리자/ }).check();
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(table.getByRole('row', { name: /박지호/ })).toContainText('관리자');

  // 읽기 전용으로 되돌릴 때는 이 사용자가 만든 쓰기 토큰도 읽기만 된다고 알린다.
  await table.getByRole('button', { name: '박지호 더보기' }).click();
  await page.getByRole('menuitem', { name: '역할 바꾸기' }).click();
  await expect(dialog.getByText('이 사용자가 만든 쓰기 토큰', { exact: false })).toHaveCount(0);
  await dialog.getByRole('radio', { name: /읽기 전용/ }).check();
  await expect(dialog.getByRole('status')).toHaveText('이 사용자가 만든 쓰기 토큰 1개도 읽기 전용으로 바뀝니다.');
  await dialog.getByRole('button', { name: '취소' }).click();

  // 재설정 링크는 24시간짜리다.
  await table.getByRole('button', { name: '박지호 더보기' }).click();
  await page.getByRole('menuitem', { name: '비밀번호 재설정 링크 만들기' }).click();
  await expect(page.getByLabel('재설정 링크', { exact: true })).toHaveText(/^http.*\/everyup\/demo\/reset\//);
  const reset = page.getByRole('dialog', { name: '비밀번호 재설정 링크' });
  await copySecret(reset.getByRole('button', { name: '링크 복사' }));
  await reset.getByRole('button', { name: '닫기' }).last().click();
  await expect(reset).toHaveCount(0);

  // 이미 보낸 링크가 유효하면 새로 만들기 전에 묻는다.
  await table.getByRole('button', { name: '박지호 더보기' }).click();
  await page.getByRole('menuitem', { name: '비밀번호 재설정 링크 만들기' }).click();
  const relink = page.getByRole('dialog', { name: '비밀번호 재설정 링크를 다시 만들까요?' });
  await expect(relink).toContainText('이미 보낸 링크는 바로 쓸 수 없게 됩니다');
  await relink.getByRole('button', { name: '링크 다시 만들기' }).click();
  await copySecret(reset.getByRole('button', { name: '링크 복사' }));
  await reset.getByRole('button', { name: '닫기' }).last().click();

  // 비활성 행은 다시 활성화와 삭제만 있다.
  await table.getByRole('button', { name: '한예린 더보기' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['다시 활성화', '삭제']);
});

test('a temporary password needs a name and a real email, and is handed over with the address and login ID', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./settings/users');
  await page.getByRole('button', { name: '사용자 초대' }).click();
  await panel(page).getByLabel('이메일').fill('sua.example.com');
  await panel(page).getByRole('radio', { name: '임시 비밀번호' }).check();
  await panel(page).getByRole('button', { name: '사용자 초대' }).click();
  await expect(panel(page).getByText('이름을 입력하세요')).toBeVisible();
  await expect(panel(page).getByText('이메일 주소를 확인하세요')).toBeVisible();
  await expect(panel(page).getByLabel('이름')).toBeFocused();
  await panel(page).getByLabel('이름').fill('최수아');
  await panel(page).getByLabel('이메일').fill('sua@example.com');
  await panel(page).getByRole('button', { name: '사용자 초대' }).click();
  await expect(panel(page).getByText('이 컴퓨터에서만 열리는 주소입니다.', { exact: false })).toBeVisible();
  await copySecret(panel(page).getByRole('button', { name: '로그인 정보 복사' }));
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'))
    .toMatch(/^접속 주소: http:\/\/127\.0\.0\.1:\d+\/everyup\/demo\/\n로그인 ID: sua@example\.com\n임시 비밀번호: demo-temporary-pw$/);
  await panel(page).getByRole('button', { name: '닫기' }).last().click();
  await expect(panel(page)).toHaveCount(0);

  // 초대 중인 사람도 역할을 바꿀 수 있다.
  await page.getByRole('button', { name: '사용자 초대' }).click();
  await panel(page).getByLabel('이메일').fill('doyun@example.com');
  await panel(page).getByRole('button', { name: '사용자 초대' }).click();
  await copySecret(panel(page).getByRole('button', { name: '링크 복사' }));
  await panel(page).getByRole('button', { name: '닫기' }).last().click();
  await page.getByRole('button', { name: 'doyun@example.com 더보기' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['역할 바꾸기', '초대 링크 다시 만들기', '초대 취소']);
});
