package handlers

import (
	"os/exec"
	"strings"
	"testing"
)

// Lets the real command run against a stand-in for docker: what it would run in the database's container runs
// here, with clients that keep what they were told. Real databases are covered by hand, see the pull request.
const agentDatabaseHarness = `set -eu
work=$(mktemp -d)
export WORK="$work" CALLS="$work/calls"
mkdir "$work/bin"
export PATH="$work/bin:$PATH"
cat > "$work/database.sh" <<'EVERYUP_SCRIPT'
__SCRIPT__
EVERYUP_SCRIPT
stub() { { echo '#!/bin/sh'; echo 'printf "%s\n" "${0##*/} $*" >> "$CALLS"'; cat; } > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub docker <<'S'
case "$1" in
  ps) printf 'shop-db-1 mysql:8\nmy-collector registry.example.com/everyup-agent:1.2\n'; exit ;;
  inspect) case "$3" in *Args*) printf '%b' "${ARGS:-}" ;; *) echo /shop-db-1 ;; esac; exit ;;
esac
shift
[ "$1" != -i ] || shift
if [ "$1" = -e ]; then export "$2"; shift 2; fi
case "$1 ${2:-} ${3:-} ${4:-}" in
  "my-collector everyup-agent database ") echo "usage: everyup-agent database find ...${OLD-[<service>]}"; exit 2 ;;
  "my-collector everyup-agent database find") [ -z "${GONE:-}" ] || { echo "There is no container shop:db on this server."; exit 1; }; echo 0123abcd ;;
  "my-collector everyup-agent database forget") echo "No database with this ID is connected on this server: x"; exit 1 ;;
  "my-collector everyup-agent database connect")
    if [ "$#" = 7 ]; then exit "${FIRST:-4}"; fi
    cat > "$WORK/password"; echo "$8 ${9:-}" > "$WORK/user"
    [ -z "${REFUSED:-}" ] || { echo "The database does not answer."; exit 1; }
    echo "Connected to MySQL 8.4.0." ;;
  *) shift; exec "$@" ;;
esac
S
stub mysql <<'S'
[ "${MYSQL_PWD:-}" = "root secret" ] || { echo "Access denied" >&2; exit 1; }
tee -a "$WORK/sql" | grep -q "SELECT COUNT" && echo "${FOUND:-0}" || true
S
stub mysqld <<'S'
echo "mysqld  Ver 8.4.0 for Linux on x86_64"
S
stub psql <<'S'
sql=$(cat); printf '%s\n' "$sql" >> "$WORK/sql"
case "$sql" in *pg_is_in_recovery*) echo "${STANDBY:-f}" ;; *"count(*)"*) echo 0 ;; *shared_preload*) echo "${PRELOAD:-}" ;; esac
S
stub redis-cli <<'S'
while read -r line; do
  printf '%s\n' "$line" >> "$WORK/sql"
  case "$line" in
    *) [ "$REDISCLI_AUTH" = "redis secret" ] || { echo "NOAUTH Authentication required."; continue; }
      case "$line" in PING) echo PONG ;; "ACL SAVE") echo ERR ;; "CONFIG REWRITE") echo "${REWRITE:-OK}" ;; *) echo "${ACL:-OK}" ;; esac ;;
  esac
done
S
stub sqlplus <<'S'
sql=$(cat); printf '%s\n' "$sql" >> "$WORK/sql"
case "$sql" in
  *'v$services'*) printf 'FREEPDB1   freepdb1\nSHOP   shop.example.com\n' ;;
  *dba_users*) echo "found${FOUND:-0}" ;;
  *"CREATE USER"*) [ -z "${POLICY:-}" ] || { printf 'CREATE USER IDENTIFIED BY "%s"\n*\nERROR at line 1:\nORA-28003: password verification failed\n' "$(cat "$WORK/password" 2>/dev/null)"; exit 1; } ;;
esac
S
stub mongosh <<'S'
[ "$EVERYUP_ADMIN_PASSWORD" = "mongo secret" ] || { echo "Authentication failed"; exit 1; }
printf '%s\n' "$EVERYUP_JS" "$EVERYUP_PASSWORD" >> "$WORK/sql"; echo "everyup made"
S
stub curl <<'S'
settings=$(cat)
case "$*" in *https://*) exit 35 ;; esac # this one has no encryption
printf '%s\n' "$*" "$settings" >> "$WORK/sql"
case "$settings" in *'user = "elastic:elastic \"secret"'*) ;; *) printf '{}\n401\n'; exit ;; esac
case "$*" in *"-X GET"*) printf '{}\n404\n' ;; *) printf '{}\n200\n' ;; esac
S
stub stty </dev/null

# Without a terminal, which the command would ask its questions in.
alone=$(command -v setsid) && alone="$alone -w" || alone=
run() { : > "$CALLS"; : > "$work/sql"; rm -f "$work/user" "$work/password"; $alone sh -s -- https://monitor.example.com/ "$@" < "$work/database.sh" > "$work/out" 2>&1; }
refused() { if run "$@"; then echo "should have failed"; exit 1; fi; }
has() { grep -qF -- "$1" "$work/$2" || { echo "$2 lacks [$1]:"; cat "$work/$2"; exit 1; }; }
lacks() { if grep -qF -- "$1" "$work/$2"; then echo "$2 has [$1]:"; cat "$work/$2"; exit 1; fi; }
# Passwords reach the clients, and nothing that others can read.
secret() { for file in calls out; do lacks "$1" "$file"; done; }
case=start
trap 'code=$?; [ $code = 0 ] || { echo "failed in case: $case"; cat "$work/out"; }; rm -rf "$work"' EXIT
id=0B1C2D3E-4f5a-4b6c-8d7e-9f0a1b2c3d4e

case="MySQL"
MYSQL_ROOT_PASSWORD="root secret" run db $id mysql shop:db
has "SET SESSION sql_log_bin = 0;" sql
has "CREATE USER IF NOT EXISTS 'everyup_0b1c2d3e'@'%' IDENTIFIED BY '$(cat "$work/password")';" sql
has everyup_0b1c2d3e user
has "Connected to MySQL 8.4.0." out
has "Done." out
has "sudo sh -s -- 'https://monitor.example.com' remove-db '$id' 'mysql' 'shop:db'" out
lacks DROP sql
secret "root secret"; secret "$(cat "$work/password")"

case="a secret file"
printf 'root secret' > "$work/secret"
MYSQL_ROOT_PASSWORD_FILE="$work/secret" run db $id mysql shop:db
has Done. out

case="connected already"
FIRST=0 run db $id mysql shop:db
has Done. out
lacks CREATE sql

case="the account does not work"
if MYSQL_ROOT_PASSWORD="root secret" REFUSED=1 run db $id mysql shop:db; then exit 1; fi
has "The database does not answer." out
has "Nothing was changed." out
has "DROP USER IF EXISTS 'everyup_0b1c2d3e'@'%';" sql
if MYSQL_ROOT_PASSWORD="root secret" REFUSED=1 FOUND=1 run db $id mysql shop:db; then exit 1; fi
lacks DROP sql

case="no password to be found, and no terminal"
refused db $id mysql shop:db
has "This database needs a step by hand." out

case="PostgreSQL"
PRELOAD=pg_stat_statements run db $id postgresql shop:db
has "GRANT pg_monitor TO everyup_0b1c2d3e;" sql
has "CREATE EXTENSION IF NOT EXISTS pg_stat_statements" sql
if STANDBY=t run db $id postgresql shop:db; then exit 1; fi
has "This PostgreSQL is a standby" out
lacks "CREATE ROLE" sql

case="Redis"
ARGS='redis-server\n--requirepass\nredis secret\n' run db $id redis shop:db
has "ACL SETUSER everyup_0b1c2d3e reset on >$(cat "$work/password") +info +ping" sql
has everyup_0b1c2d3e user
secret "redis secret"; secret "$(cat "$work/password")"
ARGS='sh\n-c\nexec redis-server --requirepass "$SECRET" --appendonly yes\n' SECRET="redis secret" run db $id redis shop:db
has everyup_0b1c2d3e user
ARGS='redis-server\n--requirepass\nredis secret\n' REWRITE=ERR run db $id redis shop:db
has "ACL DELUSER everyup_0b1c2d3e" sql
has "redis secret" password
has "-" user
secret "redis secret"
REDIS_PASSWORD="redis secret" ACL="ERR unknown command" run db $id redis shop:db
has "redis secret" password
refused db $id redis shop:db
has "This database needs a step by hand." out

case="Oracle"
run db $id oracle shop:db
has 'ALTER SESSION SET CONTAINER = "FREEPDB1";' sql
has 'CREATE USER everyup_0b1c2d3e IDENTIFIED BY "'"$(cat "$work/password")"'" PROFILE everyup_0b1c2d3e;' sql
has 'GRANT SELECT ON SYS.V_$SESSION TO everyup_0b1c2d3e;' sql
has "everyup_0b1c2d3e freepdb1" user
has "several databases: FREEPDB1 SHOP. EveryUp reads FREEPDB1." out
secret "$(cat "$work/password")"
DB_SERVICE=shop FOUND=1 run db $id oracle shop:db
has "everyup_0b1c2d3e shop.example.com" user
has "ALTER USER everyup_0b1c2d3e" sql
lacks "CREATE PROFILE" sql
if POLICY=1 run db $id oracle shop:db; then exit 1; fi
has "ORA-28003" out
lacks "IDENTIFIED BY" out
OLD= refused db $id oracle shop:db
has "too old" out

case="MongoDB"
MONGO_INITDB_ROOT_PASSWORD="mongo secret" run db $id mongodb shop:db
has "roles: ['clusterMonitor']" sql
has "$(cat "$work/password")" sql
has everyup_0b1c2d3e user
secret "mongo secret"; secret "$(cat "$work/password")"
refused db $id mongodb shop:db
has "This database needs a step by hand." out
MONGO_INITDB_ROOT_PASSWORD="mongo secret" run remove-db $id mongodb shop:db
has "db.dropUser('everyup_0b1c2d3e')" sql
has "was deleted." out

case="Elasticsearch"
ELASTIC_PASSWORD='elastic "secret' run db $id elasticsearch shop:db
has 'data = "{\"cluster\": [\"monitor\"]}"' sql
has '\"roles\": [\"everyup_0b1c2d3e\"]' sql
has everyup_0b1c2d3e user
secret 'elastic "secret'; secret "$(cat "$work/password")"
ELASTIC_PASSWORD=wrong refused db $id elasticsearch shop:db
has "This database needs a step by hand." out
ELASTIC_PASSWORD='elastic "secret' run remove-db $id elasticsearch shop:db
has "DELETE -H" sql
has "was deleted." out

case="disconnect"
MYSQL_ROOT_PASSWORD="root secret" run remove-db $id mysql shop:db
has "DROP USER IF EXISTS" sql
has "was deleted." out
run remove-db $id mysql shop:db
has "it is still there. Delete it: DROP USER" out
GONE=1 run remove-db $id mysql shop:db
has "There is no container" out

case="input"
refused db "$id'; x" mysql shop:db
refused db $id db2 shop:db
refused db $id mysql "shop'db"
`

func TestAgentDatabaseScript(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh")
	}
	cmd := exec.Command(sh, "-s")
	cmd.Stdin = strings.NewReader(strings.Replace(agentDatabaseHarness, "__SCRIPT__", agentDatabaseScript, 1))
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
}

// The server's command writes some of the SQL for a person to run. It has to be the same account.
func TestAgentDatabaseAccountsAreTheSame(t *testing.T) {
	for _, line := range strings.Split(shellFunction(agentDatabaseTemplate, "postgresql_account_sql"), "\n") {
		if strings.HasSuffix(line, ";") && !strings.Contains(collectorInstallScript, line) {
			t.Errorf("collector_install.sh does not have: %s", line)
		}
	}
	if !strings.Contains(collectorInstallScript, "ACL SETUSER $db_user reset on >$db_password +info +ping") {
		t.Error("collector_install.sh makes another account in Redis")
	}
}
