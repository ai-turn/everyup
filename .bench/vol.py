"""실제 사용량과 비슷한 기록을 DB에 넣는다. 표준 라이브러리만 쓴다. 쓰는 방법은 README.md에 있다.
  setup <폴더> <서버 실행 파일>             서버를 한 번 띄워 서버, 컨테이너, 앱, 모니터를 만든다 -> <폴더>/v.db, state.json
  seed  <폴더> [--rate=10] [--days=7]       서버를 끈 상태에서 v.db에 기록을 넣는다(이미 있던 기록은 지운다)
  hours <폴더>                              서버와 컨테이너의 13개월치 기록(1시간마다 평균과 최댓값)을 넣는다. seed 다음에 한다
  serve <폴더> <서버 실행 파일>             그 DB로 서버를 띄운다(admin / volume-pass-1)
"""
import json, math, os, sys, time, subprocess, sqlite3, urllib.request, random, datetime as dt
PW = "volume-pass-1"; PORT = int(os.environ.get("VOL_PORT", "39111"))

def env(d, db="v.db", port=PORT):
    return dict(os.environ, EVERYUP_DATABASE_PATH=os.path.join(d, db), EVERYUP_SERVER_PORT=str(port), EVERYUP_ADMIN_USERNAME="admin",
                EVERYUP_ADMIN_PASSWORD=PW, EVERYUP_ALLOW_PRIVATE_NETWORKS="true", EVERYUP_ENCRYPTION_KEY="11" * 32)

