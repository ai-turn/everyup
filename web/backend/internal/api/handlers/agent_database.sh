#!/bin/sh
# Connects a database that runs in a container to the Docker Collector of the same server.
#
#   curl -fsSL <url>/api/v1/agents/database.sh | sudo sh -s -- <url> db <db-id> <mysql|mariadb|postgresql|sqlserver|redis|oracle|mongodb|elasticsearch> <container>
#
# It makes an account that reads statistics, with the administrator's password that the container already has.
# Where it does not have it, it shows what to run. The Collector then enters the container's network by itself. The
# database is never changed or restarted, and needs no open port. "remove-db" with the same words ends that.
#
# No password is in an argument, a log or an answer to EveryUp: they go from one container to the other through
# standard input. Running the command again gives the same result.
set -eu
umask 077

# The functions that collector_install.sh has, too, are put here when Web serves this file (agent_database.go).
#functions say die read_db_version db_at_least ask ask_hidden new_password mysql_account_sql oracle_account_sql mongodb_account_js elasticsearch_role elasticsearch_user

made=false

db_label() {
  case "$db_kind" in
    mysql) echo MySQL ;;
    mariadb) echo MariaDB ;;
    postgresql) echo PostgreSQL ;;
    sqlserver) echo "SQL Server" ;;
    redis) echo Redis ;;
    oracle) echo Oracle ;;
    mongodb) echo MongoDB ;;
    elasticsearch) echo Elasticsearch ;;
  esac
}

in_database() { docker exec -i ${in_environment:+-e "$in_environment"} "$container" sh -c "$1"; }
collector() { docker exec -i "$collector" everyup-agent database "$@"; }

# ---- The administrator, with what is in the container. Each reads SQL or commands from standard input. The password
# comes from the container's own environment or secret file there, so that it is in no list of processes.

# shellcheck disable=SC2016 # expanded in the container
as_admin() {
  case "$db_kind" in
    mysql | mariadb)
      in_database 'p=${MYSQL_ROOT_PASSWORD:-${MARIADB_ROOT_PASSWORD:-}}
        for f in "${MYSQL_ROOT_PASSWORD_FILE:-}" "${MARIADB_ROOT_PASSWORD_FILE:-}"; do if [ -n "$f" ]; then p=$(cat "$f"); fi; done
        client=$(command -v mysql || command -v mariadb) || exit 1
        if [ -n "$p" ]; then export MYSQL_PWD="$p"; fi
        exec "$client" -uroot --batch --skip-column-names --connect-timeout=5'
      ;;
    postgresql)
      in_database 'p=${POSTGRES_PASSWORD:-}
        if [ -n "${POSTGRES_PASSWORD_FILE:-}" ]; then p=$(cat "$POSTGRES_PASSWORD_FILE"); fi
        u=${POSTGRES_USER:-postgres}
        if [ -n "${POSTGRES_USER_FILE:-}" ]; then u=$(cat "$POSTGRES_USER_FILE"); fi
        PGPASSWORD="$p" PGCONNECT_TIMEOUT=5 exec psql -XAtqw -v ON_ERROR_STOP=1 -U "$u" -d postgres'
      ;;
    sqlserver)
      { cat && printf '\nGO\n'; } | in_database 'p=${MSSQL_SA_PASSWORD:-${SA_PASSWORD:-}}
        if [ -n "${MSSQL_SA_PASSWORD_FILE:-}" ]; then p=$(cat "$MSSQL_SA_PASSWORD_FILE"); fi
        [ -n "$p" ] || exit 1
        for client in /opt/mssql-tools*/bin/sqlcmd; do if [ -x "$client" ]; then break; fi; done
        # The older client does not know -C, which accepts the certificate that SQL Server made itself.
        case "$client" in *tools18*) trust=-C ;; *) trust= ;; esac
        SQLCMDPASSWORD="$p" exec "$client" $trust -S localhost -U sa -b -h -1 -W -l 5'
      ;;
    redis)
      { printf '%s\n' "$redis_password" && cat; } |
        in_database 'IFS= read -r REDISCLI_AUTH && export REDISCLI_AUTH && exec redis-cli' | grep -v '^Warning'
      ;;
    oracle)
      # The user of the container is an administrator without a password.
      {
        printf 'WHENEVER SQLERROR EXIT FAILURE\nSET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 300 TRIMOUT ON TAB OFF DEFINE OFF\n'
        if [ -n "$db_pdb" ]; then printf 'ALTER SESSION SET CONTAINER = "%s";\n' "$db_pdb"; fi
        cat
      } | in_database 'PATH=$PATH:${ORACLE_HOME:-}/bin; command -v sqlplus >/dev/null || exit 1; exec sqlplus -S -L / as sysdba'
      ;;
  esac
}

