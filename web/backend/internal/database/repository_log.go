package database

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// LogRepository handles log data operations
type LogRepository struct{}

// NewLogRepository creates a new log repository
func NewLogRepository() *LogRepository {
	return &LogRepository{}
}

// Create creates a new log entry
func (r *LogRepository) Create(l *models.Log) error {
	return r.CreateBatch([]*models.Log{l})
}

// CreateBatch stores an OTLP request atomically so a failed insert can be retried.
func (r *LogRepository) CreateBatch(logs []*models.Log) error {
	if len(logs) == 0 {
		return nil
	}
	if err := Transaction(func(tx *sql.Tx) error {
		for _, entry := range logs {
			if err := insertLog(tx, entry); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	for _, entry := range logs {
		checkedTraffic.changed("logs", entry.ServiceID, entry.AgentID, entry.ServiceName, entry.CreatedAt)
	}
	return nil
}

func insertLog(db *sql.Tx, l *models.Log) error {
	if l.Source == "" {
		l.Source = models.LogSourceInternal
	}

	result, err := db.Exec(`
		INSERT INTO logs (
			service_id, agent_id, service_name, level, message, metadata, source, fingerprint, created_at,
			trace_id, span_id, severity_number, observed_at, resource, attributes
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, l.ServiceID, l.AgentID, l.ServiceName, l.Level, l.Message, l.Metadata, l.Source, l.Fingerprint, l.CreatedAt.UTC(),
		l.TraceID, l.SpanID, l.SeverityNumber, l.ObservedAt, l.Resource, l.Attributes)
	if err != nil {
		return err
	}

	id, _ := result.LastInsertId()
	l.ID = id
	return nil
}

// GetAll returns logs with optional filters
func (r *LogRepository) GetAll(filter models.LogFilter) ([]models.Log, int, error) {
	ctx, cancel := logTime(filter)
	defer cancel()
	logs, total, err := listLogs(ctx, filter)
	return logs, total, inTime(ctx, err)
}

// logTime is the context of a query with the filter. It ends at the filter's deadline.
func logTime(filter models.LogFilter) (context.Context, context.CancelFunc) {
	if filter.Deadline.IsZero() {
		return context.Background(), func() {}
	}
	return context.WithDeadline(context.Background(), filter.Deadline)
}

func listLogs(ctx context.Context, filter models.LogFilter) ([]models.Log, int, error) {
	scopes, listed, err := logScopes(ctx, filter)
	if err != nil {
		return nil, 0, err
	}
	// Without another condition than a level, the logs are counted in the kept slots.
	total, page, offset, err := keptPageWindow(scopes, listed, countLogs, func(p *logPiece) (n int) {
		for level, of := range *p {
			if filter.Level == "" || level == filter.Level {
				n += of
			}
		}
		return n
	}, filter.From, filter.To, filter.Offset, filter.Limit)
	if err != nil || total == 0 {
		return nil, 0, err
	}
	where, args := pageRows(listed, page, offset, filter.Limit)
	// Older logs have no service_name of their own; theirs is the name of the service they belong to.
	query := `SELECT id, service_id, agent_id, COALESCE(NULLIF(service_name, ''), (SELECT name FROM services WHERE id = logs.service_id), service_id, ''), level,
		message, metadata, source, fingerprint, trace_id, span_id,
		severity_number, observed_at, resource, attributes, created_at
		FROM logs WHERE ` + where

	rows, err := Reader.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var logs []models.Log
	for rows.Next() {
		var l models.Log
		var serviceID, agentID, serviceName, metadata, source, fingerprint, traceID, spanID, resource, attributes sql.NullString
		var observedAt sql.NullTime
		if err := rows.Scan(
			&l.ID, &serviceID, &agentID, &serviceName, &l.Level, &l.Message, &metadata,
			&source, &fingerprint, &traceID, &spanID, &l.SeverityNumber,
			&observedAt, &resource, &attributes, &l.CreatedAt,
		); err != nil {
			return nil, 0, err
		}
		if serviceID.Valid {
			l.ServiceID = serviceID.String
		}
		if agentID.Valid {
			l.AgentID = agentID.String
		}
		if serviceName.Valid {
			l.ServiceName = serviceName.String
		}
		if metadata.Valid {
			l.Metadata = json.RawMessage(metadata.String)
		}
		if source.Valid {
			l.Source = source.String
		}
		if fingerprint.Valid {
			l.Fingerprint = fingerprint.String
		}
		if traceID.Valid {
			l.TraceID = traceID.String
		}
		if spanID.Valid {
			l.SpanID = spanID.String
		}
		if observedAt.Valid {
			l.ObservedAt = &observedAt.Time
		}
		if resource.Valid {
			l.Resource = json.RawMessage(resource.String)
		}
		if attributes.Valid {
			l.Attributes = json.RawMessage(attributes.String)
		}
		logs = append(logs, l)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	rows.Close() // the next query may need the same connection
	if err := attachLinkedRequests(logs); err != nil {
		return nil, 0, err
	}
	return logs, total, nil
}

// logScopes is whose logs the filter asks for, with its other conditions except the time as the narrowing:
// listed has all of them, scopes all but the level, which is counted apart in the kept slots.
func logScopes(ctx context.Context, filter models.LogFilter) (scopes, listed []trafficScope, err error) {
	scope := trafficScope{source: "logs", serviceID: filter.ServiceID, agentID: filter.AgentID}
	if !filter.Deadline.IsZero() {
		scope.ctx = ctx
	}
	narrow := func(clause string, args ...any) {
		scope.narrow += clause
		scope.narrowArgs = append(scope.narrowArgs, args...)
	}
	if filter.AgentID != "" {
		scope.serviceName = filter.ServiceName
	} else if filter.ServiceName != "" {
		narrow(` AND (service_name = ? OR (COALESCE(service_name, '') = '' AND service_id IN (SELECT id FROM services WHERE name = ?)))`,
			filter.ServiceName, filter.ServiceName)
	}
	if filter.Search != "" {
		narrow(" AND message LIKE ?", "%"+filter.Search+"%")
	}
	if path, ok := attributePath(filter.AttrKey); ok {
		narrow(attributeClause, path, filter.AttrValue)
	}
	if filter.TraceID != "" {
		narrow(" AND trace_id = ?", filter.TraceID)
	}
	if filter.Fingerprint != "" {
		narrow(" AND fingerprint = ?", filter.Fingerprint)
	}
	scope.selective = filter.TraceID != "" || filter.Fingerprint != ""
	scopes = []trafficScope{scope}
	if filter.ServerID != "" {
		if scopes, err = serverScopes(filter.ServerID, scope); err != nil {
			return nil, nil, err
		}
		if scope.selective {
			// A fingerprint is one app's or container's own (see LogFingerprint), a trace may cross several.
			if scopes, err = scopesWith(scopes, scope, filter.Fingerprint != ""); err != nil {
				return nil, nil, err
			}
		}
	}
	listed = scopes
	if filter.Level != "" {
		listed = slices.Clone(scopes)
		for i := range listed {
			listed[i].narrow += " AND level = ?"
			listed[i].narrowArgs = append(slices.Clone(listed[i].narrowArgs), filter.Level)
		}
	}
	return scopes, listed, nil
}

// Histogram buckets per-level log counts over the filter window for the volume chart.
func (r *LogRepository) Histogram(filter models.LogFilter, bucket time.Duration) ([]models.LogHistogramBucket, error) {
	buckets, _, err := r.TargetHistogram(filter, bucket)
	return buckets, err
}

// TargetHistogram is Histogram with the same logs also counted for each app and container, most errors and
// warnings first. Those without any are left out.
func (r *LogRepository) TargetHistogram(filter models.LogFilter, bucket time.Duration) ([]models.LogHistogramBucket, []models.LogTargetCount, error) {
	ctx, cancel := logTime(filter)
	defer cancel()
	scopes, _, err := logScopes(ctx, filter)
	if err != nil {
		return nil, nil, err
	}
	out, targets := []models.LogHistogramBucket{}, make([]models.LogTargetCount, len(scopes))
	// Kept slots hold every level, so one level is picked from them instead of counted again.
	err = walkTraffic(scopes, filter.From, filter.To, bucket, countLogs, func(at time.Time, pieces []counted[logPiece]) {
		b := models.LogHistogramBucket{Time: at}
		total := 0
		for _, p := range pieces {
			target := &targets[p.of]
			for level, n := range p.piece {
				if filter.Level != "" && level != filter.Level {
					continue
				}
				addLogLevel(&b, level, n)
				total += n
				target.Count += n
				switch level {
				case models.LogLevelError:
					target.Error += n
					target.Errors = addAt(target.Errors, len(out), n)
				case models.LogLevelWarn:
					target.Warn += n
					target.Warns = addAt(target.Warns, len(out), n)
				}
			}
		}
		if total > 0 {
			out = append(out, b)
		}
	})
	if err = inTime(ctx, err); err != nil {
		return nil, nil, err
	}
	for i := range targets {
		targets[i].TrafficTarget = scopes[i].target()
		targets[i].Errors, targets[i].Warns = padded(targets[i].Errors, len(out)), padded(targets[i].Warns, len(out))
	}
	targets = slices.DeleteFunc(targets, func(t models.LogTargetCount) bool { return t.Count == 0 })
	slices.SortStableFunc(targets, func(a, b models.LogTargetCount) int {
		return cmp.Or(cmp.Compare(b.Error, a.Error), cmp.Compare(b.Warn, a.Warn), cmp.Compare(b.Count, a.Count))
	})
	return out, targets, nil
}

// addAt adds n to the series' bucket i, its last one or a later one.
func addAt(series []int, i, n int) []int {
	if len(series) <= i {
		series = padded(series, i+1)
	}
	series[i] += n
	return series
}

// attachLinkedRequests decorates logs with the earliest api_request of the same
// trace, taken from the log's own app or container when it has one: a trace that
// crosses containers holds a request per container. Runs as a separate query
// AFTER rows are closed so it can't deadlock the single SQLite connection. Logs
// without trace_id are skipped.
func attachLinkedRequests(logs []models.Log) error {
	// The scope is the service_id, or the agent_id for agent-ingested logs.
	type key struct{ scope, service, trace string }
	logScope := func(l models.Log) string {
		if l.ServiceID != "" {
			return l.ServiceID
		}
		return l.AgentID
	}
	traceIDs := map[string]struct{}{}
	for _, l := range logs {
		if l.TraceID != "" && logScope(l) != "" {
			traceIDs[l.TraceID] = struct{}{}
		}
	}
	if len(traceIDs) == 0 {
		return nil
	}

	placeholders := make([]string, 0, len(traceIDs))
	args := make([]interface{}, 0, len(traceIDs))
	for id := range traceIDs {
		placeholders = append(placeholders, "?")
		args = append(args, id)
	}

	// Earliest row per (service_id, agent_id, service_name, trace_id).
	q := `
		SELECT service_id, agent_id, COALESCE(service_name, ''), trace_id, id, method, path,
		       COALESCE(NULLIF(path_template, ''), path), status_code, is_error
		FROM (
			SELECT service_id, agent_id, service_name, trace_id, id, method, path, path_template, status_code, is_error, created_at,
			       ROW_NUMBER() OVER (PARTITION BY service_id, agent_id, service_name, trace_id ORDER BY created_at, id) AS nth
			FROM api_requests
			WHERE trace_id IN (` + strings.Join(placeholders, ",") + `)
		)
		WHERE nth = 1
		ORDER BY created_at, id
	`
	rows, err := DB.Query(q, args...)
	if err != nil {
		return err
	}
	defer rows.Close()

	// The empty service holds the earliest request of the whole trace.
	byKey := map[key]*models.LinkedRequest{}
	for rows.Next() {
		var scope, agent, service, trace string
		var r models.LinkedRequest
		var isErr int
		if err := rows.Scan(&scope, &agent, &service, &trace, &r.ID, &r.Method, &r.Path, &r.PathTemplate, &r.StatusCode, &isErr); err != nil {
			return err
		}
		if scope == "" {
			scope = agent
		}
		r.IsError = isErr == 1
		for _, k := range []key{{scope, service, trace}, {scope, "", trace}} {
			if _, dup := byKey[k]; !dup {
				byKey[k] = &r
			}
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}

	for i, l := range logs {
		r := byKey[key{logScope(l), l.ServiceName, l.TraceID}]
		if r == nil {
			r = byKey[key{logScope(l), "", l.TraceID}]
		}
		logs[i].LinkedRequest = r
	}
	return nil
}

// attributeClause matches one stored attribute. The value is compared as text
// so a numeric attribute (http.status_code=500) matches the string the caller
// sends; a row with no attributes yields NULL and drops out, as it should.
const attributeClause = ` AND CAST(json_extract(attributes, ?) AS TEXT) = ?`

// attributePath builds the JSON path for one attribute key. Keys are dotted
// (http.route), so the segment must be quoted or SQLite reads it as a nested
// path. A key carrying a double quote cannot be expressed and is refused.
func attributePath(key string) (string, bool) {
	if key == "" || strings.Contains(key, `"`) {
		return "", false
	}
	return `$."` + key + `"`, true
}

// GetByTraceID returns logs that share the given OTel trace ID, ordered by
// creation time. Returns nil with no error when none match.
func (r *LogRepository) GetByTraceID(traceID string) ([]models.Log, error) {
	if traceID == "" {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT l.id, l.service_id, COALESCE(NULLIF(l.service_name, ''), s.name, l.service_id, ''), l.level,
			l.message, l.metadata, l.source, l.fingerprint, l.trace_id, l.span_id,
			l.severity_number, l.observed_at, l.resource, l.attributes, l.created_at
		FROM logs l LEFT JOIN services s ON s.id = l.service_id
		WHERE l.trace_id = ?
		ORDER BY l.created_at ASC
	`, traceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var logs []models.Log
	for rows.Next() {
		var l models.Log
		var serviceID, serviceName, metadata, source, fingerprint, traceCol, spanID, resource, attributes sql.NullString
		var observedAt sql.NullTime
		if err := rows.Scan(
			&l.ID, &serviceID, &serviceName, &l.Level, &l.Message, &metadata,
			&source, &fingerprint, &traceCol, &spanID, &l.SeverityNumber,
			&observedAt, &resource, &attributes, &l.CreatedAt,
		); err != nil {
			return nil, err
		}
		l.ServiceID = serviceID.String
		l.ServiceName = serviceName.String
		if metadata.Valid {
			l.Metadata = json.RawMessage(metadata.String)
		}
		l.Source = source.String
		l.Fingerprint = fingerprint.String
		l.TraceID = traceCol.String
		l.SpanID = spanID.String
		if observedAt.Valid {
			l.ObservedAt = &observedAt.Time
		}
		if resource.Valid {
			l.Resource = json.RawMessage(resource.String)
		}
		if attributes.Valid {
			l.Attributes = json.RawMessage(attributes.String)
		}
		logs = append(logs, l)
	}
	return logs, nil
}

// DeleteOld deletes logs older than the specified duration
func (r *LogRepository) DeleteOld(ctx context.Context, retention time.Duration) (int64, error) {
	cutoff := time.Now().UTC().Add(-retention)
	return deleteTrafficBefore(ctx, "logs", cutoff)
}
