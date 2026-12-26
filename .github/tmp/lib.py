import re, datetime, http.cookiejar, json, os, shutil, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
REPO = os.environ.get('GITHUB_WORKSPACE', os.getcwd())
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = '/tmp/out'; os.makedirs(OUT, exist_ok=True)
HOOKS = OUT + '/hooks.jsonl'; NTFY = OUT + '/ntfy.jsonl'
HOST = subprocess.check_output("hostname -I | cut -d' ' -f1", shell=True, text=True).strip()
BASE = f'http://{HOST}:3001'
T0 = time.time(); TIMELINE = []; RESULTS = []
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
def mark(text): TIMELINE.append((now(), text)); print(f'{now()} ** {text}', flush=True)
def sh(cmd, check=True, quiet=False, **k):
    if not quiet: print('+ ' + cmd, flush=True)
    r = subprocess.run(cmd, shell=True, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, executable='/bin/bash', **k)
    if not quiet and r.stdout.strip(): print(r.stdout.rstrip()[-6000:], flush=True)
    if check and r.returncode: raise SystemExit(f'failed ({r.returncode}): {cmd}\n{r.stdout[-3000:]}')
    return r.stdout.strip()
def api(method, path, data=None, base=None, headers=None):
    req = urllib.request.Request((base or 'http://localhost:3001') + '/api/v1' + path, method=method, data=None if data is None else json.dumps(data).encode(), headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        with opener.open(req, timeout=20) as r: raw = r.read()
    except urllib.error.HTTPError as e: raise RuntimeError(f'{method} {path}: {e.code} {e.read()[:400]}')
    v = json.loads(raw) if raw else None
    return v['data'] if isinstance(v, dict) and 'data' in v and 'success' in v else v
def wait(what, fn, timeout=60, every=2):
    start = time.time(); err = None
    while time.time() - start < timeout:
        try:
            v = fn()
            if v: return v, round(time.time() - start)
        except Exception as e: err = e
        time.sleep(every)
    print(f'!! timed out after {timeout}s: {what} {err or ""}', flush=True); return None, None
def up(): urllib.request.urlopen('http://localhost:3001/api/v1/health', timeout=2).read(); return True
def hooks(): return [json.loads(l) for l in open(HOOKS)] if os.path.exists(HOOKS) else []
def match(h, *texts): s = json.dumps(h['body'], ensure_ascii=False); return all(t in s for t in texts)
def wait_hook(*texts, timeout, status=None, since=0):
    return wait(f'webhook {texts} {status or ""}', lambda: next((h for h in hooks()[since:] if match(h, *texts) and (not status or h['body'].get('status') == status)), None), timeout)
def check(step, ok, detail=''):
    ok = None if ok is None else bool(ok)
    RESULTS.append({'step': step, 'result': {True: '됨', False: '안 됨', None: '확인하지 못함'}[ok], 'detail': str(detail)}); print(f'== [{RESULTS[-1]["result"]}] {step}: {detail}', flush=True)
RELEASE = 'origin/docs/release-1.8.0'
def doc(path, ref=RELEASE): return subprocess.check_output(['git', '-C', REPO, 'show', f'{ref}:{path}'], text=True).replace('\r\n', '\n')
def code(text, after, n=0, lang='bash'):  # the n-th code block after a phrase, dedented, exactly as the page has it
    import re, textwrap
    return textwrap.dedent(re.findall(r'^ *```' + lang + r'\n(.*?)^ *```', text[text.index(after):], re.S | re.M)[n])
def start_hooks(): subprocess.Popen([sys.executable, HERE + '/hook.py', HOOKS])
def line(h): return h and f"{h['at']} {h['body']['title']} / {h['body']['message']}"
def alerts(since=0): return [line(h) for h in hooks()[since:] if h['body'].get('alertType') not in ('system', 'test')]
def web_dir(): return os.path.expanduser('~/everyup')
def start_web(compose=None, extra='', set_key=True):
    d = web_dir(); os.makedirs(d, exist_ok=True); shutil.copy(compose or REPO + '/web/docker-compose.yml', d + '/docker-compose.yml')
    key = sh('openssl rand -hex 32', quiet=True)
    open(d + '/.env', 'w').write(f'EVERYUP_PUBLIC_URL={BASE}\n{f"EVERYUP_ENCRYPTION_KEY={key}" if set_key else "# generated key stays in the volume"}\nEVERYUP_ALLOW_PRIVATE_NETWORKS=true\n{extra}')
    start_hooks()
    sh('docker compose up -d', cwd=d); wait('web', up); api('POST', '/auth/setup', {'username': 'owner', 'password': 'rehearsal-pass-1'})
def channel():
    c = api('POST', '/notifications', {'name': 'rehearsal hook', 'type': 'webhook', 'config': {'url': f'http://{HOST}:9009/hook'}}); api('POST', '/notifications', {'name': 'rehearsal ntfy', 'type': 'ntfy', 'config': {'serverUrl': f'http://{HOST}:9010', 'topic': 'rehearsal'}}); mark('알림 채널 추가'); return c
def server(name): return api('POST', '/servers', {'name': name})
def create_collector(srv, kind, caps=()): return api('POST', '/agents', {'name': srv['name'], 'serverId': srv['id'], 'profile': {'kind': kind, 'capabilities': list(caps)}})
def install(agent, base=None):
    base = base or BASE
    # The exact text useDockerInstall.ts builds; install.py reads it from the real screen instead.
    out = sh(f"curl -fsSL '{base}/api/v1/agents/install.sh' | sudo sh -s -- '{base}' '{agent['joinCode']}'", quiet=True)
    print(out[-2500:]); mark('Collector 설치 명령 끝'); return out
def containers(agent_id): return {s['name']: s for s in (api('GET', f'/agents/{agent_id}/services') or [])}
def finish(name):
    print('\n===== TIMELINE + WEBHOOKS')
    rows = [(t, '   ' + x) for t, x in TIMELINE]
    for h in hooks():
        b = h['body']; rows.append((h['at'], f"HOOK {b.get('status')} | {b.get('title')} | {b.get('message')}"))
    lines = [f'{t} {x}' for t, x in sorted(rows, key=lambda r: r[0])]; print('\n'.join(lines))
    print('\n===== NTFY (사람이 보는 문구)')
    for l in (open(NTFY) if os.path.exists(NTFY) else []): h = json.loads(l); b = h['body']; print(f"--- {h['at']} priority={b.get('priority')} tags={b.get('tags')}\n{b['title']}\n{b['message']}\n[누르면] {b.get('click')} [단추] {[(a['label'], a['url']) for a in b.get('actions', [])]}")
    print('\n===== RESULTS'); [print(f"[{r['result']}] {r['step']}: {r['detail']}") for r in RESULTS]
    json.dump({'name': name, 'results': RESULTS, 'timeline': lines}, open(f'{OUT}/{name}.json', 'w'), ensure_ascii=False, indent=1)
    sh(f'docker logs everyup > {OUT}/web.log 2>&1; docker logs everyup-agent > {OUT}/collector.log 2>&1; docker logs everyup-ebpf > {OUT}/ebpf.log 2>&1; docker ps -a > {OUT}/ps.txt', check=False, quiet=True)

# ── v1.7.5 and the changelog's steps ──
def start_175():
    """v1.7.5 as its README installs it (generated key). .env holds another key, which v1.7.5's file ignores."""
    d = web_dir(); os.makedirs(d, exist_ok=True); yml = doc('web/docker-compose.yml', 'v1.7.5').replace('aiturn/everyup:latest', 'aiturn/everyup:1.7.5')
    open(d + '/docker-compose.yml', 'w').write(yml.replace('    ports:', '      EVERYUP_ALLOW_PRIVATE_NETWORKS: "true"\n    ports:', 1))
    open(d + '/.env', 'w').write(f"EVERYUP_PUBLIC_URL={BASE}\nEVERYUP_ENCRYPTION_KEY={sh('openssl rand -hex 32', quiet=True)}\n")
    start_hooks(); sh('docker compose up -d', cwd=d); wait('web', up); api('POST', '/auth/setup', {'username': 'owner', 'password': 'rehearsal-pass-1'}); mark('v1.7.5로 시작')
def steps(): return doc('docs/CHANGELOG.md').split('\n## v1.7.5')[0]
def set_image(tag): sh(f"sed -i 's#image: aiturn/everyup:.*#image: aiturn/everyup:{tag}#' docker-compose.yml; grep 'image:' docker-compose.yml", cwd=web_dir())
def step_1_backup(): sh('set -e\n' + code(steps(), '1. **백업한다.**'), cwd=web_dir()); sh('ls -la everyup-data-backup', cwd=web_dir()); wait('web', up); mark('1번: 백업')
def step_3_4_env():
    d = web_dir(); key = sh('docker compose exec -T everyup cat /app/data/.encryption_key', cwd=d, quiet=True); env = open(d + '/.env').read(); old = env.split('EVERYUP_ENCRYPTION_KEY=')[1].split()[0]
    check('3번: .env의 키가 지금 쓰는 키와 다름을 찾음', len(key) == 64 and key != old, f'키 길이 {len(key)}'); open(d + '/.env', 'w').write(env.replace(old, key) + 'EVERYUP_ALLOW_PRIVATE_NETWORKS=true\n'); mark('3·4번: 키를 고치고 environment의 값을 .env로 옮김')
def step_5_web():
    d = web_dir(); sh('docker tag aiturn/everyup:latest aiturn/everyup:1.8.0'); cmds = code(steps(), '5. **새 파일을 받고').strip().splitlines(); print(cmds)
    for i in range(6):  # GitHub sometimes answers runners with an error page, and curl -O keeps it as the file
        sh(cmds[0], cwd=d); body = open(d + '/docker-compose.yml').read()
        if 'image:' in body: break
        print('!! curl -O가 저장한 것:', body[:600], flush=True); time.sleep(30)
    set_image('1.8.0'); assert cmds[1] == 'docker compose pull'; sh(cmds[2], cwd=d); wait('web', up); mark('5번: Web 교체(pull은 건너뜀)')
def version(): return json.loads(urllib.request.urlopen('http://localhost:3001/api/v1/health').read())
def agent_image(): return sh("docker inspect -f '{{.Config.Image}}' everyup-agent")
def reinstall(aid): install(api('POST', f'/agents/{aid}/join-code')); mark('Web에서 설치 명령을 다시 만들어 실행')
def probe(stage, mon, aid, ch, report=True):
    """login, servers, rules, a real channel test, a new uptime check, a new container report"""
    global opener
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())); got = {}
    try: api('POST', '/auth/login', {'username': 'owner', 'password': 'rehearsal-pass-1'}); got['로그인'] = True
    except RuntimeError as e: got['로그인'] = str(e)
    got['서버'] = sorted(s['name'] for s in api('GET', '/servers?include=docker')); got['규칙'] = len(api('GET', '/alert-rules')); n = len(hooks()); t = now()[:19]
    try: api('POST', f'/notifications/{ch}/test'); got['채널 테스트'] = bool(wait_hook('"alertType": "test"', timeout=20, since=n)[0])
    except RuntimeError as e: got['채널 테스트'] = str(e)
    rows = lambda: (lambda r: r if isinstance(r, list) else r.get('metrics') or r.get('data') or [])(api('GET', f'/services/{mon}/metrics'))
    got['업타임 체크'] = wait('check', lambda: any(m['checkedAt'][:19] > t for m in rows()), 75)[1] is not None
    if report: got['컨테이너 보고'] = wait('report', lambda: any(c['observedAt'][:19] > t for c in containers(aid).values()), 90)[1] is not None
    check(f'{stage}: 로그인, 목록, 채널 테스트, 업타임, 컨테이너 보고', all(v is True or (k in ('서버', '규칙') and v) for k, v in got.items()), got); return got

