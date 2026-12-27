// Runs collector_pm2.js the way the command does, with stand-ins for PM2 and npm. Usage: node collector_pm2_test.js
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'everyup pm2-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const at = (...parts) => path.join(work, ...parts);
const script = fs.readFileSync(path.join(__dirname, 'collector_pm2.js'), 'utf8');
assert(!/[^\x00-\x7f]/.test(script), 'PowerShell 5.1 pipes ASCII only');

// PM2 keeps its apps in state.json here. CRASH: the app ends when it starts with the settings file.
const fakes = {
  pm2: `
const fs = require('fs');
const [command, name, , value] = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.STATE, 'utf8'));
state.calls.push(process.argv.slice(2).join(' '));
if (command === 'jlist') console.log('[PM2] a notice\\n' + JSON.stringify(state.apps));
if (command === 'restart') for (const app of state.apps) if (app.name === name) {
  app.pm2_env.node_args = (value.match(/"[^"]*"/g) || []).map((arg) => arg.slice(1, -1));
  app.pm2_env.restart_time++;
  app.pm2_env.status = process.env.CRASH && app.pm2_env.node_args.includes('--require') ? 'errored' : 'online';
}
fs.writeFileSync(process.env.STATE, JSON.stringify(state));`,
  npm: `
const fs = require('fs');
const path = require('path');
const folder = process.argv[process.argv.indexOf('--prefix') + 1];
for (const [name, text] of Object.entries({
  '@opentelemetry/instrumentation/hook.mjs': '',
  '@opentelemetry/auto-instrumentations-node/register.js': 'globalThis.started = process.env.OTEL_SERVICE_NAME; process.once("SIGTERM", () => Promise.resolve());',
})) {
  fs.mkdirSync(path.dirname(path.join(folder, 'node_modules', name)), { recursive: true });
  fs.writeFileSync(path.join(folder, 'node_modules', name), text);
}`,
};
for (const [name, text] of Object.entries(fakes)) {
  const files = process.platform === 'win32' ? [at('bin', 'node_modules', name, 'bin', name === 'npm' ? 'npm-cli.js' : 'pm2')] : [at('bin', name)];
  for (const file of files) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `#!${process.execPath}\n${text}`, { mode: 0o755 }); }
}
// This node without the npm next to it, which would come first.
const node = at('node', path.basename(process.execPath));
fs.mkdirSync(at('node'));
try { fs.linkSync(process.execPath, node); } catch { fs.copyFileSync(process.execPath, node); }

const file = at('home', 'everyup', 'my%20shop.cjs');
const option = file.replace(/\\/g, '/');
const command = { url: 'https://m.example.com', apiKey: 'everyup_test', app: 'app-1', name: 'Shop "1"', pm2: 'my shop', signals: 'traces,logs' };
const state = () => JSON.parse(fs.readFileSync(at('state.json'), 'utf8'));
const args = () => state().apps[0].pm2_env.node_args;
const restarts = () => state().calls.filter((call) => call.startsWith('restart')).length;

function reset(env, code) {
  fs.rmSync(at('home'), { recursive: true, force: true });
  fs.rmSync(at('app'), { recursive: true, force: true });
  fs.mkdirSync(at('home'));
  fs.mkdirSync(at('app'));
  fs.writeFileSync(at('home', 'pm2.pid'), String(process.pid));
  fs.writeFileSync(at('app', 'server.js'), code || '');
  const pm2Env = { status: 'online', restart_time: 0, exec_interpreter: 'node', node_version: '22.1.0', node_args: ['--max-old-space-size=300'], pm_exec_path: at('app', 'server.js'), pm_cwd: at('app'), pm_err_log_path: at('error.log'), env: {} };
  fs.writeFileSync(at('state.json'), JSON.stringify({ calls: [], apps: [{ name: 'my shop', pm_id: 0, pid: 0, pm2_env: Object.assign(pm2Env, env) }] }));
}

function run(settings, env) {
  // Time passes at once.
  const clock = 'let now = 0; Date.now = () => now; globalThis.setTimeout = (done, time) => { now += time; setImmediate(done); };';
  const result = spawnSync(node, ['-'], {
    input: `globalThis.everyup=${JSON.stringify(settings)};\n${clock}\n${script}`, encoding: 'utf8',
    env: Object.assign({}, process.env, { PATH: [at('bin'), process.env.PATH].join(path.delimiter), PM2_HOME: at('home'), STATE: at('state.json') }, env),
  });
  return { ok: result.status === 0, text: result.stdout + result.stderr };
}
function refused(settings, expected, env) {
  const result = run(settings, env);
  assert(!result.ok && expected.test(result.text), result.text);
  return result;
}

