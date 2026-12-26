# What the Docker Collector says about the server against what the server says about itself.
# SUITE host-main: published image, then this branch, hidepid, unreadable /sys, a VM running. host-rootless: Docker without root.
import sqlite3, re
from common import *
ROOTLESS = 'rootless' in SUITE; IMG = 'everyup-agent:branch'
URL = 'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v0.167.0/otelcol-contrib_0.167.0_linux_arm64.deb'
def rows(aid):
    db = sqlite3.connect('file:/tmp/web/everyup.db?mode=ro', uri=True, timeout=20)
    try: return db.execute('SELECT cpu_usage, mem_total, mem_used, mem_usage, disk_total, disk_used, disk_usage, net_in, net_out, id FROM system_metrics WHERE host_id = ? ORDER BY id', (aid,)).fetchall()
    finally: db.close()
def dev(): return {l.split(':')[0].strip(): [int(l.split(':')[1].split()[i]) for i in (0, 8)] for l in open('/proc/net/dev').read().splitlines()[2:]}
def hardware(): return [n for n in os.listdir('/sys/class/net') if os.path.exists(f'/sys/class/net/{n}/device') and not os.path.exists(f'/sys/class/net/{n}/master/device')]
def compare(title, aid, network=True, judge=True):
    time.sleep(33); n = len(rows(aid)); a, t = dev(), time.time(); cpu = local('LC_ALL=C mpstat 62 1 | tail -1')[1].split(); b, d = dev(), time.time() - t
    head = local('LC_ALL=C mpstat 1 1 | grep %idle | tail -1')[1].split(); at = {k: float(cpu[-len(head) + 0 + head.index(k)]) for k in ('%iowait', '%idle')} if len(head) == len(cpu) else dict(zip(('%iowait', '%idle'), (float(cpu[5]), float(cpu[-1]))))
    got = rows(aid)[n:]; got = got[-2:]
    mem = {l.split(':')[0]: int(l.split()[1]) / 1048576 for l in open('/proc/meminfo')}; size, used, pct = local('df -B1 --output=size,used,pcent / | tail -1')[1].split()
    rate = [round(sum(b[i][k] - a[i][k] for i in hardware()) / 1048576 / d, 3) for k in (0, 1)]; mean = lambda i: None if not got or any(r[i] is None for r in got) else round(sum(r[i] for r in got) / len(got), 3)
    host = [100 - at['%idle'] - at['%iowait'], mem['MemTotal'], mem['MemTotal'] - mem['MemAvailable'], 100 - 100 * mem['MemAvailable'] / mem['MemTotal'], int(size) / 2**30, int(used) / 2**30, float(pct.rstrip('%')), *rate]
    names = ['CPU %', 'memory total GiB', 'memory used GiB', 'memory %', 'disk total GiB', 'disk used GiB', 'disk %', 'received MiB/s', 'sent MiB/s']; tol = [4, .05, .4, 3, .1, .5, 1.1, .5, .1]
    for i, name in enumerate(names):
        v = mean(i); ok = v is not None and abs(v - host[i]) <= tol[i] if network or i < 7 else v is None
        print(f'CMP | {title} | {name} | server {host[i]:.3f} | EveryUp {v}'); judge and check(f'{title}: {name}', ok, f'server {host[i]:.3f}, EveryUp {v}, rows {len(got)}')
def load(secs, net=True):
    subprocess.Popen(f'timeout {secs} stress-ng --cpu 2 --cpu-load 50 -q', shell=True)
    if net: subprocess.Popen(f"timeout {secs} sudo docker run --rm curlimages/curl sh -c 'timeout {secs} sh -c \"while :; do curl -sL --limit-rate 5M -o /dev/null {URL}; done\"' >/dev/null 2>&1", shell=True)
