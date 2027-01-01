package dbstatus

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// accounts are the database users of our install commands: on the collector's own server, for one database
// elsewhere, and where PostgreSQL knows the collector by its system user.
var accounts = regexp.MustCompile(`(?i)^(everyup(_[0-9a-f]{8})?|otelcol-contrib)$`)

// RunAttribute is a resource attribute with an id that is new each time the collector starts.
const RunAttribute = "everyup.run"

// CumulativeFirst reports whether the kind's receiver sends, right after it started, the totals since the
// statistics began instead of what happened since the last time.
func CumulativeFirst(kind string) bool { return kind == PostgreSQL }

// SinceTheStart reports whether the queries of one export are such totals: the database ran far fewer since the
// export before. ran is nil when that is not known.
func SinceTheStart(stats []QueryStat, ran *float64) bool {
	var calls float64
	for _, s := range stats {
		calls += float64(s.Calls)
	}
	// What was sent and the counter are measured up to half a minute apart.
	return ran == nil || *ran >= 0 && calls > 3**ran+1000
}

const (
	maxQueryText = 4000 // characters
	maxLabel     = 200  // of a name, an address, a user
	maxWaiters   = 20   // kept of one block
)

// Event is one OTLP log record.
type Event struct {
	Name  string
	Attrs map[string]any
	At    time.Time
}

// QueryStat is how often a query ran since the time before, and for how long.
type QueryStat struct {
	At       time.Time
	Key      string // the same query has the same key
	Database string
	Text     string
	Calls    int64
	Ms       float64
	Examined *int64 // rows
	Returned *int64
	Bytes    *int64 // read, from memory or disk
}

// topQuery names the attributes of db.server.top_query. Times are in seconds.
type topQuery struct {
	key, calls, time, examined, returned string
	pages                                []string // read
}

const mysqlDigest = "mysql.events_statements_summary_by_digest."

var mysqlTop = topQuery{mysqlDigest + "digest", mysqlDigest + "count_star", mysqlDigest + "sum_timer_wait", mysqlDigest + "examined_rows", mysqlDigest + "returned_rows", nil}

var topQueries = map[string]topQuery{
	MySQL:      mysqlTop,
	MariaDB:    mysqlTop,
	PostgreSQL: {"postgresql.queryid", "postgresql.calls", "postgresql.total_exec_time", "", "postgresql.rows", []string{"postgresql.shared_blks_hit", "postgresql.shared_blks_read"}},
	SQLServer:  {"sqlserver.query_hash", "sqlserver.execution_count", "sqlserver.total_elapsed_time", "", "sqlserver.total_rows", []string{"sqlserver.total_logical_reads"}},
	// The same query with other values has another sql_id.
	Oracle: {"", "oracledb.executions", "oracledb.elapsed_time", "", "oracledb.rows_processed", []string{"oracledb.buffer_gets"}},
	// One record for each slow operation, without a count or a key.
	MongoDB: {"", "", "mongodb.operation.duration", "mongodb.operation.docs_examined", "mongodb.operation.docs_returned", nil},
}

// systemDatabases belong to the cloud service or are the database's own statistics.
var systemDatabases = []string{"rdsadmin", "azure_maintenance", "azure_sys", "cloudsqladmin", "alloydbadmin", "alloydbmetadata",
	"performance_schema", "information_schema"}

// statistics is in what a collector asks. Users' own monitoring tools ask the same, and are left out too.
var statistics = regexp.MustCompile(`(?i)\b(information_schema|performance_schema|pg_stat_\w+|trx_mysql_thread_id)\b|\bsys\s*\.\s*(dm|spt)_|\bg?v_?\$\w+|^\s*SHOW\s|^SELECT CAST \( @@|\bdba_(objects|procedures|tablespaces|data_files|tablespace_usage_metrics)\b|@(everyup_|PCounters\b)|^\{"(dbStats|collStats|serverStatus|listCollections|profile)"`)