def call(method, path, body=None, token=None, port=PORT, timeout=300):
    r = urllib.request.Request(f"http://127.0.0.1:{port}/api/v1{path}", method=method, data=None if body is None else json.dumps(body).encode(),
                               headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    with urllib.request.urlopen(r, timeout=timeout) as f:
        raw = f.read()
    j = json.loads(raw) if raw else None
    return j["data"] if isinstance(j, dict) and "data" in j else j

def start(d, exe, db="v.db", port=PORT, log="server.log"):
    p = subprocess.Popen([os.path.abspath(exe)], cwd=d, env=env(d, db, port), stdout=open(os.path.join(d, log), "w"), stderr=subprocess.STDOUT)
    t = time.time()
    while True:
        try: call("GET", "/health", port=port, timeout=2); return p, time.time() - t
        except Exception:
            if p.poll() is not None or time.time() - t > 600: raise SystemExit(open(os.path.join(d, log)).read()[-2000:])
            time.sleep(0.05)

def login(port=PORT):
    r = urllib.request.Request(f"http://127.0.0.1:{port}/api/v1/auth/login", method="POST", data=json.dumps({"username": "admin", "password": PW}).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=30) as f: return f.headers["Set-Cookie"].split("jwt_token=")[1].split(";")[0]

def setup(d, exe):
    os.makedirs(d, exist_ok=True)
    p, _ = start(d, exe)
    try:
        t = login(); now = dt.datetime.now(dt.timezone.utc).isoformat()
        st = {"apps": [], "agents": [], "servers": [], "infra": [], "monitors": []}
        for s in range(5):
            a = call("POST", "/agents", {"name": f"docker-{s+1}"}, t)
            key = call("GET", f"/agents/{a['id']}/key", token=t)["apiKey"]
            names = [f"shop{s+1}/{n}" for n in ("api", "web", "auth", "orders", "payments", "search", "worker", "mail", "images", "admin",
                      "gateway", "cart", "stock", "review", "coupon", "stats", "redis", "postgres", "nginx", "backup")]
            svcs = [{"key": "compose:" + n.replace("/", ":"), "name": n, "checkType": "docker", "endpoint": n, "runtime": "node", "image": "node:22", "healthy": True, "seen": True,
                     "lastStatus": 200, "lastLatency": "12ms", "updatedAt": now, "observedAt": now, "startedAt": "2026-12-01T00:00:00Z"} for n in names]
            call("POST", f"/agents/{a['id']}/services", {"agentId": a["id"], "observedAt": now, "services": svcs}, key)
            st["agents"].append({"id": a["id"], "key": key, "services": svcs})
            st["apps"] += [{"agent": a["id"], "service": "", "name": n, "key": key, "skey": "compose:" + n.replace("/", ":")} for n in names]
        for s in range(5):
            sv = call("POST", "/servers", {"name": f"vm-{s+1}"}, t); st["servers"].append(sv["id"])
            i = call("POST", "/infrastructure-resources", {"name": f"vm-{s+1}", "serverId": sv["id"]}, t); st["infra"].append({"id": i["id"], "key": i["apiKey"]})
            for n in ("billing", "portal", "batch"):
                o = call("POST", "/observed-services", {"name": f"{n}-{s+1}", "serverId": sv["id"], "signals": ["logs", "traces", "metrics"]}, t)
                st["apps"].append({"agent": "", "service": o["id"], "name": f"{n}-{s+1}", "key": o["apiKey"], "skey": ""})
        for m in range(20):
            o = call("POST", "/services", {"id": f"mon-{m+1}", "name": f"site-{m+1}", "type": "http", "url": f"http://127.0.0.1:{PORT}/api/v1/health", "interval": 60, **({"serverId": st["servers"][m % 5]} if m % 2 else {})}, t)
            st["monitors"].append(o["id"])
        # 가장 바쁜 앱은 컨테이너, 두 번째는 직접 연결한 앱이다: 두 조회 경로를 모두 잰다.
        # rate는 가장 바쁜 앱을 1로 둔 비율이다.
        for a in st["apps"]: a["rate"] = 0.005
        st["apps"][0]["rate"] = 1; st["direct"] = next(i for i, a in enumerate(st["apps"]) if not a["agent"]); st["apps"][st["direct"]]["rate"] = 0.3
        json.dump(st, open(os.path.join(d, "state.json"), "w"), indent=1)
    finally:
        p.terminate(); p.wait()

U = "abs(random())"
utc = lambda t: f"strftime('%Y-%m-%d %H:%M:%f', {t}, 'unixepoch') || printf('%05d%d +0000 UTC', {U} % 100000, 1 + {U} % 9)"
# 이 표들의 시각은 서버의 시간대로 적힌다(metrics, system_metrics, agent_service_history).
OFF = int(dt.datetime.now().astimezone().utcoffset().total_seconds())
ZONE = f"{'-' if OFF < 0 else '+'}{abs(OFF)//3600:02d}{abs(OFF)%3600//60:02d} {'KST' if OFF == 32400 else 'UTC' if OFF == 0 else 'LMT'}"
local = lambda t: f"strftime('%Y-%m-%d %H:%M:%f', {t} + {OFF}, 'unixepoch') || printf('%05d%d {ZONE}', {U} % 100000, 1 + {U} % 9)"
opt = lambda name, value: next((float(a.split("=")[1]) for a in sys.argv if a.startswith(f"--{name}=")), value)
steps = lambda n: f"WITH RECURSIVE g(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM g WHERE i+1 < {int(n)})"

def seed(d):
    st = json.load(open(os.path.join(d, "state.json"))); t0 = time.time(); busy, days = opt("rate", 10), opt("days", 7)
    c = sqlite3.connect(os.path.join(d, "v.db"), isolation_level=None)
    for p in ("journal_mode=OFF", "synchronous=OFF", "cache_size=-1000000", "temp_store=FILE", "threads=4"): c.execute("PRAGMA " + p)
    for n, f in (("sqrt", math.sqrt), ("sin", math.sin)): c.create_function(n, 1, f, deterministic=True)
    tables = ("api_requests", "logs", "spans", "otel_metric_points", "otel_metric_series", "metrics", "metric_hours", "agent_service_history", "system_metrics", "disk_usage")
    kept = [t for t in ("traffic_slots", "traffic_hours") if c.execute("SELECT 1 FROM sqlite_master WHERE name=?", (t,)).fetchone()]
    idx = c.execute(f"SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND tbl_name IN {tables}").fetchall()
    for n, _ in idx: c.execute(f"DROP INDEX {n}")
    for t in (*tables, *kept): c.execute(f"DELETE FROM {t}")
    done = lambda what: print(f"{what:<24}{time.time()-t0:6.0f}s", flush=True)
    rnd = random.Random(7); end = int(time.time())
    c.execute("CREATE TEMP TABLE app(id INTEGER PRIMARY KEY, agent, service, name, key, nep INT)")
    c.execute("CREATE TEMP TABLE ep(id INTEGER PRIMARY KEY, method, tpl, path, base INT)")   # id = app*100 + n
    c.execute("CREATE TEMP TABLE slot(id INTEGER PRIMARY KEY, app INT)")
    slots = []
    for i, a in enumerate(st["apps"]):
        nep = 60 if i == 0 else 40 if i == st["direct"] else rnd.randint(10, 30)
        c.execute("INSERT INTO app VALUES (?,?,?,?,?,?)", (i, a["agent"], a["service"], a["name"], a["skey"], nep))
        for n in range(nep):
            r = ("orders", "users", "products", "carts", "payments", "reports", "sessions", "files")[n % 8]
            tpl = f"/api/v{n//16+1}/{r}" + (("/:id", "/:id/items", "")[n % 3]) + ("" if n < 24 else f"/part{n}")
            c.execute("INSERT INTO ep VALUES (?,?,?,?,?)", (i*100+n, ("GET", "GET", "POST", "PUT", "DELETE")[n % 5], tpl, tpl.replace(":id", ""), rnd.choice((4, 12, 25, 40, 80, 150, 400))))
        slots += [i] * round(a["rate"] * 200)
    rnd.shuffle(slots); c.executemany("INSERT INTO slot VALUES (?,?)", enumerate(slots)); ns = len(slots); rate = ns / 200 * busy
    c.execute("CREATE TEMP TABLE msg(id INTEGER PRIMARY KEY, m)")
    c.executemany("INSERT INTO msg VALUES (?,?)", enumerate(["connection refused", "upstream timeout", "deadlock detected", "null pointer in OrderService", "redis: pool timeout", "context deadline exceeded", "disk quota exceeded", "invalid state transition"]))
    # 요청은 14일, 트레이스는 7일, 로그는 3일이 기본 보존 기간이다. 하루 안에서 가장 바쁜 때가 한가한 때의 세 배다.
    span = int(days * 2 * 86400); cnt = int(span * rate); mid = f"(i/{rate}-{span})"
    c.execute(f"""CREATE TEMP TABLE req AS {steps(cnt)}
      SELECT i, {end} + {mid} + 6875*sin({mid}/13751.0) t, app, ep, r, max(1, CAST(e.base*(0.4+0.6/sqrt(u)) AS INT)) dur, trace, span, idv FROM
      (SELECT i, s.app app, s.app*100 + min({U}%ap.nep, {U}%ap.nep) ep, {U}%1000 r, ({U}%10000+1)/10000.0 u, lower(hex(randomblob(16))) trace, lower(hex(randomblob(8))) span, {U}%100000 idv
       FROM g JOIN slot s ON s.id = (i*7919)%{ns} JOIN app ap ON ap.id=s.app) x JOIN ep e ON e.id=x.ep""")
    done("요청 만들기")
    JOIN = "FROM req CROSS JOIN app a ON a.id=req.app CROSS JOIN ep e ON e.id=req.ep CROSS JOIN msg m ON m.id="
    STATUS = "CASE WHEN r<930 THEN 200 WHEN r<940 THEN 304 WHEN r<965 THEN 404 WHEN r<975 THEN 400 WHEN r<992 THEN 500 ELSE 503 END"
    ERR = "CASE WHEN r>=975 THEN m.m || CASE WHEN r%5=0 THEN ' after ' || (idv%200) || 'ms' ELSE '' END ELSE '' END"
    PATH = "replace(e.path, '//', '/') || CASE WHEN instr(e.tpl, ':id') THEN idv ELSE '' END"
    c.execute(f"""INSERT INTO api_requests(service_id,agent_id,request_id,method,path,path_template,status_code,duration_ms,client_ip,error,is_error,created_at,trace_id,span_id,route,service_name)
      SELECT a.service,a.agent,span,e.method,{PATH},e.tpl,{STATUS},dur,'10.0.0.'||(idv%250),{ERR},r>=975,{utc('t')},trace,span,e.tpl,a.name {JOIN}(r+ep)%8"""); done("api_requests")
    c.execute(f"""INSERT INTO spans(service_id,service_name,trace_id,span_id,name,kind,start_unix_nano,end_unix_nano,duration_ms,status_code,status_message,attributes,events,links,resource,created_at,agent_id)
      SELECT a.service,a.name,trace,span,e.method||' '||e.tpl,'SERVER',CAST(t*1e9 AS INT),CAST(t*1e9 AS INT)+dur*1000000,dur,CASE WHEN r>=975 THEN 'ERROR' ELSE 'UNSET' END,{ERR},
       '{{"http.request.method":"'||e.method||'","http.response.status_code":'||{STATUS}||',"http.route":"'||e.tpl||'","url.path":"'||{PATH}||'","server.address":"api.example.test","network.protocol.version":"1.1","user_agent.original":"Mozilla/5.0"}}',
       '[]','[]','{{"service.name":"'||a.name||'","telemetry.sdk.language":"nodejs","service.instance.id":"i-1"}}',{utc('t')},a.agent {JOIN}(r+ep)%8 WHERE t >= {end-days*86400}"""); done("spans")
    LV = "CASE WHEN r>=985 THEN 'error' WHEN r>=950 THEN 'warn' WHEN r<50 THEN 'debug' ELSE 'info' END"
    c.execute(f"""INSERT INTO logs(service_id,level,message,metadata,created_at,source,fingerprint,trace_id,span_id,severity_number,observed_at,resource,attributes,agent_id,service_name)
      SELECT a.service,{LV},CASE WHEN r>=950 THEN m.m||' id='||idv ELSE 'handled '||e.method||' '||{PATH}||' in '||dur||'ms' END,'{{"attributes":{{"logger":"app"}},"resource":{{"service.name":"'||a.name||'"}}}}',{utc('t')},'otlp',
       CASE WHEN r>=950 THEN printf('%04x%04x%08x',app,m.id,CASE WHEN r>=985 THEN 1 ELSE 2 END) ELSE printf('%04x%012x',app,ep) END,CASE WHEN r%4=0 THEN trace ELSE '' END,CASE WHEN r%4=0 THEN span ELSE '' END,9,{utc('t')},'{{"service.name":"'||a.name||'"}}','{{"logger":"app","thread":"main"}}',a.agent,a.name
      {JOIN}idv%8 WHERE t >= {end-min(days, opt("log-days", 7))*86400}"""); done("logs")
    c.execute("DROP TABLE req")
    # 앱 메트릭은 1분마다, 컨테이너의 CPU와 메모리는 30초마다 받는다. 가장 바쁜 앱의 히스토그램은 Endpoint가 20개다.
    ms = [("process.cpu.utilization","gauge","1","{}"),("process.memory.usage","gauge","By","{}"),("nodejs.eventloop.utilization","gauge","1","{}"),("http.server.active_requests","sum","{request}","{}"),
          ("nodejs.gc.duration","gauge","s",'{"type":"minor"}'),("http.server.request.duration","histogram","s",'{"http.route":"/api"}')]
    busiest = [("http.server.request.duration","histogram","s",'{"http.route":"/api/r%d","http.request.method":"GET"}' % k) for k in range(20)]
    usage = [("container.cpu.usage","gauge","{cpu}","{}"),("container.memory.usage","gauge","By","{}")]
    for i, a in enumerate(st["apps"]):
        for name, typ, unit, attr in [*ms, *(busiest if i == 0 else []), *(usage if a["agent"] else [])]:
            c.execute("INSERT INTO otel_metric_series(hash,service_id,agent_id,service_name,metric_name,metric_type,unit,description,attributes,stream_key,stream_label,temporality,is_monotonic,bucket_bounds,resource,scope,created_at) VALUES (randomblob(16),?,?,?,?,?,?,'',?,'k','',?,0,?,'{}','{}',?)",
                (a["service"], a["agent"], a["name"], name, typ, unit, attr, int(typ == "histogram"), "[0.005,0.01,0.025,0.05,0.1,0.25,0.5,1,2.5]" if typ == "histogram" else "", (end - 7*86400)*1000))
    AT = lambda s: f"({end}-{days*86400}+i*{s})"
    for s, where in ((60, "metric_name NOT LIKE 'container.%'"), (30, "metric_name LIKE 'container.%'")):
        wave = f"(0.5+0.4*sin({AT(s)}/13751.0+s.id))"   # 하루 주기로 오르내리고, 500번에 한 번 솟는다
        c.execute(f"""INSERT INTO otel_metric_points(series_id,at,value,count,total,start_at,delay,bucket_counts) {steps(days*86400/s)}
          SELECT s.id, CAST({AT(s)} AS INT)*1000000000, {wave} * CASE WHEN {U}%500=0 THEN 3 ELSE 0.8+({U}%400)/1000.0 END * CASE WHEN unit='By' THEN 3e8 WHEN metric_name='container.cpu.usage' THEN 0.4 ELSE 0.5 END,
           CASE WHEN metric_type='histogram' THEN 60 ELSE 0 END, CASE WHEN metric_type='histogram' THEN 6.5 ELSE 0 END, 0, 0, CASE WHEN metric_type='histogram' THEN x'05050a0a0a0806040101' END
          FROM otel_metric_series s CROSS JOIN g WHERE {where}""")
    done("메트릭")
    # 모니터는 1분마다 검사하고, 저마다 사흘에 한 번 20분쯤 실패한다.
    c.execute("CREATE TEMP TABLE mon(n INTEGER PRIMARY KEY, id)"); c.executemany("INSERT INTO mon VALUES (?,?)", enumerate(st["monitors"]))
    c.execute(f"""INSERT INTO metrics(service_id,status,response_time,status_code,checked_at) {steps(days*1440)}
      SELECT id,CASE WHEN (i+n*211)%4320 < 20 THEN 'failure' ELSE 'success' END,20+{U}%80,CASE WHEN (i+n*211)%4320 < 20 THEN 503 ELSE 200 END,{local(AT(60))} FROM g CROSS JOIN mon""")
    c.execute(f"""INSERT INTO metric_hours SELECT service_id, (strftime('%s', substr(checked_at,1,13)||':00:00') - {OFF}), COUNT(*), SUM(status='success'), 0, 0, SUM(status='success'), SUM(iif(status='success',response_time,0)),
      MIN(iif(status='success',response_time,NULL)), MAX(iif(status='success',response_time,NULL)), MAX(id) FROM metrics GROUP BY 1, 2""")
    c.execute(f"""INSERT INTO agent_service_history(agent_id,key,healthy,latency_ms,recorded_at) {steps(days*2880)}
      SELECT agent,key,{U}%3000>0,5+{U}%40,{local(AT(30))} FROM g CROSS JOIN app WHERE agent != ''""")
    c.execute("CREATE TEMP TABLE host(n INTEGER PRIMARY KEY, id)"); c.executemany("INSERT INTO host VALUES (?,?)", enumerate(a["id"] for a in st["agents"] + st["infra"]))
    wave = f"(0.5+0.4*sin({AT(60)}/13751.0+n))"; spike = f"CASE WHEN {U}%700=0 THEN 95 ELSE {{}} END"
    c.execute(f"""INSERT INTO system_metrics(host_id,cpu_usage,mem_total,mem_used,mem_usage,disk_total,disk_used,disk_usage,net_in,net_out,disk_mount,created_at) {steps(days*1440)}
      SELECT id,{spike.format(wave+f"*60+{U}%8")},16,8,40+20*{wave}+{U}%3,100,40,40+i*0.001,{wave}*3+({U}%100)/100.0,{wave}*1.5+({U}%100)/200.0,'/',{local(AT(60))} FROM g CROSS JOIN host""")
    c.execute(f"""INSERT INTO disk_usage(host_id,at,mount,used,size) {steps(days*144)} SELECT id,CAST({AT(600)} AS INT),m,40e9+i*1e6,100e9 FROM g CROSS JOIN host CROSS JOIN (SELECT '/' m UNION SELECT '/data')""")
    done("서버와 모니터")
    now = dt.datetime.fromtimestamp(end, dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S +0000 UTC")
    c.execute("UPDATE agents SET last_seen_at=?", (now,)); c.execute("UPDATE hosts SET last_seen_at=? WHERE id!='local'", (now,)); c.execute("UPDATE agent_services SET observed_at=?, updated_at=?", (now, now))
    for a in st["apps"]:
        for sig in ("logs", "traces", "metrics"):
            c.execute("INSERT OR REPLACE INTO signal_receipts VALUES (?,?,?,?,?,?)", ("agent" if a["agent"] else "direct", a["agent"] or a["service"], a["name"], sig, int(end-days*86400)*1000, end*1000))
    for _, sql in idx: c.execute(sql)
    done("인덱스")
    for t in tables: print(f"  {t:<22}{c.execute(f'SELECT COUNT(*) FROM {t}').fetchone()[0]:>12,}")
    c.execute("PRAGMA journal_mode=WAL"); c.close(); st["end"] = end; json.dump(st, open(os.path.join(d, "state.json"), "w"), indent=1)
    print(f"DB {os.path.getsize(os.path.join(d, 'v.db'))/1e9:.1f} GB, {time.time()-t0:.0f}초")

def hours(d):
    st = json.load(open(os.path.join(d, "state.json"))); t0 = time.time(); c = sqlite3.connect(os.path.join(d, "v.db"), isolation_level=None)
    if not c.execute("SELECT 1 FROM sqlite_master WHERE name='hour_values'").fetchone():
        raise SystemExit("hour_values 표가 없습니다. 13개월 보관이 들어간 서버를 이 DB로 한 번 띄운 뒤(serve) 끄고 다시 실행하세요")
    for n, f in (("sin", math.sin), ("exp", math.exp)): c.create_function(n, 1, f, deterministic=True)
    size = lambda: c.execute("PRAGMA page_count").fetchone()[0] * c.execute("PRAGMA page_size").fetchone()[0]
    before = size(); c.execute("BEGIN")
    c.executemany("INSERT OR IGNORE INTO hour_series(target_kind, target_id, name, metric, part) VALUES (?,?,?,?,?)",
        [("server", h["id"], "", k, m) for h in st["agents"] + st["infra"] for k, m in (("cpu", ""), ("memory", ""), ("disk", ""), ("mount", "/"), ("mount", "/data"), ("net_in", ""), ("net_out", ""))] +
        [("container", a["agent"], a["name"], k, "") for a in st["apps"] if a["agent"] for k in ("cpu", "memory")])
    # 하루 주기로 오르내리고, 주말에는 낮고, 한 해 동안 조금씩 는다. 500시간에 한 번 크게 솟는다.
    last = int(time.time()) // 3600 * 3600; first = last - 395 * 86400; far = st["end"] - 7 * 86400
    c.execute(f"""INSERT OR IGNORE INTO hour_values {steps(395*24)}, v AS (
        SELECT s.id, s.metric kind, s.name container, {first}+g.i*3600 h, g.i, (0.35+0.2*sin(({first}+g.i*3600)/13751.0+s.id*0.3)) * CASE WHEN g.i/24%7 < 2 THEN 0.6 ELSE 1 END * (0.8+0.4*g.i/9480) * (0.95+({U}%100)/1000.0) x
        FROM hour_series s CROSS JOIN g WHERE {first}+g.i*3600 < {far})
      SELECT id, h, CASE WHEN kind='mount' THEN 6 WHEN container='' THEN 60 ELSE 120 END, x*u, CASE WHEN kind IN ('disk','mount') THEN x*u*1.002 WHEN {U}%500=0 THEN min(x*u*3, u*0.98) ELSE x*u*(1.1+({U}%300)/1000.0) END FROM
      (SELECT *, CASE WHEN container!='' AND kind='cpu' THEN 1 WHEN container!='' THEN 1.5e9 WHEN kind LIKE 'net%' THEN 8 ELSE 100 END u FROM v) ORDER BY id, h""")
    c.execute("COMMIT"); c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    print(f"hour_values {c.execute('SELECT COUNT(*) FROM hour_values').fetchone()[0]:,}줄, DB가 {(size()-before)/1e6:.1f}MB 늘었다, {time.time()-t0:.0f}초")

if __name__ == "__main__":
    what, d = sys.argv[1], os.path.abspath(sys.argv[2])
    if what == "setup": setup(d, sys.argv[3])
    if what == "seed": seed(d)
    if what == "hours": hours(d)
    if what == "serve":
        p, _ = start(d, sys.argv[3]); print(f"http://127.0.0.1:{PORT} admin / {PW}", flush=True)
        try: p.wait()
        except KeyboardInterrupt: p.terminate()