# Runs JavaScript as the administrator of MongoDB. In it, e("EVERYUP_PASSWORD") is what comes on standard input.
as_mongodb_admin() {
  # shellcheck disable=SC2034 # read by in_database
  in_environment="EVERYUP_JS=const e = typeof process === 'undefined' ? _getEnv : (name) => process.env[name]; db.auth(e('EVERYUP_ADMIN'), e('EVERYUP_ADMIN_PASSWORD')); $1"
  status=0
  # shellcheck disable=SC2016 # expanded in the container
  in_database 'IFS= read -r EVERYUP_PASSWORD || true
    u=${MONGO_INITDB_ROOT_USERNAME:-${MONGODB_ROOT_USER:-root}} p=${MONGO_INITDB_ROOT_PASSWORD:-${MONGODB_ROOT_PASSWORD:-}}
    if [ -n "${MONGO_INITDB_ROOT_USERNAME_FILE:-}" ]; then u=$(cat "$MONGO_INITDB_ROOT_USERNAME_FILE"); fi
    for f in "${MONGO_INITDB_ROOT_PASSWORD_FILE:-}" "${MONGODB_ROOT_PASSWORD_FILE:-}"; do if [ -n "$f" ]; then p=$(cat "$f"); fi; done
    client=$(command -v mongosh || command -v mongo) || exit 1
    [ -n "$p" ] || exit 1
    export EVERYUP_PASSWORD EVERYUP_ADMIN="$u" EVERYUP_ADMIN_PASSWORD="$p"
    exec "$client" --quiet --norc admin --eval "$EVERYUP_JS"' || status=$?
  in_environment=
  return "$status"
}

# Asks Elasticsearch as its administrator: method and path, the body on standard input. The last line is the status.
as_elasticsearch_admin() {
  # shellcheck disable=SC2034 # read by in_database
  in_environment="EVERYUP_REQUEST=$1 $2"
  status=0
  # shellcheck disable=SC2016 # expanded in the container
  in_database 'p=${ELASTIC_PASSWORD:-}
    if [ -n "${ELASTIC_PASSWORD_FILE:-}" ]; then p=$(cat "$ELASTIC_PASSWORD_FILE"); fi
    [ -n "$p" ] || exit 1
    line() { printf "%s = \"%s\"\n" "$1" "$(printf %s "$2" | sed "s/[\\\\\"]/\\\\&/g")"; }
    settings=$(line user "elastic:$p"; line data "$(cat)")
    for scheme in https http; do
      if printf "%s\n" "$settings" | curl -sk -K - -m 20 -X "${EVERYUP_REQUEST%% *}" -H "Content-Type: application/json" -w "\n%{http_code}\n" "$scheme://localhost:9200/${EVERYUP_REQUEST#* }"; then exit 0; fi
    done
    exit 1' || status=$?
  in_environment=
  return "$status"
}

# Redis has its password only in its settings. Fills in redis_password, or fails.
find_redis_password() {
  # shellcheck disable=SC2016 # expanded in the container
  candidates=$(
    docker inspect -f '{{range .Args}}{{println .}}{{end}}' "$container" | awk '
      take { print; take = 0; next }
      $0 == "--requirepass" { take = 1; next }
      match($0, /--requirepass[ =]+/) { rest = substr($0, RSTART + RLENGTH); if (!sub(/^["'\'']/, "", rest)) sub(/[ ;&|].*$/, "", rest); sub(/["'\''].*$/, "", rest); print rest }'
    in_database 'for f in "${REDIS_PASSWORD_FILE:-}" /run/secrets/redis_password; do if [ -f "$f" ]; then cat "$f"; echo; fi; done
      printf "%s\n" "${REDIS_PASSWORD:-}" "${REDISCLI_AUTH:-}" "${REDIS_ARGS:-}" | sed "s/^.*--requirepass *//"' </dev/null 2>/dev/null || true
  )
  while IFS= read -r redis_password <&3; do
    case "$redis_password" in
      '') continue ;;
      '$'*) # a variable of the container
        name=$(printf '%s' "$redis_password" | tr -d '${}"')
        case "$name" in '' | *[!A-Za-z0-9_]*) continue ;; esac
        redis_password=$(docker exec "$container" printenv "$name" 2>/dev/null </dev/null) || continue
        ;;
    esac
    if [ "$(echo PING | as_admin 2>/dev/null)" = PONG ]; then return; fi
  done 3<<LIST