// Connects, keeps the app's own option, and leaves the key only in the settings file.
reset();
let result = run(command);
assert(result.ok, result.text);
assert.deepStrictEqual(args(), ['--max-old-space-size=300', '--require', option]);
assert.strictEqual(restarts(), 1);
assert.strictEqual(state().calls.pop(), 'save');
assert(!`${result.text}${fs.readFileSync(at('state.json'))}`.includes('everyup_test'));
if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
const settings = fs.readFileSync(file, 'utf8');

// What the app gets, and an app that npm starts.
const inApp = (name) => spawnSync(process.execPath, ['--require', file, name], { encoding: 'utf8', input: '', env: Object.assign({}, process.env, { NODE_OPTIONS: '' }) }).stdout.trim();
fs.writeFileSync(at('app', 'server.js'), 'console.log([started, process.env.OTEL_EXPORTER_OTLP_HEADERS, process.env.OTEL_TRACES_EXPORTER, process.env.OTEL_METRICS_EXPORTER].join())');
assert.strictEqual(inApp(at('app', 'server.js')), 'Shop "1",Authorization=Bearer%20everyup_test,,none');
fs.writeFileSync(at('app', 'npm-cli.js'), `console.log(typeof started); require('child_process').spawnSync(process.execPath, [${JSON.stringify(at('app', 'server.js'))}], { stdio: 'inherit' })`);
assert.match(inApp(at('app', 'npm-cli.js')), /^undefined\r?\nShop "1",/);

// A second run changes nothing. More data needs no key. Removing it puts the app back.
assert(run(command).ok);
assert.strictEqual(fs.readFileSync(file, 'utf8'), settings);
assert.deepStrictEqual(args(), ['--max-old-space-size=300', '--require', option]);
assert(run({ app: 'app-1', signals: 'traces,logs,metrics' }).ok);
assert.strictEqual(fs.readFileSync(file, 'utf8'), settings.replace(',"OTEL_METRICS_EXPORTER":"none"', ''));
refused({ app: 'app-2', signals: 'logs' }, /No PM2 app of this account/);

// A change that fails keeps the earlier one, and a first one leaves nothing.
const connected = fs.readFileSync(file, 'utf8');
refused(Object.assign({}, command, { signals: 'logs' }), /did not stay running[^]*The change was undone/, { CRASH: '1' });
assert.strictEqual(fs.readFileSync(file, 'utf8'), connected);
assert(run({ remove: 'my shop' }).ok);
assert.deepStrictEqual(args(), ['--max-old-space-size=300']);
assert(!fs.existsSync(file));
refused(command, /did not stay running[^]*The change was undone/, { CRASH: '1' });
assert.deepStrictEqual(args(), ['--max-old-space-size=300']);
assert(!fs.existsSync(file));

// Stops before it changes anything.
for (const [env, code, expected, change] of [
  [{}, '', /no app named nope\. Its apps: my shop/, { pm2: 'nope' }],
  [{ status: 'stopped' }, '', /is not running/],
  [{ exec_interpreter: 'python3' }, '', /with python3, not Node\.js/],
  [{ node_version: '18.12.0' }, '', /needs Node\.js 18\.19/],
  [{ OTEL_SERVICE_NAME: 'x' }, '', /OTEL_SERVICE_NAME is set/],
  [{ node_args: ['-r', 'dd-trace/init'] }, '', /it is in node_args/],
  [{}, "require('newrelic')", /server\.js starts it/],
  [{}, "import { registerOTel } from '@vercel/otel'", /server\.js starts it/],
  [{}, '', /command is incomplete/, { apiKey: '' }],
]) {
  reset(env, code);
  refused(Object.assign({}, command, change), expected);
  assert.strictEqual(restarts(), 0);
  assert(!fs.existsSync(file));
}
// The app's file is in the home folder, next to the settings of an app that is connected.
reset();
assert(run(command).ok);
const both = state();
both.apps.push(Object.assign({}, both.apps[0], { name: 'other', pm_id: 1, pm2_env: Object.assign({}, both.apps[0].pm2_env, { node_args: [] }) }));
fs.writeFileSync(at('state.json'), JSON.stringify(both));
assert(run(Object.assign({}, command, { pm2: 'other', app: 'app-2' })).ok);
for (const [release, stops] of [['7.120.0', false], ['9.47.2', true], ['11.29.0', false]]) {
  reset();
  fs.mkdirSync(at('app', 'node_modules', '@sentry', 'node'), { recursive: true });
  fs.writeFileSync(at('app', 'node_modules', '@sentry', 'node', 'package.json'), JSON.stringify({ name: '@sentry/node', version: release }, null, 2));
  if (stops) refused(command, /uses @sentry\/node 9/); else assert(run(command).ok);
}
fs.rmSync(at('home', 'pm2.pid'));
refused(command, /PM2 is not running for this account/);
console.log('ok');
