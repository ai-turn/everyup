package databases

import (
	"fmt"
	"strings"
)

// The kinds of databases, as Web names them.
const (
	mysqlKind      = "mysql"
	mariadbKind    = "mariadb"
	postgresqlKind = "postgresql"
	redisKind      = "redis"
	sqlserverKind  = "sqlserver"
	oracleKind     = "oracle"
	mongodbKind    = "mongodb"
	elasticKind    = "elasticsearch"
)

var labels = map[string]string{mysqlKind: "MySQL", mariadbKind: "MariaDB", postgresqlKind: "PostgreSQL", redisKind: "Redis", sqlserverKind: "SQL Server",
	oracleKind: "Oracle", mongodbKind: "MongoDB", elasticKind: "Elasticsearch"}

var ports = map[string]int{mysqlKind: 3306, mariadbKind: 3306, postgresqlKind: 5432, redisKind: 6379, sqlserverKind: 1433,
	oracleKind: 1521, mongodbKind: 27017, elasticKind: 9200}

// withoutSQL are the kinds whose receiver sends all there is. They are also those that may ask for no account.
func withoutSQL(kind string) bool {
	return kind == redisKind || kind == mongodbKind || kind == elasticKind
}

// What the receivers lack comes from SQL of our own. The same SQL is in collector_install.sh, for databases
// that the server's own Collector reads; TestSameAsServerCommand compares the two. A value below 0 could not
// be measured.

// measure is one statement that returns one row. The column "version" goes along with the first value.
type measure struct {
	sql    string
	values []value
}

type value struct{ column, metric, unit string }

// values reads what collector_install.sh writes as "column:metric:unit ...".
func values(list string) (out []value) {
	for _, item := range strings.Fields(list) {
		part := append(strings.SplitN(item, ":", 3), "")
		out = append(out, value{part[0], part[1], part[2]})
	}
	return out
}

func measures(kind, version string, stats bool) []measure {
	switch kind {
	case mysqlKind, mariadbKind:
		tables, status := "information_schema.INNODB_TABLESPACES", "performance_schema.global_status"
		deadlocks := "SELECT count FROM information_schema.INNODB_METRICS WHERE name = 'lock_deadlocks'"
		replicas := "SELECT COUNT(*) FROM performance_schema.threads WHERE processlist_command LIKE 'Binlog Dump%'"
		if kind == mariadbKind {
			tables, status = "information_schema.INNODB_SYS_TABLESPACES", "information_schema.GLOBAL_STATUS"
			deadlocks = "SELECT variable_value FROM information_schema.GLOBAL_STATUS WHERE variable_name = 'Innodb_deadlocks'"
			replicas = "SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE command LIKE 'Binlog Dump%'"
		} else if !atLeast(version, 8, 0) {
			tables = "information_schema.INNODB_SYS_TABLESPACES"
		}
		return []measure{{fmt.Sprintf(`SELECT SUBSTRING_INDEX(VERSION(), '-', 1) AS version, CAST(@@max_connections AS SIGNED) AS connections_max,
 CAST(COALESCE((SELECT SUM(file_size) FROM %s WHERE name LIKE '%%/%%'), -1) AS SIGNED) AS size,
 CAST(COALESCE((%s), -1) AS SIGNED) AS deadlocks,
 CAST(COALESCE((SELECT variable_value FROM %s WHERE variable_name = 'Innodb_data_read'), -1) AS SIGNED) AS disk_read,
 CAST(COALESCE((%s), -1) AS SIGNED) AS replicas, CAST(@@performance_schema AS SIGNED) AS query_stats,
 CAST(@@innodb_buffer_pool_size AS SIGNED) AS memory_limit`, tables, deadlocks, status, replicas),
			values("connections_max:db.connections.max size:db.size:By deadlocks:db.deadlocks disk_read:db.disk.read:By replicas:db.replicas query_stats:db.query_stats memory_limit:db.memory.limit:By")}}
	case postgresqlKind:
		on := 0
		if stats {
			on = 1
		}
		out := []measure{{fmt.Sprintf(`SELECT extract(epoch FROM now() - pg_postmaster_start_time())::bigint AS uptime,
 count(*) FILTER (WHERE state = 'active' AND backend_type = 'client backend') AS active,
 coalesce(max(extract(epoch FROM now() - xact_start)) FILTER (WHERE backend_type = 'client backend'), 0)::bigint AS longest,
 count(*) FILTER (WHERE wait_event_type = 'Lock') AS blocked,
 (SELECT count(*) FROM pg_stat_replication) AS replicas, %d AS query_stats
FROM pg_stat_activity WHERE pid <> pg_backend_pid()`, on),
			values("uptime:db.uptime:s active:db.connections.active longest:db.transaction.longest:s blocked:db.blocked replicas:db.replicas query_stats:db.query_stats")}}
		if stats {
			out = append(out, measure{"SELECT coalesce(sum(calls), 0)::bigint AS calls FROM pg_stat_statements(false)", values("calls:db.queries")})
		}
		return out
	case sqlserverKind:
		// Azure SQL Database, which the server's command reads too, does not say how many connections it allows.
		return []measure{{`SELECT CAST(CASE WHEN SERVERPROPERTY('EngineEdition') = 5 THEN -1
  ELSE COALESCE((SELECT NULLIF(CAST(value_in_use AS int), 0) FROM sys.configurations WHERE name = 'user connections'), @@MAX_CONNECTIONS) END AS bigint) AS connections_max,
 (SELECT DATEDIFF(SECOND, sqlserver_start_time, GETDATE()) FROM sys.dm_os_sys_info) AS uptime, size, disk_read
FROM (SELECT COALESCE(SUM(CASE WHEN COALESCE(DB_NAME(database_id), '') NOT IN ('master', 'tempdb', 'model', 'msdb') THEN size_on_disk_bytes END), 0) AS size,
 COALESCE(SUM(num_of_bytes_read), 0) AS disk_read FROM sys.dm_io_virtual_file_stats(NULL, NULL)) files`,
			values("connections_max:db.connections.max uptime:db.uptime:s size:db.size:By disk_read:db.disk.read:By")}}
	case oracleKind:
		return []measure{{`SELECT ROUND((SYSDATE - startup_time) * 86400) AS "uptime",
 (SELECT COUNT(*) FROM v$session WHERE blocking_session IS NOT NULL AND event LIKE 'enq%') AS "blocked",
 (SELECT COALESCE(ROUND((SYSDATE - MIN(start_date)) * 86400), 0) FROM v$transaction) AS "longest" FROM v$instance`,
			values("uptime:db.uptime:s blocked:db.blocked longest:db.transaction.longest:s")}}
	}
	return nil
}

