// Package dbstatus turns what the OpenTelemetry receivers send about a database into the values the screens
// show. The receivers' names appear nowhere else: a new receiver or version changes only the tables here.
package dbstatus

import (
	"slices"
	"strings"
	"time"
)

// The kinds of databases.
const (
	MySQL         = "mysql"
	MariaDB       = "mariadb"
	PostgreSQL    = "postgresql"
	SQLServer     = "sqlserver"
	Redis         = "redis"
	Oracle        = "oracle"
	MongoDB       = "mongodb"
	Elasticsearch = "elasticsearch"
)

// Labels are the kinds' display names, in the order of the kinds above.
var Labels = map[string]string{MySQL: "MySQL", MariaDB: "MariaDB", PostgreSQL: "PostgreSQL", SQLServer: "SQL Server",
	Redis: "Redis", Oracle: "Oracle", MongoDB: "MongoDB", Elasticsearch: "Elasticsearch"}

// Value is one measured value of a database. Those marked "counter" only grow until the database restarts.
type Value int

const (
	Queries            Value = iota // counter
	QueryRate                       // per second, from receivers that do not send the counter
	ExecMs                          // counter: time of all queries
	ResponseMs                      // from receivers that send the average
	Connections                     //
	MaxConnections                  //
	CacheHits                       // counter
	CacheMisses                     // counter
	CacheHitPercent                 // from receivers that send the ratio
	SizeBytes                       //
	Keys                            // Redis, which has no size on disk
	Deadlocks                       // counter
	DeadlockRate                    // per second
	ReplicationLag                  // seconds
	ReplicationRunning              // 0 when a part of the replication stopped
	MemoryBytes                     //
	MemoryLimit                     //
	Uptime                          // seconds
	Blocked                         // sessions that wait for a lock
	LongestTransaction              // seconds
	ActiveConnections               // that run something
	WaitingClients                  // Redis: in a command that waits for data, such as BLPOP
	DiskRead                        // counter: bytes
	Replicas                        // connected to this one
	Expired                         // counter: keys
	Evicted                         // counter: keys that had to go for lack of memory
	QueryStats                      // 0 when the database does not keep statistics of its queries
	ValueCount
)

// Columns are the values' names in the database, in order.
var Columns = [ValueCount]string{"queries", "query_rate", "exec_ms", "response_ms", "connections", "max_connections", "cache_hits",
	"cache_misses", "cache_hit_percent", "size_bytes", "keys", "deadlocks", "deadlock_rate", "replication_lag", "replication_running",
	"memory_bytes", "memory_limit", "uptime", "blocked", "longest_transaction", "active_connections", "waiting_clients", "disk_read", "replicas", "expired", "evicted", "query_stats"}

// Sample is what was measured at one time. nil: not measured then.
type Sample struct {
	At time.Time
	V  [ValueCount]*float64
}

// Point is one OTLP number data point.
type Point struct {
	Name  string
	Attrs map[string]any
	Value float64
	At    time.Time
}

// pageBytes is the size of a page of PostgreSQL, SQL Server and Oracle. Only PostgreSQL and Oracle can have
// another one, and hardly any installation does.
const pageBytes = 8192

type combine int

const (
	sum combine = iota
	highest
	lowest
)

// source is a metric that a value comes from. where limits it to the points with these attributes.
type source struct {
	metric string
	value  Value
	scale  float64 // 0: 1
	by     combine // of the points of one sample
	where  map[string]string
}

// supplements are the metrics our own SQL sends (collector_install.sh) where a receiver has no such value.
// Below 0 the database could not say it.
var supplements = []source{
	{metric: "db.connections.max", value: MaxConnections},
	{metric: "db.size", value: SizeBytes},
	{metric: "db.deadlocks", value: Deadlocks},
	{metric: "db.uptime", value: Uptime},
	{metric: "db.queries", value: Queries},
	{metric: "db.blocked", value: Blocked},
	{metric: "db.transaction.longest", value: LongestTransaction},
	{metric: "db.memory.limit", value: MemoryLimit},
	{metric: "db.connections.active", value: ActiveConnections},
	{metric: "db.disk.read", value: DiskRead},
	{metric: "db.replicas", value: Replicas},
	{metric: "db.replication.lag", value: ReplicationLag, by: highest},
	{metric: "db.replication.running", value: ReplicationRunning, by: lowest},
	{metric: "db.query_stats", value: QueryStats},
}