// ReadQueries takes the queries out of the events of one export, without those a collector runs itself.
func ReadQueries(kind string, events []Event) []QueryStat {
	spec, ok := topQueries[kind]
	if !ok {
		return nil
	}
	var out []QueryStat
	index := map[string]int{}
	for _, e := range events {
		if e.Name != "db.server.top_query" {
			continue
		}
		q := QueryStat{At: e.At.Truncate(time.Second), Database: label(e.Attrs, "db.namespace"), Text: strings.TrimSpace(text(e.Attrs["db.query.text"])), Calls: 1}
		if spec.calls != "" {
			n, _ := number(e.Attrs[spec.calls])
			q.Calls = int64(n)
		}
		seconds, _ := number(e.Attrs[spec.time])
		q.Ms = seconds * 1000
		if q.Calls <= 0 || q.Ms < 0 || q.Text == "" || slices.Contains(systemDatabases, strings.ToLower(q.Database)) ||
			ours(text(e.Attrs["postgresql.rolname"])) || ours(text(e.Attrs["user.name"])) || statistics.MatchString(q.Text) {
			continue
		}
		q.Examined, q.Returned = count(e.Attrs, spec.examined), count(e.Attrs, spec.returned)
		for _, name := range spec.pages {
			if pages := count(e.Attrs, name); pages != nil {
				if q.Bytes == nil {
					q.Bytes = new(int64)
				}
				*q.Bytes += *pages * pageBytes
			}
		}
		if q.Key = label(e.Attrs, spec.key); q.Key == "" {
			if spec.key != "" { // MySQL's row for all that did not fit into its table
				continue
			}
			hash := sha256.Sum256([]byte(q.Text))
			q.Key = hex.EncodeToString(hash[:8])
		}
		q.Text = cut(q.Text, maxQueryText)
		id := fmt.Sprint(q.At.Unix(), "\x00", q.Database, "\x00", q.Key)
		if i, ok := index[id]; ok { // the same query of another user, or in another plan
			sum := &out[i]
			sum.Calls, sum.Ms = sum.Calls+q.Calls, sum.Ms+q.Ms
			add(&sum.Examined, q.Examined)
			add(&sum.Returned, q.Returned)
			add(&sum.Bytes, q.Bytes)
			continue
		}
		index[id] = len(out)
		out = append(out, q)
	}
	return out
}

func ours(user string) bool {
	user, _, _ = strings.Cut(user, "@")
	return accounts.MatchString(user)
}

// Session is one side of a block.
type Session struct {
	ID       string `json:"id"`
	User     string `json:"user,omitempty"`
	Client   string `json:"client,omitempty"` // address
	App      string `json:"app,omitempty"`
	Database string `json:"database,omitempty"`
	Query    string `json:"query,omitempty"` // of an idle session the last one it ran
}

// Blocker is the session at the start of the chain.
type Blocker struct {
	Session
	// Idle: it waits for its client in the middle of a transaction, so only a commit, a rollback or the
	// end of the connection lets the others go on.
	Idle               bool    `json:"idle"`
	TransactionSeconds float64 `json:"transactionSeconds,omitempty"`
}

// Waiter is a session that waits.
type Waiter struct {
	Session
	Seconds  float64 `json:"seconds"`
	WaitsFor string  `json:"waitsFor,omitempty"` // the session right before it, when that is not the blocker
}

// Block is one blocker and all that wait for it, directly or through each other.
type Block struct {
	At          time.Time `json:"-"`
	Blocker     Blocker   `json:"blocker"`
	Waiters     []Waiter  `json:"waiters"` // the longest wait first, at most maxWaiters
	WaiterCount int       `json:"waiterCount"`
	Seconds     float64   `json:"seconds"`         // the longest wait
	Table       string    `json:"table,omitempty"` // or another object, as the database names it
	LockMode    string    `json:"lockMode,omitempty"`
}

// Our own SQL sends one row per wait with both sides (collector_install.sh). It needs no list of all
// running queries.
const waitingSession, blockingSession = "waiting_session", "blocking_session"

