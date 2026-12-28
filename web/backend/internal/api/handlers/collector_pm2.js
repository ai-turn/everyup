// Connects an app that PM2 runs to EveryUp, on Linux and Windows. EveryUp shows the whole command: it puts one line
// in front of this file and pipes both into node, so that the API key is in no argument and no environment.
//   globalThis.everyup = { url, apiKey, app, name, pm2, signals }   connects the PM2 app `pm2`
//   globalThis.everyup = { app, signals }                           changes the data types of a connected app
//   globalThis.everyup = { remove }                                 disconnects the PM2 app `remove`
//
// The settings go into a file of the app's own, and PM2 gets one more option for Node.js: --require <that file>.
// Variables would not do: in cluster mode PM2 sets them after Node.js has started. The key also stays out of PM2's dump.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const options = globalThis.everyup || {};
const windows = process.platform === 'win32';
const home = process.env.PM2_HOME || path.join(os.homedir(), '.pm2');
const folder = path.join(home, 'everyup');
// The last release that runs on Node.js 18 too.
const versions = { '@opentelemetry/api': '1', '@opentelemetry/auto-instrumentations-node': '0.81.2', '@opentelemetry/winston-transport': '0.34.0' };
let undo = null;

const say = (text) => console.log(text);
const fail = (text) => { throw Object.assign(new Error(text), { expected: true }); };
const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

function run(program, args, more) {
  const result = spawnSync(program, args, Object.assign({ encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true }, more));
  return { ok: result.status === 0, out: result.stdout || '', all: `${result.stdout || ''}${result.stderr || ''}${result.error ? result.error.message : ''}` };
}

// npm and PM2 are scripts. On Windows only a shell can start their .cmd files, so node runs the scripts themselves.
function tool(name, script) {
  for (const directory of [path.dirname(process.execPath), ...(process.env.PATH || process.env.Path || '').split(path.delimiter)]) {
    const file = path.join(directory, windows ? path.join('node_modules', name, script) : name);
    if (directory && fs.existsSync(file)) return (args, more) => (windows ? run(process.execPath, [file, ...args], more) : run(file, args, more));
  }
  return fail(`${name} was not found. Run this command as the account that runs PM2, in a terminal where '${name} --version' works. Nothing was changed.`);
}

