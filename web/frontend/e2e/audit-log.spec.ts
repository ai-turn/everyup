import { expect, test } from '@playwright/test';

// 감사 로그(팀 기능 3). 데모의 기록은 고정 목록이다(src/mocks/audit.ts).

test.use({ viewport: { width: 1440, height: 900 } });

test('an admin finds who changed what, expands the change, filters, and exports the filter as CSV', async ({ page }) => {
  await page.goto('./settings');
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('link', { name: '감사 로그' }).click();
  await expect(page).toHaveURL(/\/settings\/audit$/);

  const table = page.getByRole('table', { name: '감사 로그' });
  await expect(table.getByRole('row', { name: /DB 엔진 업그레이드/ })).toContainText('토큰 ci-deploy');
  await expect(table.getByRole('row', { name: /DB 엔진 업그레이드/ })).toContainText('만든 사람 데모 관리자');
  await expect(table.getByRole('row', { name: /없는 계정/ })).toContainText('root');
  // 7일 밖(12일 전)의 채널 삭제는 기본 기간에 없다.
  await expect(table.getByText('Slack #old-alerts')).toHaveCount(0);

  // 바뀐 칸이 있는 행은 눌러서 펼친다: 바뀐 칸만, 이전·이후.
  const ruleRow = table.getByRole('row', { name: /API p99 latency/ });
  await ruleRow.getByText('API p99 latency').click();
  const changes = page.getByRole('table', { name: '바뀐 항목' });
  await expect(changes.getByRole('row', { name: /임계값/ })).toContainText('1000 ms');
  await expect(changes.getByRole('row', { name: /임계값/ })).toContainText('800 ms');
  await expect(changes.getByRole('row')).toHaveCount(3);
  await ruleRow.getByRole('button', { name: 'API p99 latency 바뀐 항목', expanded: true }).click();
  await expect(changes).toHaveCount(0);

  // 비밀값은 값 대신 (바뀜).
  await table.getByRole('row', { name: /Slack #ops/ }).getByRole('button', { name: 'Slack #ops 바뀐 항목' }).click();
  await expect(page.getByRole('table', { name: '바뀐 항목' }).getByRole('row', { name: /채널 설정/ })).toContainText('(바뀜)');

  // 저장된 코드와 ID는 화면의 말과 이름으로 읽히고, 그 말로 찾는다.
  await page.getByLabel('감사 로그 검색').fill('매주');
  await expect(table.getByRole('row')).toHaveCount(3); // 머리 줄 + 날짜 묶음 머리 + 기록 1건
  await table.getByRole('button', { name: '주간 재시작 바뀐 항목' }).click();
  await expect(changes.getByRole('row', { name: /반복/ })).toContainText('한 번매주');
  await expect(changes.getByRole('row', { name: /^서버/ })).toContainText('batch-host-01');
  await page.getByLabel('감사 로그 검색').fill('batch-host');
  await expect(table.getByRole('row', { name: /주간 재시작/ })).toBeVisible();
  await page.getByLabel('감사 로그 검색').fill('');

  // 종류: 바디 열람(예전 섹션이 보여 주던 것).
  await page.getByRole('combobox', { name: '종류' }).click();
  await page.getByRole('option', { name: '바디 열람' }).click();
  await expect(page).toHaveURL(/kind=body/);
  await expect(table.getByRole('row')).toHaveCount(3); // 머리 줄 + 날짜 묶음 머리 + 기록 1건
  await expect(table).toContainText('4f2a9c1e7b3d');

  // 검색과 기간.
  await page.getByRole('combobox', { name: '종류' }).click();
  await page.getByRole('option', { name: '모든 종류' }).click();
  await page.getByRole('combobox', { name: '기간' }).click();
  // 데모의 보존 기간은 90일이라 그보다 긴 기간은 없다.
  await expect(page.getByRole('option')).toHaveText(['지난 24시간', '지난 7일', '지난 30일', '지난 90일']);
  await page.getByRole('option', { name: '지난 30일' }).click();
  await expect(table.getByText('Slack #old-alerts')).toBeVisible();
  await page.getByLabel('감사 로그 검색').fill('Storefront');
  await expect(table.getByRole('row')).toHaveCount(3); // 머리 줄 + 날짜 묶음 머리 + 기록 1건
  await expect(page.getByText('지난 30일 1건')).toBeVisible();

  // CSV는 지금 거르기 그대로.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV 내보내기' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^everyup-audit-.*\.csv$/);
  const csv = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'));
  expect(csv.startsWith('﻿시각,')).toBe(true);
  expect(csv).toContain('monitor.pause');
  expect(csv).not.toContain('alert_rule.update');

  // 조건에 맞는 기록이 없으면 조건을 둔 채 기간부터 넓힌다.
  await page.getByRole('combobox', { name: '기간' }).click();
  await page.getByRole('option', { name: '지난 24시간' }).click();
  await page.getByLabel('감사 로그 검색').fill('old-alerts');
  await page.getByRole('button', { name: '90일 보기' }).click();
  await expect(page.getByText('지난 90일 1건')).toBeVisible();
  await expect(page.getByLabel('감사 로그 검색')).toHaveValue('old-alerts');

  // 출처를 누르면 그 주소로 찾고, 찾는 동안에는 글자만 남는다.
  await page.getByLabel('감사 로그 검색').fill('root');
  await table.getByRole('button', { name: '185.220.101.4 검색' }).click();
  await expect(page.getByText('지난 90일 2건')).toBeVisible();
  await expect(page.getByLabel('감사 로그 검색')).toHaveValue('185.220.101.4');
  await expect(table.getByRole('button', { name: '185.220.101.4 검색' })).toHaveCount(0);
});

test('the words on the screen find the row: failed sign-ins, the system, a verb with a target', async ({ page }) => {
  await page.goto('./settings/audit');
  const table = page.getByRole('table', { name: '감사 로그' });
  const search = page.getByLabel('감사 로그 검색');
  await search.fill('로그인 실패');
  await expect(page.getByText('지난 7일 2건')).toBeVisible();
  await expect(table.getByRole('row', { name: /로그인 실패/ })).toHaveCount(2);
  await search.fill('시스템');
  await expect(page.getByText('지난 7일 1건')).toBeVisible();
  await expect(table).toContainText('edge-host-01');
  await search.fill('Storefront 일시정지');
  await expect(page.getByText('지난 7일 1건')).toBeVisible();
  await expect(table).toContainText('Storefront');
});
