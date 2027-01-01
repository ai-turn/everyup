package handlers

import (
	"os/exec"
	"regexp"
	"strings"
	"testing"
)

// collectorStubs lets the real installer run against stub package and service commands in a temporary root, so its
// branches are covered without touching the machine. A real Linux server covers the rest.
const collectorStubs = `set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export WORK="$work" CALLS="$work/calls"
mkdir "$work/bin" "$work/systemd"
export PATH="$work/bin:$PATH"
cat > "$work/install.sh" <<'EVERYUP_SCRIPT'
__SCRIPT__
EVERYUP_SCRIPT
sed -i "s|/etc/otelcol-contrib|$work/etc|g; s|/run/systemd/system|$work/systemd|g; s|/etc/debian_version|$work/debian|g; s|/var/lib/otelcol-contrib|$work/state|g; s|/etc/tmpfiles.d|$work/tmpfiles.d|g; s|-o \"\$service\" -g \"\$service\"||" "$work/install.sh"

stub() { { echo '#!/bin/sh'; echo 'printf "%s\n" "${0##*/} $*" >> "$CALLS"'; cat; } > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub id <<'S'
case "$1" in -nG) echo otelcol-contrib ;; *) echo 0 ;; esac
S
# The service's user reads nothing under a folder named closed, until an access rule lets it.
stub runuser <<'S'
shift 6
for f; do case "$f" in */closed/*) [ -f "$WORK/acl-set" ] || echo "$f" ;; esac; done
S
stub getfacl <<'S'
case "$1 $2" in "-cp "*/closed) if [ -f "$WORK/acl-set" ]; then echo user:otelcol-contrib:r-x; fi ;; esac
S
stub setfacl <<'S'
case "$1" in --restore=*) rm -f "$WORK/acl-set" ;; *) [ -n "${NO_ACL:-}" ] || touch "$WORK/acl-set" ;; esac
S
stub uname <<'S'
case "$1" in -m) echo "${MACHINE:-x86_64}" ;; *) echo Linux ;; esac
S
for name in sleep chown journalctl usermod gpasswd; do stub "$name" </dev/null; done
# The Collector reads the third line written to the journal, and saves its place.
stub logger <<'S'
cat >> "$WORK/marks"
[ -z "${UNREAD:-}" ] || exit 0
[ "$(grep -c '^MESSAGE=' "$WORK/marks")" -lt 3 ] || for yaml in "$WORK"/etc/everyup-logs-*.yaml; do app=${yaml##*/everyup-logs-}; printf '\0$.journald_input.lastReadCursor\0' > "$WORK/state/everyup/receiver_journald_everyup-${app%.yaml}"; done
S
stub sha256sum <<'S'
cat > /dev/null
[ -z "${BAD_CHECKSUM:-}" ]
S
stub curl <<'S'
[ -z "${OFFLINE:-}" ] || exit 6
case "$*" in *versions.sh) while [ "$1" != -o ]; do shift; done; echo '[ -z "${NO_VERSIONS:-}" ] && echo "$* $(cat)" > "$WORK/versions"' > "$2" ;; esac
S
# The package: installing it writes the example config and the default options, unless a file is already there.
cat > "$work/bin/install-package" <<'S'
#!/bin/sh
mkdir -p "$WORK/etc"
echo 0.167.0 > "$WORK/package"
[ -f "$WORK/etc/config.yaml" ] || echo example > "$WORK/etc/config.yaml"
[ -f "$WORK/etc/otelcol-contrib.conf" ] || echo "OTELCOL_OPTIONS=\"--config=$WORK/etc/config.yaml\"" > "$WORK/etc/otelcol-contrib.conf"
S
chmod +x "$work/bin/install-package"
stub dpkg <<'S'
install-package
S
stub dpkg-query <<'S'
case "$2" in
  *Version*) [ -f "$WORK/package" ] && printf 'installed %s' "$(cat "$WORK/package")" ;;
  *) echo " $WORK/etc/config.yaml $(echo example | md5sum | cut -d' ' -f1)" ;;
esac
S
stub rpm <<'S'
case "$1" in
  -q) if [ -f "$WORK/package" ]; then cat "$WORK/package"; else echo "package is not installed"; exit 1; fi ;;
  -V) [ "$(cat "$WORK/etc/config.yaml")" = example ] || echo "S.5....T.  c $WORK/etc/config.yaml" ;;
  *) install-package ;;
esac
S
stub systemd-run <<'S'
# With SELinux the service cannot be given a file as its output, only a pipe.
if [ -f /dev/stdout ] || [ -f /dev/stderr ]; then echo "Remote peer disconnected" >&2; exit 1; fi
[ -z "${INVALID:-}" ] || { echo "invalid keys: nonsense"; exit 1; }
S
stub systemctl <<'S'
case "$1" in
  cat) case "$2" in otelcol-contrib) [ -f "$WORK/package" ] ;; *) [ "$2" = nginx ] ;; esac ;;
  is-active) [ -f "$WORK/active" ] ;;
  restart) if [ -n "${CRASH:-}" ]; then rm -f "$WORK/active"; else touch "$WORK/active"; fi ;;
  disable) rm -f "$WORK/active" ;;
  show) case "$*" in *ExecStart*) echo "${EXEC_START:-otelcol-contrib \$OTELCOL_OPTIONS}" ;; *) echo MainPID=42 ;; esac ;;
esac
S

reset() { rm -rf "$work/etc" "$work/package" "$work/active" "$work/debian" "$work/calls"; : > "$work/calls"; [ "$1" = rpm ] || touch "$work/debian"; }
install() { { echo "EVERYUP_API_KEY='everyup_test'"; cat "$work/install.sh"; } | sh -s -- "$@" > "$work/out" 2>&1; }
refused() { if install https://monitor.example.com/ "$@"; then echo "should have failed"; cat "$work/out"; exit 1; fi; }
options() { sed -n 's/^OTELCOL_OPTIONS=//p' "$work/etc/otelcol-contrib.conf"; }
equal() { [ "$1" = "$2" ] || { echo "case $case: got [$1], want [$2]"; cat "$work/out"; exit 1; }; }
trap 'code=$?; [ $code = 0 ] || { echo "failed in case: $case"; cat "$work/out"; }; rm -rf "$work"' EXIT
ours="--config=$work/etc/everyup.yaml"
`

