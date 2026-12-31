package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// migrateV96 stores what repeats in every metric point once: otel_metric_series holds a series' app, name,
// attributes and histogram bounds, otel_metric_points its measurements, in the order charts read them.
// MoveMetrics fills them from otel_metrics after the start, and drops that table.
// Added: 2027-01-01
func migrateV96() error {
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS otel_metric_series (
			id            INTEGER PRIMARY KEY,
			hash          BLOB NOT NULL UNIQUE, -- of what tells the series apart (seriesHash)
			service_id    TEXT NOT NULL,
			agent_id      TEXT NOT NULL,
			service_name  TEXT NOT NULL,
			metric_name   TEXT NOT NULL,
			metric_type   TEXT NOT NULL,
			unit          TEXT NOT NULL,
			description   TEXT NOT NULL,
			attributes    TEXT NOT NULL,
			stream_key    TEXT NOT NULL,
			stream_label  TEXT NOT NULL,
			temporality   INTEGER NOT NULL,
			is_monotonic  INTEGER NOT NULL,
			bucket_bounds TEXT NOT NULL, -- JSON, '' without buckets
			resource      TEXT NOT NULL,
			scope         TEXT NOT NULL,
			created_at    INTEGER NOT NULL -- unix ms
		)`,
		`CREATE INDEX IF NOT EXISTS idx_otel_metric_series_direct ON otel_metric_series(service_id, metric_name) WHERE service_id != ''`,
		`CREATE INDEX IF NOT EXISTS idx_otel_metric_series_agent ON otel_metric_series(agent_id, service_name, metric_name) WHERE agent_id != ''`,
		`CREATE TABLE IF NOT EXISTS otel_metric_points (
			series_id     INTEGER NOT NULL,
			at            INTEGER NOT NULL, -- unix ns
			value         REAL NOT NULL,
			count         INTEGER NOT NULL,
			total         REAL NOT NULL,
			start_at      INTEGER NOT NULL, -- unix ns, 0 unknown
			delay         INTEGER,          -- ms from at until it was received, NULL unknown
			bucket_counts BLOB,             -- varints
			exemplars     TEXT,
			PRIMARY KEY (series_id, at)
		) WITHOUT ROWID`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	// migrateV37 makes the old table again at every start.
	var left bool
	if err := DB.QueryRow(`SELECT EXISTS(SELECT 1 FROM otel_metrics)`).Scan(&left); err != nil || left {
		return err
	}
	_, err := DB.Exec(`DROP TABLE otel_metrics`)
	return err
}

// metricMove is how far MoveMetrics got. It is written together with the points it stands for.
type metricMove struct {
	Last  int64 `json:"last"`  // the newest id when the move began
	Next  int64 `json:"next"`  // ids up to here are left
	Moved int64 `json:"moved"` // points that are in the new table, also those that were there already
}

const metricMoveKey = "metric_move"

var metricMoveBatch = 500 // a variable for tests

// MoveMetrics moves the points an older version stored into the tables of migrateV96, newest first so that
// the charts fill from the right, and rests as long as it works: ingest shares the connection. Stopped
// halfway it goes on at the next start, and a point that is there already is not stored twice. The old table
// goes only when all of its points were moved.
func MoveMetrics(ctx context.Context) {
	start := time.Now()
	moved, err := moveMetrics(ctx)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("Failed to move the stored metrics, will go on at the next start: %v", err)
		}
	} else if moved > 0 {
		log.Printf("Moved %d stored metric points in %s", moved, time.Since(start).Round(time.Second))
	}
}

func moveMetrics(ctx context.Context) (int64, error) {
	var left bool
	if err := DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'otel_metrics')`).Scan(&left); err != nil || !left {
		return 0, err
	}
	var last sql.NullInt64
	if err := DB.QueryRowContext(ctx, `SELECT MAX(id) FROM otel_metrics`).Scan(&last); err != nil {
		return 0, err
	}
	var state metricMove
	var stored string
	if err := DB.QueryRowContext(ctx, `SELECT value FROM app_settings WHERE key = ?`, metricMoveKey).Scan(&stored); err != nil && err != sql.ErrNoRows {
		return 0, err
	}
	// Newer ids than at the beginning come from an older version that ran in between.
	if json.Unmarshal([]byte(stored), &state) != nil || state.Last != last.Int64 {
		state = metricMove{Last: last.Int64, Next: last.Int64}
	}
	if _, err := pace(ctx, 1, func(tx *sql.Tx) (int64, bool, error) {
		rows, next, err := oldMetrics(tx, state.Next)
		if err != nil || len(rows) == 0 {
			return 0, err == nil, err
		}
		if _, err := storeMetrics(tx, rows, true); err != nil {
			return 0, false, err
		}
		after := metricMove{Last: state.Last, Next: next, Moved: state.Moved + int64(len(rows))}
		encoded, err := json.Marshal(after)
		if err != nil {
			return 0, false, err
		}
		if _, err := tx.Exec(`INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)`, metricMoveKey, string(encoded)); err != nil {
			return 0, false, err
		}
		state = after
		return int64(len(rows)), false, nil
	}); err != nil {
		return state.Moved, err
	}
	var count int64
	if err := Reader.QueryRowContext(ctx, `SELECT COUNT(*) FROM otel_metrics`).Scan(&count); err != nil {
		return state.Moved, err
	}
	if count > state.Moved { // fewer when an app was deleted meanwhile
		_, err := DB.Exec(`DELETE FROM app_settings WHERE key = ?`, metricMoveKey)
		return state.Moved, errors.Join(fmt.Errorf("%d points moved of %d", state.Moved, count), err)
	}
	// One at a time, so that ingest gets its turn in between.
	for _, statement := range []string{
		`DROP INDEX IF EXISTS idx_otel_metrics_agent_service`,
		`DROP INDEX IF EXISTS idx_otel_metrics_service`,
		`DROP INDEX IF EXISTS idx_otel_metrics_created`,
		`DROP INDEX IF EXISTS idx_otel_metric_health_direct`,
		`DROP INDEX IF EXISTS idx_otel_metric_health_agent`,
		`DROP TABLE otel_metrics`,
		`DELETE FROM app_settings WHERE key = '` + metricMoveKey + `'`,
	} {
		began := time.Now()
		if _, err := DB.ExecContext(ctx, statement); err != nil {
			return state.Moved, err
		}
		time.Sleep(time.Since(began))
	}
	return state.Moved, nil
}

