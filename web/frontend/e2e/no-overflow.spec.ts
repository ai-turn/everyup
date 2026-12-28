import { expect, test, type Page } from '@playwright/test';

// 스크롤바는 기본으로 생기지 않는다(DESIGN.md §3.9). 주요 화면을 1280px에서, 대표 화면을 390px에서 열고
// 1) 문서가 가로로 넘치지 않는지, 2) 스크롤하도록 표시하지 않은 요소(data-scroll-x / data-scroll-y)가 넘쳐 스크롤되지 않는지, 3) 1280px에서 늦게 온 내용이 화면을 밀어내지 않는지 본다.
// 서버 구성은 src/mocks/SCENARIOS.md의 "Demo servers" 표를 따른다.
const EDGE = 'server_mock_edge_host_01';
const ROUTES = [
  './',
  './servers',
  './servers/new',
  `./servers/${EDGE}`,
  `./servers/${EDGE}/uptime`,
  `./servers/${EDGE}/infrastructure`,
  `./servers/${EDGE}/logs`,
  `./servers/${EDGE}/api`,
  `./servers/${EDGE}/metrics`,
  './servers/server_mock_batch_host_01/metrics',
  `./servers/${EDGE}/monitors/uptime_mock_store`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=logs`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=requests`,
  `./servers/${EDGE}/apps/observed_mock_orders?tab=metrics`,
  './servers/agent_demo_01',
  './servers/agent_demo_01/containers',
  './incidents/b-1',
  './servers/agent_demo_01/containers/shop%3Aapi',
  './logs',
  './alerts?tab=rules',
  './alerts?tab=history',
  './alerts?tab=channels',
  './alerts/channels/new',
  './versions',
  './versions?q=openssl',
  './settings',
  './settings/maintenance',
  './settings/users',
  './settings/api-tokens',
  './settings/audit',
  './more',
  `./servers/server_mock_mail_relay/monitors/uptime_mock_smtp`,
];
const DESKTOP = { width: 1280, height: 800 };
// 같은 줄 정렬은 데스크톱 기준 폭에서 잰다. 넘침을 잰 같은 화면의 창만 넓힌다(화면을 다시 열지 않는다).
const ALIGN = { width: 1440, height: 900 };
// Phone: one smoke test over the representative screens (desktop-first product).
const PHONE = { width: 390, height: 844 };
const PHONE_ROUTES = ['./', './servers', `./servers/${EDGE}`, `./servers/${EDGE}/monitors/uptime_mock_store`, './alerts?tab=rules', './versions?q=openssl', './settings'];

/** 넘쳐서 스크롤되는 요소. 스크롤하도록 표시한 축은 뺀다. 허용치는 없다: 서버 상태 탭의 세로 스크롤바는 1px(38 > 37)이었다. */
function overflowing(page: Page) {
  return page.evaluate(() => {
    const name = (el: Element) => {
      const label = el.getAttribute('aria-label') ?? el.id;
      return `${el.tagName.toLowerCase()}${label ? `[${label}]` : ''}.${String(el.className).trim().split(/\s+/).slice(0, 6).join('.')}`;
    };
    const found: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) found.push(`document: ${root.scrollWidth} > ${root.clientWidth}`);
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      const style = getComputedStyle(el);
      const scrolls = (value: string) => value === 'auto' || value === 'scroll';
      if (scrolls(style.overflowX) && el.scrollWidth > el.clientWidth && !el.hasAttribute('data-scroll-x')) {
        found.push(`x ${name(el)}: ${el.scrollWidth} > ${el.clientWidth}`);
      }
      if (scrolls(style.overflowY) && el.scrollHeight > el.clientHeight && !el.hasAttribute('data-scroll-y')) {
        found.push(`y ${name(el)}: ${el.scrollHeight} > ${el.clientHeight}`);
      }
    }
    return found;
  });
}

// 서버 추가 패널(밀기)이 열리면 목록이 440px(2xl부터 560px) 줄어든다. 표는 목록 폭에 맞춰 열을 접는다(§4.5). `./servers/new`(폼)는 ROUTES에 있고,
// 여기서는 더 긴 Docker Collector 설치 단계를 연다.