const collectorHarness = collectorStubs + `
for format in deb rpm; do
  case="$format: new server"; reset $format
  install https://monitor.example.com/
  equal "$(options)" "\"$ours\""
  grep -q "otelcol-contrib_0.167.0_linux_amd64.$format" "$CALLS"
  grep -qF 'endpoint: "https://monitor.example.com/api/v1/otlp"' "$work/etc/everyup.yaml"
  grep -qF 'Authorization: "Bearer everyup_test"' "$work/etc/everyup.yaml"
  grep -q 'level: none' "$work/etc/everyup.yaml"
  equal "$(stat -c %a "$work/etc/everyup.yaml")" 640
  equal "$(cat "$work/versions")" "install https://monitor.example.com everyup_test"
  if grep -q everyup_test "$CALLS" "$work/out"; then echo "the key leaked into a command line or the output"; exit 1; fi

  case="$format: second run"; cp -r "$work/etc" "$work/first"; : > "$CALLS"
  install https://monitor.example.com/
  diff -r "$work/first" "$work/etc"; rm -r "$work/first"
  if grep -q '^curl.*opentelemetry' "$CALLS"; then echo "downloaded again"; exit 1; fi

  case="$format: the list of programs cannot be sent"
  NO_VERSIONS=1 install https://monitor.example.com/
  grep -q 'could not be sent' "$work/out"; grep -q '^Done' "$work/out"; test -f "$work/active"

  case="$format: a Collector already in use"; reset $format
  install-package; echo mine > "$work/etc/config.yaml"; echo 0.150.0 > "$work/package"; touch "$work/active"
  printf '# note\nOTELCOL_OPTIONS="--config=%s --config /srv/more.yaml --set=a=b"\nTOKEN=x\n' "$work/etc/config.yaml" > "$work/etc/otelcol-contrib.conf"
  cp "$work/etc/otelcol-contrib.conf" "$work/conf.before"
  install https://monitor.example.com
  equal "$(options)" "\"--config=$work/etc/config.yaml --config=/srv/more.yaml --set=a=b $ours\""
  equal "$(cat "$work/etc/config.yaml") $(cat "$work/package")" "mine 0.150.0"
  grep -q '^TOKEN=x$' "$work/etc/otelcol-contrib.conf"
  if grep -q 'level: none' "$work/etc/everyup.yaml"; then echo "turned off the server's own Collector metrics"; exit 1; fi

  case="$format: rejected configuration"
  cp "$work/conf.before" "$work/etc/otelcol-contrib.conf"; echo previous > "$work/etc/everyup.yaml"
  export INVALID=1; refused; unset INVALID
  cmp "$work/conf.before" "$work/etc/otelcol-contrib.conf"
  equal "$(cat "$work/etc/everyup.yaml")" previous
  grep -q 'invalid keys: nonsense' "$work/out"
  test -f "$work/active"

  case="$format: crash after the restart"
  export CRASH=1; refused; unset CRASH
  cmp "$work/conf.before" "$work/etc/otelcol-contrib.conf"
  equal "$(cat "$work/etc/everyup.yaml")" previous
done

case="old package only EveryUp uses"; reset deb
install https://monitor.example.com; echo 0.150.0 > "$work/package"
install https://monitor.example.com
equal "$(cat "$work/package")" 0.167.0

case="new server, rejected"; reset deb
export INVALID=1; refused; unset INVALID
test ! -e "$work/etc/everyup.yaml"
grep -q '^systemctl disable --now' "$CALLS"

case="offline"; reset deb
export OFFLINE=1; refused; unset OFFLINE
grep -q 'copy that file here' "$work/out"

case="checksum"; reset deb
export BAD_CHECKSUM=1; refused; unset BAD_CHECKSUM
if grep -q '^dpkg ' "$CALLS"; then echo "installed an unverified package"; exit 1; fi

case="service with its own ExecStart"; reset deb; install-package
export EXEC_START=/opt/otelcol; refused; unset EXEC_START
grep -q 'by hand' "$work/out"

case="arm64"; reset rpm
MACHINE=aarch64 install https://monitor.example.com
grep -q 'linux_arm64.rpm' "$CALLS"

case="unsafe address"; reset deb
if install 'https://x.example.com/"$(id)'; then exit 1; fi
if sh "$work/install.sh" https://monitor.example.com > "$work/out" 2>&1; then echo "ran without a key"; exit 1; fi
grep -q 'API key is missing' "$work/out"

mkdir -p "$work/my logs" "$work/closed"; : > "$work/my logs/it's \$1.log"; : > "$work/closed/app.log"
logs="--config=$work/etc/everyup-logs-app-1.yaml"; yaml="$work/etc/everyup-logs-app-1.yaml"
gate=--feature-gates=confmap.enableMergeAppendOption

case="logs on a new server"; reset deb
install https://monitor.example.com logs app-1 "$work/my logs/*.log" nginx
equal "$(options)" "\"$logs\""
grep -qF -- "- '$work/my logs/*.log'" "$yaml"
grep -qF -- "- '$work/my logs/*.log{.,-}[0-9]*'" "$yaml"
grep -qF -- "- 'nginx'" "$yaml"
grep -qF 'receivers: [file_log/everyup-app-1, journald/everyup-app-1]' "$yaml"
grep -q 'level: none' "$yaml"
grep -q '^usermod -aG systemd-journal otelcol-contrib$' "$CALLS"
equal "$(stat -c %a "$yaml")" 640
if grep -q everyup_test "$CALLS" "$work/out"; then echo "the key leaked"; exit 1; fi
grep -qF "expr: 'attributes[\"syslog.identifier\"] == \"everyup-install\"'" "$yaml"
equal "$(grep -c '^OBJECT_SYSTEMD_UNIT=nginx.service$' "$work/marks") $(grep -c '^SYSLOG_IDENTIFIER=everyup-install$' "$work/marks")" "3 3"

case="the place in the journal is known"; rm "$work/marks"
install https://monitor.example.com logs app-1 nginx; test ! -e "$work/marks"

case="the Collector does not read the journal"
UNREAD=1 install https://monitor.example.com logs app-2 nginx
grep -q '^OBJECT_SYSTEMD_UNIT=nginx.service$' "$work/marks"; grep -q 'has not read the journal of nginx.service' "$work/out"; grep -q '^Done' "$work/out"
rm "$work/etc/everyup-logs-app-2.yaml" "$work/marks"

case="a path that YAML and the Collector would change"
install https://monitor.example.com logs app-1 "$work/my logs/it's \$1.log"
grep -qF -- "- '$work/my logs/it''s \$\$1.log'" "$yaml"
grep -q 'on_truncate: read_new' "$yaml"; grep -q 'fsync: true' "$yaml"
if grep -q journald "$yaml"; then echo "kept a source that was not asked for"; exit 1; fi
test ! -e "$work/marks"

case="infrastructure and logs side by side"
install https://monitor.example.com
equal "$(options)" "\"$logs $ours\""

case="logs next to another configuration"; reset deb
install-package; echo mine > "$work/etc/config.yaml"
install https://monitor.example.com logs app-1 nginx
equal "$(options)" "\"--config=$work/etc/config.yaml $gate $logs\""
install https://monitor.example.com logs app-1 nginx
equal "$(options)" "\"--config=$work/etc/config.yaml $gate $logs\""

case="a file the Collector cannot read"; reset deb
install https://monitor.example.com logs app-1 "$work/closed/*.log"
grep -q '^setfacl -d' "$CALLS"
equal "$(cat "$work/tmpfiles.d/everyup-logs-app-1.conf")" "a+ \"$work/closed\" - - - - u:otelcol-contrib:r-x,m::r-x"
rm "$work/acl-set"; export NO_ACL=1; refused logs app-2 "$work/closed/app.log"; unset NO_ACL
grep -qF "$work/closed/app.log" "$work/out"; grep -q 'cannot read' "$work/out"
test ! -e "$work/etc/everyup-logs-app-2.yaml"; test ! -e "$work/tmpfiles.d/everyup-logs-app-2.conf"

case="access is taken back when the change fails"
export INVALID=1; refused logs app-2 "$work/closed/app.log" nginx; unset INVALID
grep -q '^gpasswd -d otelcol-contrib systemd-journal$' "$CALLS"
test ! -e "$work/tmpfiles.d/everyup-logs-app-2.conf"; test -e "$work/tmpfiles.d/everyup-logs-app-1.conf"

case="logs that do not exist"; reset deb
refused logs app-1 "$work/none/*.log"; grep -q 'No file matches' "$work/out"
refused logs app-1 nope; grep -q 'no systemd service named nope' "$work/out"
refused logs app-1 logs/app.log; grep -q 'full file path' "$work/out"
refused logs app-1; grep -q 'Usage' "$work/out"
if grep -q '^curl' "$CALLS"; then echo "installed before checking"; exit 1; fi
`

