package database

import (
	"cmp"
	"encoding/json"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Old sums deliberately retain unspecified metadata: their rate is unknown.
func migrateV56() error {
	for _, statement := range []string{
		`ALTER TABLE otel_metrics ADD COLUMN start_time_unix_nano INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE otel_metrics ADD COLUMN is_monotonic INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE otel_metrics ADD COLUMN stream_key TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE otel_metrics ADD COLUMN stream_label TEXT NOT NULL DEFAULT ''`,
	} {
		if _, err := DB.Exec(statement); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			return err
		}
	}
	return nil
}

const MetricSeriesLimit = 200
const MetricPointLimit = 5000

// metricSampleLimit bounds a thinned answer, for a caller that asks for many samples of six series.
const metricSampleLimit = 20000

const metricSeriesIDSQL = `CASE WHEN stream_key = '' THEN attributes ELSE json_object('stream', stream_key, 'attributes', json(attributes)) END`

// metricQueryScope is shared by series, points and histogram distribution.
// json_each binds keys as values, including keys containing dots or quotes.
func metricQueryScope(f *models.OtelMetricFilter) (string, []interface{}) {
	where, args := otelMetricScope(f)
	where += " AND metric_name = ?"
	args = append(args, f.MetricName)
	if f.MetricType != "" {
		where += " AND metric_type = ? AND unit = ?"
		args = append(args, f.MetricType, f.Unit)
	}
	from, to := metricWindow(f)
	where += " AND EXISTS (SELECT 1 FROM otel_metric_points WHERE series_id = otel_metric_series.id AND at >= ? AND at <= ?)"
	args = append(args, from, to)
	keys := make([]string, 0, len(f.Attributes))
	for key := range f.Attributes {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		value := f.Attributes[key]
		kind := "null"
		switch v := value.(type) {
		case string:
			kind = "text"
		case float64:
			kind = "number"
		case bool:
			if v {
				kind = "true"
			} else {
				kind = "false"
			}
		}
		where += ` AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(attributes) THEN attributes ELSE '{}' END) a WHERE a.key = ? AND (a.type = ? OR (? = 'number' AND a.type IN ('integer', 'real'))) AND a.atom IS ?)`
		args = append(args, key, kind, kind, value)
	}
	return where, args
}

// metricWindow is the filter's window in unix ns, both ends included.
func metricWindow(f *models.OtelMetricFilter) (from, to int64) {
	from, to = math.MinInt64, math.MaxInt64
	if !f.From.IsZero() {
		from = f.From.UnixNano()
	}
	if !f.To.IsZero() {
		to = f.To.UnixNano()
	}
	return from, to
}

func metricSeriesScope(where string, args []interface{}, series []string) (string, []interface{}) {
	if series == nil {
		return where, args
	}
	if len(series) == 0 {
		return where + " AND 0", args
	}
	where += ` AND (` + metricSeriesIDSQL + `) IN (` + strings.TrimSuffix(strings.Repeat("?,", len(series)), ",") + ")"
	for _, id := range series {
		args = append(args, id)
	}
	return where, args
}

// storedSeries is a row of otel_metric_series: what its points share.
type storedSeries struct {
	id int64
	models.OtelMetric
}

