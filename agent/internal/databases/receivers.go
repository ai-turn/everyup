package databases

import (
	"context"
	"fmt"
	"net"
	"strings"

	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/elasticsearchreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/mongodbreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/mysqlreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/oracledbreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/postgresqlreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/redisreceiver"
	"github.com/open-telemetry/opentelemetry-collector-contrib/receiver/sqlserverreceiver"
	"go.opentelemetry.io/collector/component"
	"go.opentelemetry.io/collector/confmap"
	"go.opentelemetry.io/collector/consumer"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/pmetric"
	"go.opentelemetry.io/collector/receiver"
	metricnoop "go.opentelemetry.io/otel/metric/noop"
	tracenoop "go.opentelemetry.io/otel/trace/noop"
	"go.uber.org/zap"
	"go.uber.org/zap/zapcore"
)

func factory(kind string) receiver.Factory {
	switch kind {
	case postgresqlKind:
		return postgresqlreceiver.NewFactory()
	case redisKind:
		return redisreceiver.NewFactory()
	case sqlserverKind:
		return sqlserverreceiver.NewFactory()
	case oracleKind:
		return oracledbreceiver.NewFactory()
	case mongodbKind:
		return mongodbreceiver.NewFactory()
	case elasticKind:
		return elasticsearchreceiver.NewFactory()
	}
	return mysqlreceiver.NewFactory()
}

