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
)

var labels = map[string]string{mysqlKind: "MySQL", mariadbKind: "MariaDB", postgresqlKind: "PostgreSQL", redisKind: "Redis", sqlserverKind: "SQL Server"}

var ports = map[string]int{mysqlKind: 3306, mariadbKind: 3306, postgresqlKind: 5432, redisKind: 6379, sqlserverKind: 1433}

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
		return []measure{{`SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(40)) AS version, @@MAX_CONNECTIONS AS connections_max,
 DATEDIFF(SECOND, sqlserver_start_time, SYSDATETIME()) AS uptime FROM sys.dm_os_sys_info`,
			values("connections_max:db.connections.max uptime:db.uptime:s")}}
	}
	return nil
}

// blocks asks for the sessions that wait for a lock with the one right before them, a row each. The receivers'
// own list has every running session instead, which grows with the connections. Except for SQL Server, which
// has no means to do it, the values are replaced in the database; SQL Server's are replaced here (see block).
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

// A blocker that waits for its client has no request any more; its connection still knows the last statement.
const sqlserverBlocks = `SELECT TOP 200 CAST(r.session_id AS varchar(20)) AS waiting_session, COALESCE(ws.login_name, '') AS waiting_user,
 COALESCE(wc.client_net_address, '') AS waiting_client, COALESCE(ws.program_name, '') AS waiting_app, COALESCE(DB_NAME(r.database_id), '') AS waiting_database,
 COALESCE(SUBSTRING(wt.text, r.statement_start_offset / 2 + 1, (CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(wt.text) ELSE r.statement_end_offset END - r.statement_start_offset) / 2 + 1), '') AS waiting_query,
 CAST(r.wait_time / 1000 AS varchar(20)) AS waited_seconds,
 CAST(r.blocking_session_id AS varchar(20)) AS blocking_session, COALESCE(bs.login_name, '') AS blocking_user,
 COALESCE(bc.client_net_address, '') AS blocking_client, COALESCE(bs.program_name, '') AS blocking_app, COALESCE(DB_NAME(bs.database_id), '') AS blocking_database,
 COALESCE(bt.text, '') AS blocking_query, CASE WHEN br.session_id IS NULL THEN '1' ELSE '0' END AS blocking_idle,
 CAST(COALESCE(DATEDIFF(SECOND, tx.started, GETDATE()), 0) AS varchar(20)) AS blocking_seconds, '' AS object, REPLACE(r.wait_type, 'LCK_M_', '') AS lock_mode
FROM sys.dm_exec_requests r
 JOIN sys.dm_exec_sessions ws ON ws.session_id = r.session_id
 LEFT JOIN sys.dm_exec_sessions bs ON bs.session_id = r.blocking_session_id
 LEFT JOIN sys.dm_exec_requests br ON br.session_id = r.blocking_session_id
 OUTER APPLY (SELECT TOP 1 * FROM sys.dm_exec_connections c WHERE c.session_id = r.session_id) wc
 OUTER APPLY (SELECT TOP 1 * FROM sys.dm_exec_connections c WHERE c.session_id = r.blocking_session_id) bc
 OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) wt
 OUTER APPLY sys.dm_exec_sql_text(COALESCE(br.sql_handle, bc.most_recent_sql_handle)) bt
 OUTER APPLY (SELECT MIN(a.transaction_begin_time) AS started FROM sys.dm_tran_session_transactions t
  JOIN sys.dm_tran_active_transactions a ON a.transaction_id = t.transaction_id WHERE t.session_id = r.blocking_session_id) tx
WHERE r.blocking_session_id > 0 AND r.blocking_session_id <> r.session_id AND r.wait_type LIKE 'LCK%'`

// atLeast reports whether a version such as "8.0.36" is major.minor or newer. An unknown one counts as new.
func atLeast(version string, major, minor int) bool {
	var a, b int
	if n, _ := fmt.Sscanf(version, "%d.%d", &a, &b); n == 0 {
		return true
	}
	return a > major || a == major && b >= minor
}