// blocks asks for the sessions that wait for a lock with the one right before them, a row each. The receivers'
// own list has every running session instead, which grows with the connections. The values are replaced in the
// database.
func blocks(kind, version string) string {
	switch {
	case kind == mysqlKind && atLeast(version, 8, 0):
		return mysqlBlocks
	case kind == mysqlKind:
		return fmt.Sprintf(oldMySQLBlocks, "NULL", "NULL")
	case kind == mariadbKind:
		masked := func(query string) string {
			return "REGEXP_REPLACE(" + query + ", '" + mariadbValues + "', '?')"
		}
		return fmt.Sprintf(oldMySQLBlocks, masked("r.trx_query"), masked("b.trx_query"))
	case kind == postgresqlKind:
		masked := func(table string) string {
			return "coalesce(regexp_replace(" + table + ".query, '" + postgresqlValues + "', '?', 'g'), '')"
		}
		return fmt.Sprintf(postgresqlBlocks, masked("w"), masked("b"))
	case kind == sqlserverKind:
		return sqlserverBlocks
	case kind == oracleKind:
		return oracleBlocks
	}
	return ""
}

const mysqlBlocks = `SELECT STRAIGHT_JOIN CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rt.processlist_user, '') AS waiting_user,
 COALESCE(rt.processlist_host, '') AS waiting_client, '' AS waiting_app, COALESCE(rt.processlist_db, '') AS waiting_database,
 COALESCE(rs.digest_text, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bt.processlist_user, '') AS blocking_user,
 COALESCE(bt.processlist_host, '') AS blocking_client, '' AS blocking_app, COALESCE(bt.processlist_db, '') AS blocking_database,
 COALESCE(bs.digest_text, '') AS blocking_query, IF(bt.processlist_command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.object_name, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM performance_schema.data_lock_waits w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_engine_transaction_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_engine_transaction_id
 LEFT JOIN performance_schema.data_locks l ON l.engine_lock_id = w.requesting_engine_lock_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200`

const mariadbValues = `(?s)/[*].*?[*]/|(--|#)[^\n]*|''([^''\\\\]|''''|\\\\.)*''?|"([^"\\\\]|\\\\.)*"?|(?<![\\w` + "`" + `])[0-9][\\w.]*`