// dbHarness covers the databases that the Collector on this server reads. The stand-ins are a MySQL that lets root in, a
// PostgreSQL that lets the system's users in, and a Redis without a password. What they say is in $WORK.
const dbHarness = collectorStubs + `
stub sleep <<'S'
exec /bin/sleep 0.1
S
stub curl <<'S'
case "$*" in
  *"2 telnet://"*) [ -z "${PLAIN:-}" ] || echo '-NOAUTH Authentication required.' ;;
  *telnet://*) [ -z "${DOWN:-}" ] || exit 7; while [ "$1" != -o ]; do shift; done; printf 'J\0\0\0\n%s\0' "${GREETING:-8.4.3}" > "$2"; printf 0.001 ;;
  *time_appconnect*) [ -n "${PLAIN:-}" ] || printf 0.01 ;;
  *http_code*) cat > "$WORK/header"; printf '%s' "${ANSWER:-200}" ;;
  *versions.sh) while [ "$1" != -o ]; do shift; done; : > "$2" ;;
esac
S
stub mysql <<'S'
[ -z "${NO_ROOT:-}" ] || exit 1
case "$*" in
  *VERSION*) printf '8.4.3\t3306\t/run/mysqld/mysqld.sock\n' ;;
  *COUNT*) if [ -f "$WORK/account" ]; then echo 1; else echo 0; fi ;;
  *) cat > "$WORK/sql"; cat "$WORK/sql" >> "$WORK/all-sql"; case "$(cat "$WORK/sql")" in *CREATE*) touch "$WORK/account" ;; *DROP*) rm -f "$WORK/account" ;; esac ;;
esac
S
stub runuser <<'S'
case "$*" in
  *unix_socket*) echo /var/run/postgresql ;;
  *pg_roles*) if [ -f "$WORK/role" ]; then echo 1; fi ;;
  *pg_is_in_recovery*) echo f ;;
  *shared_preload*) echo pg_stat_statements ;;
  *pg_extension*) echo 1 ;;
  "-u otelcol-contrib"*) [ -z "${NO_PEER:-}" ] ;;
  *) cat > "$WORK/sql"; case "$(cat "$WORK/sql")" in *"CREATE ROLE"*) touch "$WORK/role" ;; *"DROP ROLE"*) rm -f "$WORK/role" ;; esac ;;
esac
S
stub systemd-run <<'S'
case "$*" in
  *everyup-db-trial*)
    for yaml; do :; done
    cp "${yaml#--config=}" "$WORK/trial.yaml"
    if [ -n "${TRIAL_ERROR:-}" ]; then printf '2027-01-01T00:00:00Z\terror\tscraper\t{"error": "%s"}\n' "$TRIAL_ERROR"; exit 1; fi
    for name in mysql.uptime postgresql.backends redis.uptime sqlserver.user.connection.count oracledb.sessions.usage mongodb.uptime elasticsearch.node.http.connections db.uptime; do printf '     -> Name: %s\nValue: 5\n' "$name"; done
    printf '     -> Name: db.query_stats\nValue: %s\n' "${STATS:-1}" ;;
  *) [ -z "${INVALID:-}" ] || { echo "invalid keys: nonsense"; exit 1; } ;;
esac
S
yaml=$work/etc/everyup-db-db-1.yaml url=https://monitor.example.com
command() { setsid -w sh "$work/install.sh" "$url" "$@" > "$work/out" 2>&1 < /dev/null; }
refuse() { if command "$@"; then echo "should have failed"; exit 1; fi; }
has() { grep -qF -- "$1" "$2" || { echo "$2 lacks: $1"; cat "$2"; exit 1; }; }
password() { sed -n "s/^    password: '\(.*\)'$/\1/p" "$yaml"; }

case="before the server is connected"; reset deb
refuse db db-1 mysql; has 'Run its install command first' "$work/out"
if grep -q 'not set' "$work/out"; then exit 1; fi
install "$url"; cp -r "$work/etc" "$work/before"

case="a database of another server"
export ANSWER=403; refuse db db-1 mysql; unset ANSWER
has 'was added to another server' "$work/out"; diff -r "$work/before" "$work/etc"

case="MySQL, and its account is taken back when the Collector refuses"
export INVALID=1; refuse db db-1 mysql; unset INVALID
has "DROP USER IF EXISTS 'everyup'@'localhost'" "$work/sql"; diff -r "$work/before" "$work/etc"

case="MySQL on this server"; : > "$CALLS"
command db db-1 mysql
has "endpoint: '/run/mysqld/mysqld.sock'" "$yaml"; has 'transport: unix' "$yaml"; has 'SHOW REPLICA STATUS' "$yaml"
has 'endpoint: "https://monitor.example.com/api/v1/otlp/databases/db-1"' "$yaml"; has 'Bearer everyup_test' "$yaml"; has '# account: mysql' "$yaml"
equal "$(options)" "\"--config=$work/etc/everyup-db-db-1.yaml $ours\""; equal "$(stat -c %a "$yaml")" 640
has "SET SESSION sql_log_bin = 0" "$work/all-sql"
if grep -q "everyup_test\|$(password)" "$CALLS" "$work/out"; then echo "the key or the password leaked"; exit 1; fi
test ! -e "$work/etc/.everyup-db-trial.yaml"

case="a second run, and the server's own command again"; cp "$yaml" "$work/first"
command db db-1 mysql; cmp "$work/first" "$yaml"
install "$url"; cmp "$work/first" "$yaml"; has everyup-db-db-1 "$work/etc/otelcol-contrib.conf"

case="a run that fails keeps the connection and its account"
export INVALID=1; refuse db db-1 mysql; unset INVALID
cmp "$work/first" "$yaml"; test -f "$work/account"; test -f "$work/active"

case="the same database twice"
refuse db db-2 mysql 127.0.0.1; has 'connected to EveryUp already, as db-1' "$work/out"; test -f "$work/account"

case="performance_schema is off"
STATS=0 command db db-1 mysql; has 'performance_schema is off' "$work/out"

case="disconnect"; : > "$CALLS"
command remove-db db-1; test ! -e "$yaml"; equal "$(options)" "\"$ours\""; has 'DROP USER' "$work/sql"; has 'was deleted' "$work/out"
refuse remove-db db-1; has 'No database with this ID' "$work/out"

case="PostgreSQL without a password"
command db db-1 postgresql
has "username: 'otelcol-contrib'" "$yaml"; has "host=''/var/run/postgresql''" "$yaml"; has '# account: postgresql otelcol-contrib' "$yaml"; has pg_monitor "$work/sql"
command remove-db db-1; has 'DROP ROLE IF EXISTS "otelcol-contrib"' "$work/sql"
case="PostgreSQL that asks the system's users for a password"
NO_PEER=1 command db db-1 postgresql
has "username: 'everyup'" "$yaml"; has '# account: postgresql everyup' "$yaml"; has "ALTER ROLE everyup PASSWORD '$(password)'" "$work/sql"
command remove-db db-1

case="SQL Server"
export NO_ROOT=1; refuse db db-1 sqlserver 10.0.0.9; has 'Run the command in a terminal' "$work/out"
refuse db db-1 sqlserver shop.database.windows.net; has 'Run the command in a terminal' "$work/out"
unset NO_ROOT
sed "s|^receivers:|#   endpoint: '10.0.0.9:1433'\n#   username: 'everyup_db1'\n#   password: 'pw1'\nreceivers:|" > "$yaml" <<'Y'
# account: hand
receivers:
  sql_server/everyup-db-db-1: {}
Y
command db db-1 sqlserver 10.0.0.9; has "datasource: 'sqlserver://everyup_db1:pw1@10.0.0.9:1433?protocol=tcp&" "$yaml"; has 'trustservercertificate=false' "$yaml"
has 'sqlserver.availability_group.database_replica.secondary_lag: {enabled: true}' "$yaml"; has 'driver: sqlserver' "$yaml"; has 'db.connections.max' "$yaml"
conf=$work/etc/otelcol-contrib.conf
command db db-1 sqlserver 10.0.0.9; equal "$(grep -c '^GOGC=50$' "$conf")" 1
export INVALID=1; refuse remove-db db-1; unset INVALID; has GOGC=50 "$conf"
refuse db db-2 sqlserver 10.0.0.9; has 'connected to EveryUp already, as db-1' "$work/out"
command remove-db db-1; has 'DROP LOGIN [everyup_db1]' "$work/out"
if grep -q GOGC "$conf"; then echo "GOGC stayed"; exit 1; fi

case="Redis without a password, on another server that does not encrypt"
PLAIN=1 command db db-1 redis cache.internal
has "endpoint: 'cache.internal:6379'" "$yaml"; has 'tls: {insecure: true}' "$yaml"; has 'not encrypted' "$work/out"
command remove-db db-1

case="MongoDB and Elasticsearch without a login"
PLAIN=1 command db db-1 mongodb
has "hosts: [{endpoint: '127.0.0.1:27017/?serverSelectionTimeoutMS=5000'}]" "$yaml"; has 'direct_connection: true' "$yaml"; has '# account: none' "$yaml"
has 'delete_key(log.attributes, "mongodb.operation.comment")' "$yaml"; has 'max_explain_each_interval: 0' "$yaml"
if grep -q 'sql_query' "$yaml"; then exit 1; fi
command remove-db db-1
PLAIN=1 command db db-1 elasticsearch es.internal
has "endpoint: 'http://es.internal:9200'" "$yaml"; has 'skip_cluster_metrics: true' "$yaml"; has 'not encrypted' "$work/out"
command remove-db db-1

case="Oracle"
refuse db db-1 oracle; has 'Oracle needs the name of the database' "$work/out"
sed "s|^receivers:|#   endpoint: '10.0.0.9:1521/SHOP'\n#   username: 'everyup_db1'\n#   password: 'pw1'\nreceivers:|" > "$yaml" <<'Y'
# account: hand
receivers:
  oracledb/everyup-db-db-1: {}
Y
PLAIN=1 command db db-1 oracle 10.0.0.9
has "datasource: 'oracle://everyup_db1:pw1@10.0.0.9:1521/SHOP?CONNECTION+TIMEOUT=10'" "$yaml"; has 'driver: oracle' "$yaml"; has 'delete_key(log.attributes, "oracledb.query_plan")' "$yaml"
command remove-db db-1; has 'DROP USER everyup_db1 CASCADE; DROP PROFILE everyup_db1 CASCADE;' "$work/out"

case="a certificate nobody here knows"
stub systemd-run <<'S'
case "$*" in *everyup-db-trial*) ;; *) exit 0 ;; esac
for yaml; do :; done
if ! grep -q "insecure_skip_verify: true" "${yaml#--config=}"; then printf '2027-01-01T00:00:00Z\terror\tscraper\t{"error": "x509: certificate signed by unknown authority"}\n'; exit 1; fi
printf '     -> Name: redis.uptime\nValue: 5\n'
S
command db db-1 redis cache.internal:6380
has 'insecure_skip_verify: true' "$yaml"; has 'cannot check the certificate' "$work/out"
command remove-db db-1

case="a database that needs a step by hand, without a terminal"
export NO_ROOT=1; refuse db db-1 mysql; has 'Run the command in a terminal' "$work/out"
export DOWN=1; refuse db db-1 mysql 10.0.0.9:3307; has 'Nothing answers at 10.0.0.9:3307' "$work/out"; unset NO_ROOT DOWN
test ! -e "$yaml"

case="what is not a database or an address"
refuse db db-1 cassandra; has 'cannot connect this kind' "$work/out"
refuse db db-1 mysql "a'b"; refuse db db-1 mysql db:port; refuse db 'a/b' mysql; refuse db db-1

case="the Collector's own log"
: > "$work/app.log"
refused logs app-1 otelcol-contrib; has 'is not sent to EveryUp' "$work/out"
install "$url" logs app-1 "$work/app.log"; logs_yaml=$work/etc/everyup-logs-app-1.yaml; has 'body matches' "$logs_yaml"
cp "$logs_yaml" "$work/with"; sed -i '/^    operators:/,/body matches/d' "$logs_yaml"
if grep -q 'body matches' "$logs_yaml"; then exit 1; fi
command db db-1 redis cache.internal; cmp "$work/with" "$logs_yaml"
command db db-1 redis cache.internal; cmp "$work/with" "$logs_yaml"
`

