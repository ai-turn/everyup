// Package databases reads the status of databases that run in containers and sends it to Web. Connecting one is
// done by a command that the server's administrator runs (agent_database.sh in Web): Web can only end it.
package databases

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/DataDog/datadog-agent/pkg/obfuscate"
	"github.com/go-sql-driver/mysql"
	"github.com/lib/pq"
	mssql "github.com/microsoft/go-mssqldb"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/collector/pdata/pcommon"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/pmetric"
)

const (
	interval = 30 * time.Second
	patience = 10 * time.Second // for one answer
)

// Why a database cannot be read. Web shows each with what to do, and never gets the database's own words.
const (
	ProblemPassword    = "password"
	ProblemUnreachable = "unreachable"
	ProblemPermission  = "permission"
	ProblemStopped     = "stopped" // the container does not run
	ProblemNetwork     = "network"
	ProblemDenied      = "networkDenied" // by a Docker socket proxy
	ProblemOther       = "other"
)

// Database is one that is read. It is all that is kept of it, in a file that only the Collector can read.
type Database struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"`
	Container string `json:"container"` // key, see discovery.ContainersByKey
	User      string `json:"user,omitempty"`
	Password  string `json:"password,omitempty"`
}

type output struct {
	metrics func(pmetric.Metrics)
	logs    func(plog.Logs)
}

// facts are what is known of a database once it answered.
type facts struct {
	kind, version string
	stats         bool   // of its queries
	lacking       string // what switches them on
}

// runAttribute and planAttributes: Web tells by the run that PostgreSQL's first statistics are those since
// the database started, and never stores plans.
const runAttribute = "everyup.run"

var planAttributes = []string{"mysql.query_plan", "postgresql.query_plan", "sqlserver.query_plan"}

