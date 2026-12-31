package database

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"log"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// migrateV52 keeps explicit histogram buckets alongside the flattened average.
// Without the bucket vector a histogram collapses to a mean, which hides tail
// latency; these columns are what HistogramQuantiles reads. Empty for gauges,
// sums, and the exponential/summary shapes we still store as an average only.
// Added: 2026-09-18
func migrateV52() error {
	for _, stmt := range []string{
		`ALTER TABLE otel_metrics ADD COLUMN bucket_bounds TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE otel_metrics ADD COLUMN bucket_counts TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE otel_metrics ADD COLUMN temporality INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE otel_metrics ADD COLUMN exemplars TEXT NOT NULL DEFAULT ''`,
	} {
		if _, err := DB.Exec(stmt); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			return err
		}
	}
	return nil
}

// metricSeriesPerDay is how many new series one app may start in a day. An attribute with a request id in
// it makes a series of every point, and each costs more than its points. An app that restarts often starts
// its few series again each time and stays far below. A variable for tests.
var metricSeriesPerDay = 5000

// OtelMetricRepository handles OTLP metric data point persistence.
type OtelMetricRepository struct{}

// NewOtelMetricRepository creates a new OTLP metric repository.
func NewOtelMetricRepository() *OtelMetricRepository {
	return &OtelMetricRepository{}
}

// CreateBatch stores metric data points and returns how many. Those without a finite value and those that
// would start a series beyond the app's metricSeriesPerDay are left out. A point sent again replaces the first one.
func (r *OtelMetricRepository) CreateBatch(metrics []models.OtelMetric) (stored int, err error) {
	if len(metrics) == 0 {
		return 0, nil
	}
	err = Transaction(func(tx *sql.Tx) (err error) {
		stored, err = storeMetrics(tx, metrics, false)
		return err
	})
	return stored, err
}

type metricApp struct{ serviceID, agentID, serviceName string }

// storeMetrics writes points and the series they start. moving is for points of the old table: all of them
// are kept, and one that is there already stays.
func storeMetrics(tx *sql.Tx, metrics []models.OtelMetric, moving bool) (stored int, err error) {
	find, err := tx.Prepare(`SELECT id, description FROM otel_metric_series WHERE hash = ?`)
	if err != nil {
		return 0, err
	}
	defer find.Close()
	insert := `INSERT OR REPLACE INTO otel_metric_points VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	if moving {
		insert = strings.Replace(insert, "REPLACE", "IGNORE", 1)
	}
	point, err := tx.Prepare(insert)
	if err != nil {
		return 0, err
	}
	defer point.Close()

	now := time.Now()
	ids := map[[16]byte]int64{} // 0: refused
	room := map[metricApp]int{}
	for i := range metrics {
		m := &metrics[i]
		if sum := m.Value + m.Total; math.IsNaN(sum) || math.IsInf(sum, 0) { // neither SQLite nor JSON holds these
			continue
		}
		hash := seriesHash(m)
		id, known := ids[hash]
		if !known {
			var description string
			switch err := find.QueryRow(hash[:]).Scan(&id, &description); err {
			case nil:
				if !moving && description != m.Description {
					if _, err := tx.Exec(`UPDATE otel_metric_series SET description = ? WHERE id = ?`, m.Description, id); err != nil {
						return 0, err
					}
				}
			case sql.ErrNoRows:
				app, started := metricApp{m.ServiceID, m.AgentID, m.ServiceName}, m.CreatedAt
				if !moving {
					started = now
					left, counted := room[app]
					if !counted {
						n, err := newMetricSeries(tx, app, now)
						if err != nil {
							return 0, err
						}
						left = metricSeriesPerDay - n
					}
					room[app] = left - 1
					if left <= 0 {
						ids[hash] = 0
						continue
					}
				}
				result, err := tx.Exec(`INSERT INTO otel_metric_series (hash, service_id, agent_id, service_name, metric_name, metric_type, unit, description,
						attributes, stream_key, stream_label, temporality, is_monotonic, bucket_bounds, resource, scope, created_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, hash[:], m.ServiceID, m.AgentID, m.ServiceName, m.MetricName, m.MetricType, m.Unit, m.Description,
					metricAttributes(m), m.StreamKey, m.StreamLabel, m.Temporality, m.IsMonotonic, string(m.BucketBounds), string(m.Resource), string(m.Scope), started.UnixMilli())
				if err != nil {
					return 0, err
				}
				if id, err = result.LastInsertId(); err != nil {
					return 0, err
				}
			default:
				return 0, err
			}
			ids[hash] = id
		}
		if id == 0 {
			continue
		}
		var delay, counts, exemplars any
		if !moving {
			delay = now.UnixMilli() - m.CreatedAt.UnixMilli()
		} else if m.ReceivedAt != nil {
			delay = m.ReceivedAt.UnixMilli() - m.CreatedAt.UnixMilli()
		}
		if len(m.BucketCounts) > 0 {
			if counts, err = packCounts(m.BucketCounts); err != nil {
				return 0, err
			}
		}
		if len(m.Exemplars) > 0 {
			exemplars = string(m.Exemplars)
		}
		if _, err := point.Exec(id, m.CreatedAt.UnixNano(), m.Value, m.Count, m.Total, int64(m.StartTimeUnixNano), delay, counts, exemplars); err != nil {
			return 0, err
		}
		stored++
	}
	for app, left := range room {
		if left < 0 {
			warnMetricSeries(app, now)
		}
	}
	return stored, nil
}

