import { expect, test } from '@playwright/test';

// API 토큰(팀 기능 2). 데모의 토큰 목록은 메모리에만 있어(src/mocks/apiTokens.ts) 새로 불러오면 처음으로 돌아간다.

test.use({ viewport: { width: 1440, height: 900 } });

test('an admin creates a token, sees it once with a curl line, renames and revokes it', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: 'API 토큰', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/api-tokens$/);
  const table = page.getByRole('table', { name: 'API 토큰 목록' });
  // 7일 안에 만료되는 토큰은 남은 날을, 지난 토큰은 `만료됨`을 말한다.
  await expect(table.getByRole('row', { name: /backup-report/ })).toContainText('5일 남음');
  await expect(table.getByRole('row', { name: /terraform-staging/ })).toContainText('만료됨');

  await page.getByRole('button', { name: '토큰 추가' }).click();
  const create = page.getByRole('dialog', { name: '토큰 추가' });
  await create.getByRole('button', { name: '추가', exact: true }).click();
  await expect(create.getByText('이름을 입력하세요')).toBeVisible();
  await create.getByLabel('이름').fill('ci-nightly');
  await create.getByRole('radio', { name: /읽기·쓰기/ }).check();
  // 만료 기본값은 90일이다.
  await expect(create.getByText(/에 만료됩니다\.$/)).toBeVisible();
  await create.getByRole('button', { name: '추가', exact: true }).click();

  // 결과 창: 토큰은 한 번만, 바로 써 볼 curl 한 줄에 같은 토큰이 들어 있다. 공개 데모는 정적 호스트라 주소 자리를 비워 둔다.
  // 주 버튼은 `토큰 복사`이고, 복사하기 전에 닫으면(Escape든 닫기든) 한 번 묻는다.
  const created = page.getByRole('dialog', { name: 'ci-nightly 토큰' });
  const secret = (await created.getByLabel('토큰', { exact: true }).textContent())!;
  expect(secret).toMatch(/^eu_[0-9A-Za-z]{40}$/);
  await expect(created.getByLabel('curl 명령', { exact: true })).toHaveText(`curl -H "Authorization: Bearer ${secret}" <EveryUp 주소>/api/v1/servers`);
  await expect(created.getByRole('button', { name: '토큰 복사' })).toBeFocused();
  await page.keyboard.press('Escape');
  const uncopied = page.getByRole('dialog', { name: '토큰을 복사하지 않았습니다' });
  await uncopied.getByRole('button', { name: '돌아가기' }).click();
  await expect(created).toBeVisible();
  await created.getByRole('button', { name: '토큰 복사' }).click();
  await created.getByRole('button', { name: '닫기', exact: true }).last().click();
  await expect(uncopied).toHaveCount(0);
  await expect(created).toHaveCount(0);

  // 목록에는 접두어만 남는다.
  const row = table.getByRole('row', { name: /ci-nightly/ });
  await expect(row).toContainText(`${secret.slice(0, 7)}…${secret.slice(-4)}`);
  await expect(row).toContainText('읽기·쓰기');
  await expect(page.getByText(secret)).toHaveCount(0);

  await row.getByRole('button', { name: 'ci-nightly 더보기' }).click();
  await page.getByRole('menuitem', { name: '이름 바꾸기' }).click();
  const rename = page.getByRole('dialog', { name: 'ci-nightly 토큰 이름 바꾸기' });
  await rename.getByLabel('이름').fill('ci-release');
  await rename.getByRole('button', { name: '저장' }).click();
  const renamed = table.getByRole('row', { name: /ci-release/ });
  await expect(renamed).toBeVisible();

  await renamed.getByRole('button', { name: 'ci-release 더보기' }).click();
  await page.getByRole('menuitem', { name: '폐기' }).click();
  const confirm = page.getByRole('dialog', { name: 'ci-release 토큰을 폐기할까요?' });
  await expect(confirm).toContainText('마지막 사용: 사용 전');
  await confirm.getByRole('button', { name: '토큰 폐기' }).click();
  await expect(table.getByRole('row', { name: /ci-release/ })).toHaveCount(0);

  // 만료된 토큰은 다시 만들기로 같은 이름·범위를 채워 연다.
  await table.getByRole('button', { name: 'terraform-staging 더보기' }).click();
  await page.getByRole('menuitem', { name: '다시 만들기' }).click();
  const recreate = page.getByRole('dialog', { name: '토큰 다시 만들기' });
  await expect(recreate.getByLabel('이름')).toHaveValue('terraform-staging');
  await expect(recreate.getByRole('radio', { name: /읽기·쓰기/ })).toBeChecked();
});

test('disabling a user says their tokens are revoked too, and the tokens leave the list', async ({ page }) => {
  await page.goto('./settings/users');
  const users = page.getByRole('table', { name: '사용자 목록' });
  await users.getByRole('button', { name: '이서연 더보기' }).click();
  await page.getByRole('menuitem', { name: '비활성화' }).click();
  const confirm = page.getByRole('dialog', { name: '이서연 님을 비활성화할까요?' });
  await expect(confirm).toContainText('이 사용자가 만든 API 토큰 1개도 폐기됩니다.');
  await confirm.getByRole('button', { name: '비활성화' }).click();
  await expect(users.getByRole('row', { name: /이서연/ })).toContainText('비활성');

  // 앱 안에서 옮겨 가야 데모의 메모리 목록이 남는다.
  await page.getByRole('link', { name: '환경 설정', exact: true }).first().click();
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: 'API 토큰', exact: true }).click();
  await expect(page.getByRole('table', { name: 'API 토큰 목록' }).getByRole('row', { name: /grafana-readonly/ })).toHaveCount(0);
});
