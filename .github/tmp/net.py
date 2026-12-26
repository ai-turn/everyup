# SUITE net-host: the runner itself (Azure), the package and then Docker. SUITE net-vm: a VM with two adapters: bond, then VLAN and bridge on top.
import re
from common import *
import common
SUDO = 'sudo '
def ssh(c, check=True): return local("ssh -i /tmp/k -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ops@192.168.77.2 " + "'" + c.replace("'", "'\\''") + "'", check)
VM = 'vm' in SUITE; run = (lambda c, check=True: ssh(c, check)[1]) if VM else (lambda c, check=True: local(c, check)[1])
def boot():
    local('sudo apt-get -qq update; sudo apt-get -qq -y install qemu-system-x86 qemu-utils cloud-image-utils >/dev/null 2>&1; ssh-keygen -q -t ed25519 -N "" -f /tmp/k; curl -fsSL -o /tmp/d.img https://cloud-images.ubuntu.com/minimal/releases/noble/release/ubuntu-24.04-minimal-cloudimg-amd64.img; qemu-img resize -q /tmp/d.img 8G')
    local('sudo sh -c "ip link add hb type bridge; ip addr add 192.168.77.1/24 dev hb; ip link set hb up; for t in t0 t1; do ip tuntap add \\$t mode tap; ip link set \\$t master hb up; done; sysctl -qw net.ipv4.ip_forward=1; iptables -t nat -A POSTROUTING -s 192.168.77.0/24 -j MASQUERADE; iptables -I FORWARD -i hb -j ACCEPT; iptables -I FORWARD -o hb -j ACCEPT"')
    key = open('/tmp/k.pub').read().strip()
    open('/tmp/user', 'w').write(f'#cloud-config\nusers:\n  - name: ops\n    sudo: ALL=(ALL) NOPASSWD:ALL\n    shell: /bin/bash\n    ssh_authorized_keys: ["{key}"]\n')
    open('/tmp/meta', 'w').write('instance-id: a\nlocal-hostname: bonded\n')
    open('/tmp/netcfg', 'w').write('version: 2\nethernets:\n  a: {match: {macaddress: "52:54:00:00:00:01"}, set-name: nic0}\n  b: {match: {macaddress: "52:54:00:00:00:02"}, set-name: nic1}\nbonds:\n  bond0:\n    interfaces: [a, b]\n    parameters: {mode: active-backup, mii-monitor-interval: 100}\n    addresses: [192.168.77.2/24]\n    routes: [{to: default, via: 192.168.77.1}]\n    nameservers: {addresses: [8.8.8.8]}\n')
    local('cloud-localds --network-config=/tmp/netcfg /tmp/seed.img /tmp/user /tmp/meta')
    subprocess.Popen('sudo qemu-system-x86_64 -enable-kvm -cpu host -smp 2 -m 2048 -display none -serial file:/tmp/serial.txt -drive file=/tmp/d.img,if=virtio -drive file=/tmp/seed.img,if=virtio,format=raw ' + ' '.join(f'-netdev tap,id=n{i},ifname=t{i},script=no,downscript=no -device virtio-net-pci,netdev=n{i},mac=52:54:00:00:00:0{i+1}' for i in (0, 1)), shell=True)
    assert wait(lambda: ssh('systemctl is-system-running --wait; command -v curl', False)[1].endswith('curl'), 240), open('/tmp/serial.txt').read()[-1500:]
def counters():
    return {l.split(':')[0].strip(): [int(l.split(':')[1].split()[i]) for i in (0, 8)] for l in run('cat /proc/net/dev').splitlines()[2:]}
