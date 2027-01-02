// README·docs 스크린샷 생성기. `pnpm screenshot`으로 실행한다.
//
// 데모 빌드를 미리보기로 띄우고 화면을 캡처한다. 손으로 찍으면 매번 크기·
// 테마·스크롤 위치가 달라지고, UI가 바뀌어도 이미지가 낡은 걸 아무도 눈치채지
// 못한다 (실제로 README 이미지가 사이드바 개편 이전 세대에 머물러 있었고,
// docs 캐러셀도 화면 점검 한 주 만에 전부 낡았다). UI를 바꾸면 다시 돌린다.
//
// 만드는 파일 (docs/public/images/):
// - everyup-main-ko.png — README 히어로. 라이트, 내용 높이에 맞춤
// - home/slide-<name>-<light|dark>.webp (2304w, + -1152, -720) — docs 홈 캐러셀, 1152×720 @2x
// - home/slide-<name>-<light|dark>-m.webp — 같은 캐러셀의 휴대폰 사본, 앱 휴대폰 화면 390×520 @2x
// - og-<ko|en>.png — docs 링크 미리보기 카드 1200×630
// - quickstart-docker-servers-<light|dark>.webp — Quick Start, Docker Collector로 거른 서버 목록 표 @2x
// - monitoring-setup-connect-<light|dark>.webp — 모니터링 설정, 앱 연결 대화 상자 @2x
// - guide/<name>-<light|dark>.webp — 가이드 본문 화면(GUIDE_SHOTS), 1024px @2x
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const IMAGES = path.resolve(here, '../../../docs/public/images');
const PORT = Number(process.env.SCREENSHOT_PORT ?? 4319); // 다른 worktree가 이 포트를 쓰면 그 빌드가 찍힌다. 비어 있는 포트를 넘긴다
const BASE = `http://127.0.0.1:${PORT}/everyup/demo`;
const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length).split(',');
const wanted = (name) => !only || only.includes(name);

// 캐러셀 순서·이름은 docs/index.md의 carousel과 같다. 알트 텍스트도 거기 있으니
// 화면 내용이 바뀌면 함께 고친다.
const SLIDES = [
  { name: 'overview', url: '/' },
  // 업타임 모니터는 자기 페이지가 있고(대상 상세), 인프라는 서버의 탭이다(ADR 0011). 옛 주소(`/uptime`, `/servers/:s/uptime/:id`)는 넘어가므로 쓰지 않는다.
  { name: 'uptime', url: '/servers/server_mock_edge_host_01/monitors/uptime_mock_store' },
  { name: 'logs', url: '/logs' },
  // 상세 화면은 헤더를 넘기고 본문부터 보여준다. 인프라는 기간이 탭 줄에만 있어 탭 줄부터 찍는다. 휴대폰은 기간이 본문에 있고,
  // 탭 줄을 넣으면 그래프가 잘려 본문부터다. API 요청은 카드에 `최근 6시간`이 있고, 탭 줄을 넣으면 응답 시간 그래프가 잘린다.
  { name: 'infra', url: '/servers/server_mock_edge_host_01/infrastructure', scrollTo: '[role="tablist"]', scrollToMobile: '[role="tabpanel"]' },
  // 컨테이너는 서버 아래 자기 페이지가 있다(ADR 0012). 옛 `/services/:agentId/:key`는 넘어가므로 쓰지 않는다.
  { name: 'api', url: '/servers/agent_demo_01/containers/shop%3Aapi?tab=requests', scrollTo: '[role="tabpanel"]' },
  // 결제 트레이스는 shop/payment-worker 컨테이너에 있다(docs/index.md 대체 텍스트가 이 화면을 설명한다).
  { name: 'trace', url: '/servers/agent_demo_01/containers/shop%3Apayment-worker?tab=traces', click: 'POST /api/v1/payments' },
  { name: 'alerts', url: '/alerts' },
];

