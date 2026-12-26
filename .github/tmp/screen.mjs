// Drives the real screen with the runner's Chrome: text <path> <name> | link <url> | shot <path or url> <name> | maintenance <name>
import { chromium } from 'playwright-core';
const [mode, base, out, a, name] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage({ viewport: { width: 1440, height: 1100 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', colorScheme: 'light' });
await p.goto(base + '/login'); await p.locator('input').nth(0).fill('owner'); await p.locator('input[type=password]').fill('rehearsal-pass-1'); await p.keyboard.press('Enter'); await p.waitForURL(u => !u.pathname.includes('login'));
const open = async (path) => { await p.goto(path.startsWith('http') ? path : base + path); await p.waitForTimeout(5000); };
const body = () => p.locator('#main-content').innerText();
try {
  if (mode === 'link') {
    await open(a);
    console.log(JSON.stringify({ url: p.url(), tab: await p.getByRole('tab', { selected: true }).first().innerText(), title: await p.title(), text: (await body()).slice(0, 3000) }));
  } else if (mode === 'shot') { await open(a); await p.screenshot({ path: `${out}/shot-${name}.png` }); }
  else if (mode === 'maintenance') {
    await open('/settings/maintenance'); await p.screenshot({ path: `${out}/maintenance-${a}.png` }); console.log(await body());
    const past = p.getByRole('tab', { name: /지난 점검/ }); if (await past.count()) { await past.click(); await p.waitForTimeout(1000); await p.screenshot({ path: `${out}/maintenance-${a}-past.png` }); console.log('--- 지난 점검\n' + await body()); }
  } else { await open(a); await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); console.log(await body()); }
} catch (e) { await p.screenshot({ path: out + `/error-${mode}.png` }); console.log((await p.locator('body').innerText()).slice(0, 1500)); throw e; } finally { await b.close(); }
