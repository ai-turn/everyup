#!/usr/bin/env bash
# Temporary: runs the documented commands on a real Linux Docker host.
set -euo pipefail
repo=$PWD
block() { # file, start-of-line text, nth bash/txt block after it
  python3 - "$repo/$1" "$2" "${3:-1}" <<'P'
import re,sys
s=open(sys.argv[1],encoding='utf-8').read(); i=s.index('\n'+sys.argv[2])
print(re.findall(r'^```(?:bash|txt)\n(.*?)^```',s[i:],re.S|re.M)[int(sys.argv[3])-1])
P
}
say() { printf '\n===== %s\n' "$*"; }
run() { echo "$1" | sed 's/^/+ /'; bash -euo pipefail -c "$1"; }
wait_up() { curl -fsS --retry 40 --retry-all-errors --retry-delay 1 --max-time 2 "http://localhost:${1:-3001}/api/v1/health" >/dev/null; }
api() { curl -sS -b /tmp/jar -c /tmp/jar -H 'Content-Type: application/json' -X "$1" "http://localhost:3001/api/v1$2" ${3:+-d "$3"}; echo; }
QS=docs/guide/quickstart.md; BR=docs/guide/backup-restore.md
docker version --format '{{.Server.Version}}'; docker compose version; id -u

say 'A. no .env'
mkdir -p ~/a/everyup && cd ~/a/everyup && cp "$repo/web/docker-compose.yml" .
docker compose config --images
time docker compose up -d --quiet-pull; wait_up
echo "EVERYUP variables in the container:"; docker exec everyup env | grep ^EVERYUP_ | sort || echo none
docker exec everyup ./server backup /tmp/a.db; docker exec everyup ls -A /app/data
docker logs everyup 2>&1 | grep -i 'key\|panic\|fatal' || true
docker compose down -v

say 'B. every variable empty in .env'
grep -oP '^      - \KEVERYUP_\w+' docker-compose.yml | sed 's/$/=/' > .env; wc -l .env
docker compose up -d; wait_up; docker exec everyup env | grep -c '^EVERYUP_.*=$'
docker logs everyup 2>&1 | grep -i 'fatal\|encryption key\|Database connected'
docker compose down -v

