import re, sqlite3, collections, threading
from common import *
setup()
server = api('POST', '/servers', {'name': 'linux-1'})
def app(name):
    a = api('POST', '/observed-services', {'name': name, 'serverId': server['id'], 'signals': ['logs'], 'setup': 'server-logs'}); print('::add-mask::' + a['apiKey']); return a
def cmd(a, kind, *names): return ui_command('linuxInstallCommand', BASE, a['apiKey'], {'appId': a['id'], 'kind': kind, 'names': list(names)})
def rows(a):
    db = sqlite3.connect('file:/tmp/web/everyup.db?mode=ro', uri=True, timeout=20)
    try: return db.execute('SELECT level, message FROM logs WHERE service_id = ? ORDER BY id', (a['id'],)).fetchall()
    finally: db.close()
def numbers(a, pattern): return collections.Counter(int(m[1]) for r in rows(a) if (m := re.search(pattern, r[1])))
def exact(name, a, pattern, want):
    want = set(want); wait(lambda: want <= set(numbers(a, pattern)), 60); time.sleep(4); got = numbers(a, pattern)
    lost = sorted(want - set(got)); dup = sorted(n for n, c in got.items() if c > 1); extra = sorted(set(got) - want)
    check(name, want and not lost and not dup and not extra, f'{len(want)} written, {sum(got.values())} received, lost {lost[:8]} ({len(lost)}), twice {dup[:8]} ({len(dup)}), not expected {extra[:8]} ({len(extra)})')
root = lambda c, check=True: out('sudo bash -c ' + "'" + c.replace("'", "'\\''") + "'", check)
restart = lambda: root('systemctl restart otelcol-contrib')
def web_stop(): import common; common.WEB.kill(); common.WEB.wait()
hit = lambda p: f'curl -s -o /dev/null "http://127.0.0.1:8099{p}"'