$candidates
LIST
  redis_password=
  return 1
}

# ---- The account

postgresql_account_sql() {
  cat <<SQL
CREATE ROLE $db_user LOGIN CONNECTION LIMIT 20;
ALTER ROLE $db_user PASSWORD '$db_password';
GRANT pg_monitor TO $db_user;
SQL
}

# Since 2022 the permission is a part of the old one.
sqlserver_account_sql() {
  cat <<SQL
IF SUSER_ID('$db_user') IS NULL CREATE LOGIN [$db_user] WITH PASSWORD = '$db_password';
ELSE ALTER LOGIN [$db_user] WITH PASSWORD = '$db_password';
DECLARE @grant nvarchar(200) = 'GRANT VIEW SERVER ' + CASE WHEN CAST(PARSENAME(CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(20)), 4) AS int) >= 16 THEN 'PERFORMANCE ' ELSE '' END + 'STATE TO [$db_user]';
EXEC (@grant);
SQL
}

redis_account() { echo "ACL SETUSER $db_user reset on >$db_password +info +ping"; }

# An Oracle has databases in it, each with a name of its own for connecting. Fills in db_pdb and db_service.
find_oracle_service() {
  db_pdb=
  # shellcheck disable=SC2016 # the names have a dollar sign
  services=$(echo 'SELECT c.name, s.name FROM v$containers c JOIN v$services s ON s.con_id = c.con_id WHERE c.con_id > 2
 AND (LOWER(s.name) = LOWER(c.name) OR LOWER(s.name) LIKE LOWER(c.name) || '"'.%'"') ORDER BY c.con_id;' | as_admin 2>/dev/null | awk 'NF == 2') || return 1
  if [ -z "$services" ]; then # one without others in it
    # shellcheck disable=SC2016
    db_service=$(echo 'SELECT name FROM v$database;' | as_admin 2>/dev/null | awk 'NF == 1 { print; exit }')
    [ -n "$db_service" ] && return
    return 1
  fi
  # shellcheck disable=SC2016 # expanded in the container
  wanted=${DB_SERVICE:-$(in_database 'echo "${ORACLE_DATABASE:-${ORACLE_PDB:-}}"' </dev/null)}
  chosen=$(printf '%s\n' "$services" | awk -v wanted="$wanted" 'NR == 1 || tolower($1) == tolower(wanted) || tolower($2) == tolower(wanted) { line = $0 } END { print line }')
  db_pdb=${chosen%%[ 	]*} db_service=${chosen##*[ 	]}
  if [ "$(printf '%s\n' "$services" | wc -l)" -gt 1 ]; then
    say "This Oracle has several databases: $(printf '%s\n' "$services" | awk '{ print $1 }' | paste -sd' ' -). EveryUp reads $db_pdb. For another one, put DB_SERVICE=<name> before sh in the command."
  fi
}

# Makes the account, or returns 1 with the reason in $failed when it has to be made by hand.
make_account() {
  failed=
  found=
  case "$db_kind" in
    mysql | mariadb)
      found=$(echo "SELECT COUNT(*) FROM mysql.user WHERE user = '$db_user'" | as_admin 2>/dev/null) || return 1
      # The account is this container's own, so it is not written to the log that replicas follow.
      failed=$({ echo "SET SESSION sql_log_bin = 0;" && mysql_account_sql "%"; } | as_admin 2>&1) || return 1
      ;;
    postgresql)
      recovery=$(echo "SELECT pg_is_in_recovery()" | as_admin 2>/dev/null) || return 1
      if [ "$recovery" = t ]; then
        failed="This PostgreSQL is a standby, which has the accounts of its primary."
        return 1
      fi
      found=$(echo "SELECT count(*) FROM pg_roles WHERE rolname = '$db_user'" | as_admin 2>/dev/null) || return 1
      failed=$({
        echo "SET log_statement = 'none'; SET log_min_duration_statement = -1;"
        if [ "$found" = 0 ]; then postgresql_account_sql; else postgresql_account_sql | sed 1d; fi
      } | as_admin 2>&1) || return 1
      case "$(echo "SHOW shared_preload_libraries" | as_admin 2>/dev/null)" in *pg_stat_statements*)
        # Not a reason to stop: the Collector says what is missing without it.
        echo "SET client_min_messages = 'warning'; CREATE EXTENSION IF NOT EXISTS pg_stat_statements;" | as_admin >/dev/null 2>&1 || true ;;
      esac
      ;;
    sqlserver)
      found=$(echo "SET NOCOUNT ON; SELECT 'found' + CAST(COUNT(*) AS varchar(9)) FROM sys.sql_logins WHERE name = '$db_user'" | as_admin 2>/dev/null) || return 1
      case "$found" in *found0*) found=0 ;; esac
      failed=$(sqlserver_account_sql | as_admin 2>&1) || return 1
      ;;
    redis)
      find_redis_password || return 1
      if [ "$(redis_account | as_admin)" != OK ]; then
        say "This Redis has no accounts of its own for reading statistics, so EveryUp uses its password. It asks for nothing but the status."
        db_user=- db_password=$redis_password
        return
      fi
      if [ "$(echo "ACL SAVE" | as_admin)" != OK ] && [ "$(echo "CONFIG REWRITE" | as_admin)" != OK ]; then
        echo "ACL DELUSER $db_user" | as_admin >/dev/null
        say "This Redis would forget a new account when it starts again, because it has no settings file that it can write to. So EveryUp uses its password. It asks for nothing but the status."
        db_user=- db_password=$redis_password
        return
      fi
      ;;
    oracle)
      find_oracle_service || return 1
      found=$(echo "SELECT 'found' || COUNT(*) FROM dba_users WHERE username = UPPER('$db_user');" | as_admin 2>/dev/null) || return 1
      case "$found" in *found0*) found=0 ;; esac
      failed=$(if [ "$found" = 0 ]; then oracle_account_sql; else oracle_account_sql | sed '1,2d'; fi | as_admin 2>&1 | grep -E '^(ORA|SP2|PLS)-' || true) # it repeats the statement, with the password
      [ -z "$failed" ] || return 1
      ;;
    mongodb)
      result=$(printf '%s\n' "$db_password" | as_mongodb_admin "const a = {pwd: e('EVERYUP_PASSWORD'), roles: ['clusterMonitor']}; if (db.getUser('$db_user')) { db.updateUser('$db_user', a); print('everyup changed'); } else { db.createUser(Object.assign({user: '$db_user'}, a)); print('everyup made'); }" 2>&1) || result="failed $result"
      case "$result" in
        *"everyup made"*) found=0 ;;
        *"everyup changed"*) ;;
        failed\ ?*) failed=${result#failed } && return 1 ;;
        *) return 1 ;;
      esac
      ;;
    elasticsearch)
      found=$(as_elasticsearch_admin GET "_security/user/$db_user" </dev/null 2>/dev/null | tail -n 1)
      case "$found" in 404) found=0 ;; 200) ;; *) return 1 ;; esac
      result=$(elasticsearch_role | as_elasticsearch_admin PUT "_security/role/$db_user" && elasticsearch_user | as_elasticsearch_admin PUT "_security/user/$db_user") || return 1
      if [ "$(printf '%s\n' "$result" | tail -n 1)" != 200 ]; then failed=$result && return 1; fi
      ;;
  esac
  if [ "$found" = 0 ]; then made=true; fi
  say "Made the account $db_user in $(db_label). It can read statistics, not the data of your apps."
}

