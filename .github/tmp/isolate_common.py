from lib import *
A = HERE + '/apps'; PS = ('alpha', 'zeta')
def rows(tag, svc=None): return db('q').execute(f"SELECT r.service_name, CASE WHEN CAST(s.attributes AS TEXT) LIKE '%access_log%' THEN 'log' WHEN CAST(s.resource AS TEXT) LIKE '%\"ebpf\"%' THEN 'ebpf' ELSE 'app' END src, COUNT(*) FROM api_requests r JOIN spans s ON s.trace_id=r.trace_id AND s.span_id=r.span_id WHERE r.path LIKE '%-{tag}' GROUP BY 1,2 ORDER BY 1,2").fetchall()
def call(p, url): return sh(f'docker exec {p}-web-1 wget -qO- -T 3 {url} 2>&1', quiet=True, check=False)
def hit(tag, ps=PS, n=5):
    for _ in range(n):
        for p in ps: call(p, f'http://api:8080/{p}-{tag}')
def arrives(step, tag, ps=PS, src='app', wait_s=120):
    hit(tag, ps); want = [(f'{p}/api', src, 5) for p in sorted(ps)]
    got = None; t = time.time()
    while time.time() - t < wait_s:
        time.sleep(10); got = rows(tag)
        if got == want: break
    took = round(time.time() - t); time.sleep(30); got = rows(tag)
    check(step, got == want, f'{got} ({took}초)')
def names_ok(step, ps=PS):
    r = {p: {n: sorted({call(p, f'http://{n}:8080/') for _ in range(12)}) for n in ('api', 'db')} for p in ps}
    check(step, all(r[p][n] == [f'{p}-{n}'] for p in ps for n in ('api', 'db')), r)
def nets(c): return sh("docker inspect -f '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' " + c, quiet=True, check=False).split()
def route(p): return sh(f'docker exec {p}-web-1 ip route', quiet=True).splitlines()[0].split(' dev ')[0]
def outside(p): return call(p, 'http://detectportal.firefox.com/success.txt')
def compose(p): return f'/tmp/p/{p}/compose.yaml' if False else f'/home/tester/p/{p}/compose.yaml'
def otel(cmd, p, extra=''): return sh(f'sudo everyup-otel {cmd} {compose(p)} {extra}', check=False)
