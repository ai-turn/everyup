"""prep.py <dir>: 직접 연결한 앱 세 개를 첫 Docker 서버로 옮긴다."""
import json, os, sqlite3, sys
d = sys.argv[1]; f = os.path.join(d, "state.json"); st = json.load(open(f))
c = sqlite3.connect(os.path.join(d, "v.db"))
st["server"] = c.execute("SELECT server_id FROM agents WHERE id=?", (st["agents"][0]["id"],)).fetchone()[0]
ids = [a["service"] for a in st["apps"] if not a["agent"]][:3]
c.executemany("UPDATE observed_services SET server_id=? WHERE id=?", [(st["server"], i) for i in ids]); c.commit()
json.dump(st, open(f, "w"))
