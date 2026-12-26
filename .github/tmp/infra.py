from common import *
setup()
server = api('POST', '/servers', {'name': 'linux-1'})
res = api('POST', '/infrastructure-resources', {'name': 'linux-1', 'serverId': server['id']})
cmd = ui_command('linuxInstallCommand', BASE, res['apiKey'])
print(cmd.replace(res['apiKey'], 'everyup_***'))
print('::add-mask::' + res['apiKey'])
row = lambda: next(r for r in api('GET', '/infrastructure-resources') if r['id'] == res['id'])
points = lambda: api('GET', f"/hosts/{res['id']}/system/metrics?range=1h")['points']
seen_after = lambda t: wait(lambda: (row().get('lastSeenAt') or '') > t, 120)
now = lambda: __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat()

def part_a():
  print('## 1. new server')
  on("(for i in $(seq 400); do ps -eo args; sleep 0.1; done) > /tmp/ps.txt 2>/dev/null &", False)
  t0 = clock(); start = time.time(); paste(cmd); print('seconds', round(time.time() - start))
  check('first metric arrives', wait(lambda: row().get('cpuUsage') is not None, 60), f'{round(time.time() - start)}s after paste')
  check('enabled at boot', out('systemctl is-enabled otelcol-contrib', False) == 'enabled')
  check('key not in the process list', res['apiKey'] not in out('cat /tmp/ps.txt; ps -eo args'))
  sudo_log = out('sudo journalctl _COMM=sudo --no-pager -o cat; sudo cat /var/log/auth.log /var/log/secure 2>/dev/null', False)
  check('sudo log has the command but not the key', 'sh -s -- http' in sudo_log and res['apiKey'] not in sudo_log, [l for l in sudo_log.splitlines() if 'sh -s' in l][:1])
  print(files())
  check('key file closed to others', 'everyup.yaml root:otelcol-contrib 640' in files())
  check('an ordinary user cannot read the key', on('cat /etc/otelcol-contrib/everyup.yaml', False)[0] != 0)
  check('no listening port', 'otelcol' not in out('sudo ss -lntup'), out('sudo ss -lntup | grep otelcol', False))
  log = journal(t0); print(log[-3500:])
  check('no warning in the service log', not [l for l in log.splitlines() if '\twarn\t' in l or '\terror\t' in l], [l for l in log.splitlines() if '\twarn\t' in l or '\terror\t' in l][:5])
  code, v = on('sudo sh -c \'. /etc/otelcol-contrib/otelcol-contrib.conf; otelcol-contrib validate $OTELCOL_OPTIONS\' 2>&1', False)
  check('validate prints nothing', code == 0 and not v, v)
  if not RPM: on('sudo systemctl restart systemd-journald; true')

  print('## 2. values against the server itself')
  def net(): return [sum(int(l.split(':')[1].split()[i]) for l in out('cat /proc/net/dev').splitlines()[2:] if l.split(':')[0].strip() != 'lo') for i in (0, 8)]
  idle = lambda: [int(x) for x in out('head -1 /proc/stat').split()[1:9]]
  # A steady load, so 30 s averages can be compared: 5 MB/s down and about two busy cores for 130 s, measured after the first 35 s.
  url = 'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v0.167.0/otelcol-contrib_0.167.0_linux_arm64.deb'
  local(f"(timeout 130 sh -c 'while :; do curl -sL --limit-rate 5M -o /dev/null {url}; done' & for i in 1 2; do timeout 130 sh -c 'while :; do :; done' & done) >/dev/null 2>&1")
  time.sleep(35); before = len(points()); n0, m0, a = net(), time.time(), idle(); time.sleep(65); n1, m1, b = net(), time.time(), idle(); pts = points()[before:][-2:]
  rate = (n1[0] - n0[0]) / 1048576 / (m1 - m0); nets = [p['netIn'] for p in pts]
  check('network in (MB/s)', nets and all(abs(n - rate) < rate * .1 for n in nets), f'web {nets}, /proc/net/dev {rate:.2f}')
  d = [y - x for x, y in zip(a, b)]; busy = 100 - d[3] / sum(d) * 100; cpu = [p['cpu'] for p in pts]
  check('cpu %', cpu and all(abs(c - busy) < 5 for c in cpu), f'web {cpu}, /proc/stat {busy:.1f}')
  latest = row(); used, total = map(int, out("free -b | awk '/Mem:/{print $3, $2}'").split())
  check('memory %', abs(latest['memoryUsage'] - used / total * 100) < 3, f"web {latest['memoryUsage']:.1f}%, free {used / total * 100:.1f}%")
  # single files bind-mounted by Docker (/etc/hosts) are not filesystems of the server
  df = out("df -P -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs 2>/dev/null | awk 'NR>1 && $6 !~ /^\\/etc\\//{print $5, $6}'"); print(df)
  top = max(int(l.split('%')[0]) for l in df.splitlines())
  check('disk % is the fullest filesystem in df', abs(latest['diskUsage'] - top) < 1.6, f"web {latest['diskUsage']:.1f}%, df {top}%")

  print('## 3. run it again')
  f1 = files(); paste(cmd); check('same files after the second run', files() == f1); check('still reporting', seen_after(now()))

  print('## 4. a wrong file is undone')
  pid = out('systemctl show -p MainPID --value otelcol-contrib')
  on("printf 'nonsense: true\\n' | sudo tee /etc/otelcol-contrib/everyup-extra.yaml >/dev/null; sudo chmod 644 /etc/otelcol-contrib/everyup-extra.yaml")
  t = paste(cmd, 1); check('says why (validate)', 'nonsense' in t); check('options file unchanged', 'everyup-extra' not in out('cat /etc/otelcol-contrib/otelcol-contrib.conf'))
  check('running again on the old settings', out('systemctl is-active otelcol-contrib') == 'active' and seen_after(now()))
  on("printf 'receivers:\\n  otlp/extra:\\n    protocols:\\n      http:\\n        endpoint: 0.0.0.0:3001\\nexporters:\\n  debug/extra:\\nservice:\\n  pipelines:\\n    metrics/extra:\\n      receivers: [otlp/extra]\\n      exporters: [debug/extra]\\n' | sudo tee /etc/otelcol-contrib/everyup-extra.yaml >/dev/null")
  t = paste(cmd, 1); check('says why (port in use at start)', 'address already in use' in t)
  check('running again on the old settings', out('systemctl is-active otelcol-contrib') == 'active' and seen_after(now()))
  on('sudo rm /etc/otelcol-contrib/everyup-extra.yaml')