# What deletes the account again.
drop_sql() {
  case "$db_kind" in
    mysql | mariadb) echo "DROP USER IF EXISTS '$db_user'@'%';" ;;
    postgresql) echo "DROP ROLE IF EXISTS $db_user;" ;;
    sqlserver) echo "IF SUSER_ID('$db_user') IS NOT NULL DROP LOGIN [$db_user];" ;;
    redis) echo "ACL DELUSER $db_user" ;;
    oracle) printf 'DROP USER %s CASCADE;\nDROP PROFILE %s CASCADE;\n' "$db_user" "$db_user" ;;
    mongodb) echo "db.getSiblingDB('admin').dropUser('$db_user')" ;;
    elasticsearch) echo "DELETE /_security/user/$db_user and DELETE /_security/role/$db_user" ;;
  esac
}

drop_account() {
  if [ "$db_kind" = redis ]; then
    find_redis_password || return 1
    drop_sql | as_admin >/dev/null
    for save in "ACL SAVE" "CONFIG REWRITE"; do if [ "$(echo "$save" | as_admin)" = OK ]; then break; fi; done
    return
  fi
  case "$db_kind" in
    oracle) find_oracle_service >/dev/null || return 1 ;;
    mongodb)
      as_mongodb_admin "db.dropUser('$db_user')" </dev/null >/dev/null 2>&1
      return
      ;;
    elasticsearch)
      [ "$(as_elasticsearch_admin DELETE "_security/user/$db_user" </dev/null 2>/dev/null | tail -n 1)" = 200 ] || return 1
      as_elasticsearch_admin DELETE "_security/role/$db_user" </dev/null >/dev/null 2>&1
      return
      ;;
  esac
  {
    case "$db_kind" in mysql | mariadb) echo "SET SESSION sql_log_bin = 0;" ;; esac
    drop_sql
  } | as_admin >/dev/null 2>&1
}