// sampleNames are the attributes of db.server.query_sample, which has one record per session.
type sampleNames struct {
	id, blockers, seconds, table, mode, app string
}

var samples = map[string]sampleNames{
	MySQL: {"mysql.session.id", "mysql.blocking.blocker.details", "mysql.events_statements_current.timer_wait", "mysql.blocking.object.name",
		"mysql.blocking.lock.mode", "mysql.client.name"},
	PostgreSQL: {"postgresql.pid", "postgresql.blocking.pids", "postgresql.blocking.wait_duration", "postgresql.blocking.lock.relation",
		"postgresql.blocking.lock.mode", "postgresql.application_name"},
	SQLServer: {"sqlserver.session_id", "sqlserver.blocking_session_id", "sqlserver.wait_time", "sqlserver.wait_resource",
		"sqlserver.wait_type", "sqlserver.client.app.name"},
	Oracle: {"oracledb.sid", "oracledb.blocking.blocker.sid", "oracledb.blocking.wait_duration", "oracledb.blocking.object.name",
		"oracledb.blocking.lock.mode", "oracledb.module"},
}

var digits = regexp.MustCompile(`\d+`)

// ReadBlocks takes the blocks out of the events of one export. Everything else about running queries is
// left out: it would name every user of the database for no use.
func ReadBlocks(kind string, events []Event) []Block {
	type wait struct {
		Waiter
		before, table, mode string
	}
	type round struct {
		at       time.Time
		sessions map[string]Blocker
		waits    map[string]wait
		order    []string
	}
	rounds := map[int64]*round{}
	var order []int64
	for _, e := range events {
		id := e.At.Unix()
		r := rounds[id]
		if r == nil {
			r = &round{at: e.At, sessions: map[string]Blocker{}, waits: map[string]wait{}}
			rounds[id] = r
			order = append(order, id)
		}
		w := wait{}
		if own := label(e.Attrs, waitingSession); own != "" {
			w.Session = readSession(e.Attrs, "waiting_")
			w.Seconds, _ = number(e.Attrs["waited_seconds"])
			w.before, w.table, w.mode = label(e.Attrs, blockingSession), label(e.Attrs, "object"), label(e.Attrs, "lock_mode")
			b := Blocker{Session: readSession(e.Attrs, "blocking_"), Idle: text(e.Attrs["blocking_idle"]) == "1"}
			b.TransactionSeconds, _ = number(e.Attrs["blocking_seconds"])
			r.sessions[b.ID] = b
		} else if names, ok := samples[kind]; ok && e.Name == "db.server.query_sample" {
			s := Session{ID: label(e.Attrs, names.id), User: label(e.Attrs, "user.name"), App: label(e.Attrs, names.app), Database: label(e.Attrs, "db.namespace"),
				Client: strings.TrimSuffix(label(e.Attrs, "client.address"), "/32"), Query: cut(strings.TrimSpace(text(e.Attrs["db.query.text"])), maxQueryText)}
			if s.Client == "" {
				s.Client = strings.TrimSuffix(label(e.Attrs, "network.peer.address"), "/32")
			}
			r.sessions[s.ID] = Blocker{Session: s, Idle: idle(e.Attrs)}
			w.Session = s
			w.Seconds, _ = number(e.Attrs[names.seconds])
			w.table, w.mode = label(e.Attrs, names.table), label(e.Attrs, names.mode)
			if kind == MySQL {
				var blockers []struct {
					Session json.Number `json:"session_id"`
				}
				if json.Unmarshal([]byte(text(e.Attrs[names.blockers])), &blockers); len(blockers) > 0 {
					w.before = blockers[0].Session.String()
				}
			} else {
				w.before = digits.FindString(text(e.Attrs[names.blockers]))
			}
		}
		if w.ID == "" || w.before == "" || w.before == "0" || w.before == w.ID {
			continue
		}
		if known, twice := r.waits[w.ID]; !twice {
			r.order = append(r.order, w.ID)
		} else if known.Seconds >= w.Seconds {
			continue
		}
		r.waits[w.ID] = w
	}

	var out []Block
	for _, id := range order {
		r := rounds[id]
		index := map[string]int{}
		for _, waiter := range r.order {
			w := r.waits[waiter]
			root := w.before
			for range len(r.waits) {
				if next, waits := r.waits[root]; waits {
					root = next.before
				}
			}
			if _, circle := r.waits[root]; circle { // a deadlock, which the database resolves by itself
				continue
			}
			if w.before != root {
				w.WaitsFor = w.before
			}
			i, ok := index[root]
			if !ok {
				i = len(out)
				index[root] = i
				blocker, known := r.sessions[root]
				if !known {
					blocker.ID = root
				}
				out = append(out, Block{At: r.at, Blocker: blocker})
			}
			b := &out[i]
			b.WaiterCount++
			b.Waiters = append(b.Waiters, w.Waiter)
			if w.table == "" {
				w.table = tableOf(w.Query)
			}
			if w.Seconds >= b.Seconds || b.Table == "" {
				b.Table, b.LockMode = strings.TrimPrefix(quotes.Replace(w.table), w.Database+"."), w.mode // MariaDB: `shop`.`t_user`
			}
			b.Seconds = max(b.Seconds, w.Seconds)
		}
	}
	for i := range out {
		slices.SortStableFunc(out[i].Waiters, func(a, b Waiter) int { return int(b.Seconds*1000) - int(a.Seconds*1000) })
		out[i].Waiters = out[i].Waiters[:min(len(out[i].Waiters), maxWaiters)]
	}
	return out
}