var mysqlSources = []source{
	{metric: "mysql.query.count", value: Queries},
	{metric: "mysql.query.execution.time", value: ExecMs, scale: 1000},
	{metric: "mysql.threads", value: Connections, where: map[string]string{"kind": "connected"}},
	{metric: "mysql.threads", value: ActiveConnections, where: map[string]string{"kind": "running"}},
	{metric: "mysql.buffer_pool.operations", value: CacheHits, where: map[string]string{"operation": "read_requests"}},
	{metric: "mysql.buffer_pool.operations", value: CacheHits, scale: -1, where: map[string]string{"operation": "reads"}}, // requests include the misses
	{metric: "mysql.buffer_pool.operations", value: CacheMisses, where: map[string]string{"operation": "reads"}},
	{metric: "mysql.buffer_pool.usage", value: MemoryBytes},
	{metric: "mysql.replica.time_behind_source", value: ReplicationLag, by: highest},
	{metric: "mysql.replica.thread.running", value: ReplicationRunning, by: lowest},
	{metric: "mysql.innodb.transaction.active.duration.max", value: LongestTransaction, by: highest},
	{metric: "mysql.innodb.row_lock.wait.count", value: Blocked},
	{metric: "mysql.uptime", value: Uptime},
}

var sources = map[string][]source{
	MariaDB: mysqlSources, // buffer_pool.limit is in pages there, db.memory.limit has the bytes
	MySQL:   append([]source{{metric: "mysql.buffer_pool.limit", value: MemoryLimit}}, mysqlSources...),
	PostgreSQL: {
		{metric: "postgresql.query.execution.time", value: ExecMs, scale: 1000},
		{metric: "postgresql.backends", value: Connections},
		{metric: "postgresql.connection.max", value: MaxConnections},
		{metric: "postgresql.blks_hit", value: CacheHits},
		{metric: "postgresql.blks_read", value: CacheMisses},
		{metric: "postgresql.blks_read", value: DiskRead, scale: pageBytes},
		{metric: "postgresql.db_size", value: SizeBytes},
		{metric: "postgresql.deadlocks", value: Deadlocks},
		{metric: "postgresql.wal.delay", value: ReplicationLag, by: highest, where: map[string]string{"operation": "replay"}},
	},
	SQLServer: {
		{metric: "sqlserver.batch.request.rate", value: QueryRate},
		{metric: "sqlserver.user.connection.count", value: Connections},
		{metric: "sqlserver.page.buffer_cache.hit_ratio", value: CacheHitPercent, by: highest},
		{metric: "sqlserver.database.file.size", value: SizeBytes},
		{metric: "sqlserver.database.io", value: DiskRead, where: map[string]string{"direction": "read"}},
		{metric: "sqlserver.deadlock.rate", value: DeadlockRate},
		{metric: "sqlserver.availability_group.database_replica.secondary_lag", value: ReplicationLag, by: highest},
		{metric: "sqlserver.memory.usage", value: MemoryBytes, scale: 1000}, // kBy
		{metric: "sqlserver.processes.blocked", value: Blocked},
		{metric: "sqlserver.transaction.longest_running_time", value: LongestTransaction, by: highest},
	},
	Redis: {
		{metric: "redis.commands.processed", value: Queries},
		{metric: "redis.cmd.usec", value: ExecMs, scale: 0.001},
		{metric: "redis.clients.connected", value: Connections},
		{metric: "redis.clients.blocked", value: WaitingClients},
		{metric: "redis.slaves.connected", value: Replicas},
		{metric: "redis.keys.expired", value: Expired},
		{metric: "redis.keys.evicted", value: Evicted},
		{metric: "redis.keyspace.hits", value: CacheHits},
		{metric: "redis.keyspace.misses", value: CacheMisses},
		{metric: "redis.db.keys", value: Keys},
		{metric: "redis.memory.used", value: MemoryBytes},
		{metric: "redis.maxmemory", value: MemoryLimit}, // 0: no limit
		{metric: "redis.uptime", value: Uptime},
	},
	Oracle: {
		{metric: "oracledb.executions", value: Queries},
		{metric: "oracledb.sql_service.response.duration", value: ResponseMs, scale: 1000},
		{metric: "oracledb.sessions.usage", value: Connections}, // with the background sessions: the limit counts them too
		{metric: "oracledb.sessions.usage", value: ActiveConnections, where: map[string]string{"session_type": "USER", "session_status": "ACTIVE"}},
		{metric: "oracledb.physical_reads", value: DiskRead, scale: pageBytes},
		{metric: "oracledb.sessions.limit", value: MaxConnections},
		{metric: "oracledb.buffer_cache.utilization", value: CacheHitPercent},
		{metric: "oracledb.tablespace_size.usage", value: SizeBytes},
		{metric: "oracledb.enqueue_deadlocks", value: Deadlocks},
		{metric: "oracledb.sga.usage", value: MemoryBytes},
		{metric: "oracledb.pga_memory", value: MemoryBytes},
	},
	MongoDB: {
		{metric: "mongodb.operation.latency.count", value: Queries},
		{metric: "mongodb.operation.latency.time", value: ExecMs, scale: 0.001},
		// Sent once per database with the same numbers.
		{metric: "mongodb.connection.count", value: Connections, where: map[string]string{"type": "current", "db.namespace": "admin"}},
		{metric: "mongodb.connection.count", value: MaxConnections, where: map[string]string{"type": "current", "db.namespace": "admin"}},
		{metric: "mongodb.connection.count", value: MaxConnections, where: map[string]string{"type": "available", "db.namespace": "admin"}},
		{metric: "mongodb.connection.count", value: ActiveConnections, where: map[string]string{"type": "active", "db.namespace": "admin"}},
		{metric: "mongodb.wtcache.bytes.read", value: DiskRead},
		{metric: "mongodb.memory.usage", value: MemoryBytes, where: map[string]string{"type": "resident", "db.namespace": "admin"}},
		{metric: "mongodb.cache.operations", value: CacheHits, where: map[string]string{"type": "hit"}},
		{metric: "mongodb.cache.operations", value: CacheMisses, where: map[string]string{"type": "miss"}},
		{metric: "mongodb.storage.size", value: SizeBytes},
		{metric: "mongodb.lock.deadlock.count", value: Deadlocks},
		{metric: "mongodb.replica_set.lag", value: ReplicationLag, by: highest},
		{metric: "mongodb.uptime", value: Uptime, scale: 0.001},
		{metric: "mongodb.global_lock.queue.count", value: Blocked},
	},
	Elasticsearch: append(elasticsearchWork("index", "delete", "get", "query"), []source{
		{metric: "elasticsearch.node.http.connections", value: Connections},
		{metric: "elasticsearch.node.disk.io.read", value: DiskRead, scale: 1024},
		{metric: "elasticsearch.node.shards.size", value: SizeBytes},
		{metric: "jvm.memory.heap.used", value: MemoryBytes, by: highest}, // sent twice
		{metric: "jvm.memory.heap.max", value: MemoryLimit, by: highest},
	}...),
}

