"""The real install command run again over an observer that has to be replaced, several times."""
from lib import *
C = '/opt/everyup-agent/compose.yaml'
print(sh('uname -r', quiet=True)); sh('docker run -d --name web1 nginx:alpine', quiet=True)
start_web(); srv = server('docker-host'); agent = create_collector(srv, 'all-in-one'); aid = agent['id']; install(agent)
image = 'v0.7.1'
for i in range(8):
    time.sleep(25)
    # an observer with other settings is running, as after an upgrade; stopping it is what fails
    sh(f"sudo sed -i 's/everyup.source=ebpf\"/everyup.source=ebpf,round={i}\"/' {C}", quiet=True)
    for _ in range(6):
        o = sh('cd /opt/everyup-agent && sudo docker compose up -d && [ -z "$(sudo docker compose ps -aq --status created)" ] && echo OK', quiet=True, check=False)
        if o.endswith('OK') or 'ebpf Started' in o: break
        print('시험 준비 중 오류:', o[-250:]); time.sleep(5)
    time.sleep(25)
    o = install(api('POST', f'/agents/{aid}/join-code')); s = sh("docker ps -a --filter name=everyup-ebpf --format '{{.Names}} {{.State}}'", quiet=True)
    check(f'설치 명령 다시 실행 {i}', s == 'everyup-ebpf running' and 'installation complete' in o, f"{s} | 다시 시도 {o.count('Trying again')}번, zombie {o.count('is zombie')}번")
ip = sh("docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' web1", quiet=True); time.sleep(40)
for _ in range(10): sh(f'curl -s http://{ip}/after', quiet=True)
r, t = wait('spans', lambda: [x for x in db('q').execute("SELECT r.service_name, COUNT(*) FROM api_requests r JOIN spans s ON s.trace_id=r.trace_id AND s.span_id=r.span_id WHERE r.path='/after' AND CAST(s.resource AS TEXT) LIKE '%\"ebpf\"%' GROUP BY 1") if x[1] >= 10], 100, 8)
check('다시 설치한 뒤에도 eBPF로 수집', r, r)
finish('recreate')