test.describe(`${DESKTOP.width}px server add panel`, () => {
  test.use({ viewport: DESKTOP, colorScheme: 'light' });

  test('the Docker Collector install step has no unplanned scrollbar', async ({ page }) => {
    await page.goto('./servers/new');
    const panel = page.getByRole('dialog', { name: '서버 추가' });
    await panel.getByRole('textbox', { name: '이름' }).fill('cache-01');
    await panel.getByRole('radio', { name: /^Docker Collector 설치/ }).check();
    await panel.getByRole('button', { name: '서버 추가', exact: true }).click();
    await expect(panel.getByRole('button', { name: '설치 명령 복사' })).toBeVisible();
    await expect(page.getByRole('table', { name: '서버 목록' }).getByRole('link', { name: 'cache-01', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => overflowing(page), { timeout: 3000 }).toEqual([]);
  });
});

// 낮은 노트북 화면(1280×768, 데모 상자 포함)에서 메뉴와 서버 상태는 스크롤 없이 보인다. 하위 페이지에서 환경 설정이 저절로 펼쳐지면
// 서버 상태 묶음의 끝만 스크롤로 밀리고, 메뉴는 마지막 하위 항목까지 모두 보인다(DESIGN.md §3.4).
test.describe('1280x768 sidebar', () => {
  test.use({ viewport: { width: 1280, height: 768 }, colorScheme: 'light' });

  test('the menu and server states fit without scrolling, and expanded sub-items stay in view', async ({ page }) => {
    await page.goto('./servers');
    await expect(page.getByRole('navigation', { name: '서버 상태' }).getByRole('link').last()).toHaveText('대기2대');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.locator('aside [data-scroll-y]').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

    await page.goto('./settings/audit');
    const nav = page.getByRole('navigation', { name: '주 메뉴' });
    await expect(nav.getByRole('link', { name: '감사 로그', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(nav.getByRole('link', { name: '점검 시간', exact: true })).toBeInViewport({ ratio: 1 });
    await expect.poll(() => overflowing(page), { timeout: 3000 }).toEqual([]);
  });
});

/**
 * 같은 줄 정렬(DESIGN.md §4.2 · §9 자동 검사). 공용 카드는 `data-layout-card`, 플롯 묶음은 `data-plot`을 단다.
 * 1) grid·flex-wrap 안에서 top이 같은 카드끼리 높이가 1px 안에서 같다. 2) 그 카드들의 첫 플롯은 top·height가 1px 안에서 같다.
 * 3) 형제 카드의 상자가 겹치지 않는다. 4) 말줄임으로 실제 잘린 글자는 title·힌트(Tooltip overflow → data-hint)·링크/버튼 이름이 있다.
 * 5) 짧은 낱말이 글자 단위로 쪼개지지 않는다(줄 수 > 글자 수/3, 또는 폭 1.5em 미만에 4자 이상).
 * 6) 한 차트의 이름표 상자끼리 겹치지 않는다.
 */
function layoutProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
    // 카드가 놓인 칸: grid·flex-wrap 컨테이너의 자식(display: contents 감싸개는 건너뛴다).
    const groups = new Map<Element, Element[]>();
    for (const card of document.querySelectorAll('#main-content [data-layout-card]')) {
      if (!visible(card)) continue;
      for (let parent = card.parentElement; parent && parent.id !== 'main-content'; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === 'contents') continue;
        if (style.display.includes('grid') || (style.display.includes('flex') && style.flexWrap !== 'nowrap' && style.flexDirection.startsWith('row'))) {
          groups.set(parent, [...(groups.get(parent) ?? []), card]);
          break;
        }
      }
    }
    for (const cards of groups.values()) {
      const rows: Element[][] = [];
      for (const card of cards) {
        const top = card.getBoundingClientRect().top;
        const row = rows.find((r) => Math.abs(r[0].getBoundingClientRect().top - top) <= 1);
        if (row) row.push(card); else rows.push([card]);
      }
      for (const row of rows.filter((r) => r.length > 1)) {
        const heights = row.map((c) => c.getBoundingClientRect().height);
        if (Math.max(...heights) - Math.min(...heights) > 1) found.push(`height ${row.map((c, i) => `${label(c)} ${heights[i].toFixed(1)}`).join(' | ')}`);
        const plots = row.map((c) => c.querySelector('[data-plot]')?.getBoundingClientRect()).filter((r): r is DOMRect => !!r);
        const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
        if (plots.length > 1 && (spread(plots.map((r) => r.top)) > 1 || spread(plots.map((r) => r.height)) > 1)) {
          found.push(`plot ${row.map(label).join(' | ')}: top ${plots.map((r) => r.top.toFixed(1))} height ${plots.map((r) => r.height.toFixed(1))}`);
        }
      }
      for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
        const a = cards[i].getBoundingClientRect(), b = cards[j].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) found.push(`overlap ${label(cards[i])} | ${label(cards[j])}`);
      }
    }
    for (const chart of document.querySelectorAll('#main-content [data-chart-annotations]')) {
      const labels = [...chart.querySelectorAll('[data-chart-label]')].filter(visible);
      const boxes = labels.map(el => el.getBoundingClientRect());
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
          found.push(`chart label overlap ${label(labels[i])} | ${label(labels[j])}`);
        }
      }
    }
    for (const el of document.querySelectorAll<HTMLElement>('#main-content *')) {
      if (!visible(el)) continue;
      const style = getComputedStyle(el);
      if (style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth
        // aria-hidden 오버레이(차트 커서 값 상자)는 같은 값을 키보드 줄이 읽는다.
        && !el.closest('[title], [data-hint], [aria-hidden="true"]') && !el.closest('a[aria-label], button[aria-label]')) found.push(`truncated without name ${label(el)}`);
      // 글자만 든 요소(자식 요소 없음). SVG 글자(축 눈금)는 보지 않는다.
      const text = el.children.length === 0 ? (el.textContent ?? '').trim() : '';
      if (text.length >= 4 && !(el instanceof SVGElement)) {
        // 화면 낭독 전용(sr-only, 1×1로 잘라 둔 글자)은 뺀다. 줄 수는 글자 상자(Range)의 줄 top 개수다: 요소 높이는 최소 높이·여백을 포함한다.
        const fontSize = parseFloat(style.fontSize);
        const range = document.createRange();
        range.selectNodeContents(el);
        const boxes = [...range.getClientRects()].filter((box) => box.width > 0);
        const lines = new Set(boxes.map((box) => Math.round(box.top))).size;
        const width = Math.max(0, ...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left));
        if (style.clipPath === 'none' && style.clip === 'auto' && boxes.length > 0
          && (lines > Math.max(1, text.length / 3) || width < fontSize * 1.5)) found.push(`split text ${label(el)}: ${width.toFixed(0)}px, ${lines} lines`);
      }
    }
    return found;
  });
}