# How a person gets to the place where SQL is typed.
# shellcheck disable=SC2016 # expanded in the container
client_command() {
  case "$db_kind" in
    mysql | mariadb) echo "docker exec -it $name $(in_database 'command -v mysql >/dev/null && echo mysql || echo mariadb' </dev/null) -uroot -p" ;;
    postgresql) echo "docker exec -it $name psql -U $(in_database 'echo "${POSTGRES_USER:-postgres}"' </dev/null) -d postgres" ;;
    sqlserver) echo "docker exec -it $name /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa" ;;
    redis) echo "docker exec -it $name redis-cli" ;;
    oracle) echo "docker exec -it $name sqlplus / as sysdba" ;;
    mongodb) echo "docker exec -it $name $(in_database 'command -v mongosh >/dev/null && echo mongosh || echo mongo' </dev/null) -u root -p --authenticationDatabase admin" ;;
    elasticsearch) echo "docker exec -it $name bash" ;;
  esac
}

can_ask() { (: </dev/tty) 2>/dev/null; }

account_by_hand() {
  can_ask || die "This database needs a step by hand. Run the command in a terminal. Nothing was changed.${failed:+
$failed}"
  say ""
  if [ -n "$failed" ]; then
    say "The account could not be made: $failed"
  else
    say "The container does not have a password with which the account could be made."
  fi
  say "Open another terminal and go into $(db_label) as an administrator, for example with:"
  say ""
  say "  $(client_command)"
  say ""
  case "$db_kind" in
    mysql | mariadb)
      say "Run this there. If this is a read-only replica, run it on its source:"
      say ""
      mysql_account_sql "%"
      ;;
    postgresql)
      say "Run this there. If this is a standby, run it on its primary. It is fine if it says that the role already exists:"
      say ""
      postgresql_account_sql
      echo "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
      ;;
    sqlserver)
      say "Run this there:"
      say ""
      sqlserver_account_sql
      echo GO
      ;;
    redis)
      say "Log in there with AUTH and the password of Redis, and run this:"
      say ""
      redis_account
      say "ACL SAVE        (or CONFIG REWRITE, if Redis has no ACL file)"
      say ""
      say "If Redis is older than 6, or both of the last commands give an error, type its password below instead."
      ;;
    oracle)
      say "Run this there, in the database that your apps use (ALTER SESSION SET CONTAINER = <name>;). It is fine if it says that the profile or the user already exists:"
      say ""
      oracle_account_sql
      ;;
    mongodb)
      say "Run this there. If this is a secondary, run it on the primary:"
      say ""
      mongodb_account_js
      ;;
    elasticsearch)
      say "Run this there. Each of the two asks for the password of the user elastic. Without encryption, write http:"
      say ""
      echo "curl -k -u elastic -X PUT -H 'Content-Type: application/json' -d '$(elasticsearch_role)' https://localhost:9200/_security/role/$db_user"
      echo "curl -k -u elastic -X PUT -H 'Content-Type: application/json' -d '$(elasticsearch_user)' https://localhost:9200/_security/user/$db_user"
      ;;
  esac
  say ""
  own_user=$db_user own_password=$db_password
  while :; do
    if [ "$db_kind" = redis ]; then
      ask_hidden "Press Enter when it is done, or type the password of Redis: "
      db_user=$own_user db_password=$own_password
      if [ -n "$answer" ]; then db_user=- db_password=$answer; fi
    elif [ "$db_kind" = oracle ]; then
      ask "When it is done, type the name of that database: "
      db_service=$answer
      case "$db_service" in '' | *[!A-Za-z0-9._\$#-]*) continue ;; esac
    else
      ask "Press Enter when it is done (Ctrl+C to stop): "
    fi
    say "Checking the connection..."
    if connect; then return; fi
    say "$text"
  done
}

