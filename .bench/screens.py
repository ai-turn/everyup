"""screens.py <dir> <exe> <dist> <out.json> [n]: 그 화면 파일로 서버를 띄우고 screens.mjs를 돌린다."""
import sys, os, json, shutil, subprocess, time, vol
d, exe, dist, out = os.path.abspath(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
shutil.rmtree(os.path.join(d, "web"), ignore_errors=True); shutil.copytree(dist, os.path.join(d, "web"))
st = json.load(open(os.path.join(d, "state.json"))); p, _ = vol.start(d, exe)
try:
    time.sleep(int(os.environ.get("WAIT", "60")))
    subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "screens.mjs"), f"http://127.0.0.1:{vol.PORT}", st["server"], out, *sys.argv[5:]], check=True, env={**os.environ, "TOKEN": vol.login()})
finally: p.terminate(); p.wait()