// hover 때만 보이는 차트 값 상자는 화면마다 하지 않고 두 곳에서 한 번씩 본다: 커서를 나눠 가진 메트릭 보드의 시리즈 여럿인 차트,
// syncId로 묶인 요청 추이의 아래 단(p95). 값 상자(`data-chart-readout`)는 하나만 보이고, 카드 안에 있고, 최대 폭에 닿지 않았는데 이름이 잘리지 않는다.
const HOVER: Record<string, (page: Page) => ReturnType<Page['locator']>> = {
  [`./servers/${EDGE}/apps/observed_mock_orders?tab=metrics`]: (page) => page.locator('[data-layout-card]', { has: page.getByText('/v1/orders/:id') }).locator('[data-plot]'),
  [`./servers/${EDGE}/api`]: (page) => page.locator('div', { has: page.getByText('응답 시간(ms)', { exact: true }) }).last().locator('.recharts-wrapper'),
};

function readoutProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const shown = [...document.querySelectorAll<HTMLElement>('[data-chart-readout]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true });
    });
    if (shown.length !== 1) found.push(`${shown.length} readouts visible`);
    for (const el of shown) {
      const box = el.getBoundingClientRect();
      const card = el.closest('[data-layout-card]')?.getBoundingClientRect();
      if (!card) found.push('readout outside a card');
      else if (box.left < card.left - 1 || box.right > card.right + 1 || box.top < card.top - 1 || box.bottom > card.bottom + 1) found.push(`readout leaves the card: box ${[box.left, box.top, box.right, box.bottom].map(Math.round)} card ${[card.left, card.top, card.right, card.bottom].map(Math.round)}`);
      // 상자 최대 폭은 20rem(카드가 더 좁으면 카드 안쪽 폭)이다. 그보다 좁은 상자 안에서 잘린 이름은 상자가 넓어지지 못한 것이다.
      const roomLeft = card !== undefined && Math.min(320, card.width - 16) - box.width > 1;
      for (const name of el.querySelectorAll<HTMLElement>('*')) {
        if (getComputedStyle(name).textOverflow === 'ellipsis' && name.scrollWidth > name.clientWidth && roomLeft) found.push(`name cut below the max width: "${name.textContent}" in ${Math.round(box.width)}px`);
      }
    }
    return found;
  });
}