def create(name): return api('POST', '/agents', {'name': name, 'profile': {'kind': 'all'}} if False else {'name': name})
F = '/opt/everyup-agent/compose.yaml'
def up(): print(local(f'cd /opt/everyup-agent && sudo docker compose --env-file .env -f {F} up -d 2>&1 | tail -5; sleep 3; sudo docker logs everyup-agent 2>&1 | tail -5', False)[1])
def main():
    local('sudo apt-get -qq update; sudo apt-get -qq -y install sysstat stress-ng >/dev/null 2>&1'); web_start(); api('POST', '/auth/setup', {'username': 'owner', 'password': 'linux-pass-1'})
    local('sudo docker build -q -t ' + IMG + ' ' + REPO + '/agent'); agent = create('docker-1'); print(local('ip -br link; ls /sys/class/net; grep " /proc " /proc/mounts')[1])
    code, t = local(f"curl -fsSL '{BASE}/api/v1/agents/install.sh' | sudo sh -s -- '{BASE}' '{agent['joinCode']}'", False); print(t[-1500:]); check('installed', code == 0)
    local('sudo docker rm -f everyup-ebpf', False)
    if ROOTLESS: return rootless(agent)
    load(100); compare('published image', agent['id'], judge=False)
    local(f'sudo sed -i "s#aiturn/everyup-agent:latest#{IMG}#" {F}'); n = len(rows(agent['id'])); up(); local('sudo docker rm -f everyup-ebpf', False)
    print(local('sudo docker inspect everyup-agent --format "{{.Config.Image}} user={{.Config.User}} privileged={{.HostConfig.Privileged}} net={{.HostConfig.NetworkMode}} pid={{.HostConfig.PidMode}} binds={{.HostConfig.Binds}} caps={{.HostConfig.CapAdd}}"')[1])
    load(100); time.sleep(4); first = wait(lambda: rows(agent['id'])[n:], 40); print('first row after the start', first[0]); check('the first row is measured, not 0', first[0][0] > 0 and first[0][7] is not None, first[0]); compare('this branch', agent['id'])
    local('sudo mount -o remount,hidepid=2 /proc'); local('sudo docker restart everyup-agent'); load(100); print('hidepid', local('sudo docker exec everyup-agent sh -c "ls -d /hostfs/proc/1; grep proc /proc/mounts | head -3"', False)[1]); compare('hidepid=2', agent['id']); local('sudo mount -o remount,hidepid=0 /proc')
    local('sudo modprobe kvm_amd || sudo modprobe kvm_intel', False); subprocess.Popen('sudo timeout 100 stress-ng --kvm 1 -q', shell=True); subprocess.Popen(f"timeout 100 sudo docker run --rm curlimages/curl sh -c 'timeout 100 curl -sL --limit-rate 1M -o /dev/null {URL}'", shell=True, stdout=subprocess.DEVNULL); print('guest time', local('head -1 /proc/stat; sleep 5; head -1 /proc/stat')[1]); compare('a VM is running', agent['id'])
    local(f"cd /opt/everyup-agent && printf 'services:\\n  everyup-agent:\\n    volumes:\\n      - type: tmpfs\\n        target: /hostfs/sys\\n' | sudo tee mask.yaml && sudo docker compose --env-file .env -f {F} -f mask.yaml up -d everyup-agent"); compare('/sys cannot be read', agent['id'], network=False)
    info = api('GET', f"/hosts/{agent['id']}/system/info"); check('the screen gets no 0', info['network'] == {'in': None, 'out': None}, info['network'])
def rootless(agent):
    env = 'export XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus PATH=/usr/bin:/sbin:/usr/sbin:$PATH DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock; '
    print(local('sudo docker save ' + IMG + ' -o /tmp/a.tar; sudo chmod 644 /tmp/a.tar; sudo docker rm -f everyup-agent; sudo apt-get -y install docker-ce-rootless-extras uidmap dbus-user-session slirp4netns 2>&1 | tail -2; sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0; sudo loginctl enable-linger $(id -un); sleep 3; ' + env + 'dockerd-rootless-setuptool.sh install --force 2>&1 | tail -15; docker info 2>&1 | grep -i -A3 "security\\|rootless"; docker load -i /tmp/a.tar', False)[1])
    key = re.search(r'EVERYUP_AGENT_API_KEY: "(.*?)"', local(f'sudo cat {F}')[1])[1]; print('::add-mask::' + key)
    print(local(env + f"docker run -d --name everyup-agent -e EVERYUP_WEB_SYNC_ENABLED=true -e EVERYUP_WEB_BASE_URL={BASE} -e EVERYUP_AGENT_API_KEY={key} -e EVERYUP_DOCKER_DISCOVERY_ENABLED=false -v /:/hostfs:ro {IMG} 2>&1; sleep 4; docker logs everyup-agent 2>&1 | tail -5; docker exec everyup-agent sh -c 'ls /hostfs/sys/class/net; cat /hostfs/proc/net/dev'", False)[1])
    subprocess.Popen(f"timeout 100 sh -c 'while :; do curl -sL --limit-rate 5M -o /dev/null {URL}; done'", shell=True); load(100, net=False); compare('rootless Docker', agent['id'])
try: main()
except BaseException as e: import traceback; traceback.print_exc(); check('ran to the end', False, e)
print('===== RESULTS'); [print('[OK]' if ok else '[FAIL]', n) for ok, n in RESULTS]; sys.stdout.flush(); os._exit(any(not ok for ok, _ in RESULTS))