def measure(title, res, load, secs=65):
    points = lambda: [dict(netIn=i, netOut=o) for i, o in __import__('sqlite3').connect('/tmp/web/everyup.db').execute('SELECT net_in, net_out FROM system_metrics WHERE host_id = ? ORDER BY id', (res['id'],))]
    subprocess.Popen(load, shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(36); n = len(points()); a, t = counters(), time.time(); time.sleep(secs); b, d = counters(), time.time() - t; pts = points()[n:][-2:]
    rate = {k: [round((b[k][i] - a[k][i]) / 1048576 / d, 2) for i in (0, 1)] for k in b if k in a and k != 'lo'}; total = sum(v[0] for v in rate.values()); web = [p['netIn'] for p in pts]
    print(title, 'per interface', {k: v for k, v in rate.items() if sum(v) > .01}, 'added up', round(total, 2), 'web', web, 'web out', [p['netOut'] for p in pts])
    # What really came in is about 5 MiB/s: curl's limit, plus headers.
    check(f'{title}: counted once', len(web) == 2 and all(4.4 < w < 6 for w in web), f'sent 5 MB/s, web {web}, all interfaces added up {total:.2f}')
def infra(name):
    s = api('POST', '/servers', {'name': name}); r = api('POST', '/infrastructure-resources', {'name': name, 'serverId': s['id']}); print('::add-mask::' + r['apiKey']); return r
def install(res, base):
    c = ui_command('linuxInstallCommand', base, res['apiKey'])
    if VM: subprocess.run("ssh -i /tmp/k -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ops@192.168.77.2 'cat > /tmp/pasted'", shell=True, input=c + '\n', text=True, check=True); code, t = ssh('bash /tmp/pasted', False)
    else: open('/tmp/pasted', 'w').write(c + '\n'); code, t = local('bash /tmp/pasted', False)
    print('\n'.join(l.split('\r')[-1] for l in t.splitlines())[-1200:]); check('installed', code == 0)
    print(run('sudo -u otelcol-contrib sh -c "ls -d /sys/class/net/*/device /sys/class/net/*/master /sys/class/net/*/master/device /sys/class/net/*/bridge /sys/class/net/*/tun_flags /sys/class/net/*/lower_* 2>/dev/null"', False))
    print('service log', run("sudo journalctl -u otelcol-contrib --no-pager -o cat | grep -P '\\t(warn|error)\\t'", False)[:1500])
URL = 'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v0.167.0/otelcol-contrib_0.167.0_linux_arm64.deb'
try:
    web_start(); api('POST', '/auth/setup', {'username': 'owner', 'password': 'linux-pass-1'})
    if VM:
        boot(); print(run('ip -br addr; cat /proc/net/bonding/bond0 | head -12; ls -l /sys/class/net')); local('head -c 1G /dev/zero > /tmp/big; cd /tmp && (python3 -m http.server 8088 >/dev/null 2>&1 &)'); res = infra('bonded'); install(res, 'http://192.168.77.1:3001')
        load = "ssh -i /tmp/k -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null ops@192.168.77.2 'timeout 115 curl -s --limit-rate 5M -o /dev/null http://192.168.77.1:8088/big'"
        measure('bond of two adapters', res, load)
        # A bridge over the bond, as for virtual machines, and a VLAN on it, both made after EveryUp was connected.
        run('''sudo sh -c "ip link add br0 type bridge; ip link set br0 up; ip addr flush dev bond0; ip link set bond0 master br0; ip addr add 192.168.77.2/24 dev br0; ip route add default via 192.168.77.1; ip link add link br0 name br0.10 type vlan id 10; ip addr add 192.168.78.2/24 dev br0.10; ip link set br0.10 up"''', False); local('sudo sh -c "ip link add link hb name hb.10 type vlan id 10; ip addr add 192.168.78.1/24 dev hb.10; ip link set hb.10 up"'); time.sleep(10); print(run('ip -br addr'))
        measure('bond, bridge and VLAN added later', res, load.replace('192.168.77.1:8088', '192.168.78.1:8088'))
    else:
        print(run('ip -br link; ls -l /sys/class/net; ls -d /sys/class/net/*/master /sys/class/net/*/lower_* 2>/dev/null; uname -r', False)); res = infra('azure'); install(res, BASE)
        measure('Azure runner', res, f"timeout 115 sh -c 'while :; do curl -sL --limit-rate 5M -o /dev/null {URL}; done'")
        docker = infra('docker'); os.makedirs('/tmp/dc', exist_ok=True); text = ui_command('dockerCollectorConfig', BASE + '/api/v1/otlp', docker['apiKey']); open('/tmp/dc/otelcol-contrib.yaml', 'w').write(text); os.chmod('/tmp/dc/otelcol-contrib.yaml', 0o644)
        js = f"import({json.dumps('file://' + REPO + '/web/frontend/src/features/infrastructure/collectorCommands.ts')}).then(m => console.log(m.DOCKER_RUN_COMMAND))"; open('/tmp/dc/run.sh', 'w').write(subprocess.check_output(['node', '--experimental-strip-types', '--no-warnings', '-e', js], text=True)); print(local('cd /tmp/dc && bash run.sh', False)[1][-300:]); time.sleep(6); print(local('docker logs everyup-collector 2>&1 | tail -5', False)[1])
        measure('Docker, a container downloads', docker, f"docker run --rm curlimages/curl sh -c 'timeout 115 sh -c \"while :; do curl -sL --limit-rate 5M -o /dev/null {URL}; done\"'")
        print('## what the Docker Collector reads'); print(local("docker run --rm -v /:/hostfs:ro alpine sh -c 'echo self; cat /hostfs/proc/net/dev; echo one; cat /hostfs/proc/1/net/dev; ls /hostfs/sys/class/net'", False)[1])
        print(local("docker run --rm --pid host -v /:/hostfs:ro alpine sh -c 'echo self, pid host; cat /hostfs/proc/net/dev'", False)[1])
except BaseException as e: import traceback; traceback.print_exc(); check('ran to the end', False, e)
print('===== RESULTS'); [print('[OK]' if ok else '[FAIL]', n) for ok, n in RESULTS]; sys.stdout.flush(); os._exit(any(not ok for ok, _ in RESULTS))