// elasticsearchWork counts what clients ask for, not the cluster's own work such as refresh and merge.
func elasticsearchWork(operations ...string) (out []source) {
	for _, name := range operations {
		where := map[string]string{"operation": name}
		out = append(out, source{metric: "elasticsearch.node.operations.completed", value: Queries, where: where},
			source{metric: "elasticsearch.node.operations.time", value: ExecMs, where: where})
	}
	return out
}

// NotProvided are the values that a kind never sends, as opposed to those that did not arrive.
var NotProvided = map[string][]string{
	PostgreSQL:    {"memoryBytes"},
	SQLServer:     {"responseMs", "activeConnections"},
	Redis:         {"maxConnections", "activeConnections", "diskReadBytesPerSecond", "sizeBytes", "deadlocks", "replicationLagSeconds", "blocks"},
	Oracle:        {"replicationLagSeconds"},
	MongoDB:       {"blocks"},
	Elasticsearch: {"maxConnections", "activeConnections", "cacheHitPercent", "deadlocks", "replicationLagSeconds", "uptimeSeconds", "blocks"},
}

// operations are the kinds that count by command instead of by query. The counters are per command.
var operations = map[string]struct {
	calls, time, name string
	scale             float64
}{
	Redis:         {"redis.cmd.calls", "redis.cmd.usec", "cmd", 0.001},
	Elasticsearch: {"elasticsearch.node.operations.completed", "elasticsearch.node.operations.time", "operation", 1},
}