let pm2;
function processes(name) {
  const line = pm2(['jlist']).out.split('\n').find((text) => /^\[(\{|\])/.test(text));
  if (!line) fail('PM2 did not list its apps. Check that `pm2 list` works.');
  const all = JSON.parse(line);
  return name === undefined ? all : all.filter((item) => item.name === name);
}

const settingsFile = (name) => path.join(folder, `${encodeURIComponent(name).replace(/\*/g, '%2A')}.cjs`);
const settingsIn = (file) => { const line = /^const settings = (.*);$/m.exec(read(file)); return line && JSON.parse(line[1]); };
// Node.js takes / on Windows as well, and PM2 splits this text at spaces outside quotes.
const asOption = (file) => file.replace(/\\/g, '/');
const nodeArgs = (args) => args.map((arg) => (arg.includes('"') ? `'${arg}'` : `"${arg}"`)).join(' ') || ' ';

function ownArgs(item, file) {
  const args = [].concat(item.pm2_env.node_args || []);
  const at = args.indexOf(asOption(file));
  if (at > 0) args.splice(at - 1, 2);
  return args;
}

// The part of the settings file that runs in the app. Everything it uses comes from `settings`.
const preload = `
const { isMainThread } = require('worker_threads');
// PM2 starts a program of its own, which then loads the app's.
const script = /ProcessContainer(Fork)?\\.js$/.test(process.argv[1] || '') ? process.env.pm_exec_path || '' : process.argv[1] || '';
if (isMainThread) {
  Object.assign(process.env, settings.env);
  if (/[\\\\/](npm|npx|pnpm|yarn|corepack)(-cli)?(\\.[cm]?js)?$/.test(script)) {
    // The app is a process that npm starts.
    if (!(process.env.NODE_OPTIONS || '').includes(settings.file)) process.env.NODE_OPTIONS = \`\${process.env.NODE_OPTIONS || ''} --require "\${settings.file}"\`.trim();
  } else {
    const load = require('module').createRequire(settings.packages);
    // Apps written as ES modules need this hook as well.
    require('module').register(require('url').pathToFileURL(load.resolve('@opentelemetry/instrumentation/hook.mjs')));
    const own = process.listeners('SIGTERM');
    load('@opentelemetry/auto-instrumentations-node/register');
    // Send what is left when PM2 stops the app (SIGINT), and let an app without a handler of its own still stop.
    const flush = process.listeners('SIGTERM').find((listener) => !own.includes(listener));
    process.removeListener('SIGTERM', flush);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
      const alone = process.listenerCount(signal) === 0;
      await Promise.race([flush(), new Promise((resolve) => setTimeout(resolve, 1000))]);
      if (alone) process.kill(process.pid, signal);
    });
  }
}
`;

function writeSettings(file, settings) {
  fs.writeFileSync(`${file}.new`, `// Written by the EveryUp command for PM2. Running the command again replaces this file.\nconst settings = ${JSON.stringify(settings)};\n${preload}`, { mode: 0o600 });
  fs.renameSync(`${file}.new`, file);
}

// ---- Before the change ----

function findApp(name) {
  const all = processes();
  const found = all.filter((item) => item.name === name);
  if (!found.length) fail(`PM2 has no app named ${name}. Its apps: ${[...new Set(all.map((item) => item.name))].join(', ') || 'none'}.`);
  if (found.some((item) => item.pm2_env.status !== 'online')) fail(`${name} is not running. Start it, check that it works, and run this command again.`);
  const { exec_interpreter: interpreter, node_version: version } = found[0].pm2_env;
  if (!/^node(js)?(\.exe)?$/.test(path.basename(interpreter || ''))) {
    fail(`PM2 runs ${name} with ${interpreter === 'none' ? 'no interpreter' : interpreter}, not Node.js. Choose '\ud130\ubbf8\ub110' (terminal) in EveryUp. Nothing was changed.`);
  }
  const [major, minor] = String(version || process.versions.node).split('.').map(Number);
  if (major < 18 || (major === 18 && minor < 19) || major === 19 || (major === 20 && minor < 6)) fail(`OpenTelemetry needs Node.js 18.19, 20.6 or later. ${name} runs ${version}. Nothing was changed.`);
  return found;
}

const TRACERS = '@opentelemetry/(sdk-|auto-instrumentations-node)|@vercel/otel|[\'"](dd-trace|newrelic|elastic-apm-node|@dynatrace/oneagent|@appdynamics/appdynamics|appdynamics|skywalking-backend-js|pinpoint-node-agent|whatap)[\'"/]';

// Leaves out EveryUp's own folder and the hidden ones of a home folder. Next.js and Nuxt keep built apps in hidden ones.
function sourceWith(pattern, directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || /^\.(?!next|output)/.test(entry.name) || file === path.resolve(folder)) continue;
      let found;
      try { found = sourceWith(pattern, file); } catch { /* a folder of another account */ }
      if (found) return found;
    } else if (entry.isFile() && /\.[cm]?[jt]s$/.test(entry.name) && pattern.test(read(file))) return file;
  }
  return null;
}

