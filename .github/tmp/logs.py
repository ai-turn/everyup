import re, sqlite3, collections, threading
from common import *
setup()
server = api('POST', '/servers', {'name': 'linux-1'})
def app(name):
    a = api('POST', '/observed-services', {'name': name, 'serverId': server['id'], 'signals': ['logs']}); print('::add-mask::' + a['apiKey']); return a
def cmd(a, kind, *names): return ui_command('linuxInstallCommand', BASE, a['apiKey'], {'appId': a['id'], 'kind': kind, 'names': list(names)})
def rows(a):
    db = sqlite3.connect('file:/tmp/web/everyup.db?mode=ro', uri=True, timeout=20)
    try: return db.execute('SELECT level, message, metadata FROM logs WHERE service_id = ? ORDER BY id', (a['id'],)).fetchall()
    finally: db.close()
def numbers(a, pattern): return collections.Counter(int(m[1]) for r in rows(a) if (m := re.search(pattern, r[1])))
def exact(name, a, pattern, want, killed=None):
    want = set(want); wait(lambda: want <= set(numbers(a, pattern)), 60); time.sleep(4); got = numbers(a, pattern)
    lost = sorted(want - set(got)); dup = sorted(n for n, c in got.items() if c > 1); extra = sorted(set(got) - want)
    if killed:
        at_kill = [n for n in lost if killed - 10 <= n <= killed]; print('KILL', name, 'at line', killed, 'lost', at_kill); lost = [n for n in lost if n not in at_kill]
    check(name, not lost and not dup and not extra, f'{len(want)} written, {sum(got.values())} received, lost {lost[:8]} ({len(lost)}), twice {dup[:8]} ({len(dup)}), not expected {extra[:8]} ({len(extra)})')
def levels(a, pattern): return dict(collections.Counter(r[0] for r in rows(a) if re.search(pattern, r[1])))
def web_stop(): WEB_().kill(); WEB_().wait()
def WEB_():
    import common; return common.WEB
root = lambda c, check=True: out('sudo bash -c ' + "'" + c.replace("'", "'\\''") + "'", check)
def restart(): root('systemctl restart otelcol-contrib')