// 다른 worktree의 미리보기가 이 포트에 떠 있으면 그 화면이 찍히므로 멈춘다.
if (await fetch(`${BASE}/`).catch(() => null)) throw new Error(`${PORT} 포트를 다른 서버가 쓰고 있습니다. SCREENSHOT_PORT로 다른 포트를 지정하세요`);

const server = spawn(
  'pnpm',
  ['exec', 'vite', 'preview', '--mode', 'demo', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: path.resolve(here, '..'), stdio: 'ignore', shell: true },
);

// 데모 값은 지금 시각에서 계산한다(밤과 주말에는 요청이 적다). 새벽에 찍었더니 API 요청의 지난주 비교가 비었다.
// 언제 찍어도 같은 모양이 나오게 가장 최근 평일의 오전 11시로 맞춘다.
const SHOT_AT = new Date();
SHOT_AT.setHours(11, 0, 0, 0);
while (SHOT_AT > new Date() || SHOT_AT.getDay() % 6 === 0) SHOT_AT.setDate(SHOT_AT.getDate() - 1);

// 데모 사이트 전용 UI(시나리오 스위처·배너)는 실제 설치본에 없으므로 제외한다.
async function open(page, url) {
  await page.clock.setSystemTime(SHOT_AT);
  await page.goto(BASE + url, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '[data-demo-chrome] { display: none !important; }' });
}

