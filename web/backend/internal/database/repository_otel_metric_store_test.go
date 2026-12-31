package database

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

func openMetrics(t *testing.T) (path string) {
	t.Helper()
	path = filepath.Join(t.TempDir(), "v.db")
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	return path
}

func countMetrics(t *testing.T, query string) (n int) {
	t.Helper()
	if err := DB.QueryRow(query).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// The points of an older version arrive in the new tables with everything they had, once each, also when
// the move stops halfway and the server starts again, or new points come in at the same time.
func TestMoveMetrics(t *testing.T) {
	path := openMetrics(t)
	defer func(n int) { metricMoveBatch = n }(metricMoveBatch)
	metricMoveBatch = 40
	restart := func() {
		t.Helper()
		Close()
		if err := Connect(path); err != nil {
			t.Fatal(err)
		}
	}
	for _, migrate := range []func() error{migrateV37, migrateV52, migrateV56, migrateV57} { // the table as an older version left it
		if err := migrate(); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Now().UTC().Add(-time.Hour).Truncate(time.Millisecond)
	const n = 300
	want := map[string]models.OtelMetric{}
	for i := range n {
		m := models.OtelMetric{AgentID: "a", ServiceName: "shop/api", MetricName: "http.server.duration", MetricType: "histogram", Unit: "ms", Attributes: json.RawMessage(fmt.Sprintf(`{"route":%d}`, i%3)),
			Value: float64(i), Count: uint64(i), Total: 2.5, CreatedAt: start.Add(time.Duration(i) * time.Second).Add(123), Temporality: 2, StartTimeUnixNano: uint64(start.UnixNano()),
			BucketBounds: json.RawMessage(`[1,2.5]`), BucketCounts: json.RawMessage(fmt.Sprintf(`[%d,0,300]`, i)), StreamKey: "s", StreamLabel: "l", Description: "how long", Resource: json.RawMessage(`{"r":"1"}`), Scope: json.RawMessage(`{"name":"n"}`)}
		received := m.CreatedAt.Add(1500 * time.Millisecond).UnixMilli()
		if i%10 == 0 { // from before receipts, buckets and streams were stored
			m.Attributes, m.BucketBounds, m.BucketCounts, m.Temporality, m.StreamKey, m.StreamLabel, received = nil, nil, nil, 0, "", "", 0
		}
		m.ReceivedAt, m.TimeUnixNano = receiptTime(received), uint64(m.CreatedAt.UnixNano())
		if _, err := DB.Exec(`INSERT INTO otel_metrics (service_id, agent_id, service_name, metric_name, metric_type, unit, attributes, value, count, total, time_unix_nano, created_at,
				bucket_bounds, bucket_counts, temporality, start_time_unix_nano, stream_key, stream_label, received_at, description, resource, scope)
			VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, m.AgentID, m.ServiceName, m.MetricName, m.MetricType, m.Unit, m.Attributes, m.Value, m.Count, m.Total, m.TimeUnixNano, m.CreatedAt,
			string(m.BucketBounds), string(m.BucketCounts), m.Temporality, m.StartTimeUnixNano, m.StreamKey, m.StreamLabel, received, m.Description, string(m.Resource), string(m.Scope)); err != nil {
			t.Fatal(err)
		}
		if m.Attributes == nil {
			m.Attributes = json.RawMessage(`{}`)
		}
		want[m.CreatedAt.String()] = m
	}
	// The app sent this one twice.
	if _, err := DB.Exec(`INSERT INTO otel_metrics (agent_id, service_name, metric_name, metric_type, unit, attributes, value, count, total, time_unix_nano, created_at, bucket_bounds, bucket_counts, temporality, start_time_unix_nano, stream_key, stream_label, received_at, description, resource, scope)
		SELECT agent_id, service_name, metric_name, metric_type, unit, attributes, value, count, total, time_unix_nano, created_at, bucket_bounds, bucket_counts, temporality, start_time_unix_nano, stream_key, stream_label, received_at, description, resource, scope FROM otel_metrics WHERE id = 7`); err != nil {
		t.Fatal(err)
	}

	restart()
	if _, err := moveMetrics(&stopAfter{context.Background(), 3}); err == nil {
		t.Fatal("the move was not stopped")
	}
	if left, moved := countMetrics(t, `SELECT COUNT(*) FROM otel_metrics`), countMetrics(t, `SELECT COUNT(*) FROM otel_metric_points`); left != n+1 || moved == 0 || moved >= n {
		t.Fatalf("halfway: %d old points left, %d moved", left, moved)
	}
	restart()
	repo := NewOtelMetricRepository()
	filter := &models.OtelMetricFilter{AgentID: "a", ServiceName: "shop/api", MetricName: "http.server.duration"}
	if _, err := repo.CreateBatch([]models.OtelMetric{{AgentID: "a", ServiceName: "shop/api", MetricName: "new", MetricType: "gauge", CreatedAt: time.Now()}}); err != nil {
		t.Fatal(err)
	}
	if moved, err := moveMetrics(context.Background()); err != nil || moved != n+1 {
		t.Fatalf("moved %d, %v", moved, err)
	}
	if countMetrics(t, `SELECT COUNT(*) FROM sqlite_master WHERE name = 'otel_metrics'`) != 0 || countMetrics(t, `SELECT COUNT(*) FROM app_settings WHERE key = 'metric_move'`) != 0 {
		t.Error("the old table is still there")
	}
	restart()
	points, err := repo.ListPoints(filter)
	if err != nil || len(points) != n {
		t.Fatalf("%d points, %v", len(points), err)
	}
	for _, p := range points {
		p.ID = 0
		if w := want[p.CreatedAt.String()]; !reflect.DeepEqual(p, w) {
			t.Fatalf("moved point\n%+v\nwant\n%+v", p, w)
		}
	}
	if series := countMetrics(t, `SELECT COUNT(*) FROM otel_metric_series WHERE metric_name != 'new'`); series != 4 {
		t.Errorf("%d series, want 3 routes and the old one", series)
	}
}

// An app whose attributes never repeat fills up its series, and only its own: those it has go on.
func TestMetricSeriesLimit(t *testing.T) {
	openMetrics(t)
	defer func(n int) { metricSeriesPerDay = n }(metricSeriesPerDay)
	metricSeriesPerDay = 10
	repo, now := NewOtelMetricRepository(), time.Now().UTC()
	send := func(app string, from, to int) int {
		t.Helper()
		var batch []models.OtelMetric
		for i := from; i < to; i++ {
			batch = append(batch, models.OtelMetric{ServiceID: app, MetricName: "m", MetricType: "gauge", Attributes: json.RawMessage(fmt.Sprintf(`{"request":%d}`, i)), CreatedAt: now})
		}
		now = now.Add(time.Second)
		stored, err := repo.CreateBatch(batch)
		if err != nil {
			t.Fatal(err)
		}
		return stored
	}
	limited := func(app string) int {
		t.Helper()
		health, err := repo.MetricHealth(&models.OtelMetricFilter{ServiceID: app}, nil, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return health.SeriesLimit
	}
	if stored := send("ids", 0, 8); stored != 8 || limited("ids") != 0 {
		t.Fatalf("below the limit %d points were stored", stored)
	}
	if stored := send("ids", 4, 20); stored != 6 || limited("ids") != 10 {
		t.Errorf("at the limit %d points were stored, want the 4 known series and 2 new ones; health says %d", stored, limited("ids"))
	}
	if stored := send("ids", 0, 30); stored != 10 {
		t.Errorf("beyond the limit %d points were stored, want those of the 10 series", stored)
	}
	if stored := send("other", 0, 5); stored != 5 || limited("other") != 0 {
		t.Errorf("another app stored %d points", stored)
	}
	if _, err := DB.Exec(`UPDATE otel_metric_series SET created_at = created_at - 86400000`); err != nil {
		t.Fatal(err)
	}
	if stored := send("ids", 10, 15); stored != 5 {
		t.Errorf("a day later %d points were stored", stored)
	}
}

// Retention keeps the points in the window and forgets the series that have none.
func TestMetricRetention(t *testing.T) {
	openMetrics(t)
	repo, now := NewOtelMetricRepository(), time.Now().UTC()
	var batch []models.OtelMetric
	add := func(name string, at time.Time) {
		batch = append(batch, models.OtelMetric{ServiceID: "app", MetricName: name, MetricType: "gauge", CreatedAt: at})
	}
	for i := range 2*retentionScan + 50 { // more than one batch of a series
		add("old", now.Add(-48*time.Hour-time.Duration(i)*time.Second))
		add("both", now.Add(-48*time.Hour-time.Duration(i)*time.Second))
	}
	add("both", now)
	for i := range 150 { // more series than one step looks at
		add(fmt.Sprintf("gone.%d", i), now.Add(-30*time.Hour))
	}
	add("new", now)
	if _, err := repo.CreateBatch(batch); err != nil {
		t.Fatal(err)
	}
	deleted, err := repo.DeleteOlderThan(context.Background(), now.Add(-24*time.Hour))
	if err != nil || deleted != int64(len(batch)-2) {
		t.Fatalf("deleted %d of %d, %v", deleted, len(batch), err)
	}
	names, err := repo.ListNames(&models.OtelMetricFilter{ServiceID: "app"})
	if err != nil || len(names) != 2 || countMetrics(t, `SELECT COUNT(*) FROM otel_metric_series`) != 2 {
		t.Fatalf("left %+v, %v", names, err)
	}
}

// A thinned answer keeps what a chart shows: peaks and lows of a gauge, the last value before every
// restart of a counter, and the newest point of each series.
func TestThinnedMetricQuery(t *testing.T) {
	openMetrics(t)
	repo, now := NewOtelMetricRepository(), time.Now().UTC().Truncate(time.Hour)
	from := now.Add(-24 * time.Hour)
	var batch []models.OtelMetric
	for i := 1; i <= 24*60; i++ {
		at := from.Add(time.Duration(i) * time.Minute)
		gauge := models.OtelMetric{ServiceID: "app", MetricName: "load", MetricType: "gauge", Value: float64(i % 7), CreatedAt: at}
		switch i {
		case 500:
			gauge.Value = 90
		case 900:
			gauge.Value = -90
		}
		counter := models.OtelMetric{ServiceID: "app", MetricName: "requests", MetricType: "sum", Temporality: 2, IsMonotonic: true, Value: float64(i), StartTimeUnixNano: 1, CreatedAt: at}
		if i > 703 {
			counter.Value, counter.StartTimeUnixNano = float64(i-703), 2
		}
		histogram := models.OtelMetric{ServiceID: "app", MetricName: "duration", MetricType: "histogram", Temporality: 2, Count: uint64(i), Value: 3, StartTimeUnixNano: 1, CreatedAt: at,
			BucketBounds: json.RawMessage(`[1,2]`), BucketCounts: json.RawMessage(fmt.Sprintf(`[0,%d,0]`, i))}
		batch = append(batch, gauge, counter, histogram)
	}
	if _, err := repo.CreateBatch(batch); err != nil {
		t.Fatal(err)
	}
	query := func(name string) (*models.OtelMetricQueryResult, []float64) {
		t.Helper()
		result, err := repo.Query(&models.OtelMetricFilter{ServiceID: "app", MetricName: name, From: from, To: now, MaxSamples: 144})
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Points) != 0 || len(result.Streams) != 1 || len(result.Samples) < 144 || len(result.Samples) > 2*145 || result.Samples[len(result.Samples)-1].At != now.Format("2006-01-02T15:04:05.000Z") {
			t.Fatalf("%s: %d points, %d streams, %d samples", name, len(result.Points), len(result.Streams), len(result.Samples))
		}
		var values []float64
		for _, s := range result.Samples {
			values = append(values, s.Value)
		}
		return result, values
	}
	if _, values := query("load"); slices.Max(values) != 90 || slices.Min(values) != -90 {
		t.Errorf("lost a peak: %v to %v", slices.Min(values), slices.Max(values))
	}
	if _, values := query("requests"); !slices.Contains(values, 703) || values[len(values)-1] != 24*60-703 {
		t.Errorf("counter lost its value before the restart, or ends at %v", values[len(values)-1])
	}
	result, _ := query("duration")
	if last := result.Samples[len(result.Samples)-1]; !slices.Equal(last.Buckets, []uint64{0, 24 * 60, 0}) || string(result.Streams[0].BucketBounds) != "[1,2]" {
		t.Errorf("last histogram = %+v of %s", last, result.Streams[0].BucketBounds)
	}
}