def files_and_journal():
    print('## setup'); root('mkdir -p /etc/nginx/conf.d; printf "server { listen 8099; root /nonexistent; }\n" > /etc/nginx/conf.d/t.conf; (apt-get -qq update && apt-get -qq -y install nginx || dnf -q -y install nginx logrotate) >/dev/null 2>&1; systemctl restart nginx; systemctl is-active nginx')
    print(root('ls -la /var/log/nginx; stat -c "%n %U:%G %a" /var/log/nginx /var/log/nginx/*; cat /etc/logrotate.d/nginx; command -v setfacl; id otelcol-contrib', False))
    hit = lambda i: f'curl -s -o /dev/null http://127.0.0.1:8099/n/{i}'
    root('for i in $(seq 100000 100050); do ' + hit('$i') + '; done')
    nginx, worker, plain = app('nginx'), app('worker'), app('plain')
    print('## 1. nginx files on a server without a Collector'); t0 = clock(); start = time.time(); command = cmd(nginx, 'file', '/var/log/nginx/*.log'); print(command.replace(nginx['apiKey'], 'everyup_***')); paste(command)
    on(hit(0)); got = wait(lambda: numbers(nginx, r'/n/(\d+)'), 40); print('first line', round(time.time() - start), 's after paste'); check('old lines were not sent', got and min(got) == 0 and max(got) < 100000, got)
    print(root('cat /etc/otelcol-contrib/otelcol-contrib.conf; ls -la /etc/otelcol-contrib /var/lib/otelcol-contrib; id otelcol-contrib; getfacl -p /var/log/nginx /var/log/nginx/access.log', False))
    check('state closed to others', on('ls /var/lib/otelcol-contrib/everyup', False)[0] != 0)
    print('## 2. rotation, restart, EveryUp down, while lines keep coming')
    writer = threading.Thread(target=lambda: root('for i in $(seq 1 900); do ' + hit('$i') + '; sleep 0.05; done')); writer.start()
    time.sleep(6); print(root('logrotate -f /etc/logrotate.d/nginx; ls -la /var/log/nginx', False)); time.sleep(6); restart(); time.sleep(8); web_stop(); time.sleep(12); web_start(); time.sleep(5); root('logrotate -f /etc/logrotate.d/nginx', False); time.sleep(4); restart(); writer.join()
    exact('access.log: every line once', nginx, r'\] "GET /n/(\d+) ', range(0, 901)); exact('error.log: every line once', nginx, r'open\(\).*GET /n/(\d+) ', range(0, 901))
    check('levels', levels(nginx, r'\] "GET /n/\d+ HTTP/1.1" 404') == {'info': 901} and levels(nginx, r'open\(\)') == {'error': 901}, (levels(nginx, '"GET /n/.*" 404'), levels(nginx, r'open\(\)')))
    print(rows(nginx)[-1])

    print('## 3. a systemd service next to it')
    script = r'''#!/bin/bash
i=0; while [ ! -e /tmp/stop ]; do i=$((i+1)); echo "WARN out-$i 주문"; echo "<3>native-$i"; printf '\033[32mINFO\033[0m color-%s\n' $i; echo "plain-$i"; echo $i > /tmp/count; sleep 0.1; done; sleep 1000'''
    root(f"cat > /usr/local/bin/worker.sh <<'X'\n{script}\nX\nchmod +x /usr/local/bin/worker.sh\nprintf '[Service]\\nExecStart=/usr/local/bin/worker.sh\\n' > /etc/systemd/system/worker.service; systemctl daemon-reload; systemctl start worker")
    time.sleep(3); before = int(root('cat /tmp/count')); paste(cmd(worker, 'unit', 'worker')); wait(lambda: rows(worker), 40)
    first = min(numbers(worker, r'out-(\d+)')); check('old journal was not sent', first > before, (first, before))
    time.sleep(4); restart(); time.sleep(8); web_stop(); time.sleep(8); restart(); time.sleep(6); web_start(); time.sleep(5); killed = int(root('systemctl kill -s KILL otelcol-contrib; cat /tmp/count', False)); time.sleep(10); root('touch /tmp/stop'); time.sleep(2); last = int(root('cat /tmp/count'))
    for key, level in ('out', 'warn'), ('native', 'error'), ('color', 'info'), ('plain', 'info'):
        exact(f'journal {key}: every line once', worker, key + r'-(\d+)', range(first + 1 if key != 'out' else first, last + 1), killed) if key == 'out' else exact(f'journal {key}: every line once', worker, key + r'-(\d+)', range(min(numbers(worker, key + r'-(\d+)')), last + 1), killed)
        check(f'journal {key} level', set(levels(worker, key + r'-\d')) == {level}, levels(worker, key + r'-\d'))
    print(rows(worker)[-3:]); check('nginx lines did not go to worker', not [r for r in rows(worker) if '/n/' in r[1]])

    print('## 4. a closed folder, copytruncate, a name with a space')
    root('mkdir -p "/var/log/my app"; chmod 750 "/var/log/my app"; umask 077; echo old-1 > "/var/log/my app/a.log"'); t = paste(cmd(plain, 'file', '/var/log/my app/*.log')); print(root('getfacl -p "/var/log/my app" "/var/log/my app/a.log"', False))
    write = lambda a, b, f='a.log': root(f'for i in $(seq {a} {b}); do echo "line-$i" >> "/var/log/my app/{f}"; done')
    write(1, 300); time.sleep(3); root('cp -p "/var/log/my app/a.log" "/var/log/my app/a.log.1"; : > "/var/log/my app/a.log"'); time.sleep(1); write(301, 330); time.sleep(3)
    root('systemctl stop otelcol-contrib'); write(331, 340); write(341, 350, 'b.log'); root('systemctl start otelcol-contrib'); write(351, 360)
    exact('copytruncate and a new file while stopped: every line once', plain, r'line-(\d+)', range(1, 361)); check('old line not sent', not [r for r in rows(plain) if 'old-' in r[1]])

    print('## 5. infrastructure and the same command again')
    res = api('POST', '/infrastructure-resources', {'name': 'linux-1', 'serverId': server['id']}); print('::add-mask::' + res['apiKey']); paste(ui_command('linuxInstallCommand', BASE, res['apiKey'])); check('infrastructure arrives', wait(lambda: next(r for r in api('GET', '/infrastructure-resources') if r['id'] == res['id']).get('cpuUsage') is not None, 60))
    h = files(); total = len(rows(nginx)); paste(command); time.sleep(5); check('same files, nothing sent again', files() == h and len(rows(nginx)) == total, h); print(root('cat /etc/otelcol-contrib/otelcol-contrib.conf'))
    log = journal(t0); bad = [l[:300] for l in log.splitlines() if '\twarn\t' in l or '\terror\t' in l]; print(len(bad), bad[:6]); check('no key in the service log', nginx['apiKey'] not in log)
    check('no listening port', 'otelcol' not in out('sudo ss -lntup'))

    print('## 6. what cannot work says so and changes nothing')
    secret = app('secret'); root('mkdir -p /home/closed/logs; echo x > /home/closed/logs/a.log; chmod 700 /home/closed; chmod 750 /home/closed/logs; chmod 640 /home/closed/logs/a.log'); acl = root('getfacl -p -R /home/closed', False); h = files()
    t = paste(cmd(secret, 'file', '/home/closed/logs/a.log'), 1); check('names the file', 'cannot read' in t and '/home/closed/logs/a.log' in t); check('files, access and service as before', files() == h and root('getfacl -p -R /home/closed', False) == acl and out('systemctl is-active otelcol-contrib') == 'active')
    t = paste(cmd(secret, 'file', '/var/log/none/*.log'), 1); check('no such file', 'No file matches' in t); t = paste(cmd(secret, 'unit', 'nope'), 1); check('no such service', 'no systemd service' in t)