// 이 머신에 네이티브 이미지 도구가 없어도 되도록 Chromium canvas로 WebP를 인코딩한다.
// 절반씩 줄여 가며 축소해야 한 번에 줄일 때보다 글자가 뭉개지지 않는다.
async function writeWebp(converter, png, out, width, quality) {
  const b64 = await converter.evaluate(async ({ src, width, quality }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    let from = img, w = img.width, h = img.height;
    while (w / 2 >= width) {
      const c = Object.assign(document.createElement('canvas'), { width: w / 2, height: h / 2 });
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(from, 0, 0, c.width, c.height);
      from = c; w = c.width; h = c.height;
    }
    const c = Object.assign(document.createElement('canvas'), { width, height: Math.round(h * width / w) });
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(from, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', quality).split(',')[1];
  }, { src: `data:image/png;base64,${png.toString('base64')}`, width, quality });
  await writeFile(path.join(IMAGES, out), Buffer.from(b64, 'base64'));
  console.log(`wrote ${out}`);
}

async function captureHero(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  await open(page, '/');

  // 앱 셸이 h-dvh라 개요 화면은 뷰포트를 다 채우지 못하고 아래가 빈다. 실제
  // 콘텐츠 높이를 재서 뷰포트를 줄여 히어로 이미지에 여백이 남지 않게 한다.
  // 사이드바가 본문보다 길 수 있으므로 둘 중 큰 쪽에 맞춘다. 본문만 재면
  // 내비게이션 하단 항목이 잘린 채로 찍힌다.
  const fitted = await page.evaluate(() => {
    const content = document.querySelector('#main-content .p-4');
    const footer = document.querySelector('#main-content footer');
    const children = content ? [...content.children] : [];
    if (!children.length) return null;
    const bottom = Math.max(...children.map((el) => el.getBoundingClientRect().bottom));
    const footerHeight = footer ? footer.getBoundingClientRect().height : 0;
    const mainHeight = bottom + 20 /* sm:py-5 */ + footerHeight;

    // 스크롤 영역은 flex-1이라 늘어나므로 그 안 블록의 실제 끝을 재고, 그 아래 고정 블록만 더한다.
    const aside = document.querySelector('aside');
    const nav = aside?.querySelector('[data-scroll-y]');
    const navItems = nav ? [...nav.children] : [];
    const navBottom = navItems.length
      ? Math.max(...navItems.map((el) => el.getBoundingClientRect().bottom))
      : 0;
    const tail = nav ? aside.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom : 0;
    const asideHeight = navBottom ? navBottom + tail : 0;

    return Math.ceil(Math.max(mainHeight, asideHeight));
  });
  if (fitted && fitted < 900) {
    await page.setViewportSize({ width: 1440, height: fitted });
    await page.waitForTimeout(400); // 리사이즈 후 차트 리레이아웃
  }

  // UI는 한국어 전용이라 영문 README도 이 이미지를 쓴다.
  await writeFile(path.join(IMAGES, 'everyup-main-ko.png'), await page.screenshot());
  console.log('wrote everyup-main-ko.png');
  await page.close();
}

// docs 홈 캐러셀은 1152px 폭에 그린다. 1440 창을 찍어 1152로 줄이면 앱 글자가 약 10px로 작아져서,
// 1152×720 창을 2배로 찍어 1:1(1152w)과 고해상도(2304w) 사본을 만든다.
async function captureSlides(browser, converter, scheme) {
  const page = await browser.newPage({ viewport: { width: 1152, height: 720 }, deviceScaleFactor: 2, colorScheme: scheme });
  for (const slide of SLIDES.filter((s) => wanted(s.name))) {
    await open(page, slide.url);
    if (slide.scrollTo) {
      await page.locator(slide.scrollTo).first().evaluate((el) => {
        const scroller = el.closest('.overflow-y-auto');
        const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        scroller.scrollTo({ top: top - 20 /* sm:py-5 */, behavior: 'instant' });
      });
    }
    if (slide.click) await page.getByText(slide.click, { exact: true }).first().click();
    await page.waitForTimeout(900); // 차트 애니메이션
    const png = await page.screenshot();
    await writeWebp(converter, png, `home/slide-${slide.name}-${scheme}.webp`, 2304, 0.85);
    await writeWebp(converter, png, `home/slide-${slide.name}-${scheme}-1152.webp`, 1152, 0.85);
    await writeWebp(converter, png, `home/slide-${slide.name}-${scheme}-720.webp`, 720, 0.85);
  }
  await page.close();
}

// 휴대폰용 캐러셀 사본. 1440 캡처를 휴대폰 폭(약 340px)으로 줄이면 글자가 5px 남짓이라 읽을 수 없었다.
// 앱은 반응형이므로 휴대폰 화면 그대로(390×520 @2x) 찍는다. docs 홈은 640px 미만에서 이 사본을 쓴다.
async function captureSlidesMobile(browser, converter, scheme) {
  const page = await browser.newPage({ viewport: { width: 390, height: 520 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
  for (const slide of SLIDES.filter((s) => wanted(s.name))) {
    await open(page, slide.url);
    const scrollTo = slide.scrollToMobile ?? slide.scrollTo;
    if (scrollTo) {
      await page.locator(scrollTo).first().evaluate((el) => {
        const scroller = el.closest('.overflow-y-auto');
        const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        scroller.scrollTo({ top: top - 16 /* py-4 */, behavior: 'instant' });
      });
    }
    if (slide.click) await page.getByText(slide.click, { exact: true }).first().click();
    await page.waitForTimeout(900); // 차트 애니메이션
    await writeWebp(converter, await page.screenshot(), `home/slide-${slide.name}-${scheme}-m.webp`, 780, 0.85);
  }
  await page.close();
}

// 링크 미리보기 카드(og:image) 1200×630, 한국어·영어 두 벌. 문구는 docs 홈 히어로(docs/index.md, docs/en/index.md)와 같다.
// 예전에는 1440×900 화면 캡처를 그대로 써서 1.91:1 카드에서 위아래가 잘리고 제품 이름도 없었다.
const OG = {
  ko: { name: '팀을 위한 셀프호스팅 모니터링', text: '장애를 먼저 알아차리고,<br>원인까지 한 화면에서' },
  en: { name: 'Self-hosted monitoring for your team', text: 'Catch outages first,<br>and see why' },
};
async function captureOgCards(browser) {
  const shot = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  await open(shot, '/');
  await shot.waitForTimeout(900);
  const screen = (await shot.screenshot()).toString('base64');
  await shot.close();
  const logo = (await readFile(path.join(IMAGES, 'logo.webp'))).toString('base64');
  const font = (await readFile(path.resolve(here, '../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2'))).toString('base64');
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [lang, t] of Object.entries(OG)) {
    // 색은 tokens.css 라이트 테마(text·text-muted·accent·border)
    await page.setContent(`<!doctype html><html lang="${lang}"><style>
      @font-face { font-family: P; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
      body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #fff; font-family: P, sans-serif; color: #18181b; word-break: keep-all; }
      .text { position: absolute; left: 64px; top: 72px; width: 520px; }
      .brand { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 700; }
      .brand img { width: 52px; height: 52px; }
      .name { margin-top: 36px; font-size: 24px; font-weight: 600; color: #1f5ce4; }
      h1 { margin: 14px 0 0; font-size: 50px; line-height: 1.2; letter-spacing: -1px; font-weight: 700; }
      .shot { position: absolute; left: 620px; top: 72px; width: 900px; border: 1px solid #e4e4e7; border-radius: 12px; box-shadow: 0 12px 40px rgba(24, 24, 27, 0.12); }
    </style><div class="text"><div class="brand"><img src="data:image/webp;base64,${logo}" alt="">EveryUp</div>
      <div class="name">${t.name}</div><h1>${t.text}</h1></div>
      <img class="shot" src="data:image/png;base64,${screen}" alt="">`);
    await page.evaluate(() => document.fonts.ready);
    await writeFile(path.join(IMAGES, `og-${lang}.png`), await page.screenshot());
    console.log(`wrote og-${lang}.png`);
  }
  await page.close();
}

async function captureQuickstart(browser, converter, scheme) {
  // 1024px에서는 서버 이름 아래의 구성과 상태 원인이 말줄임되어, CPU·메모리 열까지 다 보이는 1280px로 찍는다.
  const page = await browser.newPage({ viewport: { width: 1280, height: 768 }, deviceScaleFactor: 2, colorScheme: scheme });
  // Docker Collector가 있는 서버만 거른 서버 목록(ADR 0012). Quick Start는 연결된 서버와 `Docker Collector 설치 대기`를 비교한다.
  await open(page, '/servers?connection=docker');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  const r = await page.locator('#main-content table').first().evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    // 표 바깥에 여백을 더하면 사이드바 경계선이 찍히므로 본문 안에서 자른다.
    const main = el.closest('main')?.getBoundingClientRect() ?? { left: 0, right: innerWidth };
    return { x, y, width, height, left: main.left + 1, right: main.right - 1 };
  });
  const pad = 16;
  const left = Math.max(r.x - pad, r.left);
  const right = Math.min(r.x + r.width + pad, r.right);
  // 표 바로 위 16px에는 상태 탭의 밑줄이 있어 위쪽 여백은 절반만 둔다.
  const box = { x: left, y: r.y - pad / 2, width: Math.round(right - left), height: Math.round(r.height) + pad * 1.5 };
  const png = await page.screenshot({ clip: box });
  await writeWebp(converter, png, `quickstart-docker-servers-${scheme}.webp`, box.width * 2, 0.88);
  await page.close();
}

// 모니터링 설정 문서의 앱 연결 대화 상자(첫 단계). 이름, 연결 방법, 받을 데이터가 바뀌면 다시 찍는다.
async function captureConnectDialog(browser, converter, scheme) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
  await open(page, '/servers/server_mock_staging_empty/api');
  await page.getByRole('tabpanel').getByRole('button', { name: '앱 연결', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '앱 연결' });
  await dialog.getByLabel('앱 이름').fill('orders-api');
  // 둥근 모서리 밖으로 뒤 배경(어두운 막)이 회색 쐐기로 찍혔다. 네모로 찍고 모서리는 문서의 이미지 스타일이 둥글린다.
  await dialog.evaluate((el) => { el.style.borderRadius = '0'; });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  const box = await dialog.boundingBox();
  const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: Math.round(box.width), height: Math.round(box.height) } });
  await writeWebp(converter, png, `monitoring-setup-connect-${scheme}.webp`, Math.round(box.width) * 2, 0.88);
  await page.close();
}