// receiverSettings has the keys of the receiver's YAML. It is what collector_install.sh writes, where
// TestSameAsServerCommand compares them: what the screens show and no more.
func receiverSettings(d Database, known facts, host string, port int) map[string]any {
	enabled := func(on bool) map[string]any { return map[string]any{"enabled": on} }
	address := net.JoinHostPort(host, fmt.Sprint(port))
	all := map[string]any{"collection_interval": "30s", "username": d.User, "password": d.Password}
	metrics := map[string]any{}
	choose := func(prefix, wanted, unwanted string) {
		for _, name := range strings.Fields(wanted) {
			metrics[prefix+name] = enabled(true)
		}
		for _, name := range strings.Fields(unwanted) {
			metrics[prefix+name] = enabled(false)
		}
		all["metrics"] = metrics
	}
	switch known.kind {
	case sqlserverKind:
		all["server"], all["port"] = host, port
	case oracleKind:
		all["endpoint"], all["service"] = address, d.Service
	case mongodbKind:
		// Only this one: the other members of a replica set are databases of their own.
		// Without the two limits, stopping takes a minute while MongoDB does not answer.
		all["hosts"], all["direct_connection"] = []any{map[string]any{"endpoint": address + "/?serverSelectionTimeoutMS=5000"}}, true
		all["timeout"] = "10s"
		all["tls"] = map[string]any{"insecure": true}
	case elasticKind:
		all["endpoint"] = "http://" + address
		if known.encrypted {
			all["endpoint"] = "https://" + address
		}
		all["tls"] = map[string]any{"insecure": false, "insecure_skip_verify": true} // it makes its own certificate
	default:
		all["endpoint"], all["transport"] = address, "tcp"
		all["tls"] = map[string]any{"insecure": true}
	}
	top := map[string]any{"db.server.top_query": enabled(true)}
	switch known.kind {
	case mysqlKind, mariadbKind:
		choose("mysql.", "query.count query.execution.time innodb.transaction.active.duration.max innodb.row_lock.wait.count replica.time_behind_source replica.thread.running",
			"buffer_pool.data_pages buffer_pool.page_flushes buffer_pool.pages double_writes handlers index.io.wait.count index.io.wait.time locks log_operations mysqlx_connections opened_resources operations page_operations prepared_statements row_locks row_operations sorts table.io.wait.count table.io.wait.time tmp_resources")
		all["resource_attributes"] = map[string]any{"db.system.name": enabled(true)}
		all["events"] = top
		all["top_query_collection"] = map[string]any{"collection_interval": "60s", "top_query_count": 50}
	case postgresqlKind:
		wanted := "blks_hit blks_read deadlocks wal.delay"
		all["events"] = map[string]any{}
		if known.stats {
			wanted += " query.execution.time"
			all["events"] = top
		}
		choose("postgresql.", wanted,
			"bgwriter.buffers.allocated bgwriter.buffers.writes bgwriter.checkpoint.count bgwriter.duration bgwriter.maxwritten blocks_read commits database.count index.scans index.size operations replication.data_delay rollbacks rows table.count table.size table.vacuum.count wal.age wal.lag")
		all["resource_attributes"] = map[string]any{"db.system.version": enabled(true)}
		all["exclude_databases"] = cloudDatabases
		// An EXPLAIN of each query would leave errors in the database's log, and its result is not stored.
		all["top_query_collection"] = map[string]any{"collection_interval": "60s", "top_n_query": 50, "max_explain_each_interval": 0}
	case redisKind:
		choose("redis.", "cmd.usec cmd.calls maxmemory",
			"clients.max_input_buffer clients.max_output_buffer commands connections.received connections.rejected cpu.time db.avg_ttl db.expires latest_fork memory.fragmentation_ratio memory.lua memory.peak memory.rss net.input net.output rdb.changes_since_last_save replication.backlog_first_byte_offset replication.offset")
	case sqlserverKind:
		choose("sqlserver.", "availability_group.database_replica.secondary_lag batch.request.rate deadlock.rate memory.usage processes.blocked transaction.longest_running_time",
			"batch.sql_compilation.rate batch.sql_recompilation.rate lock.wait.rate lock.wait_time.avg page.checkpoint.flush.rate page.lazy_write.rate page.life_expectancy page.operation.rate page.split.rate transaction.rate transaction.write.rate transaction_log.flush.data.rate transaction_log.flush.rate transaction_log.flush.wait.rate transaction_log.growth.count transaction_log.shrink.count transaction_log.usage")
		all["resource_attributes"] = map[string]any{"db.system.version": enabled(true)}
		all["events"] = top
		all["top_query_collection"] = map[string]any{"collection_interval": "60s", "top_query_count": 50}
	case oracleKind:
		choose("oracledb.", "sql_service.response.duration buffer_cache.utilization sga.usage",
			"cpu_time dml_locks.limit dml_locks.usage enqueue_locks.limit enqueue_locks.usage enqueue_resources.limit enqueue_resources.usage exchange_deadlocks hard_parses logical_reads parse_calls processes.limit processes.usage tablespace_size.limit transactions.limit transactions.usage user_commits user_rollbacks")
		all["events"] = top
		all["top_query_collection"] = map[string]any{"collection_interval": "60s", "top_query_count": 50}
	case mongodbKind:
		choose("mongodb.", "operation.latency.count operation.latency.time wtcache.bytes.read lock.deadlock.count replica_set.lag uptime global_lock.queue.count",
			"collection.count cursor.count cursor.timeout.count data.size database.count document.operation.count extent.count global_lock.time index.access.count index.count index.size network.io.receive network.io.transmit network.request.count object.count operation.count operation.time session.count")
		all["resource_attributes"] = map[string]any{"db.system.version": enabled(true)}
		all["events"] = top
		all["top_query_collection"] = map[string]any{"collection_interval": "60s", "top_query_count": 50, "max_explain_each_interval": 0}
	case elasticKind:
		choose("elasticsearch.", "", "breaker.memory.estimated breaker.memory.limit breaker.tripped indexing_pressure.memory.limit indexing_pressure.memory.total.primary_rejections indexing_pressure.memory.total.replica_rejections memory.indexing_pressure node.cache.count node.cache.evictions node.cache.memory.usage node.cluster.connections node.cluster.io node.disk.io.write node.documents node.fs.disk.available node.fs.disk.free node.fs.disk.total node.ingest.documents node.ingest.documents.current node.ingest.operations.failed node.open_files node.pipeline.ingest.documents.current node.pipeline.ingest.documents.preprocessed node.pipeline.ingest.operations.failed node.script.cache_evictions node.script.compilation_limit_triggered node.script.compilations node.shards.data_set.size node.shards.reserved.size node.thread_pool.tasks.finished node.thread_pool.tasks.queued node.thread_pool.threads node.translog.operations node.translog.size node.translog.uncommitted.size os.cpu.load_avg.15m os.cpu.load_avg.1m os.cpu.load_avg.5m os.cpu.usage os.memory")
		choose("jvm.", "", "classes.loaded gc.collections.count gc.collections.elapsed memory.heap.committed memory.nonheap.committed memory.nonheap.used memory.pool.max memory.pool.used threads.count")
		all["skip_cluster_metrics"], all["indices"] = true, []any{}
	}
	return all
}