// versionsHarness runs the script that lists the server's programs, with a temporary root and real processes.
const versionsHarness = `set -eu
work=$(mktemp -d)
trap 'code=$?; kill $pids 2>/dev/null || true; [ $code = 0 ] || { echo "failed in case: $case"; cat "$work/out" "$work/sent"; }; rm -rf "$work"' EXIT
case=setup pids=
export WORK="$work" CALLS="$work/calls"
mkdir -p "$work/bin" "$work/root/etc/systemd/system" "$work/root/opt" "$work/srv/tomcat"; : > "$work/out"; : > "$work/sent"; : > "$CALLS"
cat > "$work/versions.sh" <<'EVERYUP_SCRIPT'
__SCRIPT__
EVERYUP_SCRIPT
sed -i "s|^root=.*|root=$work/root|; s|PATH=/usr/sbin|PATH=$work/bin:/usr/sbin|" "$work/versions.sh"
stub() { { echo '#!/bin/sh'; echo 'printf "%s\n" "${0##*/} $*" >> "$CALLS"'; cat; } > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub setpriv <<'S'
shift 3
exec "$@"
S
stub dpkg-query <<'S'
case "$1" in
  -W) printf 'installed\tpackage\tlibssl3\t3.0.13-0ubuntu3.6\topenssl\nconfig-files\tpackage\tgone\t1.0\tgone\n' ;;
  *) case "$2" in */packaged/*) ;; *) exit 1 ;; esac ;;
esac
S
stub rpm <<'S'
exit 1
S
stub curl <<'S'
[ -z "${REFUSED:-}" ] || { echo "error: 401" >&2; exit 22; }
while [ "$1" != -K ]; do shift; done; cp "$2" "$WORK/settings"
while [ "$1" != --data-binary ]; do shift; done; cp "${2#@}" "$WORK/sent"
S
stub systemctl <<'S'
case "$1" in start) $(sed -n 's/^ExecStart=//p' "$WORK/root/etc/systemd/system/$2") ;; esac
S
stub journalctl </dev/null
printf 'NAME="Ubuntu"\nID=ubuntu\nVERSION="24.04.3 LTS (Noble)"\nVERSION_ID="24.04"\n' > "$work/root/etc/os-release"

# A real process under the name of a program; what is written after the program is what its file says.
runs() {
  mkdir -p "$(dirname "$work/srv/$1")"; cp "$(readlink -f /bin/sh)" "$work/srv/$1"; printf '\n%s\n' "$2" >> "$work/srv/$1"
  # It waits for a line that never comes: a sleep of its own would outlive the test.
  "$work/srv/$1" -c 'read -r line' < "$work/wait" & pids="$pids $!"
}
mkfifo "$work/wait"; exec 9<> "$work/wait"
runs nginx/sbin/nginx nginx/1.27.5
runs packaged/nginx nginx/1.24.0
runs node/bin/node 'https://nodejs.org/download/release/v22.21.1/node-v22.21.1-headers.tar.gz'
runs apache/bin/httpd Apache/2.4.66
runs jdk/bin/java ''
printf 'IMPLEMENTOR="x"\nJAVA_VERSION="21.0.9"\nJAVA_RUNTIME_VERSION="21.0.9+10-LTS"\n' > "$work/srv/jdk/release"
runs old/jre/bin/java ''
sent() { grep -qxF "$(printf "$1")" "$work/sent" || { echo "missing: $1"; exit 1; }; }
install() { echo everyup_test | sh "$work/versions.sh" install https://monitor.example.com > "$work/out" 2>&1; }

case="install"; install
sent 'os\tUbuntu\t24.04.3'; sent "kernel\tLinux kernel\t$(uname -r)"
sent 'package\tlibssl3\t3.0.13-0ubuntu3.6\topenssl'
sent 'program\tnginx\t1.27.5'; sent 'program\tnode\t22.21.1'; sent 'program\thttpd\t2.4.66'
sent 'program\tjava\t21.0.9+10-LTS'; sent 'program\tjava\t'
if grep -q 'gone\|1\.24\.0' "$work/sent"; then echo "listed a removed or packaged program"; exit 1; fi
grep -qxF 'url = "https://monitor.example.com/api/v1/inventory"' "$work/settings"
grep -qxF 'header = "Authorization: Bearer everyup_test"' "$work/settings"
[ "$(stat -c %a "$work/root/etc/everyup/versions.conf")" = 600 ]
grep -q '^systemctl enable --quiet everyup-versions.timer$' "$CALLS"
if grep -q everyup_test "$CALLS" "$work/out" "$work/root/opt/everyup/versions.sh"; then echo "the key leaked"; exit 1; fi

case="a second run that fails keeps the first"; cp -r "$work/root" "$work/before"; : > "$CALLS"
if REFUSED=1 install; then exit 1; fi
diff -r "$work/before" "$work/root"
if grep -q '^systemctl disable' "$CALLS"; then exit 1; fi

case="a first run that fails leaves nothing"; rm -r "$work/root/etc/everyup" "$work/root/opt/everyup" "$work"/root/etc/systemd/system/*
if REFUSED=1 install; then exit 1; fi
grep -q 'could not be sent' "$work/out"
[ "$(cd "$work/root" && find . | sort | tr '\n' ' ')" = ". ./etc ./etc/os-release ./etc/systemd ./etc/systemd/system ./opt " ]
`