def part_b():
  print('## 5. a server that already runs otelcol-contrib')
  def own(version, name):
      url = f'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v{version}/otelcol-contrib_{version}_linux_amd64.' + ('rpm' if RPM else 'deb')
      on(f'curl -fsSL -o /tmp/own.pkg {url} && ' + ('sudo rpm -U /tmp/own.pkg' if RPM else 'cp /tmp/own.pkg /tmp/own.deb && sudo dpkg -i /tmp/own.deb'))
      if not name: return
      on(f"""sudo tee /etc/otelcol-contrib/config.yaml >/dev/null <<'Y'
extensions:
  health_check:
    endpoint: 127.0.0.1:13133
receivers:
  {name}:
    collection_interval: 5s
    scrapers:
      load:
exporters:
  file:
    path: /var/tmp/own-metrics.json
service:
  extensions: [health_check]
  pipelines:
    metrics:
      receivers: [{name}]
      exporters: [file]
Y
sudo systemctl restart otelcol-contrib""")
  def growing():
      size = lambda: int(out('sudo stat -c %s /var/tmp/own-metrics.json 2>/dev/null', False) or 0)
      a = size(); time.sleep(12); return size() > a
  own('0.167.0', 'host_metrics'); check('own pipeline writes before', growing()); mine = out('sudo sha256sum /etc/otelcol-contrib/config.yaml')
  t = paste(cmd); check('own pipeline still writes', growing()); check('own config untouched', out('sudo sha256sum /etc/otelcol-contrib/config.yaml') == mine)
  check('own extension still answers', on('curl -fsS http://127.0.0.1:13133/', False)[0] == 0); check('EveryUp receives too', seen_after(now()))
  print(out('cat /etc/otelcol-contrib/otelcol-contrib.conf'))
  print('## 6. an old Collector someone else uses')
  on('sudo rpm -e otelcol-contrib' if RPM else 'sudo dpkg -P otelcol-contrib'); on('sudo rm -rf /etc/otelcol-contrib')
  own('0.130.0', 'hostmetrics'); t = paste(cmd, 1); check('says the version is old', '0.130.0' in t and '0.167.0' in t); check('own pipeline still writes', growing())
  print('## 7. removed the way the guide says')
  def remove():
      guide = open(REPO + '/docs/guide/monitoring-setup.md').read().split('{#linux-upgrade}')[1].split('```bash\n')[1].split('```')[0]
      for l in guide.splitlines():
          if not (('rpm' in l) if not RPM else ('dpkg' in l)): on(l)
  remove(); check('package, service and files are gone', on('systemctl cat otelcol-contrib', False)[0] != 0 and on('test -e /etc/otelcol-contrib', False)[0] != 0)
  print('## 8. package copied to a server without internet access')
  own('0.167.0', None); t = paste(cmd)
  check('nothing downloaded', 'Downloading' not in t); check('example config not used', '/config.yaml' not in out('cat /etc/otelcol-contrib/otelcol-contrib.conf'), out('cat /etc/otelcol-contrib/otelcol-contrib.conf | tail -1'))
  check('no listening port', not out('sudo ss -lntup | grep otelcol', False)); check('EveryUp receives', seen_after(now()))
(part_a if SUITE.endswith('a') else part_b)()
done()