// oldMetrics reads the newest rows up to id next, and returns the id to go on from. A time that cannot be
// read would stop the move for good, so it is an error.
func oldMetrics(tx *sql.Tx, next int64) ([]models.OtelMetric, int64, error) {
	rows, err := tx.Query(`SELECT id, service_id, agent_id, service_name, metric_name, metric_type, unit, COALESCE(attributes, ''), value, count, total, created_at,
			bucket_bounds, bucket_counts, temporality, exemplars, start_time_unix_nano, is_monotonic, stream_key, stream_label, received_at, description, resource, scope
		FROM otel_metrics WHERE id <= ? ORDER BY id DESC LIMIT ?`, next, metricMoveBatch)
	if err != nil {
		return nil, next, err
	}
	defer rows.Close()
	var out []models.OtelMetric
	for rows.Next() {
		var m models.OtelMetric
		var received, start int64
		var attributes, bounds, counts, exemplars, resource, scope string
		if err := rows.Scan(&m.ID, &m.ServiceID, &m.AgentID, &m.ServiceName, &m.MetricName, &m.MetricType, &m.Unit, &attributes, &m.Value, &m.Count, &m.Total, &m.CreatedAt,
			&bounds, &counts, &m.Temporality, &exemplars, &start, &m.IsMonotonic, &m.StreamKey, &m.StreamLabel, &received, &m.Description, &resource, &scope); err != nil {
			return nil, next, err
		}
		m.ReceivedAt, m.StartTimeUnixNano = receiptTime(received), uint64(start)
		m.Attributes, m.BucketBounds, m.BucketCounts, m.Exemplars = json.RawMessage(attributes), json.RawMessage(bounds), json.RawMessage(counts), json.RawMessage(exemplars)
		m.Resource, m.Scope = json.RawMessage(resource), json.RawMessage(scope)
		next = m.ID - 1
		out = append(out, m)
	}
	return out, next, rows.Err()
}

// deleteUnmovedMetrics deletes what MoveMetrics has not moved yet of an app that is deleted.
func deleteUnmovedMetrics(tx *sql.Tx, serviceID string) error {
	var left bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'otel_metrics')`).Scan(&left); err != nil || !left {
		return err
	}
	_, err := tx.Exec(`DELETE FROM otel_metrics WHERE service_id = ?`, serviceID)
	return err
}