def own():
    print('## 7. a server that already runs otelcol-contrib with its own extension')
    a = app('syslog'); local('curl -fsSL -o /tmp/p.deb https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v0.167.0/otelcol-contrib_0.167.0_linux_amd64.deb && sudo dpkg -i /tmp/p.deb')
    root("cat > /etc/otelcol-contrib/config.yaml <<'X'\nextensions:\n  health_check:\n    endpoint: 127.0.0.1:13133\nreceivers:\n  host_metrics:\n    collection_interval: 5s\n    scrapers:\n      memory:\nexporters:\n  file:\n    path: /tmp/own.json\nservice:\n  extensions: [health_check]\n  pipelines:\n    metrics:\n      receivers: [host_metrics]\n      exporters: [file]\nX\nsystemctl restart otelcol-contrib"); time.sleep(8)
    root('touch /var/log/one.log; chmod 640 /var/log/one.log; chgrp adm /var/log/one.log'); paste(cmd(a, 'file', '/var/log/one.log')); print(root('cat /etc/otelcol-contrib/otelcol-contrib.conf; id otelcol-contrib'))
    root('echo "ERROR one-1" >> /var/log/one.log'); exact('log arrives', a, r'one-(\d+)', [1]); check('own extension answers', urllib.request.urlopen('http://127.0.0.1:13133/').status == 200)
    s = os.path.getsize('/tmp/own.json') if os.access('/tmp/own.json', os.R_OK) else int(root('stat -c %s /tmp/own.json')); time.sleep(12); check('own pipeline still writes', int(root('stat -c %s /tmp/own.json')) > s)

try: own() if 'own' in SUITE else files_and_journal()
except BaseException as e:
    import traceback; traceback.print_exc(); check('ran to the end', False, e); print(out('sudo journalctl -u otelcol-contrib -n 30 --no-pager -o cat', False)[-4000:])
print('===== RESULTS'); [print('[OK]' if ok else '[FAIL]', n) for ok, n in RESULTS]; sys.stdout.flush(); os._exit(any(not ok for ok, _ in RESULTS))
