"""The real install command on a kernel the observer cannot run on (AlmaLinux 8), and on the oldest one it can (Debian 11)."""
from isolate_common import *
old = tuple(map(int, os.uname().release.split('.')[:2])) < (5, 8); print(os.uname().release, 'unsupported' if old else 'supported')
p = 'alpha'; os.makedirs(os.path.dirname(compose(p)), exist_ok=True)
open(compose(p), 'w').write('services:\n' + ''.join(f"  {n}:\n    image: node:24-alpine\n    command: ['node', '/app.js']\n    environment: {{ WHO: '{p}-{n}', LOG: '1' }}\n    volumes: ['{A}/app.js:/app.js:ro,z']\n" for n in ('api', 'web')))
sh(f'docker compose -f {compose(p)} up -d --quiet-pull', quiet=True)
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); aid = agent['id']
ps = lambda: sh("docker ps -a --filter label=com.docker.compose.service=everyup-ebpf --format '{{.Names}} {{.State}}'", quiet=True)
if old:  # left behind by an install command from before this change
    sh('docker run -d --name everyup-ebpf --restart unless-stopped --privileged --pid host --label com.docker.compose.project=everyup-agent --label com.docker.compose.service=everyup-ebpf otel/ebpf-instrument:v0.7.1', quiet=True); time.sleep(8); print('전:', ps())
o = install(agent)
if old:
    check('eBPF 컨테이너가 남지 않음', ps() == '', ps() or '없음'); check('이유와 대신 할 일을 출력', 'was not installed' in o and 'kernel 5.8' in o and '상세 수집' in o, o[o.find('Automatic API'):])
else: check('eBPF 컨테이너가 실행됨', ps() == 'everyup-ebpf running' and 'was not installed' not in o, ps())
time.sleep(70); cap = next(a for a in api('GET', '/agents') if a['id'] == aid)['capabilities']
check('화면이 받는 진단', cap['automaticTracing'].get('reason') == 'unsupported_kernel' if old else cap['automaticTracing']['state'] == 'available', cap)
st = api('GET', f'/agents/{aid}/setup-status'); sig = sorted({s['signal'] for s in st['signals']}); check('나머지 수집은 계속됨', {'uptime', 'logs', 'infrastructure'} <= set(sig) and st['configApplied'], (sig, st['configApplied']))
run = api('POST', f'/agents/{aid}/instrumentation-runs', {'project': p, 'keys': [f'{p}:api']})
o = otel('apply', p, f"--project={p} --report={aid}/{run['id']} api=node"); check('상세 수집 적용', 'active and verified' in o, o[-200:])
arrives('상세 수집으로 API 요청 수집', 'detail', (p,)); o = install(api('POST', f'/agents/{aid}/join-code'))
check('다시 설치해도 그대로', ps() == ('' if old else 'everyup-ebpf running'), ps() or '없음'); time.sleep(40); arrives('다시 설치한 뒤', 'again', (p,)); finish('rhel8')