// 가이드 본문 화면(docs/guide, docs/en/guide). Quick Start 표와 같은 1024px @2x로 라이트·다크 두 벌을 찍는다.
// 문서는 두 벌을 `{.only-light}`·`{.only-dark}` 짝으로 싣는다(라이트판만 있으면 다크 문서에서 눈부셨다).
// `clip`은 잘라 낼 요소('content'는 본문 내용, 'shell'은 사이드바 오른쪽 전체), `maxHeight`는 긴 목록을 자르는 높이,
// `from`은 잘라 낼 요소보다 위에서 시작할 때의 첫 요소다.
// `width`는 1024px에서 한 칸으로 접히는 화면의 뷰포트 폭, `height`는 요소가 1000px 창의 아래로 넘칠 때의 창 높이다. 알트 텍스트가 화면 내용을
// 설명하므로 데모 데이터나 문구가 바뀌면 함께 고친다.
const GUIDE_SHOTS = [
  // 소개: 환경 설정의 화면 테마 8종
  { name: 'settings-theme', url: '/settings', expand: /^테마/, clip: '[role="radiogroup"][aria-label="테마"]', height: 1400 },
  // Quick Start: 서버 추가 밀기 패널(목록 옆에 열린다)
  { name: 'server-add-panel', url: '/servers/new', clip: 'shell', width: 1280, maxHeight: 620 },
  { name: 'maintenance-windows', url: '/settings/maintenance', clip: 'content' },
  { name: 'versions', url: '/versions', clip: 'content', maxHeight: 620 },
  // DB: 탭 줄(기간), 막힌 쿼리, 그래프, 쿼리 목록의 첫 줄까지
  { name: 'databases', url: '/servers/server_mock_db_primary_01/databases?db=db_mock_orders', from: '[role="tablist"]', clip: '[role="tabpanel"]', width: 1280, height: 1400, maxHeight: 1030 },
  { name: 'users-roles', url: '/settings/users', clip: 'content' },
  { name: 'api-tokens', url: '/settings/api-tokens', clip: 'content', maxHeight: 560 },
  { name: 'audit-log', url: '/settings/audit', clip: 'content', maxHeight: 620 },
  // 알림: 채널 목록, 그리고 장애 중인 Checkout API의 확인 버튼과 장애 카드
  { name: 'notification-channels', url: '/alerts?tab=channels', clip: 'content', width: 1280 },
  // 장애 카드 끝에서 자른다(`until`): 높이로 자르면 다음 구역의 머리가 걸쳐 보였다. 카드의 칸이 나란한 폭(1280)으로 찍는다.
  { name: 'incident-ack', url: '/servers/server_mock_edge_host_01/monitors/uptime_mock_checkout', clip: 'content', width: 1280, until: 'section[aria-label="장애 현황"]' },
  // 업타임 모니터: 하트비트(Nightly backup)
  { name: 'heartbeat-monitor', url: '/servers/server_mock_batch_host_01/monitors/uptime_mock_backup', clip: '#push-signal', height: 1400 },
];

