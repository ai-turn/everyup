"""Five requests per batch, after warm-up: do they arrive once, and how late?"""
from lib import *
A = HERE + '/apps'
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); aid = agent['id']
os.makedirs('/tmp/p/shop', exist_ok=True)
s = lambda n, log: f"  {n}:\n    image: node:24-alpine\n    command: ['node', '/app.js']\n    environment: {{ WHO: 'shop-{n}'{log} }}\n    volumes: ['{A}/app.js:/app.js:ro']\n"
open('/tmp/p/shop/compose.yaml', 'w').write('services:\n' + s('logged', ", LOG: '1'") + s('silent', '')); sh('docker compose up -d --quiet-pull', cwd='/tmp/p/shop', quiet=True)
def ip(c): return sh("docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' " + c, quiet=True).split()[0]
install(agent); time.sleep(50)
def rows(tag): return db('q').execute(f"SELECT service_name, COUNT(*), SUM(duration_ms > 0) FROM api_requests WHERE path LIKE '%-{tag}' GROUP BY 1 ORDER BY 1").fetchall()
for i in range(4):
    for _ in range(5):
        for n in ('logged', 'silent'): sh(f"curl -s -m 5 http://{ip(f'shop-{n}-1')}:8080/x-b{i}", quiet=True, check=False)
    t = time.time()
    for w in (10, 30, 60, 90) if i else (10, 30): time.sleep(max(0, t + w - time.time())); print(f'묶음 {i}, {w}초 뒤', rows(f'b{i}'), flush=True)
for i in range(4): print('마지막', i, rows(f'b{i}'))
print(sh('docker logs everyup-ebpf 2>&1 | tail -40', check=False)); print(sh('docker logs everyup-agent 2>&1 | tail -40', check=False))
finish('steady')
