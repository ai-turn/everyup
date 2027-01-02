"""bench.py <dir> <exe> <out.json> [--n=12] [--wait=S]: 서버 하나의 로그·요청 조회 시간(p50/p95). 없는 조회(404)는 건너뛴다."""
import sys, os, json, time, urllib.parse, datetime as dt, vol
d, exe, out = os.path.abspath(sys.argv[1]), sys.argv[2], sys.argv[3]
opt = lambda k, v: next((int(a.split("=")[1]) for a in sys.argv if a.startswith(f"--{k}=")), v)
N, wait = opt("n", 12), opt("wait", 60)
st = json.load(open(os.path.join(d, "state.json"))); end = st["end"]
iso = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
A, S = st["agents"][0]["id"], st["server"]; app = st["apps"][0]; C = f"/agents/{A}/services/{urllib.parse.quote(app['skey'], safe='')}"; V = f"/servers/{S}"
def q(h, shift):
    w = f"from={iso(end-h*3600-shift)}&to={iso(end-shift)}"
    r = {}
    for who, b in (("서버", V), ("컨테이너", C)):
        r |= {f"{who} 로그 목록": f"{b}/logs?limit=25&{w}", f"{who} 로그 목록 error": f"{b}/logs?limit=25&level=error&{w}", f"{who} 로그 목록 20쪽": f"{b}/logs?limit=25&offset=500&{w}",
              f"{who} 로그 발생량": f"{b}/log-histogram?{w}", f"{who} 로그 패턴": f"{b}/log-patterns?{w}", f"{who} 요청 추이": f"{b}/request-stats?{w}", f"{who} 상태 요약": f"{b}/request-status-summary?{w}",
              f"{who} Endpoint": f"{b}/request-endpoints?{w}", f"{who} 오류 유형": f"{b}/request-errors?{w}", f"{who} 요청 목록": f"{b}/requests?limit=10&{w}", f"{who} 요청 목록 오류만": f"{b}/requests?limit=10&errorsOnly=true&{w}",
              f"{who} 로그 글자 검색": f"{b}/logs?limit=25&search=refused&{w}", f"{who} 로그 발생량 글자 검색": f"{b}/log-histogram?search=refused&{w}", f"{who} 로그 패턴 하나": f"{b}/logs?limit=25&fingerprint={FP}&{w}",
              f"{who} 로그 발생량 패턴 하나": f"{b}/log-histogram?fingerprint={FP}&{w}", f"{who} 트레이스의 로그": f"{b}/logs?limit=25&traceId={TR}", f"{who} 트레이스의 요청": f"{b}/requests?limit=10&traceId={TR}"}
    r |= {"지금: 로그 요약": f"/logs/summary?serverId={S}&{w}", "지금: 컨테이너 패턴": f"/logs/patterns?agentId={A}&limit=50&{w}", "지금: Docker 요청 추이": f"/agents/{A}/request-stats?{w}", "지금: Docker 상태 요약": f"/agents/{A}/request-status-summary?{w}"}
    return r
p95 = lambda v: sorted(v)[max(0, -(-95*len(v)//100) - 1)]
p, sec = vol.start(d, exe); res = {"시작(초)": round(sec, 2), "q": {}}; FP = TR = "x"
mem = lambda k: next((int(l.split()[1]) // 1024 for l in open(f"/proc/{p.pid}/status") if l.startswith(k)), 0) if os.path.exists("/proc") else 0
try:
    tok = vol.login(); time.sleep(wait)
    recent = f"from={iso(end-86400)}&to={iso(end)}"
    logs = vol.call("GET", f"{C}/logs?limit=200&level=warn&{recent}", token=tok)["data"]
    FP = logs[0]["fingerprint"]; TR = next((l["traceId"] for l in logs if l.get("traceId")), "x")
    for h in (1, 24, 168):
        for name in q(h, 0):
            ts = []
            for i in range(N):
                a = time.time()
                try: vol.call("GET", q(h, i*37)[name], token=tok, timeout=60)
                except Exception as e:
                    if "404" not in str(e): print("ERR", h, name, e, flush=True)
                    ts = []; break
                ts.append(time.time() - a)
                if sum(ts) > 8: break
            if ts: res["q"][f"{h}h {name}"] = [round(x*1000) for x in (ts[0], sorted(ts)[len(ts)//2], p95(ts))]
    # 이전 Docker 서버의 컨테이너별 요청 표: 컨테이너마다 요약을 한 번씩 브라우저처럼 여섯 개씩 부른다
    from concurrent.futures import ThreadPoolExecutor
    for h in (1, 24, 168):
        ts = []
        for i in range(5):
            w = f"from={iso(end-h*3600-i*37)}&to={iso(end-i*37)}"; a = time.time()
            with ThreadPoolExecutor(6) as ex: list(ex.map(lambda s: vol.call("GET", f"/agents/{A}/services/{urllib.parse.quote(s['key'], safe='')}/request-status-summary?{w}", token=tok, timeout=60), st["agents"][0]["services"]))
            ts.append(time.time() - a)
        res["q"][f"{h}h 지금: 컨테이너별 요청 표"] = [round(x*1000) for x in (ts[0], sorted(ts)[2], max(ts))]
    res["최대 MB"] = mem("VmHWM")
finally: p.terminate(); p.wait()
res["DB GB"] = round(os.path.getsize(os.path.join(d, "v.db"))/1e9, 2)
json.dump(res, open(out, "w"), ensure_ascii=False, indent=1)
print({k: v for k, v in res.items() if k != "q"})
names = list(dict.fromkeys(k.split(" ", 1)[1] for k in res["q"]))
for n in names: print(f"{n:<22}", *(f"{h}h " + "/".join(map(str, res["q"].get(f"{h}h {n}", ["-"]))) for h in (1, 24, 168)), sep="\t", flush=True)