// listSeries returns the stored series the filter selects that have points in its window.
func listSeries(f *models.OtelMetricFilter) ([]storedSeries, error) {
	where, args := metricQueryScope(f)
	where, args = metricSeriesScope(where, args, f.Series)
	rows, err := Reader.Query(`SELECT id, service_id, agent_id, service_name, metric_name, metric_type, unit, description,
			attributes, stream_key, stream_label, temporality, is_monotonic, bucket_bounds, resource, scope
		FROM otel_metric_series WHERE `+where+` ORDER BY id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []storedSeries
	for rows.Next() {
		var s storedSeries
		var attributes, bounds, resource, scope string
		if err := rows.Scan(&s.id, &s.ServiceID, &s.AgentID, &s.ServiceName, &s.MetricName, &s.MetricType, &s.Unit, &s.Description,
			&attributes, &s.StreamKey, &s.StreamLabel, &s.Temporality, &s.IsMonotonic, &bounds, &resource, &scope); err != nil {
			return nil, err
		}
		s.Attributes = json.RawMessage(attributes)
		// Explicit histogram buckets let the chart draw p95 per point instead of
		// the average, which hides tail latency.
		if bounds != "" {
			s.BucketBounds = json.RawMessage(bounds)
		}
		if resource != "" {
			s.Resource = json.RawMessage(resource)
		}
		if scope != "" {
			s.Scope = json.RawMessage(scope)
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// storedPoint is a row of otel_metric_points.
type storedPoint struct {
	series       int // in the list it was read for
	at, start    int64
	value, total float64
	count        uint64
	delay        *int64
	counts       []byte
	exemplars    string
}

// readPoints returns a series' newest points in the filter's window, newest first.
func readPoints(series int64, f *models.OtelMetricFilter, limit int, exemplars bool) ([]storedPoint, error) {
	from, to := metricWindow(f)
	column := "''"
	if exemplars {
		column = "COALESCE(exemplars, '')"
	}
	rows, err := Reader.Query(`SELECT at, start_at, value, total, count, delay, bucket_counts, `+column+`
		FROM otel_metric_points WHERE series_id = ? AND at >= ? AND at <= ? ORDER BY at DESC LIMIT ?`, series, from, to, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []storedPoint
	for rows.Next() {
		var p storedPoint
		if err := rows.Scan(&p.at, &p.start, &p.value, &p.total, &p.count, &p.delay, &p.counts, &p.exemplars); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func pointOrder(a, b storedPoint) int {
	return cmp.Or(cmp.Compare(a.at, b.at), cmp.Compare(a.series, b.series))
}

// newestPoints returns the newest points of all series together, oldest first.
func newestPoints(series []storedSeries, f *models.OtelMetricFilter, limit int) ([]storedPoint, error) {
	var all []storedPoint
	for i, s := range series {
		points, err := readPoints(s.id, f, limit, false)
		if err != nil {
			return nil, err
		}
		for _, p := range points {
			p.series = i
			all = append(all, p)
		}
	}
	slices.SortFunc(all, pointOrder)
	return all[max(0, len(all)-limit):], nil
}

// fullPoints writes what the series share into every point.
func fullPoints(series []storedSeries, points []storedPoint) []models.OtelMetric {
	out := make([]models.OtelMetric, 0, len(points))
	for i, p := range points {
		m := series[p.series].OtelMetric
		m.ID = int64(i + 1)
		m.Value, m.Count, m.Total = p.value, p.count, p.total
		m.CreatedAt, m.TimeUnixNano, m.StartTimeUnixNano = time.Unix(0, p.at).UTC(), uint64(p.at), uint64(p.start)
		if p.delay != nil {
			m.ReceivedAt = receiptTime(p.at/int64(time.Millisecond) + *p.delay)
		}
		if counts := unpackCounts(p.counts); counts != nil && m.BucketBounds != nil {
			m.BucketCounts, _ = json.Marshal(counts)
		} else {
			m.BucketBounds = nil
		}
		out = append(out, m)
	}
	return out
}

// Query discovers series independently of the point cap, then reads only the
// selected series. A high-volume series cannot hide the existence of another.
func (r *OtelMetricRepository) Query(f *models.OtelMetricFilter) (*models.OtelMetricQueryResult, error) {
	where, args := metricQueryScope(f)
	rows, err := Reader.Query(`SELECT DISTINCT `+metricSeriesIDSQL+` AS signature, attributes, stream_key, stream_label FROM otel_metric_series WHERE `+where+` ORDER BY signature LIMIT ?`, append(args, MetricSeriesLimit+1)...)
	if err != nil {
		return nil, err
	}
	result := &models.OtelMetricQueryResult{Series: []models.OtelMetricSeries{}, Points: []models.OtelMetric{}, PointLimit: MetricPointLimit}
	for rows.Next() {
		var item models.OtelMetricSeries
		var attrs string
		if err := rows.Scan(&item.ID, &attrs, &item.StreamKey, &item.StreamLabel); err != nil {
			rows.Close()
			return nil, err
		}
		item.Attributes = json.RawMessage(attrs)
		result.Series = append(result.Series, item)
	}
	err = rows.Err()
	rows.Close() // SQLite has one connection; close before reading points.
	if err != nil {
		return nil, err
	}
	if len(result.Series) > MetricSeriesLimit {
		result.SeriesTruncated = true
		result.Series = result.Series[:MetricSeriesLimit]
	}
	selected := f.Series
	if selected == nil {
		selected = []string{}
		for i, series := range result.Series {
			if i == 6 {
				break
			}
			selected = append(selected, series.ID)
		}
	}
	result.SelectedSeries = selected
	filter := *f
	filter.Series = selected
	series, err := listSeries(&filter)
	if err != nil {
		return nil, err
	}
	if f.MaxSamples > 0 {
		result.PointLimit = metricSampleLimit
		return result, thinPoints(result, series, &filter)
	}
	points, err := newestPoints(series, &filter, MetricPointLimit+1)
	if err != nil {
		return nil, err
	}
	if len(points) > MetricPointLimit {
		result.PointsTruncated = true
		points = points[1:] // ascending time order
	}
	result.Points = fullPoints(series, points)
	return result, nil
}

// thinPoints fills result with as many points as a chart f.MaxSamples wide can show, and writes what they
// share once per series.
func thinPoints(result *models.OtelMetricQueryResult, series []storedSeries, f *models.OtelMetricFilter) error {
	from, to := metricWindow(f)
	step := (to - from) / int64(f.MaxSamples)
	read := make([][]storedPoint, len(series))
	if err := InParallel(len(series), func(i int) error {
		points, err := readPoints(series[i].id, f, math.MaxInt32, false)
		if err != nil {
			return err
		}
		slices.Reverse(points)
		s := series[i]
		read[i] = thin(points, step, s.Temporality == 2 && (s.IsMonotonic || s.MetricType == "histogram"))
		for j := range read[i] {
			read[i][j].series = i
		}
		return nil
	}); err != nil {
		return err
	}
	all := slices.Concat(read...)
	slices.SortFunc(all, pointOrder)
	if len(all) > metricSampleLimit {
		result.PointsTruncated = true
		all = all[len(all)-metricSampleLimit:]
	}
	result.Streams = make([]models.OtelMetricStream, 0, len(series))
	for _, s := range series {
		result.Streams = append(result.Streams, models.OtelMetricStream{MetricName: s.MetricName, MetricType: s.MetricType, Unit: s.Unit, Description: s.Description,
			Attributes: s.Attributes, StreamKey: s.StreamKey, StreamLabel: s.StreamLabel, Temporality: s.Temporality, IsMonotonic: s.IsMonotonic,
			BucketBounds: s.BucketBounds, Resource: s.Resource, Scope: s.Scope})
	}
	result.Samples = make([]models.OtelMetricSample, 0, len(all))
	for _, p := range all {
		result.Samples = append(result.Samples, models.OtelMetricSample{Stream: p.series, At: time.Unix(0, p.at).UTC().Format("2006-01-02T15:04:05.000Z"),
			Value: p.value, Count: p.count, Total: p.total, Start: uint64(p.start), Buckets: unpackCounts(p.counts)})
	}
	return nil
}

// thin keeps the points of each step that a line needs, all as they were measured. Of a value that only
// climbs (cumulative) that is the last one before each restart: the chart draws the rise in between. Of any
// other it is the lowest and the highest, so that no peak and no crossed threshold is lost, and the newest.
func thin(points []storedPoint, step int64, cumulative bool) []storedPoint {
	if step <= 0 {
		return points
	}
	var out []storedPoint
	for len(points) > 0 {
		n := 1
		for n < len(points) && points[n].at/step == points[0].at/step && (!cumulative || points[n].start == points[0].start && points[n].count >= points[n-1].count && (points[n].count > 0 || points[n].value >= points[n-1].value)) {
			n++
		}
		if group := points[:n]; cumulative || n == 1 {
			out = append(out, group[n-1])
		} else {
			low, high := 0, 0
			for i, p := range group {
				if p.value < group[low].value {
					low = i
				}
				if p.value >= group[high].value {
					high = i
				}
			}
			keep := []int{low, high}
			if n == len(points) {
				keep = append(keep, n-1)
			}
			slices.Sort(keep)
			for _, i := range slices.Compact(keep) {
				out = append(out, group[i])
			}
		}
		points = points[n:]
	}
	return out
}