// MariaDB and MySQL 5.7. Only MariaDB can replace the values itself; 5.7 has its statistics on by default.
var oldMySQLBlocks = func() string {
	client := func(p string) string {
		return strings.ReplaceAll("IF(LOCATE(':', p.host) > 0, LEFT(p.host, CHAR_LENGTH(p.host) - 1 - CHAR_LENGTH(SUBSTRING_INDEX(p.host, ':', -1))), COALESCE(p.host, ''))", "p.host", p+".host")
	}
	return `SELECT CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rp.user, '') AS waiting_user,
 ` + client("rp") + ` AS waiting_client, '' AS waiting_app, COALESCE(rp.db, '') AS waiting_database,
 COALESCE(rs.digest_text, %s, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bp.user, '') AS blocking_user,
 ` + client("bp") + ` AS blocking_client, '' AS blocking_app, COALESCE(bp.db, '') AS blocking_database,
 COALESCE(bs.digest_text, %s, '') AS blocking_query, IF(bp.command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.lock_table, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM information_schema.INNODB_LOCK_WAITS w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_trx_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_trx_id
 LEFT JOIN information_schema.INNODB_LOCKS l ON l.lock_id = w.requested_lock_id
 LEFT JOIN information_schema.PROCESSLIST rp ON rp.id = r.trx_mysql_thread_id
 LEFT JOIN information_schema.PROCESSLIST bp ON bp.id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200`
}()

// Only the longest match counts, so a quote within a comment or a name within a text does not end it.
const postgresqlValues = `/\*([^*]|\*+[^*/])*\*+/|--[^\n]*|\m[eE]''(\\.|[^''\\])*''?|''([^'']|'''')*''?|\$\$([^$]|\$[^$])*\$\$|\$[A-Za-z_]\w*\$.*|(?<![\w$.])[0-9][\w.]*`

const postgresqlBlocks = `SELECT w.pid::text AS waiting_session, coalesce(w.usename, '') AS waiting_user, coalesce(host(w.client_addr), '') AS waiting_client,
 coalesce(w.application_name, '') AS waiting_app, coalesce(w.datname, '') AS waiting_database, %s AS waiting_query,
 coalesce(extract(epoch FROM now() - coalesce((to_jsonb(l) ->> 'waitstart')::timestamptz, w.query_start)), 0)::bigint::text AS waited_seconds,
 w.blocker::text AS blocking_session, coalesce(b.usename, '') AS blocking_user, coalesce(host(b.client_addr), '') AS blocking_client,
 coalesce(b.application_name, '') AS blocking_app, coalesce(b.datname, '') AS blocking_database, %s AS blocking_query,
 CASE WHEN b.state LIKE 'idle in transaction%%' THEN '1' ELSE '0' END AS blocking_idle,
 coalesce(extract(epoch FROM now() - b.xact_start), 0)::bigint::text AS blocking_seconds, '' AS object, coalesce(l.mode, '') AS lock_mode
FROM (SELECT *, unnest(pg_blocking_pids(pid)) AS blocker FROM pg_stat_activity WHERE wait_event_type = 'Lock') w
 LEFT JOIN pg_stat_activity b ON b.pid = w.blocker
 LEFT JOIN LATERAL (SELECT * FROM pg_locks WHERE pg_locks.pid = w.pid AND NOT granted LIMIT 1) l ON true
LIMIT 200`