// collect reads the database at host until ctx ends or the database stops to answer, which it returns as an
// error. The receiver looks up MySQL's version only when it starts, and takes one that does not answer for an
// old one. So it starts after the database has answered, and again after each break.
func collect(ctx context.Context, d Database, host string, out output, ready func(facts), report func(string)) error {
	s, err := open(d, host)
	if err != nil {
		return err
	}
	defer s.close()
	known, err := s.facts(ctx)
	if err != nil {
		return err
	}
	ready(known)

	id := make([]byte, 8)
	_, _ = rand.Read(id)
	run := hex.EncodeToString(id)
	send := output{metrics: out.metrics, logs: func(l plog.Logs) {
		clean(l, run, d.User)
		if l.LogRecordCount() > 0 {
			out.logs(l)
		}
	}}
	stop, err := startReceiver(ctx, known.kind, receiverSettings(known.kind, host, ports[known.kind], d.User, d.Password, known.stats), send, report)
	if err != nil {
		return err
	}
	defer stop()

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if err := s.round(ctx, known, send, report); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

func clean(logs plog.Logs, run, user string) {
	for _, resource := range logs.ResourceLogs().All() {
		resource.Resource().Attributes().PutStr(runAttribute, run)
		for _, scope := range resource.ScopeLogs().All() {
			scope.LogRecords().RemoveIf(func(record plog.LogRecord) bool {
				for _, name := range planAttributes {
					record.Attributes().Remove(name)
				}
				role, known := record.Attributes().Get("postgresql.rolname")
				return known && user != "" && role.Str() == user // what the Collector asks itself
			})
		}
	}
}

// session is the connection for what we ask ourselves.
type session struct {
	kind  string
	sql   *sql.DB
	redis *redis.Client
}

func open(d Database, host string) (*session, error) {
	address := net.JoinHostPort(host, strconv.Itoa(ports[d.Kind]))
	s := &session{kind: d.Kind}
	var err error
	switch d.Kind {
	case redisKind:
		s.redis = redis.NewClient(&redis.Options{Addr: address, Username: d.User, Password: d.Password, PoolSize: 1, MaxRetries: -1,
			DialTimeout: patience, ReadTimeout: patience, DisableIdentity: true})
		return s, nil
	case mysqlKind, mariadbKind:
		config := mysql.NewConfig()
		config.User, config.Passwd, config.Net, config.Addr = d.User, d.Password, "tcp", address
		config.Timeout, config.ReadTimeout, config.Logger = patience, patience, &mysql.NopLogger{}
		s.sql, err = sql.Open("mysql", config.FormatDSN())
	case postgresqlKind:
		quoted := func(v string) string { return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(v) + "'" }
		s.sql, err = sql.Open("postgres", fmt.Sprintf("host=%s port=%d user=%s password=%s dbname=postgres sslmode=disable connect_timeout=10",
			quoted(host), ports[d.Kind], quoted(d.User), quoted(d.Password)))
	case sqlserverKind:
		s.sql, err = sql.Open("sqlserver", fmt.Sprintf("server=%s;port=%d;user id=%s;password=%s;dial timeout=10", host, ports[d.Kind], d.User, d.Password))
	default:
		err = fmt.Errorf("unknown kind of database: %s", d.Kind)
	}
	if err == nil {
		s.sql.SetMaxOpenConns(1)
	}
	return s, err
}

func (s *session) close() {
	if s.redis != nil {
		_ = s.redis.Close()
	}
	if s.sql != nil {
		_ = s.sql.Close()
	}
}

// facts logs in and finds out what the database is and whether it keeps statistics of its queries.
func (s *session) facts(ctx context.Context) (facts, error) {
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()
	known := facts{kind: s.kind, stats: true}
	switch s.kind {
	case redisKind:
		info, err := s.redis.Info(ctx, "server").Result()
		if err == nil {
			if _, rest, found := strings.Cut(info, "redis_version:"); found {
				known.version, _, _ = strings.Cut(rest, "\r")
			}
		}
		return known, err
	case mysqlKind, mariadbKind:
		version := ""
		if err := s.sql.QueryRowContext(ctx, "SELECT VERSION(), @@performance_schema").Scan(&version, &known.stats); err != nil {
			return known, err
		}
		known.kind = mysqlKind
		if strings.Contains(version, "MariaDB") {
			known.kind = mariadbKind
		}
		known.version, _, _ = strings.Cut(version, "-")
		if !known.stats {
			known.lacking = "performance_schema"
		}
	case postgresqlKind:
		// Asked for like this, a missing extension leaves no error in the database's log.
		err := s.sql.QueryRowContext(ctx, `SELECT split_part(current_setting('server_version'), ' ', 1),
 EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_stat_statements') AND coalesce(current_setting('shared_preload_libraries', true), '') LIKE '%pg_stat_statements%'`).
			Scan(&known.version, &known.stats)
		if err != nil {
			return known, err
		}
		if !known.stats {
			known.lacking = "pg_stat_statements"
		}
	case sqlserverKind:
		if err := s.sql.QueryRowContext(ctx, "SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(40))").Scan(&known.version); err != nil {
			return known, err
		}
	}
	return known, nil
}

// round asks for what the receiver does not send. An error means that the database does not answer any more.
func (s *session) round(ctx context.Context, known facts, out output, report func(string)) error {
	if s.redis != nil {
		ctx, cancel := context.WithTimeout(ctx, patience)
		defer cancel()
		return s.redis.Ping(ctx).Err()
	}
	metrics := pmetric.NewMetrics()
	list := metrics.ResourceMetrics().AppendEmpty().ScopeMetrics().AppendEmpty().Metrics()
	at := pcommon.NewTimestampFromTime(time.Now())
	for _, m := range measures(known.kind, known.version, known.stats) {
		rows, err := s.rows(ctx, m.sql)
		if err != nil {
			if problemOf(err) == ProblemUnreachable {
				return err
			}
			report(err.Error())
			continue
		}
		for _, row := range rows {
			version := row["version"]
			for _, v := range m.values {
				number, err := strconv.ParseFloat(row[v.column], 64)
				if err != nil {
					continue
				}
				metric := list.AppendEmpty()
				metric.SetName(v.metric)
				metric.SetUnit(v.unit)
				point := metric.SetEmptyGauge().DataPoints().AppendEmpty()
				point.SetTimestamp(at)
				point.SetDoubleValue(number)
				if version != "" {
					point.Attributes().PutStr("version", version)
					version = ""
				}
			}
		}
	}
	if list.Len() > 0 {
		out.metrics(metrics)
	}

	rows, err := s.rows(ctx, blocks(known.kind, known.version))
	if err != nil {
		if problemOf(err) == ProblemUnreachable {
			return err
		}
		report(err.Error())
		return nil
	}
	logs := plog.NewLogs()
	records := logs.ResourceLogs().AppendEmpty().ScopeLogs().AppendEmpty().LogRecords()
	for _, row := range rows {
		record := records.AppendEmpty()
		record.SetTimestamp(at)
		for column, text := range row {
			if known.kind == sqlserverKind && strings.HasSuffix(column, "_query") {
				text = withoutValues(text)
			}
			record.Attributes().PutStr(column, text)
		}
	}
	out.logs(logs)
	return nil
}

// rows returns every row as text by column. NULL is left out.
func (s *session) rows(ctx context.Context, query string) ([]map[string]string, error) {
	ctx, cancel := context.WithTimeout(ctx, patience)
	defer cancel()
	rows, err := s.sql.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	var out []map[string]string
	for rows.Next() {
		texts := make([]sql.NullString, len(columns))
		targets := make([]any, len(columns))
		for i := range texts {
			targets[i] = &texts[i]
		}
		if err := rows.Scan(targets...); err != nil {
			return nil, err
		}
		row := map[string]string{}
		for i, text := range texts {
			if text.Valid {
				row[columns[i]] = text.String
			}
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// withoutValues is what the SQL Server receiver does with the queries it sends.
func withoutValues(query string) string {
	if query == "" {
		return ""
	}
	masked, err := obfuscate.NewObfuscator(obfuscate.Config{SQL: obfuscate.SQLConfig{DBMS: obfuscate.DBMSSQLServer, ObfuscationMode: obfuscate.ObfuscateAndNormalize}}).ObfuscateSQLString(query)
	if err != nil {
		return ""
	}
	return masked.Query
}

var permissionText = regexp.MustCompile(`(?i)denied|privilege|permission|NOPERM`)

// problemOf sorts an error into what the user can do about it.
func problemOf(err error) string {
	var my *mysql.MySQLError
	var pg *pq.Error
	var ms mssql.Error
	switch {
	case errors.As(err, &my):
		switch my.Number {
		case 1045, 1698:
			return ProblemPassword
		case 1130, 1044, 1142, 1143, 1227, 1370:
			return ProblemPermission
		case 1053, 1129: // shutting down, and blocked after too many failures
			return ProblemUnreachable
		}
		return ProblemOther
	case errors.As(err, &pg):
		switch code := string(pg.Code); {
		case code == "28000" && strings.Contains(pg.Message, "pg_hba.conf"), code == "42501":
			return ProblemPermission
		case strings.HasPrefix(code, "28"):
			return ProblemPassword
		case strings.HasPrefix(code, "57P"), strings.HasPrefix(code, "08"): // starting or shutting down
			return ProblemUnreachable
		}
		return ProblemOther
	case errors.As(err, &ms):
		switch {
		case slices.Contains([]int32{18456, 18452, 18470, 18486, 18487, 18488}, ms.Number):
			return ProblemPassword
		case slices.Contains([]int32{229, 230, 262, 297, 300, 371, 916}, ms.Number):
			return ProblemPermission
		case ms.Number == 6005: // shutting down
			return ProblemUnreachable
		}
		return ProblemOther
	}
	text := err.Error()
	var reply redis.Error
	if errors.As(err, &reply) {
		switch {
		case strings.HasPrefix(text, "WRONGPASS"), strings.HasPrefix(text, "NOAUTH"), strings.Contains(text, "invalid password"), strings.Contains(text, "without any password"):
			return ProblemPassword
		case strings.HasPrefix(text, "NOPERM"):
			return ProblemPermission
		case strings.HasPrefix(text, "LOADING"):
			return ProblemUnreachable
		}
		return ProblemOther
	}
	if strings.Contains(text, "login error") { // SQL Server wraps its own answer in text
		return ProblemPassword
	}
	return ProblemUnreachable
}
