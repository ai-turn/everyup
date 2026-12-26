import http.cookiejar, json, os, subprocess, sys, time, urllib.error, urllib.request
REPO = os.environ['GITHUB_WORKSPACE']
HOST = subprocess.check_output("hostname -I | cut -d' ' -f1", shell=True, text=True).strip()
BASE = f'http://{HOST}:3001'
RESULTS = []; SUITE = os.environ.get('SUITE', ''); RPM = SUITE.startswith('rpm')
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def local(cmd, check=True, timeout=600):
    r = subprocess.run(cmd, shell=True, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, executable='/bin/bash', timeout=timeout)
    if check and r.returncode: raise SystemExit(f'failed ({r.returncode}): {cmd}\n{r.stdout[-3000:]}')
    return r.returncode, r.stdout.strip()
def on(cmd, check=True, user=None):
    """Runs on the monitored server as an ordinary user with sudo, the way someone pastes a command."""
    if not RPM: return local(cmd, check)
    r = subprocess.run(['docker', 'exec', '-i', '-u', user or 'ops', 'rpmhost', 'bash', '-c', cmd], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
    if check and r.returncode: raise SystemExit(f'failed ({r.returncode}): {cmd}\n{r.stdout[-3000:]}')
    return r.returncode, r.stdout.strip()
def out(cmd, check=True): return on(cmd, check)[1]
def api(method, path, data=None):
    req = urllib.request.Request('http://localhost:3001/api/v1' + path, method=method, data=None if data is None else json.dumps(data).encode(), headers={'Content-Type': 'application/json'})
    try:
        with opener.open(req, timeout=20) as r: raw = r.read()
    except urllib.error.HTTPError as e: raise RuntimeError(f'{method} {path}: {e.code} {e.read()[:400]}')
    v = json.loads(raw) if raw else None
    return v['data'] if isinstance(v, dict) and 'data' in v and 'success' in v else v
def wait(fn, timeout=90, every=2):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(every)
def check(name, ok, detail=''):
    RESULTS.append((bool(ok), name)); print(f'[{"OK" if ok else "FAIL"}] {name}: {str(detail)[:1500]}', flush=True)
def done():
    print('===== RESULTS'); [print('[OK]' if ok else '[FAIL]', n) for ok, n in RESULTS]; sys.exit(any(not ok for ok, _ in RESULTS))
WEB = None
def web_start():
    global WEB
    os.makedirs('/tmp/web', exist_ok=True)
    WEB = subprocess.Popen(['/tmp/everyup'], cwd='/tmp/web', stdout=open('/tmp/web.log', 'a'), stderr=subprocess.STDOUT, env={**os.environ, 'EVERYUP_ALLOW_PRIVATE_NETWORKS': 'true', 'EVERYUP_DATABASE_PATH': '/tmp/web/everyup.db'})
    assert wait(lambda: urllib.request.urlopen('http://localhost:3001/api/v1/health', timeout=2).read(), 30), open('/tmp/web.log').read()[-2000:]
def setup():
    web_start(); api('POST', '/auth/setup', {'username': 'owner', 'password': 'linux-pass-1'})
    if RPM:
        local('docker run -d --name rpmhost --hostname rpmhost --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw --network host almalinux/9-init:latest')
        time.sleep(5); subprocess.run(['docker', 'exec', 'rpmhost', 'bash', '-c', 'dnf -q -y install sudo procps-ng iproute logrotate xfsprogs >/dev/null 2>&1; rm -f /.dockerenv; truncate -s 1G /root/x.img; mkfs.xfs -q /root/x.img; mkdir /data; mount -o loop /root/x.img /data; head -c 300M /dev/zero > /data/fill; useradd -m ops; echo "ops ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/ops'], check=True)
    print(out('. /etc/os-release; echo "$PRETTY_NAME"; systemctl --version | head -1; id'))
def ui_command(fn, *args):
    """The command exactly as the web UI builds it: the same TypeScript module, run by node."""
    js = f"import({json.dumps('file://' + REPO + '/web/frontend/src/features/infrastructure/collectorCommands.ts')}).then(m => console.log(m[{json.dumps(fn)}](...{json.dumps(args)})))"
    return subprocess.check_output(['node', '--experimental-strip-types', '--no-warnings', '-e', js], text=True).strip()
def paste(command, expect=0):
    # From a file, as a shell reads typed input: `bash -c <command>` would itself put the key in the process list.
    path = '/tmp/pasted'
    if RPM: subprocess.run(['docker', 'exec', '-i', 'rpmhost', 'sh', '-c', f'cat > {path}; chmod 644 {path}'], input=command + '\n', text=True, check=True)
    else: open(path, 'w').write(command + '\n')
    code, text = on(f'bash {path}', check=False); text = '\n'.join(l.split('\r')[-1] for l in text.splitlines())
    print(f'--- exit {code}\n{text[-3500:]}\n---', flush=True); check(f'command exit code is {"0" if expect == 0 else "not 0"}', (code == 0) == (expect == 0), code)
    return text
def journal(since, unit='otelcol-contrib'): return out(f"sudo journalctl -u {unit} --since '{since}' --no-pager -o cat", False)
def clock(): return out("date '+%Y-%m-%d %H:%M:%S'")
def files(): return out("sudo sh -c 'cd /etc/otelcol-contrib && sha256sum *; stat -c \"%n %U:%G %a\" *'")