// SQL Server has no regular expressions, so a loop goes from one quote, comment or number to the next. What it
// cannot follow to its end it drops. Web leaves out the statistics of statements with @everyup_ in them.
const sqlserverBlocks = `SET NOCOUNT ON; SET DEADLOCK_PRIORITY LOW; SET LOCK_TIMEOUT 5000;
DECLARE @everyup_waits TABLE (waiter int, blocker int, seconds bigint, mode nvarchar(60));
DECLARE @everyup_sessions TABLE (id int PRIMARY KEY, idle bit, quoted bit, seconds int, login nvarchar(128), app nvarchar(128), db nvarchar(128), client nvarchar(48), raw nvarchar(max), query nvarchar(max));
INSERT INTO @everyup_waits SELECT TOP (100) session_id, blocking_session_id, wait_time / 1000, REPLACE(wait_type, 'LCK_M_', '') FROM sys.dm_exec_requests
 WHERE blocking_session_id > 0 AND blocking_session_id <> session_id AND wait_type LIKE 'LCK%' ORDER BY wait_time DESC;
INSERT INTO @everyup_sessions (id, idle, quoted, seconds, login, app, db, client, raw)
SELECT s.session_id, CASE WHEN r.session_id IS NULL THEN 1 ELSE 0 END, s.quoted_identifier,
 (SELECT MAX(DATEDIFF(SECOND, a.transaction_begin_time, GETDATE())) FROM sys.dm_tran_session_transactions t JOIN sys.dm_tran_active_transactions a ON a.transaction_id = t.transaction_id WHERE t.session_id = s.session_id),
 s.login_name, s.program_name, DB_NAME(COALESCE(r.database_id, s.database_id)), NULLIF(c.client_net_address, '<local machine>'),
 LEFT(CASE WHEN r.session_id IS NULL THEN q.text ELSE SUBSTRING(q.text, r.statement_start_offset / 2 + 1, CASE WHEN r.statement_end_offset <= 0 THEN 8000 ELSE (r.statement_end_offset - r.statement_start_offset) / 2 + 1 END) END, 8000)
FROM sys.dm_exec_sessions s
 OUTER APPLY (SELECT TOP (1) * FROM sys.dm_exec_requests WHERE session_id = s.session_id ORDER BY blocking_session_id DESC) r
 OUTER APPLY (SELECT TOP (1) client_net_address, most_recent_sql_handle FROM sys.dm_exec_connections WHERE session_id = s.session_id ORDER BY CASE WHEN most_recent_sql_handle IS NULL THEN 1 ELSE 0 END, last_read DESC) c
 OUTER APPLY sys.dm_exec_sql_text(COALESCE(r.sql_handle, c.most_recent_sql_handle)) q
WHERE s.session_id IN (SELECT waiter FROM @everyup_waits UNION SELECT blocker FROM @everyup_waits);
DECLARE @raw nvarchar(max), @rest nvarchar(max), @out nvarchar(max), @quoted bit, @at int, @end int, @depth int, @this nchar(1), @next nchar(1), @before nchar(1), @close nchar(1), @until datetime = DATEADD(SECOND, 3, GETDATE());
WHILE GETDATE() < @until
BEGIN
 SET @raw = NULL;
 SELECT TOP (1) @raw = raw, @quoted = quoted FROM @everyup_sessions WHERE query IS NULL AND raw IS NOT NULL;
 IF @raw IS NULL BREAK;
 SELECT @rest = @raw, @out = N'', @before = N' ', @depth = 1, @end = 1;
 IF @rest LIKE N'(@%'
 BEGIN
  WHILE @depth > 0
  BEGIN
   SET @at = PATINDEX(N'%[()]%', SUBSTRING(@rest, @end + 1, 8000));
   IF @at = 0 BREAK;
   SET @end = @end + @at;
   SET @depth = @depth + CASE SUBSTRING(@rest, @end, 1) WHEN N'(' THEN 1 ELSE -1 END;
  END;
  IF @depth = 0 SET @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 WHILE DATALENGTH(@rest) > 0
 BEGIN
  SET @at = PATINDEX(N'%[''"/0-9[-]%' COLLATE Latin1_General_BIN, @rest COLLATE Latin1_General_BIN);
  IF @at = 0 BEGIN SET @out = @out + @rest; BREAK; END;
  IF @at > 1 SET @before = SUBSTRING(@rest, @at - 1, 1);
  SELECT @out = @out + LEFT(@rest, @at - 1), @this = SUBSTRING(@rest, @at, 1), @next = SUBSTRING(@rest, @at + 1, 1), @end = @at;
  IF @this IN (N'''', N'"', N'[')
  BEGIN
   SET @close = CASE @this WHEN N'[' THEN N']' ELSE @this END;
   SET @end = CHARINDEX(@close, @rest, @at + 1);
   WHILE @end > 0 AND SUBSTRING(@rest, @end + 1, 1) = @close SET @end = CHARINDEX(@close, @rest, @end + 2);
   IF @end = 0 SELECT @out = @out + N'?', @end = 8000;
   ELSE SET @out = @out + CASE WHEN @this = N'[' OR @this = N'"' AND @quoted = 1 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE IF @this = N'/' AND @next = N'*'
  BEGIN
   SET @end = CHARINDEX(N'*/', @rest, @at + 2) + 1;
   IF @end = 1 OR CHARINDEX(N'/*', SUBSTRING(@rest, @at + 2, @end - @at - 2)) > 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this = N'-' AND @next = N'-'
  BEGIN
   SET @end = CHARINDEX(NCHAR(10), @rest, @at);
   IF @end = 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this LIKE N'[0-9]'
  BEGIN
   SET @end = PATINDEX(N'%[^0-9A-Za-z_.]%' COLLATE Latin1_General_BIN, SUBSTRING(@rest, @at, 8000) COLLATE Latin1_General_BIN) + @at - 2;
   IF @end < @at SET @end = 8000;
   SET @out = @out + CASE WHEN @before LIKE N'[0-9A-Za-z_@#]' COLLATE Latin1_General_BIN OR UNICODE(@before) > 127 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE SET @out = @out + @this;
  SELECT @before = SUBSTRING(@rest, @end, 1), @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 UPDATE @everyup_sessions SET query = LEFT(@out, 4000) WHERE raw = @raw AND quoted = @quoted;
END;
SELECT CAST(w.waiter AS varchar(11)) AS waiting_session, COALESCE(a.login, '') AS waiting_user, COALESCE(a.client, '') AS waiting_client, COALESCE(a.app, '') AS waiting_app,
 COALESCE(a.db, '') AS waiting_database, COALESCE(a.query, '') AS waiting_query, CAST(w.seconds AS varchar(20)) AS waited_seconds,
 CAST(w.blocker AS varchar(11)) AS blocking_session, COALESCE(b.login, '') AS blocking_user, COALESCE(b.client, '') AS blocking_client, COALESCE(b.app, '') AS blocking_app,
 COALESCE(b.db, '') AS blocking_database, COALESCE(b.query, '') AS blocking_query, CAST(COALESCE(b.idle, 0) AS char(1)) AS blocking_idle,
 CAST(COALESCE(b.seconds, 0) AS varchar(11)) AS blocking_seconds, '' AS object, w.mode AS lock_mode
FROM @everyup_waits w LEFT JOIN @everyup_sessions a ON a.id = w.waiter LEFT JOIN @everyup_sessions b ON b.id = w.blocker`