say 'C. Quick Start with .env'
mkdir -p ~/b/everyup && cd ~/b/everyup && cp "$repo/web/docker-compose.yml" .
envblock=$(block $QS '### 공개 주소' 1); envblock=${envblock//<대시보드 서버 IP>/172.17.0.1}
run "$envblock"
key=$(grep -oP 'ENCRYPTION_KEY=\K.*' .env); echo "key length ${#key}"; ls -l .env
cat >> .env <<'V'
EVERYUP_RETENTION_LOGS=9d
EVERYUP_RETENTION_SPANSDAYS=3
EVERYUP_ALLOW_PRIVATE_NETWORKS=true
V
run "$(block $QS '### 실행하기' 1)"; wait_up
docker exec everyup env | grep ^EVERYUP_ | sed "s/$key/<key>/" | sort
docker logs everyup 2>&1 | grep -i 'encryption key\|private'
api POST /auth/setup '{"username":"owner","password":"rehearsal-pass-1"}'
api GET /settings; api GET /settings/connection
docker exec everyup test ! -e /app/data/.encryption_key && echo 'no key file, as expected'

cat > /tmp/hook.py <<'P'
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(s):
        s.rfile.read(int(s.headers.get('Content-Length',0))); print('HOOK', s.path, s.headers.get('X-Rehearsal'), flush=True)
        s.send_response(200); s.end_headers()
http.server.HTTPServer(('0.0.0.0',9009),H).serve_forever()
P
python3 /tmp/hook.py > /tmp/hook.log 2>/dev/null & hook=$!; trap 'kill $hook' EXIT
api POST /notifications '{"name":"hook","type":"webhook","config":{"url":"http://172.17.0.1:9009/before","headerName":"X-Rehearsal","headerValue":"s3cret-value"}}' | tee /tmp/ch
ch=$(grep -oP '"id":"\K[^"]+' /tmp/ch | head -1)
api POST "/notifications/$ch/test"; cat /tmp/hook.log

say 'D. documented backup while running'
started=$(docker inspect -f '{{.State.StartedAt}}' everyup)
run "$(block $BR '## 백업 {' 1)"
ls -ln everyup-backup.db; [ "$started" = "$(docker inspect -f '{{.State.StartedAt}}' everyup)" ] && echo 'Web was not restarted'
python3 - "$key" <<'P'
import sqlite3,sys
c=sqlite3.connect('everyup-backup.db'); print(c.execute('pragma integrity_check').fetchone(), c.execute('pragma journal_mode').fetchone(), c.execute('select count(*) from users').fetchone())
d=open('everyup-backup.db','rb').read(); print('key in backup:', sys.argv[1].encode() in d, 'plain secret:', b's3cret-value' in d)
P
docker exec everyup ./server backup /tmp/x.db >/dev/null
set +e; docker exec everyup ./server backup /tmp/x.db; echo "existing file: exit $?"; docker exec everyup ./server bakcup; echo "typo: exit $?"; docker exec everyup ./server backup /nope/x.db; echo "bad dir: exit $?"; set -e
docker exec everyup rm /tmp/x.db

say 'E. documented cron line'
sudo mkdir -p /var/backups/everyup
line=$(block $BR '### 매일 백업하기' 1); cmd=$(sed 's/^0 3 \* \* \* //; s/\\%/%/g' <<< "$line"); echo "+ $cmd"
sudo sh -c "$cmd"; sudo ls -ln /var/backups/everyup; docker exec everyup ls -A /tmp

say 'F. restore into an empty volume on a "new server"'
docker compose down -v
mkdir -p ~/c/everyup && cp docker-compose.yml .env everyup-backup.db ~/c/everyup/ && cd ~/c/everyup
restore=$(block $BR '## 복원 {' 1)
run "$restore"; wait_up; docker exec everyup ls -lna /app/data
rm -f /tmp/jar; api POST /auth/login '{"username":"owner","password":"rehearsal-pass-1"}'
: > /tmp/hook.log; api POST "/notifications/$ch/test"; cat /tmp/hook.log; grep -q 's3cret-value' /tmp/hook.log

say 'G. restore over existing data, and healthy'
run "$restore"; wait_up; api POST /auth/login '{"username":"owner","password":"rehearsal-pass-1"}'
for _ in $(seq 40); do h=$(docker inspect -f '{{.State.Health.Status}}' everyup); [ "$h" = healthy ] && break; sleep 1; done; echo "health: $h"

say 'H. wrong key, then docker cp ownership'
cp .env .env.keep; sed -i "s/ENCRYPTION_KEY=.*/ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env; docker compose up -d; wait_up
api POST "/notifications/$ch/test"; mv .env.keep .env
docker compose down; docker compose create
docker cp everyup-backup.db everyup:/app/data/monitoring.db; docker compose up -d; sleep 5
docker run --rm -v everyup_everyup-data:/d alpine ls -lna /d; docker logs everyup 2>&1 | tail -3; docker inspect -f '{{.State.Status}} restarts={{.RestartCount}}' everyup

say 'I. generated key and another port'
docker compose down -v; echo 'EVERYUP_SERVER_PORT=8088' > .env; docker compose up -d; wait_up 8088; docker port everyup
gen=$(bash -c "$(block $BR '## 암호화 키 보관' 1)"); echo "generated key length ${#gen}"
for _ in $(seq 40); do h=$(docker inspect -f '{{.State.Health.Status}}' everyup); [ "$h" = healthy ] && break; sleep 1; done; echo "health: $h"
docker compose down -v; say DONE