// Sentry's packages 8 to 10 for Node.js are built on OpenTelemetry. When another one starts first, requests at the
// same time share one user and one history in Sentry's reports. 7 and 11 do not.
const SENTRY = 'node node-core nextjs nestjs remix react-router sveltekit nuxt astro solidstart tanstackstart-react aws-serverless google-cloud-serverless'.split(' ');
function checkSentry(name, directory) {
  for (const item of SENTRY) {
    const release = (/^ *"version": *"(\d+)\./m.exec(read(path.join(directory, 'node_modules', '@sentry', item, 'package.json'))) || [])[1];
    if (['8', '9', '10'].includes(release)) fail(`${name} uses @sentry/${item} ${release}. With OpenTelemetry added, its error reports would name the wrong user when requests overlap. Update Sentry to version 11 and run this command again. Nothing was changed.`);
  }
  if (path.dirname(directory) !== directory) checkSentry(name, path.dirname(directory));
}

// Two agents in one process break each other, and a second destination would replace the first.
function checkNotInstrumented(item, args) {
  const uses = (where) => fail(`${item.name} already uses OpenTelemetry or another tracing agent (${where}). Nothing was changed. If it is OpenTelemetry, connect this app in EveryUp with '\uc774\ubbf8 OpenTelemetry \uc0ac\uc6a9 \uc911' (already using OpenTelemetry). If it is another agent, remove that one first: two of them in one app break each other.`);
  const inOptions = /opentelemetry|dd-trace|newrelic|elastic-apm-node|appdynamics|skywalking|pinpoint|whatap/;
  const env = Object.assign({}, item.pm2_env.env, item.pm2_env);
  const variable = Object.keys(env).find((key) => /^OTEL_/.test(key) || (key === 'NODE_OPTIONS' && inOptions.test(env[key])));
  if (variable) uses(`${variable} is set`);
  if (inOptions.test(args.join(' '))) uses('it is in node_args');
  const script = item.pm2_env.pm_exec_path;
  // An app that npm starts has its code where it runs.
  const directory = /[\\/]node_modules[\\/]|[\\/](npm|npx|pnpm|yarn)$/.test(script) ? item.pm2_env.pm_cwd : path.dirname(script);
  checkSentry(item.name, directory);
  if (path.dirname(directory) === directory) return;
  const file = sourceWith(new RegExp(TRACERS), directory);
  if (file) uses(`${file} starts it`);
}

function install() {
  const packages = path.join(folder, `node-${versions['@opentelemetry/auto-instrumentations-node']}`);
  if (!fs.existsSync(packages)) {
    const npm = tool('npm', path.join('bin', 'npm-cli.js'));
    say('Downloading OpenTelemetry for Node.js (about a minute)...');
    const stage = `${packages}.new`;
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    const result = npm(['install', '--prefix', stage, '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error', ...Object.keys(versions).map((name) => `${name}@${versions[name]}`)], { cwd: stage });
    if (!result.ok) fail(`npm could not install OpenTelemetry. Nothing was changed.\n${result.all.trim()}`);
    fs.renameSync(stage, packages);
  }
  return `${asOption(packages)}/`;
}

// ---- The restart ----

// The fixed ports of the app. In cluster mode PM2 itself has them. Ports the system hands out differ after every start.
function ports(name) {
  const pids = new Set([Number(read(path.join(home, 'pm2.pid'))), ...processes(name).map((item) => item.pid)]);
  const found = [];
  if (windows) {
    for (const line of run('netstat', ['-ano']).out.split('\n')) {
      const [protocol, local, remote, , pid] = line.trim().split(/\s+/);
      if (protocol === 'TCP' && /:0$/.test(remote) && pids.has(Number(pid))) found.push(Number(local.split(':').pop()));
    }
  } else {
    // An app that npm starts is a child of npm.
    const children = run('ps', ['-eo', 'pid=,ppid=']).out.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number));
    const daemon = Number(read(path.join(home, 'pm2.pid')));
    for (let before = 0; before !== pids.size;) { before = pids.size; for (const [pid, parent] of children) if (parent !== daemon && pids.has(parent)) pids.add(pid); }
    // RHEL has ss in /usr/sbin, which is not in the PATH of every account.
    const env = Object.assign({}, process.env, { PATH: `${process.env.PATH}:/usr/sbin:/sbin` });
    for (const line of run('ss', ['-Hltnp'], { env }).out.split('\n')) {
      if ([...line.matchAll(/pid=(\d+)/g)].some((match) => pids.has(Number(match[1])))) found.push(Number(line.trim().split(/\s+/)[3].split(':').pop()));
    }
  }
  const limit = windows ? 49152 : Number(read('/proc/sys/net/ipv4/ip_local_port_range').split(/\s/)[0]) || 32768;
  return [...new Set(found)].filter((port) => port < limit);
}

const restart = (name, args) => pm2(['restart', name, '--node-args', nodeArgs(args)]);

// A restart that succeeds proves little: apps die seconds later, and PM2 starts them again. The same processes must
// open the ports they had and stay up for ten seconds after that. Large apps take minutes to open them.
async function staysUp(name, args, before) {
  if (!restart(name, args).ok) return false;
  const state = (items) => items.map((item) => `${item.pm_id}:${item.pid}:${item.pm2_env.restart_time}`).join();
  const first = state(processes(name));
  const end = Date.now() + 300000;
  let steady = 0;
  let told = false;
  while (Date.now() < end) {
    await sleep(1);
    const now = processes(name);
    if (state(now) !== first || now.some((item) => !['online', 'launching'].includes(item.pm2_env.status))) return false;
    const open = ports(name);
    const missing = before.filter((port) => !open.includes(port));
    steady = missing.length || now.some((item) => item.pm2_env.status !== 'online') ? 0 : steady + 1;
    if (steady >= 10) return true;
    if (missing.length && !told && Date.now() > end - 285000) {
      told = true;
      say(`Waiting for ${name} to open port ${missing.join(', ')}, for up to 5 minutes...`);
    }
  }
  return false;
}

async function apply(items, file, settings) {
  const { name } = items[0];
  const args = [...settings.nodeArgs, '--require', asOption(file)];
  const previous = read(file);
  const previousArgs = [].concat(items[0].pm2_env.node_args || []);
  const before = ports(name);
  const logs = [...new Set(items.map((item) => item.pm2_env.pm_err_log_path))].map((log) => ({ log, size: fs.existsSync(log) ? fs.statSync(log).size : 0 }));
  undo = () => {
    undo = null;
    if (previous) { fs.writeFileSync(file, previous); }
    const ok = restart(name, previousArgs).ok;
    if (!previous) fs.rmSync(file, { force: true });
    console.error(ok ? `The change was undone and PM2 restarted ${name} as before.` : `The change was undone, but PM2 could not restart ${name}. See: pm2 logs ${name}`);
  };
  say(`Restarting ${name}...`);
  writeSettings(file, settings);
  if (!(await staysUp(name, args, before))) {
    for (const { log, size } of logs) console.error(fs.existsSync(log) ? fs.readFileSync(log).subarray(size).toString().trimEnd().split('\n').slice(-20).join('\n') : '');
    fail(`${name} did not stay running with OpenTelemetry. Its last error lines are above.`);
  }
  undo = null;
  if (!pm2(['save']).ok) fail(`${name} is connected, but \`pm2 save\` failed. Run it yourself to keep the change after a reboot.`);
  say(`\nDone. ${name} now sends its data to ${settings.env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/api\/v1\/otlp$/, '')} and keeps doing so when PM2 restores its saved apps.`);
  say(`Settings: ${file}`);
  say(`If an ecosystem file starts this app, set this there too: node_args: ${JSON.stringify(args)}`);
}

