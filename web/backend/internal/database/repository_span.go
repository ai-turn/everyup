package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// migrateV53 indexes spans the way the trace list reads them. Without it every
// trace listing scans the whole table, which is the one query that walks spans
// without already knowing a trace ID.
// Added: 2026-09-18
func migrateV53() error {
	for _, stmt := range []string{
		`CREATE INDEX IF NOT EXISTS idx_spans_agent_service_created ON spans(agent_id, service_name, created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_spans_service_created ON spans(service_id, created_at DESC)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}

// SpanRepository handles OpenTelemetry span persistence.
type SpanRepository struct{}

// NewSpanRepository creates a new span repository.
func NewSpanRepository() *SpanRepository {
	return &SpanRepository{}
}

// CreateBatch inserts spans and ignores duplicate trace_id/span_id pairs.
func (r *SpanRepository) CreateBatch(spans []models.Span) (int, error) {
	if len(spans) == 0 {
		return 0, nil
	}

	count := 0
	err := Transaction(func(tx *sql.Tx) error {
		stmt, err := tx.Prepare(`
			INSERT OR IGNORE INTO spans (
				service_id, agent_id, service_name, trace_id, span_id, parent_span_id,
				name, kind, start_unix_nano, end_unix_nano, duration_ms,
				status_code, status_message, attributes, events, links, resource, created_at
			)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`)
		if err != nil {
			return err
		}
		defer stmt.Close()

		for _, span := range spans {
			result, err := stmt.Exec(
				span.ServiceID, span.AgentID, span.ServiceName, span.TraceID, span.SpanID, span.ParentSpanID,
				span.Name, span.Kind, span.StartUnixNano, span.EndUnixNano, span.DurationMs,
				span.StatusCode, span.StatusMessage, span.Attributes, span.Events, span.Links, span.Resource, span.CreatedAt.UTC(),
			)
			if err != nil {
				return err
			}
			if affected, _ := result.RowsAffected(); affected > 0 {
				count++
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	for i := range spans {
		checkedTraffic.changed("spans", spans[i].ServiceID, spans[i].AgentID, spans[i].ServiceName, spans[i].CreatedAt)
	}
	return count, nil
}

// GetByTraceID returns spans that share the given trace ID, ordered by start
// time. Returns nil when none match.
func (r *SpanRepository) GetByTraceID(traceID string) ([]models.Span, error) {
	if traceID == "" {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, service_id, agent_id, service_name, trace_id, span_id, parent_span_id,
			name, kind, start_unix_nano, end_unix_nano, duration_ms,
			status_code, status_message, attributes, events, links, resource, created_at
		FROM spans WHERE trace_id = ?
		ORDER BY start_unix_nano ASC
	`, traceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var spans []models.Span
	for rows.Next() {
		var s models.Span
		var attributes, events, links, resource sql.NullString
		if err := rows.Scan(
			&s.ID, &s.ServiceID, &s.AgentID, &s.ServiceName, &s.TraceID, &s.SpanID, &s.ParentSpanID,
			&s.Name, &s.Kind, &s.StartUnixNano, &s.EndUnixNano, &s.DurationMs,
			&s.StatusCode, &s.StatusMessage, &attributes, &events, &links, &resource, &s.CreatedAt,
		); err != nil {
			return nil, err
		}
		if attributes.Valid {
			s.Attributes = []byte(attributes.String)
		}
		if events.Valid {
			s.Events = []byte(events.String)
		}
		if links.Valid {
			s.Links = []byte(links.String)
		}
		if resource.Valid {
			s.Resource = []byte(resource.String)
		}
		spans = append(spans, s)
	}
	return spans, nil
}

// DeleteOlderThan removes spans older than the cutoff. Captured request and
// response body events live on spans, so this is the body-capture retention path.
func (r *SpanRepository) DeleteOlderThan(ctx context.Context, cutoff time.Time) (int64, error) {
	return deleteTrafficBefore(ctx, "spans", cutoff)
}

// ListTraces collapses stored spans into one row per trace so traces can be
// found without already knowing an ID. This is the only discovery path for a
// trace the api_requests projection drops — that projection keeps HTTP SERVER
// spans carrying a method and status, so gRPC, message consumers and batch
// jobs are reachable here and nowhere else.
func (r *SpanRepository) ListTraces(f *models.TraceFilter) ([]models.TraceSummary, error) {
	scope := trafficScope{source: "spans", serviceID: f.ServiceID}
	if f.AgentID != "" {
		scope = trafficScope{source: "spans", agentID: f.AgentID, serviceName: f.ServiceName}
	}
	app, appArgs := scope.where()
	where, args := windowPart{from: f.From, to: f.To, toIncluded: true}.within(app, appArgs)

	// Aggregates, so these narrow groups rather than rows.
	having, havingArgs := " HAVING 1=1", []any{}
	if f.ErrorsOnly {
		having += " AND SUM(CASE WHEN status_code = 'ERROR' THEN 1 ELSE 0 END) > 0"
	}
	if f.MinDurationMs > 0 {
		having += " AND (MAX(end_unix_nano) - MIN(start_unix_nano)) / 1000000 >= ?"
		havingArgs = append(havingArgs, f.MinDurationMs)
	}

	order := " ORDER BY MIN(start_unix_nano) DESC"
	if f.SortBySlowest {
		order = " ORDER BY (MAX(end_unix_nano) - MIN(start_unix_nano)) DESC"
	}

	limit := f.Limit
	if limit <= 0 || limit > maxTraces {
		limit = 50
	}
	list := func(selection string, args ...[]any) ([]models.TraceSummary, error) {
		return listTraces(selection+" GROUP BY trace_id"+having+order, append(slices.Concat(args...), append(havingArgs, limit)...))
	}

	end := f.To
	if end.IsZero() {
		end = time.Now()
	}
	// The slots hold the slowest traces and the failed ones, but not the newest of some length.
	kept := !f.From.IsZero() && end.Sub(f.From) > slotMinWindow && (f.SortBySlowest || f.ErrorsOnly && f.MinDurationMs <= 0)
	// Grouping a day of a busy app takes seconds, and the newest traces are among the last minutes. So look
	// at a short stretch first and widen it until the page is full of traces that started within it: every
	// other trace started earlier. A span's created_at is its start.
	if !f.SortBySlowest {
		for back := 2 * time.Minute; back < 7*24*time.Hour && end.Add(-back).After(f.From); back *= 4 {
			if kept && back > slotMinWindow {
				break // errors are rare: the slots know them
			}
			since := end.Add(-back).UTC()
			// since is the only lower bound here: with two, SQLite may start from the earlier one.
			recent, recentArgs := windowPart{from: since, to: f.To, toIncluded: true}.within(app, appArgs)
			traces, err := list(" INDEXED BY idx_spans_trace WHERE "+where+" AND trace_id IN (SELECT trace_id FROM spans WHERE "+recent+")", args, recentArgs)
			if err != nil {
				return nil, err
			}
			if len(traces) == limit && !traces[limit-1].StartTime.Before(since) {
				return traces, nil
			}
		}
	}
	if kept {
		ids, err := leadingTraces(scope, f, limit)
		if err != nil {
			return nil, err
		}
		return list(" INDEXED BY idx_spans_trace WHERE "+where+" AND trace_id IN (SELECT value FROM json_each(?))", args, []any{ids})
	}
	return list(" WHERE "+where, args)
}

// listTraces reads the traces that selection, which follows FROM spans, groups. Its last argument is the limit.
func listTraces(selection string, args []any) ([]models.TraceSummary, error) {
	// The bare name/kind/service_name columns pair with MIN(start_unix_nano),
	// so they describe the trace's earliest span (SQLite min/max bare columns).
	rows, err := Reader.Query(`
		SELECT trace_id,
			name,
			kind,
			COALESCE(service_name, ''),
			MIN(start_unix_nano) AS start_nano,
			MAX(end_unix_nano) AS end_nano,
			COUNT(*),
			SUM(CASE WHEN status_code = 'ERROR' THEN 1 ELSE 0 END)
		FROM spans`+selection+`
		LIMIT ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var traces []models.TraceSummary
	for rows.Next() {
		var t models.TraceSummary
		var startNano, endNano uint64
		if err := rows.Scan(&t.TraceID, &t.Name, &t.Kind, &t.ServiceName,
			&startNano, &endNano, &t.SpanCount, &t.ErrorCount); err != nil {
			return nil, err
		}
		t.StartTime = time.Unix(0, int64(startNano)).UTC()
		// An in-flight span stores end 0, which would read as a negative span.
		if endNano > startNano {
			t.DurationMs = int((endNano - startNano) / uint64(time.Millisecond))
		}
		traces = append(traces, t)
	}
	return traces, rows.Err()
}

// StripBodyCaptures removes captured request/response body events from spans
// older than the cutoff, leaving the spans themselves in place. Body payloads
// are the expensive, sensitive part of a span; the trace structure is not, so
// the two age out on separate windows.
func (r *SpanRepository) StripBodyCaptures(ctx context.Context, cutoff time.Time) (int64, error) {
	return walkIDs(ctx, "spans", func(tx *sql.Tx, from, to int64) (int64, int64, error) {
		// events is written from json.RawMessage, so SQLite stores it as a BLOB and
		// a bare LIKE never matches; the CAST is what makes the prefilter work.
		rows, err := tx.Query(
			`SELECT id, events FROM spans
			 WHERE id >= ? AND id < ? AND created_at < ? AND CAST(events AS TEXT) LIKE '%body_masked%'
			 ORDER BY id LIMIT ?`, from, to, cutoff.UTC(), retentionBatch)
		if err != nil {
			return 0, from, err
		}
		// Read fully before writing: the write needs the connection the rows hold.
		updates := map[int64]string{}
		read := 0
		var lastID int64
		for rows.Next() {
			var raw sql.NullString
			if err := rows.Scan(&lastID, &raw); err != nil {
				rows.Close()
				return 0, from, err
			}
			read++
			if kept, ok := withoutBodies(raw.String); ok {
				updates[lastID] = kept
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return 0, from, err
		}
		if read == retentionBatch {
			to = lastID + 1
		}
		for id, events := range updates {
			if _, err := tx.Exec(`UPDATE spans SET events = ? WHERE id = ?`, events, id); err != nil {
				return 0, from, err
			}
		}
		return int64(len(updates)), to, nil
	})
}

// withoutBodies drops the captured body events from a span's events JSON; false when there are none.
func withoutBodies(raw string) (string, bool) {
	var events []map[string]interface{}
	if json.Unmarshal([]byte(raw), &events) != nil {
		return "", false
	}
	kept := make([]map[string]interface{}, 0, len(events))
	for _, event := range events {
		name, _ := event["name"].(string)
		if !models.CapturedBodyEventNames[name] {
			kept = append(kept, event)
		}
	}
	if len(kept) == len(events) {
		return "", false
	}
	encoded, err := json.Marshal(kept)
	return string(encoded), err == nil
}
