"""Projects shop and blog with one `api` each: every signal must stay with its own container."""
from lib import *
A = HERE + '/apps'
start_web(); channel(); srv = server('docker-host'); agent = create_collector(srv, 'basic'); aid = agent['id']
for p in ('shop', 'blog'):
    os.makedirs(f'/tmp/p/{p}', exist_ok=True)
    s = lambda n, log: f"  {n}:\n    image: node:24-alpine\n    command: ['node', '/app.js']\n    cpus: 0.2\n    environment: {{ WHO: '{p}-{n}'{log} }}\n    volumes: ['{A}/app.js:/app.js:ro']\n"
    open(f'/tmp/p/{p}/compose.yaml', 'w').write('services:\n' + s('api', ", LOG: '1'") + s('web', '')); sh('docker compose up -d --quiet-pull', cwd=f'/tmp/p/{p}', quiet=True)
NAMES = ['shop/api', 'blog/api']
def ip(c): return sh("docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' " + c, quiet=True).split()[0]
def get(c, path): return sh(f'curl -s -m 5 http://{ip(c)}:8080{path}', quiet=True, check=False)
def hit(tag, n=5):
    for _ in range(n): get('shop-api-1', f'/shop-{tag}'); get('blog-api-1', f'/blog-{tag}')
def table(q): return db('q').execute(q).fetchall()
def reqs(tag): return table(f"SELECT service_name, path, status_code, COUNT(*), SUM(duration_ms > 0) FROM api_requests WHERE path LIKE '%-{tag}' GROUP BY 1,2,3 ORDER BY 1")
def own(rows): return [(r[0], r[1].split('-')[0][1:] + '/api') for r in rows]
def separate(step, rows, n=5): check(step, sorted(r[0] for r in rows) == ['blog/api', 'shop/api'] and all(a == b for a, b in own(rows)) and all(r[3] == n for r in rows), rows)

install(agent); wait('containers', lambda: set(NAMES) <= set(containers(aid)), 120); print({k: v['key'] for k, v in containers(aid).items()})
v = next(a for a in api('GET', '/agents') if a['id'] == aid)['version']; check('Collector가 빌드한 버전을 보고', v == '0.0.0-rehearsal', v)
try: api('POST', f'/agents/{aid}/instrumentation-runs', {'project': 'shop', 'keys': ['shop:api']}); check('기본 범위에서 상세 수집 요청을 거절', False)
except RuntimeError as e: check('기본 범위에서 상세 수집 요청을 거절', 'TELEMETRY' in str(e), e)
before = sh('docker inspect -f "{{.Id}}" shop-api-1', quiet=True)
r = sh('sudo everyup-otel apply /tmp/p/shop/compose.yaml api=node', check=False); check('기본 범위에서 everyup-otel이 아무것도 바꾸지 않고 멈춤', 'does not receive app data' in r and before == sh('docker inspect -f "{{.Id}}" shop-api-1', quiet=True) and not os.path.exists('/tmp/p/shop/docker-compose.everyup.yml'), r[-300:])
print(screen('text', f"/servers/{srv['id']}/containers", 'basic-containers')[:2500])

rule = api('POST', '/alert-rules', {'name': 'error 로그', 'type': 'log', 'metric': 'log_level', 'operator': 'gte', 'threshold': 4, 'severity': 'critical'})
def scope(kind, caps):
    api('PUT', f'/agents/{aid}/profile', {'kind': kind, 'capabilities': caps}); install(api('POST', f'/agents/{aid}/join-code')); time.sleep(45)
scope('custom', ['uptime', 'logs']); hit('access'); n = len(hooks()); get('blog-api-1', '/error'); h, _ = wait_hook('database is down', timeout=90, since=n)
check('blog/api의 오류 로그 알림에 그 컨테이너 이름', bool(h) and '"name": "blog/api"' in json.dumps(h['body'], ensure_ascii=False) and 'shop' not in json.dumps(h['body']), h and h['body']); time.sleep(35)
logs = table("SELECT service_name, SUM(message LIKE '%shop-%'), SUM(message LIKE '%blog-%'), COUNT(*) FROM logs WHERE service_name LIKE '%api' GROUP BY 1 ORDER BY 1"); check('로그가 자기 컨테이너에만', [r[0] for r in logs] == ['blog/api', 'shop/api'] and logs[0][1] == 0 and logs[1][2] == 0 and logs[0][2] and logs[1][1], logs)
separate('access log로 얻은 API 요청', reqs('access'))
scope('all-in-one', []); hit('ebpf0'); time.sleep(30); print('eBPF 첫 묶음', reqs('ebpf0')); hit('ebpf'); time.sleep(30); r = reqs('ebpf'); separate('eBPF로 얻은 API 요청(응답 시간 있음)', r); check('eBPF 요청에 응답 시간', all(x[4] == x[3] for x in r), r)
print('적용 전 peer', {p: get(f'{p}-web-1', '/peer') for p in ('shop', 'blog')})
for p in ('shop', 'blog'):
    run = api('POST', f'/agents/{aid}/instrumentation-runs', {'project': p, 'keys': [f'{p}:api', f'{p}:web']}); o = sh(f"sudo everyup-otel apply /tmp/p/{p}/compose.yaml --project={p} --report={aid}/{run['id']} api=node web=node", check=False, quiet=True)
    check(f'{p} 상세 수집 적용', 'active and verified' in o, o[-200:])
time.sleep(40); hit('otel0'); time.sleep(75); print('상세 수집 첫 묶음', reqs('otel0')); hit('otel'); time.sleep(75); separate('상세 수집을 적용한 앱의 요청', reqs('otel'))
env = sh("docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' blog-api-1 | grep OTEL_SERVICE_NAME", quiet=True); check('OTEL_SERVICE_NAME', env == 'OTEL_SERVICE_NAME=blog/api', env)
peer = {p: [get(f'{p}-web-1', '/peer') for _ in range(6)] for p in ('shop', 'blog')}; check('적용한 뒤에도 http://api가 자기 프로젝트의 api', all(set(v) == {f'{p}-api'} for p, v in peer.items()), peer)
m = table("SELECT service_name, metric_name, COUNT(*) FROM otel_metrics GROUP BY 1,2 ORDER BY 1,2"); print(m); names = {r[0] for r in m}; check('메트릭이 자기 컨테이너에만', set(NAMES) <= names and 'api' not in names, sorted(names))
sig = [(r['signals']) for r in [api('GET', f'/agents/{aid}/instrumentation-runs/latest')]]; check('적용 결과 화면이 새 데이터를 확인', bool(sig[0]), sig)
print(screen('text', f"/servers/{srv['id']}/containers/{urllib.parse.quote('blog:api')}", 'blog-api')[:1500]); screen('shot', f"/servers/{srv['id']}/containers", 'containers'); print(screen('text', f"/servers/{srv['id']}", 'overview')[:2500]); finish('names')