# ── next release ──
def monitor(srv, name, alert=True, every=10): return api('POST', '/services', {'name': name, 'type': 'http', 'serverId': srv['id'], 'url': f'http://{HOST}:9100/{name}', 'interval': every, 'alertOnDown': alert})['id']
def down(name): open('/tmp/down-' + name, 'w').close(); mark(f'{name} 대상이 500을 돌려주기 시작')
def fixed(name): os.remove('/tmp/down-' + name); mark(f'{name} 대상 정상')
def ts(s): return datetime.datetime.fromisoformat(re.sub(r'\.(\d{1,6})\d*', lambda m: '.' + m[1].ljust(6, '0'), s.replace('Z', '+00:00'))).timestamp()
def checks(mon, since=0): return sorted(((ts(m['checkedAt']), m['status']) for m in rows(api('GET', f'/services/{mon}/metrics?limit=500')) if ts(m['checkedAt']) >= since))
def rows(r): return r if isinstance(r, list) else r.get('metrics') or r.get('data') or []
def incidents(mon): return [{**i, 'resolvedAt': i.get('endedAt')} for i in rows(api('GET', f'/services/{mon}/incidents'))]  # the API calls it endedAt
def said(name, since=0, status=None): return [line(h) for h in hooks()[since:] if h['body']['target']['name'] == name and (not status or h['body']['status'] == status)]
def about(name, status, timeout, since=0): return wait(f'{name} {status}', lambda: next(iter(said(name, since, status)), None), timeout, 1)[0]
def clock(t): return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime('%H:%M:%S')
def rules(): return {r['name']: r for r in api('GET', '/alert-rules')}
def down_rule(mon, name, count): return api('POST', '/alert-rules', {'name': name, 'type': 'service', 'serviceId': mon, 'metric': 'http_status', 'operator': 'gte', 'threshold': 400, 'duration': count, 'severity': 'critical', 'isEnabled': True})
def db(name):  # a copy of the live database, to look behind the API
    import sqlite3
    name = f'{name}{time.time_ns()}'
    sh(f'docker exec everyup ./server backup /tmp/{name}.db && docker cp everyup:/tmp/{name}.db /tmp/{name}.db', quiet=True); return sqlite3.connect(f'/tmp/{name}.db')
def screen(*args): return sh(f"cd {HERE} && node screen.mjs {args[0]} {BASE} {OUT} " + ' '.join(f"'{a}'" for a in args[1:]))
