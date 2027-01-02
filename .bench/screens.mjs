// screens.mjs <base url> <server id> <out.json> [n] (토큰은 TOKEN): 서버 화면에서 탭과 기간을 누른 뒤 그래프가 바뀌기까지의 시간(ms).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.env.FRONTEND + '/package.json')('@playwright/test');
const [, , base, server, out, n = '10'] = process.argv; const token = process.env.TOKEN;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
await context.addCookies([{ name: 'jwt_token', value: token, url: base }]);
await context.addInitScript(() => localStorage.setItem('everyup_user', JSON.stringify({ id: 1, username: 'admin', role: 'admin' })));
const page = await context.newPage();
// 누른 때부터 그래프의 글자와 도형이 마지막으로 바뀐 때까지. 조회가 모두 끝나고 0.9초 동안 그대로면 끝난 것이다.
await page.addInitScript(() => {
  const look = () => [...document.querySelectorAll('#main-content .recharts-surface')].map((s) => s.textContent + [...s.querySelectorAll('path,rect')].map((p) => p.getAttribute('d') ?? p.getAttribute('height')).join()).join('|');
  window.__arm = () => {
    window.__done = null;
    addEventListener('click', () => {
      const t0 = performance.now(); let was = look(), chart = 0; const first = was;
      performance.clearResourceTimings(); performance.setResourceTimingBufferSize(5000);
      const tick = () => {
        const now = performance.now(), is = look();
        if (is !== was) { was = is; chart = now - t0; }
        const api = performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/v1/') && e.startTime >= t0);
        const last = Math.max(0, ...api.map((e) => e.responseEnd - t0));
        if (now - t0 > 1500 && now - t0 - Math.max(chart, last) > 900 && is !== first && is) {
          window.__done = { chart: Math.round(chart), last: Math.round(last), calls: api.length, slow: api.map((e) => [Math.round(e.responseEnd - e.startTime), e.name.split('/api/v1')[1].split('?')[0].replace(/[0-9a-f-]{20,}|srv_\w+/g, ':id')]).sort((a, b) => b[0] - a[0]).slice(0, 3) };
        } else if (now - t0 > 30000) window.__done = { chart: null, last: Math.round(last), calls: api.length };
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { capture: true, once: true });
  };
});
const click = async (target) => {
  await page.evaluate(() => window.__arm()); await target.click();
  await page.waitForFunction(() => window.__done, null, { timeout: 40000 });
  return page.evaluate(() => window.__done);
};
const range = (name) => page.getByRole('button', { name, exact: true });
const tab = (name) => page.locator('#main-content').getByRole('tab', { name: new RegExp('^' + name) }).or(page.locator('#main-content nav').getByRole('link', { name: new RegExp('^' + name) })).first();
const res = {};
const keep = (name, v) => { (res[name] ??= []).push(v); };
for (const [label, query, other] of [['로그', 'logs', 'API 요청'], ['API 요청', 'api', '로그']]) {
  await page.goto(`${base}/servers/${server}/${query}?range=1h`); await page.waitForSelector('#main-content .recharts-surface').catch(async (e) => { await page.screenshot({ path: 'fail.png' }); console.log(page.url()); throw e; }); await page.waitForTimeout(2500);
  for (let i = 0; i < Number(n); i++) for (const r of ['24시간', '7일', '6시간']) keep(`${label} 탭에서 기간 → ${r}`, await click(range(r)));
  for (const r of ['24시간', '7일']) {
    await click(range(r));
    for (let i = 0; i < Number(n); i++) { keep(`${label} → ${other} 탭 (${r})`, await click(tab(other))); await click(tab(label)); }
  }
}
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close();
const p = (v, q) => { const s = v.filter((x) => x != null).sort((a, b) => a - b); return s[Math.max(0, Math.ceil(q * s.length) - 1)]; };
const sum = Object.fromEntries(Object.entries(res).map(([k, v]) => [k, { 그래프: [p(v.map((x) => x.chart), .5), p(v.map((x) => x.chart), .95)], 모든조회: [p(v.map((x) => x.last), .5), p(v.map((x) => x.last), .95)], 못잼: v.filter((x) => x.chart == null).length, 조회수: v[0].calls, 느린조회: v[0].slow }]));
writeFileSync(out, JSON.stringify({ sum, res }, null, 1));
for (const [k, v] of Object.entries(sum)) console.log(k, JSON.stringify(v));
