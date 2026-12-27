import { expect, test } from '@playwright/test';

// 버전 목록. 데모의 목록과 직접 입력은 메모리에만 있다(src/mocks/versions.ts).

test.use({ viewport: { width: 1440, height: 900 } });

test('a search also finds packages, and an empty result says what it cannot know', async ({ page }) => {
  await page.goto('./versions');
  const table = page.getByRole('table', { name: '버전 목록' });
  await expect(table.getByRole('row', { name: /^Ubuntu 24\.04\.3/ })).toBeVisible();
  await expect(table.getByText('openssl', { exact: true })).toHaveCount(0);

  const search = page.getByRole('textbox', { name: '버전 목록 검색' });
  await search.fill('openssl');
  await expect(table.getByRole('cell', { name: '3.0.13-0ubuntu3.6', exact: true }).first()).toBeVisible();
  // 취약점 소식은 원본 패키지의 이름으로 나온다.
  await expect(table.getByRole('row', { name: /^libssl3t64/ })).toContainText('openssl에 포함된 패키지');

  // 서버로 거르면 주소에 남는다.
  await page.getByRole('combobox', { name: '서버' }).click();
  await page.getByRole('option', { name: 'worker-cluster' }).click();
  await expect(page).toHaveURL(/q=openssl&server=agent_demo_03$/);
  await expect(table.getByRole('cell', { name: '3.0.13-0ubuntu3.6', exact: true })).toHaveCount(0);
  await expect(table.getByRole('cell', { name: '3.5.1-4.el9_7', exact: true }).first()).toBeVisible();

  await page.getByRole('combobox', { name: '서버' }).click();
  await page.getByRole('option', { name: '전체 서버' }).click();
  await search.fill('spring');
  await expect(page.getByRole('heading', { name: '‘spring’ 검색 결과가 없습니다' })).toBeVisible();
  await expect(page.getByText(/앱 안에 포함된 라이브러리는 이 목록에 나오지 않습니다/)).toBeVisible();
  const silent = page.getByRole('list', { name: '버전을 보내지 않아 확인할 수 없는 서버' });
  await expect(silent.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', { name: /곳 더 보기$/ }).click();
  await silent.getByRole('link', { name: 'edge-host-01' }).click();
  await expect(page).toHaveURL(/\/servers\/server_mock_edge_host_01$/);
  await page.getByRole('link', { name: '버전 보기' }).click();
  await expect(page).toHaveURL(/\/versions\?server=server_mock_edge_host_01$/);
});

test('an admin enters, changes and deletes a version by hand', async ({ page }) => {
  await page.goto('./versions');
  await page.getByRole('button', { name: '직접 입력' }).click();
  const dialog = page.getByRole('dialog', { name: '버전 직접 입력' });
  await dialog.getByRole('button', { name: '추가' }).click();
  await expect(dialog.getByText('이름을 입력하세요')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '이름' })).toBeFocused();
  await dialog.getByRole('textbox', { name: '이름' }).fill('Kafka');
  await dialog.getByRole('textbox', { name: '버전' }).fill('4.1.1');
  await dialog.getByRole('combobox', { name: '쓰는 곳' }).click();
  await page.getByRole('option', { name: '등록하지 않은 곳' }).click();
  await dialog.getByRole('textbox', { name: '쓰는 곳의 이름' }).fill('외부 메시지 큐');
  await dialog.getByRole('button', { name: '추가' }).click();

  const row = page.getByRole('table', { name: '버전 목록' }).getByRole('row', { name: /^Kafka/ });
  await expect(row).toContainText('외부 메시지 큐');
  await expect(row).toContainText('직접 입력');
  await row.getByRole('button', { name: /더보기$/ }).click();
  await page.getByRole('menuitem', { name: '수정' }).click();
  const edit = page.getByRole('dialog', { name: '버전 수정' });
  await edit.getByRole('textbox', { name: '버전' }).fill('4.1.2');
  await edit.getByRole('button', { name: '저장' }).click();
  await expect(row).toContainText('4.1.2');
  await row.getByRole('button', { name: /더보기$/ }).click();
  await page.getByRole('menuitem', { name: '삭제' }).click();
  await page.getByRole('dialog', { name: 'Kafka 4.1.2 항목을 삭제할까요?' }).getByRole('button', { name: '삭제' }).click();
  await expect(row).toHaveCount(0);
});
