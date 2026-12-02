import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

const site = resolve(process.argv[2] ?? '_site');
for (const path of ['index.html', 'en/index.html', 'guide/quickstart.html', 'en/guide/quickstart.html', 'demo/index.html']) {
  await access(resolve(site, path));
}
const demo = await readFile(resolve(site, 'demo/index.html'), 'utf8');
if (!demo.includes('<head>') || !demo.includes('/everyup/demo/assets/')) {
  throw new Error('The demo must be built with the GitHub Pages base path.');
}
// GitHub Pages serves this shell for SPA deep links and redirects missing docs.
await writeFile(resolve(site, '404.html'), demo.replace('<head>', '<head><script>if(!location.pathname.startsWith("/everyup/demo/"))location.replace("/everyup/")</script>'));
// The 404 shell above renders deep links but answers HTTP 404, so link checkers, previews and uptime
// monitors see a broken page. Pages serves /demo/servers from demo/servers.html with 200, so give the
// app's fixed routes their own copy of the shell. Routes with ids (/servers/:id) still use the 404 shell.
// ponytail: hand-kept list of App.tsx's fixed routes; a missing one still renders via 404.html.
const appRoutes = ['servers', 'servers/new', 'logs', 'more', 'alerts', 'alerts/channels/new', 'settings', 'settings/maintenance', 'settings/status-pages'];
for (const route of appRoutes) {
  await mkdir(resolve(site, 'demo', route, '..'), { recursive: true });
  await writeFile(resolve(site, `demo/${route}.html`), demo);
}
// The demo's public status page (/everyup/demo/status/demo) is its own small bundle, not the app shell.
await mkdir(resolve(site, 'demo/status/demo'), { recursive: true });
await writeFile(resolve(site, 'demo/status/demo/index.html'), await readFile(resolve(site, 'demo/status.html'), 'utf8'));
// Check the assembled site's assets rather than only the Vite build output.
for (const path of ['index.html', 'en/index.html', 'demo/index.html', '404.html', 'demo/status/demo/index.html', ...appRoutes.map(route => `demo/${route}.html`)]) {
  const html = await readFile(resolve(site, path), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="(\/everyup\/[^"?#]+\.(?:js|css))(?:[?#][^"]*)?"/g)) {
    const asset = resolve(site, match[1].slice('/everyup/'.length));
    if (relative(site, asset).startsWith('..')) throw new Error('Asset escapes the site directory.');
    await access(asset);
  }
}
console.log('Validated docs, demo, 404 fallback, deep-link pages, and local JS/CSS assets.');