/**
 * 본문 틀(DESIGN.md §3.3): 경로·제목·본문이 어느 화면에서나 같은 자리에서 시작하고 같은 자리에서 끝나며, 좌우 여백이 같다. 기준은 1160px
 * 가운데 정렬 틀의 안쪽(32px)이다. 밀기 패널이 열려 있으면 왼쪽은 닫혀 있을 때의 자리, 오른쪽은 줄어든 본문의 끝이다. 화면마다 따로 여는 시험이라 다른 화면이 아니라 이 식과 견준다.
 */
function frameProblems(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('#main-content')!;
    const panel = document.querySelector<HTMLElement>('[data-push-panel]')?.offsetWidth ?? 0;
    const left = main.getBoundingClientRect().left;
    const margin = Math.max(0, (main.clientWidth + panel - 1160) / 2) + 32;
    const start = left + margin;
    const end = left + main.clientWidth - (panel ? 32 : margin);
    const title = main.querySelector('h1')!.getBoundingClientRect();
    // 본문의 바깥선: 섹션·표·목록·폼·카드. 화면 낭독 전용 제목(1px)은 뺀다.
    const blocks = [...main.querySelectorAll('h2, section, table, ul, form, [data-layout-card]')].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 1);
    const found: string[] = [];
    const at = (name: string, value: number, expected: number) => { if (Math.abs(value - expected) > 1) found.push(`${name} ${value.toFixed(1)}, expected ${expected.toFixed(1)}`); };
    at('breadcrumb left', document.querySelector('[data-page-frame] nav')!.getBoundingClientRect().left, start);
    at('title left', title.left, start);
    at('title top', title.top + main.scrollTop - main.getBoundingClientRect().top, 4);
    if (blocks.length) {
      at('body left', Math.min(...blocks.map((box) => box.left)), start);
      at('body right', Math.max(...blocks.map((box) => box.right)), end);
    }
    // 구분선은 틀 밖으로 나가지 않는다(채널 추가의 저장 줄 위 선이 양옆으로 32px 넓었다).
    for (const el of main.querySelectorAll('*')) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (box.width > 1 && parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) > 0 && (box.left < start - 1 || box.right > end + 1)) {
        found.push(`line outside the frame: ${el.tagName.toLowerCase()} ${box.left.toFixed(1)}~${box.right.toFixed(1)}`);
      }
    }
    // 세 틀(위치 표시줄·본문·바닥글)의 안쪽 오른쪽 끝도 같다: 갱신 상태와 주 버튼이 이 선에 선다.
    for (const frame of document.querySelectorAll('[data-page-frame]')) {
      at('frame right', frame.getBoundingClientRect().right - parseFloat(getComputedStyle(frame).paddingRight), end);
    }
    return found;
  });
}

async function expectAlignedRows(page: Page, route: string) {
  // 1920px에서는 틀만 본다. 서버 목록과 환경 설정의 오른쪽 끝이 여기서 갈렸다.
  for (const viewport of [{ width: 1920, height: 1080 }, ALIGN]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => frameProblems(page), { timeout: 3000, message: `${route} ${viewport.width}px page frame` }).toEqual([]);
  }
  const hover = HOVER[route];
  if (hover) {
    const box = (await hover(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => readoutProblems(page), { timeout: 3000, message: `${route} readout` }).toEqual([]);
  }
  await expect.poll(() => layoutProblems(page), { timeout: 3000, message: `${route} ${ALIGN.width}px` }).toEqual([]);
}

// 행의 조작 상태(DESIGN.md §4.5): hover·포커스가 그리는 것의 좌우 끝이 그 표의 구분선·머리 줄과 같고, 상태가 바뀌어도 자리와 크기가 그대로다.
// 행 스타일은 공용(ResourceTable, 손으로 만든 표, ListRow, row-inset)이라 종류마다 대표 화면 하나에서만 본다.
const ROW_STATES = new Set([
  './', // 살펴볼 서버, 최근 장애(row-inset)
  './servers', // ResourceTable
  `./servers/${EDGE}`, // 로그 행 링크
  `./servers/${EDGE}/uptime`, // 손으로 만든 표 + 체크 상자 열
  `./servers/${EDGE}/logs`, // 펼치는 로그 행
  `./servers/${EDGE}/api`, // 고르는 행
  './servers/agent_demo_01/containers', // ListRow
  './alerts?tab=history', // 묶음 표
]);
const ROW = 'tr:has(td [data-row-link]), li > a, div.cursor-pointer';