var quotes = strings.NewReplacer("`", "", `"`, "")

var target = regexp.MustCompile(`(?i)\b(?:UPDATE|INTO|FROM|TABLE)\s+(?:ONLY\s+)?([^\s(),;]+)`)

// tableOf is the table a query is about, for a database that cannot name what is locked: PostgreSQL knows
// the names of a database only to a session in it.
func tableOf(query string) string {
	if m := target.FindStringSubmatch(query); m != nil {
		return cut(quotes.Replace(m[1]), maxLabel)
	}
	return ""
}

func readSession(attrs map[string]any, side string) Session {
	return Session{ID: label(attrs, side+"session"), User: label(attrs, side+"user"), Client: label(attrs, side+"client"), App: label(attrs, side+"app"),
		Database: label(attrs, side+"database"), Query: cut(strings.TrimSpace(text(attrs[side+"query"])), maxQueryText)}
}

func idle(attrs map[string]any) bool {
	return text(attrs["mysql.session.status"]) == "idle_blocker" || strings.HasPrefix(text(attrs["postgresql.state"]), "idle in transaction") ||
		text(attrs["sqlserver.session_status"]) == "sleeping" || text(attrs["oracledb.status"]) == "INACTIVE"
}

func text(v any) string {
	switch v := v.(type) {
	case nil:
		return ""
	case string:
		return v
	}
	return fmt.Sprint(v)
}

func label(attrs map[string]any, key string) string {
	return cut(strings.TrimSpace(text(attrs[key])), maxLabel)
}

func cut(s string, most int) string {
	if len(s) <= most || utf8.RuneCountInString(s) <= most {
		return s
	}
	return string([]rune(s)[:most-1]) + "…"
}

func number(v any) (float64, bool) {
	switch v := v.(type) {
	case float64:
		return v, true
	case int64:
		return float64(v), true
	case string: // sql_query sends every attribute as text
		n, err := strconv.ParseFloat(v, 64)
		return n, err == nil
	}
	return 0, false
}

func count(attrs map[string]any, key string) *int64 {
	n, ok := number(attrs[key])
	if !ok {
		return nil
	}
	rows := int64(n)
	return &rows
}

func add(to **int64, n *int64) {
	if *to != nil && n != nil {
		total := **to + *n
		*to = &total
	}
}