def main():
    root('mkdir -p /etc/nginx/conf.d; printf "server { listen 8099; root /nonexistent; location /boom { return 500; } location /api { return 200; } location = /errors { return 200; } }\n" > /etc/nginx/conf.d/t.conf; (apt-get -qq update && apt-get -qq -y install nginx || dnf -q -y install nginx logrotate) >/dev/null 2>&1; systemctl restart nginx')
    nginx, own = app('nginx'), app('own')
    paste(cmd(nginx, 'file', '/var/log/nginx/*.log')); time.sleep(2)
    print('## levels')
    for p in ('/api/debug', '/errors?page=2', '/api/error.css?level=error', '/boom/info', '/api/x'): on(hit(p))
    root('echo "2026/12/26 10:00:00 [crit] 1#1: *1 connect() to unix:/run/debug.sock failed" >> /var/log/nginx/error.log')
    want = {'/api/debug': 'info', '/errors?page=2': 'info', '/api/error.css': 'info', '/boom/info': 'error', '/api/x': 'info', '[crit]': 'error'}
    wait(lambda: all(any(k in r[1] for r in rows(nginx)) for k in want), 40); got = {k: next((r[0] for r in rows(nginx) if k in r[1]), None) for k in want}; check('levels', got == want, got)

    print('## compress right after the rotation')
    conf = lambda name, path, extra: root(f"cat > /etc/{name}.rotate <<'X'\n{path} {{\n  rotate 20\n  missingok\n  notifempty\n  compress\n  create 0640 {'root adm' if name == 'own' else 'nginx root' if RPM else 'www-data adm'}\n{extra}\n}}\nX\nchmod 644 /etc/{name}.rotate")
    conf('nginx', '/var/log/nginx/access.log', '  postrotate\n    kill -USR1 $(cat /run/nginx.pid)\n  endscript')
    w = threading.Thread(target=lambda: root('for i in $(seq 1 1500); do ' + hit('/n/$i') + '; sleep 0.02; done')); w.start()
    rotate = lambda name: root(f'logrotate -f -s /tmp/{name}.state /etc/{name}.rotate', False)
    n = 0
    while w.is_alive() and n < 12: time.sleep(4); n += 1; print(rotate('nginx'))
    w.join(); print(root('ls -la /var/log/nginx', False)); exact(f'nginx, {n} rotations with compress: every line once', nginx, r'\] "GET /n/(\d+) ', range(1, 1501))

    print('## an app that opens its log for every line, many lines a second')
    root('mkdir -p /var/log/own; touch /var/log/own/a.log; chmod 750 /var/log/own; chgrp -R adm /var/log/own; chmod 640 /var/log/own/a.log'); paste(cmd(own, 'file', '/var/log/own/a.log')); conf('own', '/var/log/own/a.log', '  su root root')
    w = threading.Thread(target=lambda: root('for i in $(seq 1 20000); do echo "fast-$i" >> /var/log/own/a.log; [ $((i % 10)) = 0 ] && sleep 0.01; done; true')); w.start(); n = 0
    while w.is_alive() and n < 15: time.sleep(1.7); n += 1; root('logrotate -f -s /tmp/own.state /etc/own.rotate', False)
    w.join(); exact(f'own app, {n} rotations with compress: every line once', own, r'fast-(\d+)', range(1, 20001))

    print('## rotated and compressed while the Collector cannot read')
    root('for i in $(seq 1 50); do echo "down-$i" >> /var/log/own/a.log; done'); time.sleep(3); root('systemctl stop otelcol-contrib; for i in $(seq 51 100); do echo "down-$i" >> /var/log/own/a.log; done; logrotate -f -s /tmp/own.state /etc/own.rotate; for i in $(seq 101 150); do echo "down-$i" >> /var/log/own/a.log; done; systemctl start otelcol-contrib')
    time.sleep(12); got = numbers(own, r'down-(\d+)'); print('RESULT Collector stopped during rotation+compress: lost', len(set(range(1, 151)) - set(got)), 'twice', sum(c > 1 for c in got.values()))
    web_stop(); root('for i in $(seq 1 300); do echo "webdown-$i" >> /var/log/own/a.log; sleep 0.02; [ $((i % 100)) = 50 ] && logrotate -f -s /tmp/own.state /etc/own.rotate; done; true'); web_start(); exact('EveryUp down during three rotations with compress', own, r'webdown-(\d+)', range(1, 301))

    print('## the key is reissued while lines keep coming')
    before = files(); w = threading.Thread(target=lambda: root('for i in $(seq 1 1200); do ' + hit('/k/$i') + '; echo "key-$i" >> /var/log/own/a.log; sleep 0.04; done')); w.start(); time.sleep(6)
    new = api('POST', f"/observed-services/{nginx['id']}/rotate-key"); print('::add-mask::' + new['apiKey']); time.sleep(25)
    s = api('GET', f"/observed-services/{nginx['id']}/setup-status"); check('the screen says why', [r['reason'] for r in s['rejections']] == ['reissued_key'], s['rejections'])
    check('nothing of the old key was taken', max(numbers(nginx, r'/k/(\d+)')) < 400, max(numbers(nginx, r'/k/(\d+)')))
    paste(cmd(new, 'file', '/var/log/nginx/*.log')); w.join()
    exact('reissued: every line once', nginx, r'\] "GET /k/(\d+) ', range(1, 1201)); exact('reissued, error.log: every line once', nginx, r'open\(\).*GET /k/(\d+) ', range(1, 1201)); exact('the other app is untouched', own, r'key-(\d+)', range(1, 1201))
    y = f"everyup-logs-{nginx['id']}.yaml"; pick = lambda t: {l.split()[-1]: l.split()[0] for l in t.splitlines() if len(l.split()) == 2}
    a, b = pick(before), pick(files()); check('only that file changed', [k for k in b if a.get(k) != b[k]] == [y], [k for k in b if a.get(k) != b[k]])
    text = root(f"cat /etc/otelcol-contrib/{y}"); check('new key in place', new['apiKey'] in text and nginx['apiKey'] not in text)
    s = api('GET', f"/observed-services/{nginx['id']}/setup-status"); check('the reason is gone', not s['rejections'], s['rejections'])

try: main()
except BaseException as e:
    import traceback; traceback.print_exc(); check('ran to the end', False, e); print(out('sudo journalctl -u otelcol-contrib -n 30 --no-pager -o cat', False)[-4000:])
print('===== RESULTS'); [print('[OK]' if ok else '[FAIL]', n) for ok, n in RESULTS]; sys.stdout.flush(); os._exit(any(not ok for ok, _ in RESULTS))