// appHarness does the same for the commands that connect an app of a systemd service. The process of the
// service is a folder in a stand-in for /proc, which every restart fills the way systemd would.
const appHarness = `set -eu
work=$(mktemp -d)
trap 'code=$?; [ $code = 0 ] || { echo "failed in case: $case"; cat "$work/out"; }; rm -rf "$work"' EXIT
case=setup; : > "$work/out"
export WORK="$work" CALLS="$work/calls"
mkdir "$work/bin" "$work/systemd" "$work/units"; : > "$work/debian"
export PATH="$work/bin:$PATH"
cat > "$work/install.sh" <<'EVERYUP_SCRIPT'
__SCRIPT__
EVERYUP_SCRIPT
sed -i "s|/run/systemd/system|$work/systemd|g; s|/etc/debian_version|$work/debian|g; s|^apps_dir=.*|apps_dir=$work/etc/apps|; s|^agents_dir=.*|agents_dir=$work/agents|; s|^units_dir=.*|units_dir=$work/units|; s|^proc_dir=.*|proc_dir=$work/proc|; s|^cgroup_dir=.*|cgroup_dir=$work/cgroup|" "$work/install.sh"

stub() { { echo '#!/bin/sh'; echo 'printf "%s\n" "${0##*/} $*" >> "$CALLS"'; cat; } > "$work/bin/$1"; chmod +x "$work/bin/$1"; }
stub id <<'S'
echo 0
S
stub uname <<'S'
case "$1" in -m) echo x86_64 ;; *) echo Linux ;; esac
S
for name in sleep journalctl dpkg sha256sum; do stub "$name" </dev/null; done
stub curl <<'S'
[ -z "${OFFLINE:-}" ] || exit 6
while [ "$1" != -o ]; do shift; done
echo jar > "$2"
S
stub ss <<'S'
echo "LISTEN 0 128 0.0.0.0:8080 0.0.0.0:* users:((app,pid=42,fd=3))"
S
stub systemctl <<'S'
case "$1 $*" in
  show*LoadState*) case "$*" in *"orders"*) echo LoadState=loaded ;; *) echo LoadState=not-found ;; esac ;;
  show*Id*) echo Id=orders.service ;;
  show*MainPID*) echo MainPID=42 ;;
  show*) echo ControlGroup= ;;
  is-active*) [ -f "$WORK/active" ] ;;
  restart*)
    touch "$WORK/active"
    file=$(sed -n 's/^EnvironmentFile=-//p' "$WORK/units/orders.service.d/zz-everyup.conf" 2>/dev/null)
    { cat "$WORK/own"; if [ -n "$file" ]; then sed '/^#/d; s/="/=/; s/"$//; s/\\\(.\)/\1/g' "$file"; fi; } | awk -F= '!/=/ { next } { n[$1]=$0 } END { for (k in n) print n[k] }' | tr '\n' '\0' > "$WORK/proc/42/environ"
    if [ -n "$file" ] && [ -n "${CRASH:-}" ]; then rm "$WORK/active"; fi
    if [ -n "${CLEARS:-}" ]; then grep -zv '^JAVA_TOOL_OPTIONS=' "$WORK/proc/42/environ" > "$WORK/kept"; cat "$WORK/kept" > "$WORK/proc/42/environ"; fi ;;
esac
S

# A running service: its program, what /proc/<pid>/maps lists, and its own environment.
service() {
  rm -rf "$work/proc" "$work/etc" "$work/agents" "$work/units"; mkdir -p "$work/proc/42/fd" "$work/units" "$work/srv"
  printf '%s' "$2" > "$work/srv/$1"; ln -s "$work/srv/$1" "$work/proc/42/exe"; ln -s "$work/srv" "$work/proc/42/cwd"
  echo "${3:-}" > "$work/proc/42/maps"; echo "$1" > "$work/proc/42/cmdline"; printf '%s\n' "${4:-HOME=/}" > "$work/own"
  systemctl restart orders; : > "$CALLS"
}
run() { { echo "EVERYUP_API_KEY='everyup_test'"; cat "$work/install.sh"; } | sh -s -- https://monitor.example.com "$@" > "$work/out" 2>&1; }
refused() { if run "$@"; then echo "should have failed"; exit 1; fi; }
untouched() { test ! -e "$env_file"; test ! -e "$drop_in"; if grep -q '^systemctl restart' "$CALLS"; then echo "restarted"; exit 1; fi; }
env_file=$work/etc/apps/orders.env drop_in=$work/units/orders.service.d/zz-everyup.conf
jvm="7f00 r-xp /usr/lib/jvm/lib/server/libjvm.so"
all=traces,logs,metrics

case="a Java service with options of its own"
service java ELF "$jvm" 'JAVA_TOOL_OPTIONS=-Xmx1g -Dname="a b"'
run app app-1 java orders "Orders \"API\" 1" traces,logs
grep -qxF 'OTEL_SERVICE_NAME="Orders \"API\" 1"' "$env_file"
grep -qxF 'OTEL_EXPORTER_OTLP_ENDPOINT="https://monitor.example.com/api/v1/otlp"' "$env_file"
grep -qxF 'OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer%20everyup_test"' "$env_file"
grep -qxF "JAVA_TOOL_OPTIONS=\"-Xmx1g -Dname=\\\"a b\\\" -javaagent:$work/agents/java/2.34.0/opentelemetry-javaagent.jar\"" "$env_file"
grep -qxF 'OTEL_METRICS_EXPORTER="none"' "$env_file"
[ "$(stat -c %a "$env_file") $(stat -c %a "$work/etc/apps") $(stat -c %a "$work/agents/java/2.34.0")" = "600 700 755" ]
[ "$(grep -c '^systemctl restart' "$CALLS")" = 1 ]
if grep -q everyup_test "$CALLS" "$work/out" "$drop_in"; then echo "the key leaked"; exit 1; fi

case="second run"; cp "$env_file" "$work/first"; : > "$CALLS"
run app app-1 java orders "Orders \"API\" 1" traces,logs
cmp "$work/first" "$env_file"
if grep -q '^curl' "$CALLS"; then echo "downloaded again"; exit 1; fi

case="more data, without a key"
sh "$work/install.sh" https://monitor.example.com signals app-1 $all > "$work/out" 2>&1
if grep -q _EXPORTER= "$env_file"; then echo "still off"; exit 1; fi
grep -q 'Bearer%20everyup_test' "$env_file"
refused signals app-2 $all; grep -q 'No service on this server' "$work/out"

case="a change that fails keeps the earlier one"; cp "$env_file" "$work/first"
export CRASH=1; refused app app-1 java orders Orders traces; unset CRASH
cmp "$work/first" "$env_file"; test -f "$drop_in"

case="the app does not stay up"
service java ELF "$jvm"
export CRASH=1; refused app app-1 java orders Orders $all; unset CRASH
test ! -e "$env_file"; test ! -e "$drop_in"; test ! -d "${drop_in%/*}"
grep -q 'undone and orders is running as before' "$work/out"

case="the start script clears the variable"
service java ELF "$jvm"
export CLEARS=1; refused app app-1 java orders Orders $all; unset CLEARS
grep -q 'did not receive JAVA_TOOL_OPTIONS' "$work/out"; test ! -e "$env_file"

case="Go, with OpenTelemetry in its code and without"
service shop ' Go buildinf: go.opentelemetry.io/otel/sdk v1'
run app app-1 go orders Orders $all; test -f "$env_file"
service shop ' Go buildinf: '
refused app app-1 go orders Orders $all; grep -q 'built without OpenTelemetry' "$work/out"; untouched

case="stops before it changes anything"
service java ELF "$jvm"
refused app app-1 node orders Orders $all; grep -q 'orders runs Java, not Node.js' "$work/out"; untouched
refused app app-1 java nope Orders $all; grep -q 'no systemd service named nope' "$work/out"; untouched
refused app app-1 java '../x' Orders $all; untouched
refused app app-1 java orders Orders nothing; untouched
refused app app-1 java orders "$(printf 'a\nB=c')" $all; untouched
export OFFLINE=1; refused app app-1 java orders Orders $all; unset OFFLINE; untouched
rm "$work/active"; refused app app-1 java orders Orders $all; grep -q 'orders is not running' "$work/out"; untouched
service java ELF "$jvm" OTEL_EXPORTER_OTLP_ENDPOINT=http://other:4318
refused app app-1 java orders Orders $all; grep -q 'already uses OpenTelemetry' "$work/out"; untouched
refused app app-1 node pm2-deploy Orders $all; grep -q "Choose 'PM2'" "$work/out"; untouched
printf 'PM2 v7.1.4: God Daemon (/root/.pm2)' > "$work/proc/42/cmdline"
refused app app-1 java orders Orders $all; grep -q "Choose 'PM2'" "$work/out"; untouched

case="another tracing agent, and an agent that does not trace"
for option in -javaagent:/opt/scouter/scouter.agent.jar -javaagent:/opt/pinpoint-bootstrap-3.0.jar -javaagent:/opt/whatap.agent-2.jar=a -javaagent:/opt/elastic-apm-agent.jar -javaagent:/opt/dd-java-agent.jar -javaagent:/opt/newrelic/newrelic.jar; do
  service java ELF "$jvm"; printf 'java\0%s\0-jar\0app.jar\0' "$option" > "$work/proc/42/cmdline"
  refused app app-1 java orders Orders $all; grep -q 'another tracing agent' "$work/out"; untouched
  service java ELF "$jvm" "JAVA_TOOL_OPTIONS=-Xmx1g $option"
  refused app app-1 java orders Orders $all; grep -q 'JAVA_TOOL_OPTIONS is set' "$work/out"; untouched
done
service java ELF "$jvm" 'JAVA_TOOL_OPTIONS=-javaagent:/opt/jmx_prometheus_javaagent.jar=8081:/etc/pinpoint.yml'
printf 'java\0-javaagent:/opt/aspectjweaver.jar\0-Dx=newrelic\0-jar\0app.jar\0' > "$work/proc/42/cmdline"
run app app-1 java orders Orders $all; test -f "$env_file"

case="another tracing agent in the code of the app"
for code in "import { registerOTel } from '@vercel/otel'" "require('dd-trace').init()" "import 'newrelic'" 'const apm = require("elastic-apm-node/start")'; do
  service node ELF; echo "$code" > "$work/srv/app.js"
  refused app app-1 node orders Orders $all; grep -q 'app.js\|its code in' "$work/out"; untouched
done
mkdir -p "$work/srv/node_modules/next"; : > "$work/srv/node_modules/next/start.js"; printf 'node\0node_modules/next/start.js\0start\0' > "$work/proc/42/cmdline"
refused app app-1 node orders Orders $all; grep -q "its code in $work/srv starts it" "$work/out"; untouched
for code in 'from ddtrace import patch_all' 'import newrelic.agent' "INSTALLED_APPS = ['elasticapm.contrib.django']"; do
  service python3 ELF; echo "$code" > "$work/srv/app.py"
  refused app app-1 python orders Orders $all; grep -q 'its code in' "$work/out"; untouched
done

rm "$work"/srv/app.*

case="EveryUp's own folder below the folder of the app"
service python3 ELF; ln -sfn "$work" "$work/proc/42/cwd"; mkdir -p "$work/agents/python/other"; echo 'import opentelemetry.sdk' > "$work/agents/python/other/sdk.py"
refused app app-1 python orders Orders $all; if grep -q 'its code in' "$work/out"; then exit 1; fi
echo 'import opentelemetry.sdk' > "$work/app.py"
refused app app-1 python orders Orders $all; grep -q "its code in $work starts it" "$work/out"; rm "$work/app.py"

case="Sentry on OpenTelemetry"
for release in 7.120.0 8.55.0 10.78.2 11.29.0; do
  service node ELF; mkdir -p "$work/node_modules/@sentry/node"; printf '{\n  "name": "@sentry/node",\n  "version": "%s"\n}\n' "$release" > "$work/node_modules/@sentry/node/package.json"
  refused app app-1 node orders Orders $all
  case "$release" in 8* | 10*) grep -q 'uses @sentry/node .*Update Sentry to version 11' "$work/out" ;; *) if grep -q sentry "$work/out"; then exit 1; fi ;; esac; untouched
done
rm -r "$work/node_modules"

case="an app that is slow to open its port"
service java ELF "$jvm"; echo 0 > "$work/asked"
stub ss <<'S'
n=$(($(cat "$WORK/asked") + 1)); echo $n > "$WORK/asked"
if [ $n = 1 ] || [ $n -gt "$SLOW" ]; then echo "LISTEN 0 128 0.0.0.0:8080 0.0.0.0:* users:((app,pid=42,fd=3))"; fi
S
export SLOW=250; run app app-1 java orders Orders $all; test -f "$env_file"
grep -q 'Waiting for orders to open port 8080, for up to 5 minutes' "$work/out"
service java ELF "$jvm"; echo 0 > "$work/asked"
export SLOW=400; refused app app-1 java orders Orders $all; test ! -e "$env_file"
`