async function captureGuides(browser, converter, scheme) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
  for (const shot of GUIDE_SHOTS.filter((s) => wanted(s.name))) {
    await page.setViewportSize({ width: shot.width ?? 1024, height: shot.height ?? 1000 });
    await open(page, shot.url);
    // `expand`: 접힌 채 열리는 줄을 펼친다.
    if (shot.expand) await page.getByRole('button', { name: shot.expand }).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(900);
    // 'content'는 본문 영역(머리 띠·바닥글 제외)의 실제 내용 높이까지다.
    // 본문 칸은 flex-1이라 늘어나므로 자식들의 범위를 잰다.
    const content = shot.clip === 'content';
    const shell = shot.clip === 'shell';
    const el = page.locator(content ? '#main-content .p-4' : shell ? 'aside' : shot.clip).first();
    if (shot.name === 'heartbeat-monitor') {
      const examples = el.locator('details');
      if ((await examples.getAttribute('open')) === null) await examples.locator('summary').click();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400); // 펼침 화살표와 hover 바탕이 멈춘 뒤에 찍는다
    }
    await (shot.from ? page.locator(shot.from).first() : el).scrollIntoViewIfNeeded();
    const r = await el.evaluate((node, { content, shell }) => {
      if (shell) {
        const left = node.getBoundingClientRect().right;
        return { x: left, y: 0, width: innerWidth - left, height: innerHeight, left, right: innerWidth, bottom: innerHeight };
      }
      const rects = content ? [...node.children].map((c) => c.getBoundingClientRect()) : [node.getBoundingClientRect()];
      const x = Math.min(...rects.map((b) => b.left)), y = Math.min(...rects.map((b) => b.top));
      const width = Math.max(...rects.map((b) => b.right)) - x, height = Math.max(...rects.map((b) => b.bottom)) - y;
      const main = node.closest('main')?.getBoundingClientRect() ?? { left: 0, right: innerWidth };
      return { x, y, width, height, left: main.left + 1, right: main.right - 1, bottom: innerHeight };
    }, { content, shell });
    if (shot.from) {
      const y = await page.locator(shot.from).first().evaluate((node) => node.getBoundingClientRect().top);
      r.height += r.y - y;
      r.y = y;
    }
    const pad = shell ? 0 : 16;
    const left = Math.max(r.x - pad, r.left);
    const right = Math.min(r.x + r.width + pad, r.right);
    const top = Math.max(r.y - pad, 0);
    const untilBottom = shot.until ? await page.locator(shot.until).first().evaluate((node) => node.getBoundingClientRect().bottom) : Infinity;
    const height = Math.min(r.height + pad * 2, shot.maxHeight ?? Infinity, r.bottom - top, untilBottom + pad - top);
    // 아래쪽 여백이 창 밖이면 이미지 끝이 잘린다. 일부러 자르는 화면(maxHeight·until)은 빼고 멈춘다.
    if (!shell && !shot.maxHeight && !shot.until && r.y + r.height + pad > r.bottom) throw new Error(`${shot.name}: 창 높이가 모자라 아래쪽이 잘립니다. height를 늘리세요`);
    const box = { x: left, y: top, width: Math.round(right - left), height: Math.round(height) };
    const png = await page.screenshot({ clip: box });
    await writeWebp(converter, png, `guide/${shot.name}-${scheme}.webp`, box.width * 2, 0.88);
    console.log(`  ${shot.name}: width=${box.width} height=${box.height}`);
  }
  await page.close();
}

