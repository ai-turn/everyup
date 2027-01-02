"""first.py <dir> <exe> <out.json>: 켠 뒤 집계를 다 둘 때까지의 시간, 그동안의 수집 지연, 첫 화면 시간, 집계 크기."""
import sys, os, json, time, sqlite3, struct, threading, urllib.request, datetime as dt, vol
d, exe, out = os.path.abspath(sys.argv[1]), sys.argv[2], sys.argv[3]
st = json.load(open(os.path.join(d, "state.json"))); app = st["apps"][st["direct"]]
iso = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
def vi(n):
    b = b""
    while n > 127: b += bytes([n & 127 | 128]); n >>= 7
    return b + bytes([n])
ld = lambda f, b: vi(f << 3 | 2) + vi(len(b)) + b
def body():
    rec = vi(1 << 3 | 1) + struct.pack("<Q", time.time_ns()) + vi(2 << 3) + vi(9) + ld(3, b"INFO") + ld(5, ld(1, b"handled GET /bench in 3ms"))
    res = ld(1, ld(1, b"service.name") + ld(2, ld(1, app["name"].encode())))
    return ld(1, ld(1, res) + ld(2, ld(2, rec) * 20))
def post():
    r = urllib.request.Request(f"http://127.0.0.1:{vol.PORT}/api/v1/otlp/v1/logs", method="POST", data=body(), headers={"Content-Type": "application/x-protobuf", "Authorization": "Bearer " + app["key"]})
    a = time.time(); urllib.request.urlopen(r, timeout=60).read(); return time.time() - a
def kept():
    c = sqlite3.connect(f"file:{d}/v.db?mode=ro", uri=True, timeout=30)
    try: return [c.execute(f"SELECT COUNT(*), COALESCE(SUM(LENGTH(data)+120),0) FROM {t}").fetchone() for t in ("traffic_slots", "traffic_hours")]
    finally: c.close()
p, sec = vol.start(d, exe); t0 = time.time(); stop = False; lat = []; res = {"시작(초)": round(sec, 2)}
def loop():
    while not stop:
        lat.append(post()); time.sleep(0.2)
try:
    tok = vol.login(); th = threading.Thread(target=loop); th.start()
    E = st["end"]; first = {}
    A = st["agents"][0]["id"]; S = st["server"]
    for name, path in (("서버 로그 목록", f"/servers/{S}/logs?limit=25&"), ("서버 로그 발생량", f"/servers/{S}/log-histogram?"), ("서버 요청 추이", f"/servers/{S}/request-stats?"), ("Docker 요청 추이", f"/agents/{A}/request-stats?")):
        a = time.time()
        try: vol.call("GET", f"{path}from={iso(E-86400)}&to={iso(E)}", token=tok, timeout=120); first[name] = round(time.time() - a, 2)
        except Exception as e: first[name] = str(e)
    res["켠 직후 24시간(초)"] = first
    last, since = None, time.time()
    while time.time() - t0 < 2400:
        k = kept()
        if last is None or k[0][0] + k[1][0] - last > 3: last, since = k[0][0] + k[1][0], time.time()
        if time.time() - since > 45: break
        time.sleep(3)
    res["집계를 다 둔 시각(초)"] = round(since - t0); res["집계"] = kept()
    stop = True; th.join(); lat.sort()
    res["수집 지연 ms 중앙/p95/최대"] = [round(lat[int(len(lat)*q)]*1000, 1) for q in (.5, .95)] + [round(lat[-1]*1000, 1)]
    for l in open(f"/proc/{p.pid}/status"):
        if l.startswith("VmHWM"): res["최대 MB"] = int(l.split()[1]) // 1024
finally: stop = True; p.terminate(); p.wait()
res["DB GB"] = round(os.path.getsize(os.path.join(d, "v.db"))/1e9, 3)
json.dump(res, open(out, "w"), ensure_ascii=False, indent=1); print(json.dumps(res, ensure_ascii=False), flush=True)