// autoHarness covers the apps whose requests are collected from outside. Two services run, shop on port 8080 and
// billing on 8081 and 40000; the observer attaches to whatever its configuration names.
const autoHarness = collectorStubs + `
sed -i "s|^apps_dir=.*|apps_dir=$work/apps|; s|^units_dir=.*|units_dir=$work/units|; s|^observer_dir=.*|observer_dir=$work/ebpf|; s|^observer_program=.*|observer_program=$work/obi|; s|^btf_file=.*|btf_file=$work/btf|; s|^proc_dir=.*|proc_dir=$work/proc|; s|^cgroup_dir=.*|cgroup_dir=$work/cgroup|" "$work/install.sh"
stub uname <<'S'
case "$1" in -m) echo x86_64 ;; -r) echo "${KERNEL:-6.8.0-31-generic}" ;; *) echo Linux ;; esac
S
stub tar <<'S'
echo program
S
stub ss <<'S'
cat "$WORK/listening"
S
stub journalctl <<'S'
[ -n "${DETACHED:-}" ] || ! grep -q open_ports "$WORK/ebpf/config.yml" 2>/dev/null || echo "msg=\"instrumenting process\" pid=41 ino=$(stat -Lc %i "$WORK/proc/42/exe") type=go"
S
stub systemctl <<'S'
[ "$1" != show ] || for unit; do :; done
unit=${unit%.service}
case "$1 $*" in
  "cat "*) [ -f "$WORK/package" ] ;;
  show*ExecStart*) echo 'otelcol-contrib $OTELCOL_OPTIONS' ;;
  show*LoadState*) case "$unit" in shop | billing | idle | docker) echo LoadState=loaded ;; *) echo LoadState=not-found ;; esac ;;
  show*Id*) echo "Id=$unit.service" ;;
  show*MainPID*) case "$unit" in shop) echo MainPID=42 ;; billing) echo MainPID=43 ;; *) echo MainPID=44 ;; esac ;;
  show*) echo ControlGroup= ;;
  is-active*everyup-ebpf) [ -f "$WORK/observing" ] ;;
  is-active*otelcol-contrib) [ -f "$WORK/active" ] ;;
  is-active*idle*) exit 1 ;;
  restart*everyup-ebpf) if [ -n "${OBI_CRASH:-}" ]; then rm -f "$WORK/observing"; exit 1; fi; touch "$WORK/observing" ;;
  restart*otelcol-contrib) touch "$WORK/active" ;;
  disable*everyup-ebpf) rm -f "$WORK/observing" ;;
  disable*otelcol-contrib) rm -f "$WORK/active" ;;
esac
S
ports() { printf 'LISTEN 0 128 0.0.0.0:%s 0.0.0.0:* users:((app,pid=%s,fd=3))\n' "$@" > "$work/listening"; }
clean() {
  reset "${1:-deb}"; rm -rf "$work/ebpf" "$work/units" "$work/obi" "$work/observing" "$work/proc" "$work/state" "$work/apps"
  mkdir -p "$work/units" "$work/srv"; : > "$work/btf"; ports 8080 42 8081 43 40000 43
  for pid in 42 43 44; do mkdir -p "$work/proc/$pid/fd"; echo app > "$work/proc/$pid/cmdline"; : > "$work/proc/$pid/maps"; echo HOME=/ > "$work/proc/$pid/environ"; ln -s "$work/srv" "$work/proc/$pid/cwd"; printf ELF > "$work/srv/app"; ln -s "$work/srv/app" "$work/proc/$pid/exe"; done
  echo 'MemAvailable:    2000000 kB' > "$work/proc/meminfo"
}
auto() { install https://monitor.example.com auto "$@"; }
untouched() { test ! -e "$work/ebpf"; test ! -e "$work/units/everyup-ebpf.service"; test ! -e "$work/etc"; if grep -Eq '^(curl|dpkg|rpm -U)|^systemctl (restart|enable)' "$CALLS"; then echo "changed something"; exit 1; fi; }
config=$work/ebpf/config.yml
all=traces,logs

case="requests and logs of a service"; clean
auto app-1 shop 'Shop "API" $1' $all
grep -qxF "    - {name: 'shop', namespace: \"app-1\", open_ports: \"8080\"}" "$config"
grep -q 'containers_only: true' "$config"
grep -qxF 'OOMScoreAdjust=1000' "$work/units/everyup-ebpf.service"
grep -qF '[ -n "$$said" ]' "$work/units/everyup-ebpf.service"
enough=$(sed -n 's/^ExecStart=.*grep -Eq "\([^"]*\)".*/\1/p' "$work/units/everyup-ebpf.service")
echo 'MemAvailable:     300000 kB' | grep -Eq "$enough"; echo 'MemAvailable:   16000000 kB' | grep -Eq "$enough"
if echo 'MemAvailable:     299999 kB' | grep -Eq "$enough"; then echo 'starts without memory'; exit 1; fi
grep -qxF 'BindReadOnlyPaths=/dev/null:/sys/kernel/security/lockdown' "$work/units/everyup-ebpf.service"
yaml=$work/etc/everyup-requests-app-1.yaml
grep -qF "span: ['resource.attributes[\"service.namespace\"] != \"app-1\"']" "$yaml"
grep -qF 'replace_pattern(span.attributes["url.full"], "\\?.*", "")' "$yaml"
grep -qF "'set(resource.attributes[\"service.name\"], \"Shop \\\"API\\\" \$\$1\")'" "$yaml"
grep -qF -- "- 'shop'" "$work/etc/everyup-logs-app-1.yaml"
equal "$(options)" "\"--config=$work/etc/everyup-logs-app-1.yaml --config=$yaml\""
equal "$(stat -c %a "$yaml") $(stat -c %a "$work/obi")" "640 755"
grep -q 'requests (port 8080) and logs' "$work/out"; grep -q "remove 'shop'" "$work/out"
if grep -Eq '^systemctl (restart|stop) shop' "$CALLS"; then echo "restarted the app"; exit 1; fi
if grep -q everyup_test "$CALLS" "$work/out" || grep -rq everyup_test "$work/ebpf" "$work/units"; then echo "the key leaked"; exit 1; fi

case="second run"; cp -r "$work/etc" "$work/first"; cp -r "$work/ebpf" "$work/first-ebpf"; : > "$CALLS"
auto app-1 shop 'Shop "API" $1' $all
diff -r "$work/first" "$work/etc"; diff -r "$work/first-ebpf" "$work/ebpf"; rm -r "$work/first" "$work/first-ebpf"
if grep -Eq '^curl|^systemctl restart everyup-ebpf' "$CALLS"; then echo "restarted the observer for nothing"; exit 1; fi

case="another app, without its logs and its random port"
auto app-2 billing.service Billing traces
grep -qF 'namespace: "app-1", open_ports: "8080"' "$config"; grep -qF 'namespace: "app-2", open_ports: "8081"' "$config"
test ! -e "$work/etc/everyup-logs-app-2.yaml"

case="its logs later, without a key"
sh "$work/install.sh" https://monitor.example.com signals app-2 $all > "$work/out" 2>&1
grep -qF 'Bearer everyup_test' "$work/etc/everyup-logs-app-2.yaml"; grep -qF '"service.name"], "Billing"' "$work/etc/everyup-requests-app-2.yaml"

case="a failure keeps the earlier apps"; cp -r "$work/ebpf" "$work/first-ebpf"; cp -r "$work/etc" "$work/first"; cp "$work/units/everyup-ebpf.service" "$work/unit"
ports 8080 42 8082 43
for failure in INVALID=1 OBI_CRASH=1 DETACHED=1; do
  export "$failure"; if auto app-2 billing Billing $all; then exit 1; fi; unset "${failure%=1}"
  diff -r "$work/first" "$work/etc"; diff -r "$work/first-ebpf" "$work/ebpf"; cmp "$work/unit" "$work/units/everyup-ebpf.service"; test -x "$work/obi"; test ! -e "$work/obi.new"
  touch "$work/observing"
done

case="the app moved to another port, and another service took the old one"
auto app-2 billing Billing $all; grep -qF 'namespace: "app-2", open_ports: "8082"' "$config"
ports 8080 42 8082 42 8081 43
auto app-1 shop Shop $all; grep -qF 'namespace: "app-1", open_ports: "8080,8082"' "$config"
if grep -q app-2 "$config"; then echo "kept a port that is not its own"; exit 1; fi
ports 8080 42 8080 43
if auto app-2 billing Billing $all; then exit 1; fi; grep -q 'both listen on port 8080' "$work/out"

case="the same service under a new app"; ports 8080 42 8081 43
state="$work/state/everyup"; saved() { touch "$state/receiver_journald_everyup-$1" "$state/exporter_otlp_http_everyup-requests-$1_traces"; }
auto app-2 billing Billing $all; saved app-1; saved app-2
export INVALID=1; if auto app-3 shop Shop $all; then exit 1; fi; unset INVALID; test -f "$state/receiver_journald_everyup-app-1"
auto app-3 shop Shop $all
equal "$(cd "$state"; ls | grep -v app-3 | xargs)" 'exporter_otlp_http_everyup-requests-app-2_traces receiver_journald_everyup-app-2'
if grep -q app-1 "$config"; then exit 1; fi; test ! -e "$work/etc/everyup-requests-app-1.yaml"; test ! -e "$work/etc/everyup-logs-app-1.yaml"

case="turning logs off"; auto app-2 billing Billing traces
equal "$(cd "$state"; ls | grep app-2)" exporter_otlp_http_everyup-requests-app-2_traces

case="disconnecting"
remove() { sh "$work/install.sh" https://monitor.example.com remove "$1" > "$work/out" 2>&1; }
if remove nope; then exit 1; fi; grep -q 'Connected services: billing shop' "$work/out"
install https://monitor.example.com
saved app-3; rm -f "$state"/*app-2*; touch "$state/receiver_journald_everyup-app-2"
remove shop.service
if grep -q app-3 "$config" "$work/etc/otelcol-contrib.conf"; then exit 1; fi; grep -q app-2 "$config"; test -f "$work/observing"
equal "$(cd "$work/state/everyup"; ls | grep -v app-1)" receiver_journald_everyup-app-2
remove billing
test ! -e "$work/obi"; test ! -e "$work/ebpf"; test ! -e "$work/units/everyup-ebpf.service"; test ! -f "$work/observing"
equal "$(options)" "\"$ours\""; test -f "$work/active"

case="disconnecting the last thing on the server"; clean
auto app-1 shop Shop traces; remove shop
equal "$(options)" '""'; test ! -f "$work/active"; grep -q 'has nothing left to send' "$work/out"
auto app-1 shop Shop logs; test ! -e "$work/units/everyup-ebpf.service"; test -f "$work/active"

case="stops before it changes anything"; clean
stops() { want=$1; shift; : > "$CALLS"; if auto "$@"; then echo "should have failed"; exit 1; fi; grep -q "$want" "$work/out" || { echo "want: $want"; exit 1; }; untouched; }
export KERNEL=5.4.0-1; stops 'kernel 5.8' app-1 shop Shop $all; unset KERNEL
echo 'MemAvailable:     500000 kB' > "$work/proc/meminfo"; stops 'needs 600 MB' app-1 shop Shop $all
clean; rm "$work/btf"; stops BTF app-1 shop Shop $all; : > "$work/btf"
stops 'no systemd service' app-1 nope Shop $all
stops 'not running' app-1 idle Shop $all
stops Usage app-1 shop Shop traces,metrics
stops 'install the Docker Collector' app-1 docker Shop $all
ports 40000 42; stops 'below 32768' app-1 shop Shop $all; ports 8080 42
echo OTEL_EXPORTER_OTLP_ENDPOINT=x > "$work/proc/42/environ"; stops 'already uses OpenTelemetry' app-1 shop Shop $all
echo EVERYUP_APP_ID=x > "$work/proc/42/environ"; stops 'already connected to EveryUp' app-1 shop Shop $all
clean; export BAD_CHECKSUM=1; if auto app-1 shop Shop $all; then exit 1; fi; unset BAD_CHECKSUM; test ! -e "$work/ebpf"; test ! -e "$work/etc"; test ! -e "$work/obi.new"

case="RHEL 8"; clean rpm; export KERNEL=4.18.0-553.el8_10.x86_64; auto app-1 shop Shop $all; unset KERNEL
`

