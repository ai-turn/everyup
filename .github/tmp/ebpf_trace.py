"""Do two apps that call each other end up in one trace? Go -> Go and Go -> Python, 20 calls each, per observer version and permissions."""
from lib import *
import http.client
A = HERE + '/apps'; C = '/opt/everyup-agent/compose.yaml'
SIX = ['BPF', 'DAC_READ_SEARCH', 'CHECKPOINT_RESTORE', 'PERFMON', 'NET_RAW', 'SYS_PTRACE']
os.makedirs('/tmp/a', exist_ok=True)
open('/tmp/a/main.go', 'w').write('''package main
import ("io"; "net/http"; "os")
func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if to := os.Getenv("NEXT"); to != "" {
			q, _ := http.NewRequestWithContext(r.Context(), "GET", "http://"+to+":8080"+r.URL.Path, nil)
			if s, err := http.DefaultClient.Do(q); err == nil { io.Copy(w, s.Body); s.Body.Close() } else { w.WriteHeader(502) }
			return
		}
		io.WriteString(w, r.Header.Get("traceparent"))
	})
	http.ListenAndServe(":8080", nil)
}''')
open('/tmp/a/app.py','w').write(open(A+'/app.py').read().replace("os.environ['WHO']", "(s.headers.get('traceparent') or '')"))
sh('docker run --rm -v /tmp/a:/o -e CGO_ENABLED=0 golang:1.27-alpine sh -c "cp /o/main.go /tmp/ && cd /tmp && go build -o /o/goapp main.go"', quiet=True)
go = lambda n: f"    image: alpine:3.23\n    command: ['/goapp']\n    environment: {{ NEXT: '{n}' }}\n    volumes: ['/tmp/a/goapp:/goapp:ro']\n"
py = f"    image: python:3.13-alpine\n    command: ['python', '/app.py']\n    environment: {{ WHO: 'x' }}\n    volumes: ['/tmp/a/app.py:/app.py:ro']\n"
os.makedirs('/tmp/p/t', exist_ok=True)
open('/tmp/p/t/compose.yaml', 'w').write('services:\n' + ''.join(f'  {n}:\n{b}' for n, b in {'gogo': go('goend'), 'goend': go(''), 'gopy': go('pyend'), 'pyend': py}.items()))
sh('docker compose up -d --quiet-pull', cwd='/tmp/p/t', quiet=True)
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); install(agent); aid = agent['id']
wait('containers', lambda: {'t/gogo', 't/goend', 't/gopy', 't/pyend'} <= set(containers(aid)), 120)
ip = lambda n: sh("docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' t-" + n + '-1', quiet=True)
base = sh(f'sudo cat {C}', quiet=True)
def variant(name, image, caps=None, prop=False):
    y = base.replace('ebpf-instrument:v0.7.1', 'ebpf-instrument:' + image)
    if caps: y = y.replace('    privileged: true\n', f'    cap_drop: [ALL]\n    cap_add: {json.dumps(caps)}\n')
    if prop: y = y.replace('      OTEL_EBPF_CONFIG_PATH:', '      OTEL_EBPF_BPF_CONTEXT_PROPAGATION: "headers"\n      OTEL_EBPF_CONFIG_PATH:')
    open('/tmp/v.yaml', 'w').write(y)
    for _ in range(8):
        o = sh(f'sudo cp /tmp/v.yaml {C}; cd /opt/everyup-agent && sudo docker compose up -d --force-recreate --no-deps everyup-ebpf && echo RECREATED', quiet=True, check=False)
        if 'RECREATED' in o: break
        print(f'recreate failed ({name}):', o[-300:]); time.sleep(5)
    time.sleep(35)
    got = {'gogo': 0, 'gopy': 0}
    for i in range(20):
        for n in got:
            c = http.client.HTTPConnection(ip(n), 8080, timeout=5); c.request('GET', f'/{n}-{name}-{i}'); got[n] += bool(c.getresponse().read()); c.close()
    for _ in range(9):
        time.sleep(10)
        rows = db('v').execute("SELECT service_name, path, trace_id FROM api_requests WHERE path LIKE ?", (f'%-{name}-%',)).fetchall()
        if len(rows) >= 80: break
    t = {(s, p): x for s, p, x in rows}
    linked = {pair: sum(1 for i in range(20) if t.get((f't/{pair}', f'/{pair}-{name}-{i}')) and t.get((f't/{pair}', f'/{pair}-{name}-{i}')) == t.get((f't/{end}', f'/{pair}-{name}-{i}'))) for pair, end in (('gogo', 'goend'), ('gopy', 'pyend'))}
    check(f'{name} {image} {caps or "privileged"} propagation={"headers" if prop else "default"}', None, f'요청 {len(rows)}/80, 같은 트레이스로 이어진 호출(20 중) {linked}, traceparent 헤더를 받은 호출 {got}')
for r in range(3): variant(f'old{r}', 'v0.7.1'); variant(f'new{r}', 'v1.0.1'); variant(f'newsix{r}', 'v1.0.1', SIX)
variant('newsixprop', 'v1.0.1', SIX + ['NET_ADMIN'], True)
finish('trace')
