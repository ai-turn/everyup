"""The same requests against the same apps, with the eBPF observer privileged and with only the listed capabilities."""
from lib import *
import http.client, collections
A = HERE + '/apps'; C = '/opt/everyup-agent/compose.yaml'
SIX = ['BPF', 'DAC_READ_SEARCH', 'CHECKPOINT_RESTORE', 'PERFMON', 'NET_RAW', 'SYS_PTRACE']
print(sh('uname -r; docker version -f "{{.Server.Version}}"; docker compose version; cat /proc/sys/kernel/perf_event_paranoid /proc/sys/kernel/unprivileged_bpf_disabled /sys/kernel/security/lockdown; docker info -f "{{.SecurityOptions}}"', quiet=True))
sh(f'mkdir -p /tmp/a && docker run --rm -v {A}:/s:ro -v /tmp/a:/o -e CGO_ENABLED=0 golang:1.27-alpine sh -c "cp /s/main.go /tmp/ && cd /tmp && go build -o /o/goapp main.go"', quiet=True)
def svc(img, cmd, who, vol): return f"    image: {img}\n    command: {json.dumps(cmd)}\n    environment: {{ WHO: '{who}' }}\n    volumes: ['{vol}']\n"
go = lambda w: svc('alpine:3.23', ['/goapp'], w, '/tmp/a/goapp:/goapp:ro')
P = {'shop': {'api': go('shop'), 'web': svc('nginx:alpine', ['nginx', '-g', 'daemon off;'], 'shop', f'{A}/nginx.conf:/etc/nginx/conf.d/default.conf:ro'), 'jobs': svc('eclipse-temurin:21-jdk-alpine', ['java', '/Main.java'], 'shop', f'{A}/Main.java:/Main.java:ro')},
     'blog': {'api': svc('python:3.13-alpine', ['python', '/app.py'], 'blog', f'{A}/app.py:/app.py:ro'), 'web': svc('node:24-alpine', ['node', '/app.js'], 'blog', f'{A}/app.js:/app.js:ro')},
     'wiki': {'api': go('wiki')}}