// V$SQL keeps a query as it was sent, here without line ends: a "--" comment goes on to its end. A q'...' text can
// end in many ways, so everything from it on is replaced. ALTER SYSTEM KILL SESSION takes the session as it is here.
var oracleBlocks = func() string {
	query := func(s string) string {
		return `COALESCE((SELECT MAX(REGEXP_REPLACE(q.sql_text, '/\*([^*]|\*+[^*/])*(\*+/|$)|--.*|[nN]?[qQ]''.*|''([^'']|'''')*(''|$)|(^|[^A-Za-z0-9_$#.:"''])[0-9][0-9A-Za-z_.]*', '\5?', 1, 0, 'n')) FROM v$sql q WHERE q.sql_id = ` + s + `), ' ')`
	}
	return `SELECT w.sid || ',' || w.serial# AS "waiting_session", COALESCE(w.username, ' ') AS "waiting_user", COALESCE(w.machine, ' ') AS "waiting_client",
 COALESCE(w.module, w.program, ' ') AS "waiting_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "waiting_database",
 ` + query("w.sql_id") + ` AS "waiting_query", TO_CHAR(w.seconds_in_wait) AS "waited_seconds",
 COALESCE(b.sid || ',' || NULLIF(TO_CHAR(b.serial#), ''), TO_CHAR(w.blocking_session)) AS "blocking_session", COALESCE(b.username, ' ') AS "blocking_user",
 COALESCE(b.machine, ' ') AS "blocking_client", COALESCE(b.module, b.program, ' ') AS "blocking_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "blocking_database",
 ` + query("COALESCE(b.sql_id, b.prev_sql_id)") + ` AS "blocking_query", CASE b.status WHEN 'INACTIVE' THEN '1' ELSE '0' END AS "blocking_idle",
 TO_CHAR(COALESCE(ROUND((SYSDATE - t.start_date) * 86400), 0)) AS "blocking_seconds",
 COALESCE((SELECT MAX(o.object_name) FROM dba_objects o WHERE o.object_id = w.row_wait_obj#), ' ') AS "object",
 DECODE(MOD(w.p1, 65536), 2, 'ROW SHARE', 3, 'ROW EXCLUSIVE', 4, 'SHARE', 5, 'SHARE ROW EXCLUSIVE', 6, 'EXCLUSIVE', ' ') AS "lock_mode"
FROM v$session w LEFT JOIN v$session b ON b.sid = w.blocking_session LEFT JOIN v$transaction t ON t.ses_addr = b.saddr
WHERE w.blocking_session IS NOT NULL AND w.event LIKE 'enq%' FETCH FIRST 200 ROWS ONLY`
}()

// atLeast reports whether a version such as "8.0.36" is major.minor or newer. An unknown one counts as new.
func atLeast(version string, major, minor int) bool {
	var a, b int
	if n, _ := fmt.Sscanf(version, "%d.%d", &a, &b); n == 0 {
		return true
	}
	return a > major || a == major && b >= minor
}