// ---- The three commands ----

function exporters(signals) {
  const wanted = String(signals).split(',');
  if (!wanted.some((signal) => ['traces', 'logs', 'metrics'].includes(signal))) fail('No data types were given. Copy the command from EveryUp again.');
  const off = {};
  for (const signal of ['traces', 'logs', 'metrics']) if (!wanted.includes(signal)) off[`OTEL_${signal.toUpperCase()}_EXPORTER`] = 'none';
  return off;
}

async function connect() {
  const { url, apiKey, app, name, signals } = options;
  if (!/^https?:\/\/[^\s'"]+$/.test(url || '') || !apiKey || !app || !name) fail('The command is incomplete. Copy it from EveryUp again.');
  const off = exporters(signals);
  const items = findApp(options.pm2);
  const file = settingsFile(options.pm2);
  const args = ownArgs(items[0], file);
  checkNotInstrumented(items[0], args);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  await apply(items, file, {
    app, pm2: options.pm2, nodeArgs: args, file: asOption(file), packages: install(),
    env: Object.assign({
      OTEL_SERVICE_NAME: name,
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
      OTEL_EXPORTER_OTLP_ENDPOINT: `${url.replace(/\/$/, '')}/api/v1/otlp`,
      OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer%20${apiKey}`,
      // The default also asks cloud providers for the server's details, and writes a warning to the app's log elsewhere.
      OTEL_NODE_RESOURCE_DETECTORS: 'env,host,os,process',
      // See Install-NodeAgent in collector_install.ps1.
    }, windows ? { OTEL_EXPORTER_OTLP_TIMEOUT: '30000' } : {}, off),
  });
}

// Everything else, the key too, stays as the first command wrote it.
async function change() {
  const off = exporters(options.signals);
  const files = (fs.existsSync(folder) ? fs.readdirSync(folder) : []).filter((name) => name.endsWith('.cjs')).map((name) => path.join(folder, name)).filter((file) => (settingsIn(file) || {}).app === options.app);
  if (!files.length) fail("No PM2 app of this account was connected to this app with an EveryUp command. Run this on the server where the app runs, as the account that runs PM2.");
  for (const file of files) {
    const settings = settingsIn(file);
    const items = findApp(settings.pm2);
    for (const key of Object.keys(settings.env)) if (/^OTEL_(TRACES|LOGS|METRICS)_EXPORTER$/.test(key)) delete settings.env[key];
    Object.assign(settings.env, off);
    settings.nodeArgs = ownArgs(items[0], file);
    await apply(items, file, settings);
  }
}

function disconnect() {
  const name = options.remove;
  const file = settingsFile(name);
  if (!fs.existsSync(file)) fail(`${name} was not connected with an EveryUp command.`);
  const [item] = processes(name);
  if (item) {
    if (!restart(name, ownArgs(item, file)).ok) fail(`PM2 could not restart ${name}. Nothing was removed.`);
    if (item.pm2_env.status !== 'online') pm2(['stop', name]);
    pm2(['save']);
  }
  fs.rmSync(file);
  say(`Done. ${name} no longer sends its data.`);
}

async function main() {
  const pid = Number(read(path.join(home, 'pm2.pid')));
  let running = pid > 0;
  try { process.kill(pid, 0); } catch (error) { running = running && error.code === 'EPERM'; }
  // Asking PM2 for its list would start an empty PM2 for this account.
  if (!running) fail(`PM2 is not running for this account (${os.userInfo().username}). Run this command as the account that runs PM2.`);
  pm2 = tool('pm2', path.join('bin', 'pm2'));
  if (options.remove) disconnect();
  else if (options.pm2) await connect();
  else await change();
}

function stop(error) {
  console.error(`\n${error.expected ? error.message : error.stack || error}`);
  // A half-made change never stays.
  if (undo) undo();
  process.exit(1);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop({ expected: true, message: 'Stopped.' }));
main().catch(stop);