/** 선이 있는 표·목록마다 첫 행을 골라 번호를 단다. 선이 없는 메뉴·카드 안 목록은 뺀다. */
function markRows(page: Page) {
  return page.evaluate((selector) => {
    const lists = new Set<Element>();
    for (const row of document.querySelectorAll(`#main-content :is(${selector})`)) {
      const list = row.closest('table') ?? row.closest('ul, ol') ?? row.parentElement!;
      if (lists.has(list) || !row.getBoundingClientRect().width) continue;
      const lined = [...list.querySelectorAll('*')].some((el) => ['', '::before'].some((pseudo) => {
        const style = getComputedStyle(el, pseudo || undefined);
        return style.content !== 'none' && parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) > 0 && el.getBoundingClientRect().width > list.getBoundingClientRect().width * 0.9;
      }));
      if (!lined) continue;
      row.setAttribute('data-e2e-row', String(lists.size));
      list.setAttribute('data-e2e-list', String(lists.size));
      lists.add(list);
    }
    return lists.size;
  }, ROW);
}

/** 한 목록의 지금 모습: 선의 좌우 끝, 행이 칠한 바탕의 좌우 끝(가상 요소 포함), 포커스 링의 좌우 끝, 모든 요소의 상자. */
function rowState(page: Page, index: number) {
  return page.evaluate((i) => {
    const list = document.querySelector(`[data-e2e-list="${i}"]`)!;
    const row = document.querySelector<HTMLElement>(`[data-e2e-row="${i}"]`)!;
    const wide = list.getBoundingClientRect().width * 0.9;
    const edges = (left: number, right: number) => `${left.toFixed(1)}~${right.toFixed(1)}`;
    /** 요소와, 바탕·선을 그리는 절대 위치 가상 요소의 상자. */
    const boxes = (el: Element) => {
      const box = el.getBoundingClientRect();
      return [{ style: getComputedStyle(el), left: box.left, right: box.right }, ...['::before', '::after'].flatMap((pseudo) => {
        const style = getComputedStyle(el, pseudo);
        if (style.content === 'none' || style.position !== 'absolute') return [];
        const left = box.left + parseFloat(style.left);
        return [{ style, left, right: left + parseFloat(style.width) }];
      })];
    };
    const lines = new Set<string>();
    for (const el of [list, ...list.querySelectorAll('*')]) {
      for (const { style, left, right } of boxes(el)) {
        if (right - left > wide && parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) > 0) lines.add(edges(left, right));
      }
    }
    const filled = [row, ...(row.tagName === 'TR' ? row.children : [])].flatMap(boxes).filter(({ style }) => !/^rgba\(.*, 0\)$|^transparent$/.test(style.backgroundColor));
    const outline = getComputedStyle(row);
    const ring = row.matches(':focus-visible') ? parseFloat(outline.outlineWidth) + parseFloat(outline.outlineOffset) : null;
    const box = row.getBoundingClientRect();
    return {
      lines: [...lines],
      fill: filled.length ? edges(Math.min(...filled.map((b) => b.left)), Math.max(...filled.map((b) => b.right))) : null,
      ring: ring === null ? null : edges(box.left - ring, box.right + ring),
      layout: [list, ...list.querySelectorAll('*')].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y + document.querySelector('#main-content')!.scrollTop, r.width, r.height].map((v) => v.toFixed(1)).join(','); }).join(' '),
    };
  }, index);
}

async function expectRowStates(page: Page, route: string) {
  // 꺾쇠 회전 같은 전환이 끝나기를 기다리지 않는다.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const count = await markRows(page);
  expect(count, `${route} rows`).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const row = page.locator(`[data-e2e-row="${i}"]`);
    const name = `${route} list ${i}`;
    await row.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await rowState(page, i)).fill, { message: `${name} rest` }).toBeNull();
    const rest = await rowState(page, i);
    expect(rest.lines, `${name} lines`).toHaveLength(1);
    // 행 안의 링크·버튼이 아니라 행의 빈 자리에 올린다.
    const box = (await row.boundingBox())!;
    await page.mouse.move(box.x + 4, box.y + box.height - 4);
    await expect.poll(async () => (await rowState(page, i)).fill, { message: `${name} hover` }).not.toBeNull();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const hovered = await rowState(page, i);
    expect(hovered.fill, `${name} hover`).toBe(rest.lines[0]);
    expect(hovered.layout, `${name} hover layout`).toBe(rest.layout);
    await page.mouse.move(0, 0);
    // 행 전체가 링크면 행이, 아니면 행 안의 링크가 포커스를 받는다. 키보드를 먼저 눌러야 :focus-visible이다.
    await page.keyboard.press('Shift');
    await row.evaluate((el: HTMLElement) => (el.matches('a') ? el : el.querySelector<HTMLElement>('a, button'))!.focus({ preventScroll: true }));
    const focused = await rowState(page, i);
    if (focused.ring) expect(focused.ring, `${name} focus ring`).toBe(rest.lines[0]);
    expect(focused.layout, `${name} focus layout`).toBe(rest.layout);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
}