// newMetricSeries counts the series the app started in the day before now.
func newMetricSeries(db interface {
	QueryRow(query string, args ...any) *sql.Row
}, app metricApp, now time.Time) (n int, err error) {
	where, args := otelMetricScope(&models.OtelMetricFilter{ServiceID: app.serviceID, AgentID: app.agentID, ServiceName: app.serviceName})
	err = db.QueryRow(`SELECT COUNT(*) FROM otel_metric_series WHERE `+where+` AND created_at > ?`, append(args, now.Add(-24*time.Hour).UnixMilli())...).Scan(&n)
	return n, err
}

var warnedMetricSeries sync.Map // metricApp → time.Time of the last line

func warnMetricSeries(app metricApp, now time.Time) {
	if last, ok := warnedMetricSeries.Load(app); ok && now.Sub(last.(time.Time)) < time.Hour {
		return
	}
	warnedMetricSeries.Store(app, now)
	log.Printf("Metrics of %q (%s%s): more than %d new series in 24 hours, points of further series are not stored. Look for an attribute with an id in it.",
		app.serviceName, app.serviceID, app.agentID, metricSeriesPerDay)
}

// seriesHash covers everything a chart tells series apart by, and everything its points need to be read.
func seriesHash(m *models.OtelMetric) (out [16]byte) {
	h := sha256.New()
	for _, text := range []string{m.ServiceID, m.AgentID, m.ServiceName, m.MetricName, m.MetricType, m.Unit, metricAttributes(m), m.StreamKey, m.StreamLabel,
		strconv.Itoa(m.Temporality), strconv.FormatBool(m.IsMonotonic), string(m.BucketBounds)} {
		_ = binary.Write(h, binary.LittleEndian, uint32(len(text)))
		h.Write([]byte(text))
	}
	copy(out[:], h.Sum(nil))
	return out
}

func metricAttributes(m *models.OtelMetric) string {
	if len(m.Attributes) == 0 {
		return "{}"
	}
	return string(m.Attributes)
}

func packCounts(raw json.RawMessage) ([]byte, error) {
	var counts []uint64
	if err := json.Unmarshal(raw, &counts); err != nil {
		return nil, err
	}
	out := make([]byte, 0, 2*len(counts))
	for _, n := range counts {
		out = binary.AppendUvarint(out, n)
	}
	return out, nil
}

func unpackCounts(packed []byte) []uint64 {
	var counts []uint64
	for len(packed) > 0 {
		n, size := binary.Uvarint(packed)
		if size <= 0 {
			return nil
		}
		counts, packed = append(counts, n), packed[size:]
	}
	return counts
}

// ListNames returns the distinct metrics matching the filter scope, newest first, for the metric picker.
func (r *OtelMetricRepository) ListNames(f *models.OtelMetricFilter) ([]models.OtelMetricName, error) {
	names, _, err := newestMetrics(f, time.Time{})
	return names, err
}

type metricKey struct{ name, kind, unit string }

// freshSeries is the newest point of one series of a chart in the five minutes before now.
type freshSeries struct {
	metricKey
	value float64
	at    int64
}