for p, s in P.items():
    os.makedirs(f'/tmp/p/{p}', exist_ok=True); open(f'/tmp/p/{p}/compose.yaml', 'w').write('services:\n' + ''.join(f'  {n}:\n{b}' for n, b in s.items()))
    sh('docker compose up -d --quiet-pull', cwd=f'/tmp/p/{p}', quiet=True)
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); install(agent); aid = agent['id']
NAMES = [f'{p}/{n}' for p, s in P.items() for n in s]
wait('containers', lambda: set(NAMES) <= set(containers(aid)), 120); print(sorted(containers(aid)))
def ip(n): return sh("docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' " + n.replace('/', '-') + '-1', quiet=True)
base = sh(f'sudo cat {C}', quiet=True)
def variant(name, image='v0.7.1', caps=None, opts=(), env=()):
    y = base.replace('otel/ebpf-instrument:v0.7.1', 'otel/ebpf-instrument:' + image)
    y = re.sub(r'    privileged: .*\n(    cap_drop:.*\n(      .*\n)*)?(    cap_add:.*\n(      .*\n)*)?', '    privileged: true\n' if caps is None else f'    cap_drop: [ALL]\n    cap_add: {json.dumps(caps)}\n', y)
    if opts: y = y.replace('    pid: "host"\n', f'    pid: "host"\n    security_opt: {json.dumps(list(opts))}\n')
    for e in env: y = y.replace('      OTEL_EBPF_CONFIG_PATH:', f'      {e}\n      OTEL_EBPF_CONFIG_PATH:')
    open('/tmp/v.yaml', 'w').write(y); 
    for tries in range(8):
        o = sh(f'sudo cp /tmp/v.yaml {C}; cd /opt/everyup-agent && sudo docker compose up -d --force-recreate --no-deps everyup-ebpf && echo RECREATED', quiet=True, check=False)
        if 'RECREATED' in o: break
        print(f'recreate failed ({name}, {tries}):', o[-400:]); time.sleep(5)
    time.sleep(35)
    state = sh("docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}} restarts={{.RestartCount}}' everyup-ebpf", quiet=True)
    for i in range(20):
        for n in NAMES:
            for path in ('ok', 'missing', 'boom'):
                try: c = http.client.HTTPConnection(ip_[n], 8080, timeout=5); c.request('GET', f'/{path}-{name}'); c.getresponse().read(); c.close()
                except OSError as e: print('request', n, e)
    want = {'ok200': 20, 'missing404': 20, 'boom500': 20}
    for _ in range(9):  # spans can take a minute
        time.sleep(10)
        rows = db('v').execute("SELECT service_name, path, status_code, COUNT(*), AVG(duration_ms) FROM api_requests WHERE path LIKE ? GROUP BY 1,2,3", (f'%-{name}',)).fetchall()
        got = collections.defaultdict(dict)
        for s, p, c, n, d in rows: got[s][p.split('-')[0][1:] + str(c)] = n
        ok = all(got.get(n) == want for n in NAMES) and set(got) <= set(NAMES)
        if ok: break
    log = sh('docker logs everyup-ebpf 2>&1', quiet=True, check=False); open(f'{OUT}/ebpf-{name}.log', 'w').write(log)
    warn = [l for l in log.splitlines() if re.search(r'level=(WARN|ERROR)|capabilit|denied|not permitted', l, re.I)][:6]
    table = {n: sum(got.get(n, {}).values()) for n in NAMES}
    detail = {n: got.get(n, {}) for n in NAMES if got.get(n) != want}
    check(f'{name} {image} {"privileged" if caps is None else caps} {list(opts)}', ok, f'{state} | {table} | 다른 것 {detail} | 그 밖의 이름 {[x for x in got if x not in NAMES]} | {warn}')
    return state
ip_ = {n: ip(n) for n in NAMES}
cols = [r[1] for r in db('v').execute('PRAGMA table_info(api_requests)')]; print(cols)
G = os.environ['G']; E2 = 'OTEL_EBPF_ENFORCE_SYS_CAPS: "true"'; L = os.environ.get('LATEST', 'v1.0.1')
if G == 'a': variant('priv'); variant('caps', caps=SIX, env=[E2])
if G == 'b': sh('sudo sysctl -w kernel.perf_event_paranoid=4'); variant('paranoid4', caps=SIX, env=[E2]); variant('unconfined', caps=SIX, opts=['apparmor:unconfined'], env=[E2])
if G == 'c': variant('latestpriv', image=L); variant('latestcaps', image=L, caps=SIX, env=[E2])
prop = 'OTEL_EBPF_BPF_CONTEXT_PROPAGATION: "all"'
if G == 'd': variant('propcaps', caps=SIX + ['NET_ADMIN'], env=[prop, E2]); variant('proppriv', env=[prop])
def cap(): return next(a for a in api('GET', '/agents') if a['id'] == aid).get('capabilities', {}).get('automaticTracing')
if G == 'e':
    print('without enforce', variant('fivecaps', caps=SIX[1:]), cap())
    print('with enforce', variant('fiveenforced', caps=SIX[1:], env=[E2])); time.sleep(90); print(sh('docker ps -a --filter name=everyup-ebpf'), cap())
    print(screen('text', f"/servers/{srv['id']}", 'ebpf-down')); print(screen('text', f"/servers/{srv['id']}/containers", 'ebpf-down-containers'))
if G == 'k':
    variant('priv'); variant('newpriv', image=L); variant('newsix', image=L, caps=SIX)
    if tuple(map(int, os.uname().release.split('.')[:2])) < (5, 15): variant('newseven', image=L, caps=SIX + ['SYS_RESOURCE']); variant('neweight', image=L, caps=SIX + ['SYS_RESOURCE', 'SYS_ADMIN'])
finish('ebpf-' + G)