func TestCollectorInstaller(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("POSIX shell unavailable")
	}
	if kernel, err := exec.Command(sh, "-c", "uname -s").Output(); err != nil || strings.TrimSpace(string(kernel)) != "Linux" {
		t.Skipf("Linux shell required; this one reports %q", strings.TrimSpace(string(kernel)))
	}
	for name, harness := range map[string]string{"collector": collectorHarness, "app": appHarness, "auto": autoHarness, "db": dbHarness, "versions": versionsHarness} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			script := collectorInstallScript
			if name == "versions" {
				script = collectorVersionsScript
			}
			cmd := exec.Command(sh, "-s")
			cmd.Stdin = strings.NewReader(strings.Replace(harness, "__SCRIPT__", script, 1))
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("%v\n%s", err, out)
			}
		})
	}
}

// What is asked of a database must not depend on the system the Collector runs on.
func TestDatabasesAreAskedTheSameOnWindows(t *testing.T) {
	blocks := regexp.MustCompile(`(?s)<<'?(?:SQL|REGEXP)'?\n(.*?)\n(?:SQL|REGEXP)\n`).FindAllStringSubmatch(collectorInstallScript, -1)
	found := 0
	for _, block := range blocks {
		if text := strings.TrimSpace(block[1]); regexp.MustCompile(`^(SELECT|SET NOCOUNT|\(\?s\)|/\\*)`).MatchString(text) {
			found++
			if !strings.Contains(collectorInstallPowerShell, block[1]) {
				t.Errorf("collector_install.ps1 does not have:\n%s", block[1])
			}
		}
	}
	if found < 10 {
		t.Errorf("only %d questions found in collector_install.sh", found)
	}
}

// What the eBPF Observer collects and what is never stored must not depend on how the server is connected.
func TestObserverStoresTheSameWithAndWithoutDocker(t *testing.T) {
	const from = "otel_traces_export:"
	docker := strings.ReplaceAll(obiConfig[strings.Index(obiConfig, from):], "\n      ", "\n")
	if !strings.Contains(collectorInstallScript, "\n"+docker) {
		t.Fatalf("collector_install.sh does not have this part of obiConfig:\n%s", docker)
	}
}

// The Windows installer, the same way: collector_installer_test.ps1 replaces the commands that touch the machine.
func TestCollectorInstallerWindows(t *testing.T) {
	shell := "powershell"
	if _, err := exec.LookPath(shell); err != nil {
		if shell, err = exec.LookPath("pwsh"); err != nil {
			t.Skip("PowerShell is not installed")
		}
	}
	out, err := exec.Command(shell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "collector_installer_test.ps1", "-Installer", "collector_install.ps1").CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
}

// The script for apps that PM2 runs, on both systems: collector_pm2_test.js has stand-ins for PM2 and npm.
func TestCollectorPM2(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js is not installed")
	}
	if out, err := exec.Command("node", "collector_pm2_test.js").CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
}