type Shifts = { score: number; moved: string[] };

/** 화면이 열리는 동안의 이동(layout-shift)을 모은다. 화면을 열기 전에 한 번 단다. */
function recordShifts(page: Page) {
  return page.addInitScript(() => {
    const shifts: Shifts = { score: 0, moved: [] };
    Object.assign(window, { __shifts: shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; sources: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[] })[]) {
        shifts.score += entry.value;
        for (const { node, previousRect, currentRect } of entry.sources) {
          const el = node instanceof Element ? node : node?.parentElement;
          shifts.moved.push(`${entry.value.toFixed(3)} ${el?.tagName.toLowerCase()}.${String(el?.className).slice(0, 60)}: y ${previousRect.y}→${currentRect.y}, height ${previousRect.height}→${currentRect.height}`);
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

async function expectNoOverflow(page: Page, route: string) {
  await page.goto(route);
  // 데이터가 그려진 뒤에 잰다: 제목이 있고, 불러오는 중인 자리(뼈대 SkeletonBase·aria-busy)가 없다.
  await expect(page.locator('#main-content :is(h1, h2)').first()).toBeVisible();
  await expect(page.locator('#main-content [data-skeleton], #main-content [aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => overflowing(page), { timeout: 3000, message: route }).toEqual([]);
}

test.describe(`${DESKTOP.width}px`, () => {
  test.use({ viewport: DESKTOP, colorScheme: 'light' });
  for (const route of ROUTES) {
    test(`${route} has no unplanned scrollbar, layout shift or misaligned rows`, async ({ page }) => {
      await recordShifts(page);
      await expectNoOverflow(page, route);
      // 뼈대가 다 불러온 화면과 같은 자리다(DESIGN.md §4.4). 창 크기를 바꾸기 전에 잰다. 0.1은 Core Web Vitals의 '좋음' 기준이다.
      const shifts = await page.evaluate(() => (window as unknown as { __shifts: Shifts }).__shifts);
      expect(shifts.score, `${route} layout shift\n${shifts.moved.join('\n')}`).toBeLessThanOrEqual(0.1);
      await expectAlignedRows(page, route);
      if (ROW_STATES.has(route)) await expectRowStates(page, route);
    });
  }
});

// 고르거나 정렬해도 누른 것과 그 주변이 움직이지 않는다(DESIGN.md §4.1 조작 상태). 옆으로 밀리기 쉬운 두 곳만 본다.
test.describe('state changes keep the layout', () => {
  test.use({ viewport: ALIGN, colorScheme: 'light' });

  test('selecting a monitor does not move the list', async ({ page }) => {
    await page.goto(`./servers/${EDGE}/uptime`);
    const box = page.locator('#main-content').getByRole('checkbox').first();
    await expect(box).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await box.boundingBox();
    await box.check();
    await expect(page.getByRole('region', { name: '선택한 모니터 작업' })).toBeInViewport({ ratio: 1 });
    expect(await box.boundingBox()).toEqual(before);
  });

  test('sorting the rule cards does not resize the sort buttons', async ({ page }) => {
    await page.goto('./alerts?tab=rules');
    await page.getByRole('button', { name: '카드', exact: true }).click();
    const buttons = page.getByRole('group', { name: '규칙 정렬' }).getByRole('button');
    await expect(buttons.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const boxes = () => buttons.evaluateAll((all) => all.map((el) => { const { x, width } = el.getBoundingClientRect(); return [x, width]; }));
    const before = await boxes();
    for (const button of await buttons.all()) {
      await button.click();
      expect(await boxes()).toEqual(before);
    }
  });
});

test.describe(`${PHONE.width}px`, () => {
  test.use({ viewport: PHONE, colorScheme: 'light' });
  test('representative screens have no unplanned scrollbar', async ({ page }) => {
    for (const route of PHONE_ROUTES) await expectNoOverflow(page, route);
  });
});