// Operation is how often a command ran, and for how long, since the database started.
type Operation struct {
	Name      string
	Calls, Ms float64

	callsAt, msAt time.Time
}

// KindOf reads the kind from db.system.name. "" when it names none of ours.
func KindOf(system string) string {
	switch system {
	case "microsoft.sql_server":
		return SQLServer
	case "oracle.db":
		return Oracle
	}
	if Labels[system] != "" {
		return system
	}
	return ""
}

// VersionAttributes are the attributes with the database's version: of the resource, or of a metric our own
// SQL sends. MySQL's receiver looks the version up only when the collector starts.
var VersionAttributes = []string{"db.system.version", "redis.version", "elasticsearch.node.version", "oracle.db.version"}

const PointVersion = "version"

// Read makes samples of the points of one export, and the commands of the newest.
func Read(kind string, points []Point) (samples []Sample, ops []Operation) {
	slices.SortStableFunc(points, func(a, b Point) int { return a.At.Compare(b.At) })
	spec := operations[kind]
	for _, p := range points {
		for i, list := range [][]source{sources[kind], supplements} {
			for _, s := range list {
				if s.metric != p.Name || !matches(p.Attrs, s.where) || i == 1 && p.Value < 0 {
					continue
				}
				// Oracle's receiver stamps the parts of one round a little apart.
				if len(samples) == 0 || p.At.Sub(samples[len(samples)-1].At) >= JoinWithin {
					samples = append(samples, Sample{At: p.At})
				}
				v := p.Value
				if s.scale != 0 {
					v *= s.scale
				}
				at := &samples[len(samples)-1].V[s.value]
				switch {
				case *at == nil:
					*at = &v
				case s.by == sum:
					**at += v
				case s.by == highest:
					**at = max(**at, v)
				case s.by == lowest:
					**at = min(**at, v)
				}
			}
		}
		if spec.calls == "" || p.Name != spec.calls && p.Name != spec.time {
			continue
		}
		name, _ := p.Attrs[spec.name].(string)
		if name == "" || kind == Redis && name == "info" { // INFO is ours
			continue
		}
		i := slices.IndexFunc(ops, func(o Operation) bool { return o.Name == name })
		if i < 0 {
			i = len(ops)
			ops = append(ops, Operation{Name: name})
		}
		// The nodes of a cluster each send their own count.
		value, at, scale := &ops[i].Calls, &ops[i].callsAt, 1.0
		if p.Name == spec.time {
			value, at, scale = &ops[i].Ms, &ops[i].msAt, spec.scale
		}
		if p.At.Sub(*at) >= JoinWithin {
			*value = 0
		}
		*value, *at = *value+p.Value*scale, p.At
	}
	return samples, ops
}

func matches(attrs map[string]any, where map[string]string) bool {
	for key, want := range where {
		if got, _ := attrs[key].(string); !strings.EqualFold(got, want) {
			return false
		}
	}
	return true
}

// JoinWithin is how far apart two receivers of one collector measure the same round.
const JoinWithin = 5 * time.Second

// Join makes one sample of those that were measured together and hold different values: a receiver and our
// own SQL each send a part.
func Join(samples []Sample) []Sample {
	out := samples[:0]
	for _, s := range samples {
		if n := len(out); n > 0 && s.At.Sub(out[n-1].At) < JoinWithin && disjoint(&out[n-1], &s) {
			for i, v := range s.V {
				if v != nil {
					out[n-1].V[i] = v
				}
			}
			continue
		}
		out = append(out, s)
	}
	return out
}

func disjoint(a, b *Sample) bool {
	for i := range a.V {
		if a.V[i] != nil && b.V[i] != nil {
			return false
		}
	}
	return true
}