# Lets the Collector try the account, and keep it if it works. 4 is its word for an account that does not.
connect() {
  status=0
  text=$(printf '%s' "$db_password" | collector connect "$db" "$db_kind" "$key" "$db_user" ${db_service:+"$db_service"} 2>&1) || status=$?
  return "$status"
}

# ---- From here on it is about the whole

# shellcheck disable=SC2329 # called by the traps
finish() {
  status=$?
  trap - EXIT INT TERM
  if [ "$made" = true ]; then drop_account || true; fi
  exit "$status"
}

find_collector() {
  command -v docker >/dev/null 2>&1 || die "Docker is not installed on this server. Run this command on the server where the container runs."
  list=$(docker ps --format '{{.Names}} {{.Image}}' 2>&1) || die "Docker does not answer: $list"
  collector=$(printf '%s\n' "$list" | awk '$1 == "everyup-agent" { print $1; exit }')
  # Another name, for someone who wrote the compose.yaml by hand.
  if [ -z "$collector" ]; then collector=$(printf '%s\n' "$list" | awk '$2 ~ /(^|\/)everyup-agent([:@]|$)/ { print $1; exit }'); fi
  [ -n "$collector" ] || die "The Docker Collector of EveryUp does not run on this server. Install it first, or run this command on the server where the container runs."
  usage_text=$(collector </dev/null 2>&1) || true
  known="usage: everyup-agent database"
  case "$db_kind" in oracle | mongodb | elasticsearch) known="[<service>]" ;; esac # came with these
  case "$usage_text" in *"$known"*) ;; *) die "This Docker Collector is too old to read databases. Update it in EveryUp (the server's settings), then run this command again." ;; esac
}

