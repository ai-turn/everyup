"""Two projects, one before and one after "everyup" in the alphabet, with the same service names."""
from isolate_common import *
sh('sudo ufw allow 22/tcp; sudo ufw --force enable; sudo ufw status verbose')
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); aid = agent['id']
def svc(p, n, net): return f"  {n}:\n    image: node:24-alpine\n    restart: unless-stopped\n    command: ['node', '/app.js']\n    environment: {{ WHO: '{p}-{n}', LOG: '1' }}\n    volumes: ['{A}/app.js:/app.js:ro']\n{net}"
for p, net, tail in (('alpha', '', ''), ('zeta', '    networks: [default, back]\n', 'networks:\n  back: {}\n')):
    os.makedirs(os.path.dirname(compose(p)), exist_ok=True)
    open(compose(p), 'w').write('services:\n' + ''.join(svc(p, n, net) for n in ('api', 'web', 'db')) + tail); sh(f'docker compose -f {compose(p)} up -d --quiet-pull', quiet=True)
install(agent); time.sleep(60); before = {p: (route(p), outside(p)) for p in PS}; print(before); names_ok('적용하기 전')
arrives('수집을 켠 직후의 첫 묶음이 한 번만 집계됨(access log와 eBPF)', 'first', src='ebpf')
# The way main applies it today.
old = lambda p: sh(f"sudo EVERYUP_AGENT_IMAGE=aiturn/everyup-agent:rehearsal sh {HERE}/otel-old.sh apply {compose(p)} api=node web=node", check=False)
old('alpha'); old('zeta'); print('옛 방식', {p: {n: sorted({call(p, f'http://{n}:8080/') for _ in range(12)}) for n in ('api', 'db')} for p in PS}, {p: nets(p + '-api-1') for p in PS}, {p: (route(p), outside(p)) for p in PS})
sh('docker rm -f everyup-agent', quiet=True); install(api('POST', f'/agents/{aid}/join-code')); time.sleep(50)
hit('legacy'); time.sleep(60); r = rows('legacy'); check('옛 방식으로 적용한 앱도 Collector를 바꾼 뒤 데이터가 옴', any(x[1] == 'app' for x in r), r)
def apply(p, *services):
    run = api('POST', f'/agents/{aid}/instrumentation-runs', {'project': p, 'keys': [f'{p}:{s}' for s in services]})
    print(otel('plan', p, f"--project={p} " + ' '.join(f'{s}=node' for s in services)))
    o = otel('apply', p, f"--project={p} --report={aid}/{run['id']} " + ' '.join(f'{s}=node' for s in services)); check(f'{p} {services} 적용', 'active and verified' in o, o[-160:])
# One service at a time: the other one's old block moves along.
apply('alpha', 'api'); sh(f"sudo cat {os.path.dirname(compose('alpha'))}/docker-compose.everyup.yml"); apply('alpha', 'web'); apply('zeta', 'api', 'web')
arrives('상세 수집을 켠 직후의 첫 묶음이 한 번만 집계됨(eBPF와 앱)', 'fresh')
names_ok('적용한 뒤 http://api와 http://db가 자기 프로젝트로'); n = {c: nets(c) for c in ('alpha-api-1', 'zeta-api-1', 'alpha-db-1', 'everyup-agent', 'everyup-ebpf')}
check('앱은 자기 네트워크와 자기 프로젝트의 수집 네트워크에만', set(n['alpha-api-1']) == {'alpha_default', 'everyup-app-alpha'} and set(n['zeta-api-1']) == {'zeta_default', 'zeta_back', 'everyup-app-zeta'}, n)
after = {p: (route(p), outside(p)) for p in PS}; check('앱의 기본 경로와 외부 통신이 그대로', all(before[p][0].split()[2].rsplit('.', 1)[0] == after[p][0].split()[2].rsplit('.', 1)[0] and after[p][1] == before[p][1] for p in PS), (before, after))
check('4318 포트가 밖으로 열리지 않음', not sh("sudo ss -ltnH | grep ':4318 '", quiet=True, check=False) and '4318->' not in sh('docker ps', quiet=True), sh('docker port everyup-agent', quiet=True, check=False) or '없음')
sh('docker rm -f everyup-agent', quiet=True); install(api('POST', f'/agents/{aid}/join-code')); time.sleep(45); arrives('Collector를 다시 만든 뒤', 'recreated')
for p in PS: sh(f'cd {os.path.dirname(compose(p))} && sudo docker compose -f compose.yaml -f docker-compose.everyup.yml down && sudo docker compose -f compose.yaml -f docker-compose.everyup.yml up -d')
time.sleep(3); arrives('앱을 down, up 한 뒤', 'downup'); names_ok('앱을 down, up 한 뒤 이름')
json.dump(aid, open('/home/tester/aid', 'w')); finish('isolate')