// newestMetrics reads the newest points of every series in the scope: one seek each, however many are
// stored. Without now, it leaves the fresh ones out.
func newestMetrics(f *models.OtelMetricFilter, now time.Time) (names []models.OtelMetricName, fresh []freshSeries, err error) {
	where, args := otelMetricScope(f)
	// The last point to arrive need not be the newest, so the arrival is that of the last few.
	query := `SELECT s.metric_name, s.metric_type, s.unit, s.description, s.stream_key, s.attributes, p.at,
			(SELECT MAX(at / 1000000 + delay) FROM (SELECT at, delay FROM otel_metric_points WHERE series_id = s.id ORDER BY at DESC LIMIT 10)),
			f.at, f.value
		FROM otel_metric_series s
		JOIN otel_metric_points p ON p.series_id = s.id AND p.at = (SELECT MAX(at) FROM otel_metric_points WHERE series_id = s.id)
		LEFT JOIN otel_metric_points f ON f.series_id = s.id AND f.at = (SELECT MAX(at) FROM otel_metric_points WHERE series_id = s.id AND at >= ? AND at <= ?)
		WHERE ` + where
	bounds := []any{0, -1}
	if !now.IsZero() {
		bounds = []any{now.Add(-5 * time.Minute).UnixNano(), now.UnixNano()}
	}
	rows, err := Reader.Query(query, append(bounds, args...)...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	index := map[metricKey]int{}
	received := map[metricKey]int64{}
	type chartSeries struct {
		metricKey
		stream, attributes string
	}
	freshIndex := map[chartSeries]int{}
	for rows.Next() {
		var s chartSeries
		var description string
		var at int64
		var arrived, freshAt sql.NullInt64
		var value sql.NullFloat64
		if err := rows.Scan(&s.name, &s.kind, &s.unit, &description, &s.stream, &s.attributes, &at, &arrived, &freshAt, &value); err != nil {
			return nil, nil, err
		}
		i, ok := index[s.metricKey]
		if !ok {
			i = len(names)
			index[s.metricKey] = i
			names = append(names, models.OtelMetricName{MetricName: s.name, MetricType: s.kind, Unit: s.unit})
		}
		if last := time.Unix(0, at).UTC(); last.After(names[i].LastAt) {
			names[i].LastAt, names[i].Description = last, description
		}
		if arrived.Int64 > received[s.metricKey] {
			received[s.metricKey] = arrived.Int64
			names[i].LastReceivedAt = receiptTime(arrived.Int64)
		}
		if !freshAt.Valid {
			continue
		}
		// Stored apart when only the histogram's bounds differ, but one series in the chart.
		if i, ok := freshIndex[s]; !ok {
			freshIndex[s] = len(fresh)
			fresh = append(fresh, freshSeries{s.metricKey, value.Float64, freshAt.Int64})
		} else if freshAt.Int64 > fresh[i].at {
			fresh[i] = freshSeries{s.metricKey, value.Float64, freshAt.Int64}
		}
	}
	sort.Slice(names, func(i, j int) bool {
		a, b := names[i], names[j]
		return cmp.Or(b.LastAt.Compare(a.LastAt), strings.Compare(a.MetricName, b.MetricName), strings.Compare(a.MetricType, b.MetricType), strings.Compare(a.Unit, b.Unit)) < 0
	})
	return names, fresh, rows.Err()
}

// MetricSource is a direct app (ServiceID) or a Docker container (the rest) that has sent metrics.
type MetricSource struct {
	ServiceID string
	AgentID   string
	Key       string
	Name      string
}

// ListMetricSources returns the apps and containers with at least one retained metric. Container metrics
// are stored by agent and OTLP service.name, which is the agent service name.
func (r *OtelMetricRepository) ListMetricSources() ([]MetricSource, error) {
	rows, err := Reader.Query(`SELECT id, '' AS agent_id, '' AS key, '' FROM observed_services o
			WHERE EXISTS (SELECT 1 FROM otel_metric_series m WHERE m.service_id = o.id AND m.service_id != '')
		UNION ALL SELECT '', s.agent_id, s.key, s.name FROM agent_services s
			WHERE EXISTS (SELECT 1 FROM otel_metric_series m WHERE m.agent_id = s.agent_id AND m.agent_id != '' AND m.service_name = s.name)
		ORDER BY agent_id, key, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MetricSource
	for rows.Next() {
		var source MetricSource
		if err := rows.Scan(&source.ServiceID, &source.AgentID, &source.Key, &source.Name); err != nil {
			return nil, err
		}
		out = append(out, source)
	}
	return out, rows.Err()
}

// ListPoints returns data points for one metric in the filter scope, oldest
// first (chart order).
func (r *OtelMetricRepository) ListPoints(f *models.OtelMetricFilter) ([]models.OtelMetric, error) {
	limit := f.Limit
	if limit <= 0 || limit > MetricPointLimit {
		limit = MetricPointLimit
	}
	series, err := listSeries(f)
	if err != nil {
		return nil, err
	}
	points, err := newestPoints(series, f, limit)
	if err != nil || len(points) == 0 {
		return nil, err
	}
	return fullPoints(series, points), nil
}

// DeleteOlderThan removes metric points older than the cutoff, and the series that are left without any.
// A series' points lie together, so it walks the series instead of the points. It deletes whole hours, after
// the usage of the containers in them was counted.
func (r *OtelMetricRepository) DeleteOlderThan(ctx context.Context, cutoff time.Time) (int64, error) {
	cutoff = cutoff.Truncate(time.Hour)
	if err := countDueUsage(ctx, cutoff, firstContainerUsage, containerUsage); err != nil {
		return 0, err
	}
	var after int64
	return deletePaced(ctx, func(tx *sql.Tx) (deleted int64, done bool, err error) {
		for range retentionScan / 10 {
			var id int64
			if err := tx.QueryRow(`SELECT id FROM otel_metric_series WHERE id > ? ORDER BY id LIMIT 1`, after).Scan(&id); err == sql.ErrNoRows {
				return deleted, true, nil
			} else if err != nil {
				return deleted, false, err
			}
			// The first point to keep when more than a batch is due.
			until := cutoff.UnixNano()
			if err := tx.QueryRow(`SELECT at FROM otel_metric_points WHERE series_id = ? AND at < ? ORDER BY at LIMIT 1 OFFSET ?`, id, until, retentionScan).Scan(&until); err != nil && err != sql.ErrNoRows {
				return deleted, false, err
			}
			result, err := tx.Exec(`DELETE FROM otel_metric_points WHERE series_id = ? AND at < ?`, id, until)
			if err != nil {
				return deleted, false, err
			}
			n, err := result.RowsAffected()
			if err != nil {
				return deleted, false, err
			}
			deleted += n
			if until != cutoff.UnixNano() {
				return deleted, false, nil // the same series again
			}
			if _, err := tx.Exec(`DELETE FROM otel_metric_series WHERE id = ? AND NOT EXISTS (SELECT 1 FROM otel_metric_points WHERE series_id = ?)`, id, id); err != nil {
				return deleted, false, err
			}
			after = id
			if deleted >= retentionScan {
				return deleted, false, nil
			}
		}
		return deleted, false, nil
	})
}

func otelMetricScope(f *models.OtelMetricFilter) (string, []interface{}) {
	if f.AgentID != "" {
		return "agent_id = ? AND agent_id != '' AND service_name = ?", []interface{}{f.AgentID, f.ServiceName}
	}
	return "service_id = ? AND service_id != ''", []interface{}{f.ServiceID} // the index covers only these
}

// quantilePoints is how many histogram points a distribution is computed from at most.
const quantilePoints = 50000

// HistogramQuantiles recovers p50/p95/p99 for one explicit-bucket histogram
// metric over the filter's window. Points are aggregated per attribute series
// first — a cumulative series is the last point minus the first, a delta series
// is the sum — and only then merged, so a busy series cannot be double counted.
//
// ponytail: summaries are skipped, not approximated. They store an average only (see flattenMetric).
func (r *OtelMetricRepository) HistogramQuantiles(f *models.OtelMetricFilter) (*models.OtelHistogramQuantiles, error) {
	all, err := listSeries(f)
	if err != nil {
		return nil, err
	}

	// Keyed by bounds signature then attribute series: different bucket layouts
	// cannot be summed elementwise, so they are accumulated apart.
	type seriesAccumulator struct {
		bounds  []float64
		first   []uint64
		last    []uint64
		delta   []uint64
		isDelta bool
	}
	layouts := map[string]map[string]*seriesAccumulator{}
	unit := ""

	var exemplars []models.MetricExemplar
	pointCount := 0
	for _, s := range all {
		var bounds []float64
		if s.MetricType != "histogram" || len(s.BucketBounds) == 0 || json.Unmarshal(s.BucketBounds, &bounds) != nil {
			continue
		}
		points, err := readPoints(s.id, f, quantilePoints+1-pointCount, true)
		if err != nil {
			return nil, err
		}
		if pointCount += len(points); pointCount > quantilePoints {
			return &models.OtelHistogramQuantiles{MetricName: f.MetricName, Truncated: true}, nil
		}
		slices.Reverse(points) // oldest first
		series, ok := layouts[string(s.BucketBounds)]
		if !ok {
			series = map[string]*seriesAccumulator{}
			layouts[string(s.BucketBounds)] = series
		}
		for _, p := range points {
			if p.exemplars != "" {
				var pointExemplars []models.MetricExemplar
				if json.Unmarshal([]byte(p.exemplars), &pointExemplars) == nil {
					exemplars = append(exemplars, pointExemplars...)
				}
			}
			counts := unpackCounts(p.counts)
			if len(counts) != len(bounds)+1 {
				continue
			}
			if unit == "" {
				unit = s.Unit
			}
			signature := string(s.Attributes) + "\x00" + s.StreamKey
			if s.Temporality == 2 {
				signature += "\x00" + strconv.FormatInt(p.start, 10)
			}
			accumulator, ok := series[signature]
			if !ok {
				// Temporality 2 is cumulative; delta and unspecified both sum, which
				// is the safe read when an exporter omits the field.
				accumulator = &seriesAccumulator{bounds: bounds, delta: make([]uint64, len(counts)), isDelta: s.Temporality != 2}
				series[signature] = accumulator
			}
			if accumulator.isDelta {
				for i, count := range counts {
					accumulator.delta[i] += count
				}
				continue
			}
			if accumulator.first == nil {
				accumulator.first = counts
			}
			accumulator.last = counts
		}
	}

	// Pick the layout holding the most observations rather than merging
	// mismatched bounds; a metric almost always has exactly one.
	var best []uint64
	var bestBounds []float64
	var bestTotal uint64
	for _, series := range layouts {
		var merged []uint64
		var bounds []float64
		for _, accumulator := range series {
			resolved := accumulator.delta
			if !accumulator.isDelta {
				resolved = cumulativeDelta(accumulator.first, accumulator.last)
			}
			if merged == nil {
				merged = make([]uint64, len(resolved))
				bounds = accumulator.bounds
			}
			for i := range resolved {
				merged[i] += resolved[i]
			}
		}
		total := uint64(0)
		for _, count := range merged {
			total += count
		}
		if total > bestTotal {
			best, bestBounds, bestTotal = merged, bounds, total
		}
	}
	if bestTotal == 0 {
		return nil, nil
	}

	p95 := bucketQuantile(bestBounds, best, bestTotal, 0.95)
	return &models.OtelHistogramQuantiles{
		MetricName: f.MetricName,
		Unit:       unit,
		Count:      bestTotal,
		P50:        bucketQuantile(bestBounds, best, bestTotal, 0.50),
		P95:        p95,
		P99:        bucketQuantile(bestBounds, best, bestTotal, 0.99),
		Exemplars:  tailExemplars(exemplars, p95),
	}, nil
}

// maxTailExemplars caps how many traces the tail offers; a handful is enough
// to open one, and the rest would just be a longer list of the same story.
const maxTailExemplars = 5

// tailExemplars keeps the slowest measurements at or above p95, so the trace
// offered is one that actually belongs to the tail being asked about. When no
// exemplar reaches p95 the slowest available ones are returned instead, which
// still beats sending the reader away with nothing.
func tailExemplars(all []models.MetricExemplar, p95 float64) []models.MetricExemplar {
	if len(all) == 0 {
		return nil
	}
	sorted := append([]models.MetricExemplar(nil), all...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Value > sorted[j].Value })

	tail := sorted
	if sorted[0].Value >= p95 {
		cut := len(sorted)
		for i, exemplar := range sorted {
			if exemplar.Value < p95 {
				cut = i
				break
			}
		}
		tail = sorted[:cut]
	}
	if len(tail) > maxTailExemplars {
		tail = tail[:maxTailExemplars]
	}
	return tail
}

// cumulativeDelta subtracts the window's first cumulative snapshot from its
// last. A bucket that went backwards means the exporter restarted, so the last
// snapshot is taken whole rather than producing a negative count.
func cumulativeDelta(first, last []uint64) []uint64 {
	if last == nil {
		return nil
	}
	if first == nil || len(first) != len(last) {
		return last
	}
	for i := range last {
		if last[i] < first[i] {
			return last
		}
	}
	out := make([]uint64, len(last))
	for i := range last {
		out[i] = last[i] - first[i]
	}
	return out
}

// bucketQuantile interpolates within the bucket the requested rank lands in.
// counts is one longer than bounds; that final slot is the +Inf overflow, which
// has no upper edge and so reports the highest finite bound.
func bucketQuantile(bounds []float64, counts []uint64, total uint64, q float64) float64 {
	if total == 0 || len(bounds) == 0 {
		return 0
	}
	rank := q * float64(total)
	cumulative := uint64(0)
	for i, count := range counts {
		if count == 0 {
			continue
		}
		if float64(cumulative+count) < rank {
			cumulative += count
			continue
		}
		if i >= len(bounds) {
			return bounds[len(bounds)-1]
		}
		lower := 0.0
		if i > 0 {
			lower = bounds[i-1]
		}
		return lower + (bounds[i]-lower)*((rank-float64(cumulative))/float64(count))
	}
	return bounds[len(bounds)-1]
}