connect_database() {
  container=$(collector find "$key" </dev/null 2>&1) || die "$container
Nothing was changed."
  name=$(docker inspect -f '{{.Name}}' "$container") name=${name#/}
  db_version=
  case "$db_kind" in mysql | mariadb)
    read_db_version "$(in_database 'mariadbd --version || mysqld --version' 2>/dev/null </dev/null | sed -n 's/.* Ver \([^ ]*\).*/\1/p' | head -n 1)" ;;
  esac
  trap finish EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  say "Connecting to $(db_label)..."
  # Without an account: a Redis without a password needs none, and one that is connected already keeps its own.
  status=0
  text=$(collector connect "$db" "$db_kind" "$key" </dev/null 2>&1) || status=$?
  if [ "$status" = 4 ]; then
    db_password=$(new_password)
    if make_account; then
      connect || die "$text
Nothing was changed."
    else
      account_by_hand
    fi
  elif [ "$status" != 0 ]; then
    die "$text
Nothing was changed."
  fi
  made=false
  say "$text"
  say ""
  say "Done. The status of $(db_label) goes to $base_url and keeps doing so after a restart. The database was not restarted."
  say "To disconnect it: curl -fsSL '$base_url/api/v1/agents/database.sh' | sudo sh -s -- '$base_url' remove-db '$db' '$db_kind' '$key'"
}

disconnect_database() {
  # It is not an error when EveryUp was quicker: what was deleted there ends by itself.
  text=$(collector forget "$db" </dev/null 2>&1) || case "$text" in "No database with this ID"*) ;; *) die "$text" ;; esac
  say "Done. This database is no longer collected."
  if ! container=$(collector find "$key" </dev/null 2>&1); then
    say "$container If the database still exists, delete the account EveryUp used there: $(drop_sql)"
  elif [ "$db_kind" = redis ] && ! find_redis_password && [ "$(echo PING | as_admin 2>/dev/null)" = PONG ]; then
    : # without a password there was no account
  elif drop_account; then
    say "The account EveryUp used in the database was deleted."
  else
    say "If EveryUp had an account in the database, it is still there. Delete it: $(drop_sql)"
  fi
}

main() {
  usage="Usage: database.sh <everyup-url> db|remove-db <db-id> <mysql|mariadb|postgresql|sqlserver|redis|oracle|mongodb|elasticsearch> <container>"
  [ "$#" = 5 ] || die "$usage"
  base_url=${1%/} db=$3 db_kind=$4 key=$5
  case "$base_url" in
    http://?* | https://?*) ;;
    *) die "The EveryUp address must start with http:// or https://" ;;
  esac
  case "$db" in '' | *[!A-Za-z0-9-]*) die "The database ID has characters that are not allowed: $db" ;; esac
  case "$db_kind" in mysql | mariadb | postgresql | sqlserver | redis | oracle | mongodb | elasticsearch) ;; *) die "EveryUp cannot connect this kind of database in a container: $db_kind" ;; esac
  case "$key" in '' | -* | *[!A-Za-z0-9._:/-]*) die "The container has characters that are not allowed: $key" ;; esac
  # The name is this database's own. A replica gets the accounts of its source, and with one name for all the
  # password of the last would lock out the others.
  db_user=everyup_$(printf '%s' "$db" | tr -d - | tr '[:upper:]' '[:lower:]' | cut -c1-8)
  redis_password='' db_pdb='' db_service='' in_environment=''
  find_collector
  case "$2" in
    db) connect_database ;;
    remove-db) disconnect_database ;;
    *) die "$usage" ;;
  esac
}

# One command at the very end: a cut-off download runs nothing. Children must not read the script from stdin.
main "$@" </dev/null
exit
