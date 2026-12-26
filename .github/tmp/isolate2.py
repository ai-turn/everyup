from isolate_common import *
wait('web', up, 120); api('POST', '/auth/login', {'username': 'owner', 'password': 'rehearsal-pass-1'}); aid = json.load(open('/home/tester/aid')); time.sleep(60)
sh('docker ps; sudo ufw status | head -3'); check('서버를 다시 켠 뒤 eBPF 컨테이너가 실행 중', sh("docker inspect -f '{{.State.Status}}' everyup-ebpf", quiet=True) == 'running'); arrives('서버를 다시 켠 뒤', 'reboot'); names_ok('서버를 다시 켠 뒤 이름')
for p in PS: otel('verify', p)
o = otel('rollback', 'zeta'); print({p: nets(p + '-api-1') for p in PS})
o = otel('remove', 'alpha'); otel('remove', 'zeta'); left = sh("docker network ls --format '{{.Name}}'", quiet=True).split()
check('해제하면 네트워크가 정리됨', not [x for x in left if x.startswith('everyup-app-')], left); check('해제하면 파일이 정리됨', not [f for p in PS for f in os.listdir(os.path.dirname(compose(p))) if f != 'compose.yaml'], [os.listdir(os.path.dirname(compose(p))) for p in PS])
names_ok('해제한 뒤 이름'); print({p: nets(p + '-api-1') for p in PS}, nets('everyup-agent')); time.sleep(45); arrives('해제한 뒤에는 eBPF로 수집', 'removed', src='ebpf', wait_s=150)
print(sh('docker logs everyup-agent 2>&1 | grep -v "dropped ebpf" | tail -30', quiet=True)); finish('isolate2')