let browser;
try {
  browser = await chromium.launch();

  // preview 기동 대기
  const probe = await browser.newPage();
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try {
      await probe.goto(`${BASE}/`, { timeout: 1000 });
      up = true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!up) throw new Error(`preview server did not come up at ${BASE}/`);
  await probe.goto('about:blank'); // 이후 WebP 인코딩 전용

  // `node scripts/capture-screenshots.mjs --guides`는 가이드 화면만 다시 찍는다.
  // `--only=heartbeat-monitor,uptime`은 적은 이미지만 다시 찍는다(캐러셀·가이드 화면·Quick Start 표·연결 대화 상자, README 히어로는 `hero`, 링크 카드는 `og`).
  if (!process.argv.includes('--guides')) {
    if (wanted('hero')) await captureHero(browser);
    if (wanted('og')) await captureOgCards(browser);
    for (const scheme of ['light', 'dark']) {
      await captureSlides(browser, probe, scheme);
      await captureSlidesMobile(browser, probe, scheme);
    }
  }
  for (const scheme of ['light', 'dark']) {
    if (wanted('quickstart-docker-servers')) await captureQuickstart(browser, probe, scheme);
    if (wanted('monitoring-setup-connect')) await captureConnectDialog(browser, probe, scheme);
    await captureGuides(browser, probe, scheme);
  }
} finally {
  await browser?.close();
  // shell: true라 Windows에서는 kill()이 셸만 끝내고 vite는 남는다.
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill();
}