// cloudDatabases belong to the cloud service, which lets nobody into some of them.
var cloudDatabases = []string{"rdsadmin", "azure_maintenance", "azure_sys", "cloudsqladmin", "alloydbadmin", "alloydbmetadata"}

type noExtensions struct{}

func (noExtensions) GetExtensions() map[component.ID]component.Component { return nil }

// startReceiver runs the OpenTelemetry receiver of the kind until stop is called. What goes wrong in it is
// only handed to report: its messages can hold a query with its values, so they are never logged.
func startReceiver(ctx context.Context, kind string, settings map[string]any, out output, report func(string)) (stop func(), err error) {
	f := factory(kind)
	config := f.CreateDefaultConfig()
	if err := confmap.NewFromStringMap(settings).Unmarshal(config); err != nil {
		return nil, err
	}
	if validator, ok := config.(interface{ Validate() error }); ok {
		if err := validator.Validate(); err != nil {
			return nil, err
		}
	}
	set := receiver.Settings{ID: component.NewID(f.Type()), TelemetrySettings: component.TelemetrySettings{
		Logger: zap.New(errorCore{report}), TracerProvider: tracenoop.NewTracerProvider(), MeterProvider: metricnoop.NewMeterProvider()}}
	var parts []component.Component
	stop = func() {
		for _, part := range parts {
			_ = part.Shutdown(context.Background())
		}
	}
	metrics, err := consumer.NewMetrics(func(_ context.Context, m pmetric.Metrics) error { out.metrics(m); return nil })
	if err != nil {
		return nil, err
	}
	m, err := f.CreateMetrics(ctx, set, config, metrics)
	if err != nil {
		return nil, err
	}
	starting := []component.Component{m}
	if kind != redisKind && kind != elasticKind {
		logs, err := consumer.NewLogs(func(_ context.Context, l plog.Logs) error { out.logs(l); return nil })
		if err != nil {
			return nil, err
		}
		l, err := f.CreateLogs(ctx, set, config, logs)
		if err != nil {
			return nil, err
		}
		starting = append(starting, l)
	}
	for _, part := range starting {
		if err := part.Start(ctx, noExtensions{}); err != nil {
			stop()
			return nil, err
		}
		parts = append(parts, part)
	}
	return stop, nil
}

// errorCore hands the error of each warning to report.
type errorCore struct{ report func(string) }

func (errorCore) Enabled(level zapcore.Level) bool    { return level >= zapcore.WarnLevel }
func (c errorCore) With([]zapcore.Field) zapcore.Core { return c }
func (errorCore) Sync() error                         { return nil }
func (c errorCore) Check(e zapcore.Entry, checked *zapcore.CheckedEntry) *zapcore.CheckedEntry {
	if c.Enabled(e.Level) {
		return checked.AddCore(e, c)
	}
	return checked
}

func (c errorCore) Write(_ zapcore.Entry, fields []zapcore.Field) error {
	for _, field := range fields {
		if err, ok := field.Interface.(error); ok && err != nil {
			c.report(err.Error())
		}
	}
	return nil
}
