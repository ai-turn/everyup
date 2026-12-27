package database

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// ApiRequestRepository handles captured HTTP request metadata operations.
type ApiRequestRepository struct{}

// NewApiRequestRepository creates a new ApiRequestRepository.
func NewApiRequestRepository() *ApiRequestRepository {
	return &ApiRequestRepository{}
}

func scanApiRequest(
	id *int64,
	serviceID, agentID, requestID, method, path, pathTemplate *string,
	statusCode, durationMs *int,
	serviceName, traceID, spanID, route, clientIP, errStr *sql.NullString,
	isError *int,
	createdAt *time.Time,
) models.ApiRequest {
	req := models.ApiRequest{
		ID:           *id,
		ServiceID:    *serviceID,
		AgentID:      *agentID,
		RequestID:    *requestID,
		Method:       *method,
		Path:         *path,
		PathTemplate: *pathTemplate,
		StatusCode:   *statusCode,
		DurationMs:   *durationMs,
		IsError:      *isError == 1,
		CreatedAt:    *createdAt,
	}
	if serviceName.Valid {
		req.ServiceName = serviceName.String
	}
	if traceID.Valid {
		req.TraceID = traceID.String
	}
	if spanID.Valid {
		req.SpanID = spanID.String
	}
	if route.Valid {
		req.Route = route.String
	}
	if clientIP.Valid {
		req.ClientIP = clientIP.String
	}
	if errStr.Valid {
		req.Error = errStr.String
	}
	return req
}

// Create inserts a new ApiRequest and sets req.ID from the auto-incremented row ID.
func (r *ApiRequestRepository) Create(req *models.ApiRequest) error {
	result, err := DB.Exec(`
		INSERT INTO api_requests
			(service_id, agent_id, request_id, method, path, path_template,
			 status_code, duration_ms, client_ip,
			 error, is_error, created_at, trace_id, span_id, route, service_name)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		req.ServiceID, req.AgentID, req.RequestID, req.Method, req.Path, req.PathTemplate,
		req.StatusCode, req.DurationMs, req.ClientIP,
		req.Error, boolToInt(req.IsError), req.CreatedAt,
		req.TraceID, req.SpanID, req.Route, req.ServiceName,
	)
	if err != nil {
		return err
	}
	id, _ := result.LastInsertId()
	req.ID = id
	return nil
}

// CreateBatch inserts multiple ApiRequests in a single transaction and returns the ones it stored.
// A request whose trace and span ID are stored already is left out: a sender that did not get the
// answer in time sends the same requests again. The check belongs in this transaction: before it, the
// first copy may still be on its way in. Requests without the IDs cannot be told apart and are all stored.
func (r *ApiRequestRepository) CreateBatch(reqs []models.ApiRequest) (stored []models.ApiRequest, err error) {
	if len(reqs) == 0 {
		return nil, nil
	}

	err = Transaction(func(tx *sql.Tx) error {
		stmt, err := tx.Prepare(`
			INSERT INTO api_requests
				(service_id, agent_id, request_id, method, path, path_template,
				 status_code, duration_ms, client_ip,
				 error, is_error, created_at, trace_id, span_id, route, service_name)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`)
		if err != nil {
			return err
		}
		defer stmt.Close()
		// INSERT ... WHERE NOT EXISTS would build a temporary table for every row, which is several times slower.
		known, err := tx.Prepare(`SELECT EXISTS (SELECT 1 FROM api_requests WHERE span_id = ? AND trace_id = ?)`)
		if err != nil {
			return err
		}
		defer known.Close()

		for _, req := range reqs {
			if req.TraceID != "" && req.SpanID != "" {
				var again bool
				if err := known.QueryRow(req.SpanID, req.TraceID).Scan(&again); err != nil {
					return err
				}
				if again {
					continue
				}
			}
			_, err := stmt.Exec(
				req.ServiceID, req.AgentID, req.RequestID, req.Method, req.Path, req.PathTemplate,
				req.StatusCode, req.DurationMs, req.ClientIP,
				req.Error, boolToInt(req.IsError), req.CreatedAt,
				req.TraceID, req.SpanID, req.Route, req.ServiceName,
			)
			if err != nil {
				return err
			}
			stored = append(stored, req)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return stored, nil
}

// GetByID returns the ApiRequest with the given ID.
// Returns nil, nil if not found.
func (r *ApiRequestRepository) GetByID(id int64) (*models.ApiRequest, error) {
	var (
		statusCode, durationMs                                    int
		isError                                                   int
		rid64                                                     int64
		serviceID, agentID, requestID, method, path, pathTemplate string
		serviceName, traceID, spanID, route, clientIP, errStr     sql.NullString
		createdAt                                                 time.Time
	)

	err := DB.QueryRow(`
		SELECT id, service_id, agent_id, request_id, method, path, path_template,
		       status_code, duration_ms, client_ip,
		       error, is_error, created_at, trace_id, span_id, route, service_name
		FROM api_requests WHERE id = ?
	`, id).Scan(
		&rid64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
		&statusCode, &durationMs, &clientIP,
		&errStr, &isError, &createdAt, &traceID, &spanID, &route, &serviceName,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	req := scanApiRequest(
		&rid64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
		&statusCode, &durationMs, &serviceName, &traceID, &spanID, &route, &clientIP, &errStr, &isError, &createdAt,
	)
	return &req, nil
}

// GetByTraceID returns ApiRequest projections that share the given trace ID,
// ordered by creation time. Returns nil when none match.
func (r *ApiRequestRepository) GetByTraceID(traceID string) ([]models.ApiRequest, error) {
	if traceID == "" {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, service_id, agent_id, request_id, method, path, path_template,
		       status_code, duration_ms, client_ip,
		       error, is_error, created_at, trace_id, span_id, route, service_name
		FROM api_requests WHERE trace_id = ?
		ORDER BY created_at ASC
	`, traceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.ApiRequest
	for rows.Next() {
		var (
			statusCode, durationMs                                    int
			isError                                                   int
			rid64                                                     int64
			serviceID, agentID, requestID, method, path, pathTemplate string
			serviceName, traceCol, spanID, route, clientIP, errStr    sql.NullString
			createdAt                                                 time.Time
		)
		if err := rows.Scan(
			&rid64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
			&statusCode, &durationMs, &clientIP,
			&errStr, &isError, &createdAt, &traceCol, &spanID, &route, &serviceName,
		); err != nil {
			return nil, err
		}
		out = append(out, scanApiRequest(
			&rid64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
			&statusCode, &durationMs, &serviceName, &traceCol, &spanID, &route, &clientIP, &errStr, &isError, &createdAt,
		))
	}
	return out, nil
}

// List returns a paginated, filtered list of ApiRequests and the total count.
// f.ServiceID is always applied. Other filters are optional (zero-value = skip).
func (r *ApiRequestRepository) List(f *models.ApiRequestFilter) ([]models.ApiRequest, int, error) {
	if f == nil {
		f = &models.ApiRequestFilter{}
	}

	where := "1=1"
	args := []interface{}{}

	if f.ServiceID != "" {
		where += " AND service_id = ?"
		args = append(args, f.ServiceID)
	}
	if f.AgentID != "" {
		where += " AND agent_id = ?"
		args = append(args, f.AgentID)
	}
	if f.ServiceName != "" {
		where += " AND service_name = ?"
		args = append(args, f.ServiceName)
	}

	if f.TraceID != "" {
		where += " AND trace_id = ?"
		args = append(args, f.TraceID)
	}
	if f.ErrorsOnly {
		where += " AND is_error = 1"
	}
	if f.MinStatus > 0 && f.MaxStatus > 0 {
		where += " AND status_code BETWEEN ? AND ?"
		args = append(args, f.MinStatus, f.MaxStatus)
	} else if f.MinStatus > 0 {
		where += " AND status_code >= ?"
		args = append(args, f.MinStatus)
	} else if f.MaxStatus > 0 {
		where += " AND status_code <= ?"
		args = append(args, f.MaxStatus)
	}
	if f.PathPrefix != "" {
		where += " AND path LIKE ?"
		args = append(args, f.PathPrefix+"%")
	}
	if f.PathTemplate != "" {
		where += " AND COALESCE(NULLIF(path_template,''), path) = ?"
		args = append(args, f.PathTemplate)
	}
	if f.Search != "" {
		// Search is a path substring. Error-group messages use exact equality below.
		where += " AND path LIKE ?"
		args = append(args, "%"+f.Search+"%")
	}
	if f.ErrorMessage != nil {
		where += " AND COALESCE(error, '') = ? AND (is_error = 1 OR status_code >= 400)"
		args = append(args, *f.ErrorMessage)
	}
	if !f.From.IsZero() {
		where += " AND created_at >= ?"
		args = append(args, f.From)
	}
	if !f.To.IsZero() {
		where += " AND created_at <= ?"
		args = append(args, f.To)
	}
	if len(f.Methods) > 0 {
		placeholders := make([]string, len(f.Methods))
		for i, m := range f.Methods {
			placeholders[i] = "?"
			args = append(args, m)
		}
		where += " AND method IN (" + strings.Join(placeholders, ",") + ")"
	}

	var total int
	if err := DB.QueryRow("SELECT COUNT(*) FROM api_requests WHERE "+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	limit := f.Limit
	if limit <= 0 {
		limit = 200
	}
	dataQuery := "SELECT id, service_id, agent_id, request_id, method, path, path_template," +
		" status_code, duration_ms, client_ip," +
		" error, is_error, created_at, trace_id, span_id, route, service_name" +
		" FROM api_requests WHERE " + where +
		" ORDER BY created_at DESC LIMIT ?"
	dataArgs := append(args, limit)
	if f.Offset > 0 {
		dataQuery += " OFFSET ?"
		dataArgs = append(dataArgs, f.Offset)
	}

	rows, err := DB.Query(dataQuery, dataArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var items []models.ApiRequest
	for rows.Next() {
		var (
			statusCode, durationMs                                    int
			id64                                                      int64
			isError                                                   int
			serviceID, agentID, requestID, method, path, pathTemplate string
			serviceName, traceID, spanID, route, clientIP, errStr     sql.NullString
			createdAt                                                 time.Time
		)
		if err := rows.Scan(
			&id64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
			&statusCode, &durationMs, &clientIP,
			&errStr, &isError, &createdAt, &traceID, &spanID, &route, &serviceName,
		); err != nil {
			return nil, 0, err
		}
		items = append(items, scanApiRequest(
			&id64, &serviceID, &agentID, &requestID, &method, &path, &pathTemplate,
			&statusCode, &durationMs, &serviceName, &traceID, &spanID, &route, &clientIP, &errStr, &isError, &createdAt,
		))
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	return items, total, nil
}

// requestStatsRowCap bounds the raw rows an aggregate scans for Go-side
// percentiles. Over the cap the aggregate reports truncated instead of a
// partial result.
const requestStatsRowCap = 100000

// RequestStats returns time-bucketed request aggregates (volume, errors, p50,
// p95, p99) for the trends chart. Scoped by the same agent/service/time filter as
// List; rows are fetched raw and bucketed in Go (SQLite has no percentile
// function — same approach as GetServiceHistoryBuckets). maxRows caps the scan.
func (r *ApiRequestRepository) RequestStats(f *models.ApiRequestFilter, bucketMins int) (models.ApiRequestStats, error) {
	if f == nil {
		f = &models.ApiRequestFilter{}
	}
	if bucketMins <= 0 {
		bucketMins = 5
	}

	where, args := requestScopeWhere(f)
	const maxRows = requestStatsRowCap
	args = append(args, maxRows+1)
	rows, err := DB.Query(
		"SELECT created_at, duration_ms, is_error, status_code FROM api_requests WHERE "+where+
			" ORDER BY created_at LIMIT ?", args...)
	if err != nil {
		return models.ApiRequestStats{}, err
	}
	defer rows.Close()

	type raw struct {
		at       time.Time
		duration int
		isError  bool
		status   int
	}
	var records []raw
	for rows.Next() {
		var rec raw
		if err := rows.Scan(&rec.at, &rec.duration, &rec.isError, &rec.status); err != nil {
			return models.ApiRequestStats{}, err
		}
		if len(records) == maxRows {
			return models.ApiRequestStats{Buckets: []models.ApiRequestStatBucket{}, Truncated: true}, nil
		}
		records = append(records, rec)
	}
	if err := rows.Err(); err != nil {
		return models.ApiRequestStats{}, err
	}
	if len(records) == 0 {
		return models.ApiRequestStats{Buckets: []models.ApiRequestStatBucket{}}, nil
	}

	bucketDur := time.Duration(bucketMins) * time.Minute
	type bucket struct {
		stat      models.ApiRequestStatBucket
		durations []int // only durationMs > 0
	}
	ordered := make([]time.Time, 0)
	buckets := make(map[time.Time]*bucket)
	for _, rec := range records {
		t := rec.at.Truncate(bucketDur)
		b := buckets[t]
		if b == nil {
			b = &bucket{stat: models.ApiRequestStatBucket{Time: t}}
			buckets[t] = b
			ordered = append(ordered, t)
		}
		countRequest(&b.stat, rec.status, rec.isError)
		if rec.duration > 0 {
			b.durations = append(b.durations, rec.duration)
		}
	}

	out := make([]models.ApiRequestStatBucket, 0, len(ordered))
	for _, t := range ordered {
		b := buckets[t]
		b.stat.P50 = percentile(b.durations, 50)
		b.stat.P95 = percentile(b.durations, 95)
		b.stat.P99 = percentile(b.durations, 99)
		b.stat.Timed = len(b.durations)
		out = append(out, b.stat)
	}
	return models.ApiRequestStats{Buckets: out}, nil
}

// countRequest adds one request to a bucket's volume, error and status-class counts.
func countRequest(b *models.ApiRequestStatBucket, status int, isError bool) {
	b.Count++
	if isError {
		b.ErrorCount++
	}
	switch status / 100 {
	case 2:
		b.Count2xx++
	case 3:
		b.Count3xx++
	case 4:
		b.Count4xx++
	case 5:
		b.Count5xx++
	}
}

// ErrorGroups groups the window's failed requests (5xx or OTel ERROR, plus 4xx)
// by endpoint + status code + message, most frequent first with 5xx before 4xx,
// each with first/last time and per-bucket counts for a sparkline. Same row cap
// and truncation rule as RequestStats.
func (r *ApiRequestRepository) ErrorGroups(f *models.ApiRequestFilter, bucketMins int) (models.ApiRequestErrorGroups, error) {
	if f == nil {
		f = &models.ApiRequestFilter{}
	}
	if bucketMins <= 0 {
		bucketMins = 5
	}
	where, args := requestScopeWhere(f)
	args = append(args, requestStatsRowCap+1)
	rows, err := DB.Query(
		"SELECT method, COALESCE(NULLIF(path_template,''), path), status_code, COALESCE(error,''), created_at FROM api_requests WHERE "+where+
			" AND (is_error = 1 OR status_code >= 400) ORDER BY created_at LIMIT ?", args...)
	if err != nil {
		return models.ApiRequestErrorGroups{}, err
	}
	defer rows.Close()

	bucketDur := time.Duration(bucketMins) * time.Minute
	type key struct {
		method, path, message string
		status                int
	}
	type group struct {
		row    models.ApiRequestErrorGroup
		series map[time.Time]int
	}
	groups := map[key]*group{}
	order := []key{}
	seen := 0
	for rows.Next() {
		seen++
		if seen > requestStatsRowCap {
			return models.ApiRequestErrorGroups{Groups: []models.ApiRequestErrorGroup{}, Truncated: true}, nil
		}
		var (
			k  key
			at time.Time
		)
		if err := rows.Scan(&k.method, &k.path, &k.status, &k.message, &at); err != nil {
			return models.ApiRequestErrorGroups{}, err
		}
		g := groups[k]
		if g == nil {
			g = &group{row: models.ApiRequestErrorGroup{Method: k.method, Path: k.path, StatusCode: k.status, Message: k.message, FirstAt: at}, series: map[time.Time]int{}}
			groups[k] = g
			order = append(order, k)
		}
		g.row.Count++
		g.row.LastAt = at // rows arrive in created_at order
		g.series[at.Truncate(bucketDur)]++
	}
	if err := rows.Err(); err != nil {
		return models.ApiRequestErrorGroups{}, err
	}

	out := make([]models.ApiRequestErrorGroup, 0, len(order))
	for _, k := range order {
		g := groups[k]
		times := make([]time.Time, 0, len(g.series))
		for t := range g.series {
			times = append(times, t)
		}
		sort.Slice(times, func(i, j int) bool { return times[i].Before(times[j]) })
		g.row.Series = make([]models.ApiRequestErrorPoint, 0, len(times))
		for _, t := range times {
			g.row.Series = append(g.row.Series, models.ApiRequestErrorPoint{Time: t, Count: g.series[t]})
		}
		out = append(out, g.row)
	}
	// Server failures first, then the most frequent, then the most recent.
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if (a.StatusCode >= 500) != (b.StatusCode >= 500) {
			return a.StatusCode >= 500
		}
		if a.Count != b.Count {
			return a.Count > b.Count
		}
		return a.LastAt.After(b.LastAt)
	})
	return models.ApiRequestErrorGroups{Groups: out}, nil
}

// StatusSummary aggregates status-code classes over the filter window plus the
// most frequent 5xx endpoint, for the "상태코드 분포" strip on the trends card.
func (r *ApiRequestRepository) StatusSummary(f *models.ApiRequestFilter) (*models.ApiRequestStatusSummary, error) {
	if f == nil {
		f = &models.ApiRequestFilter{}
	}
	where, args := requestScopeWhere(f)

	out := &models.ApiRequestStatusSummary{}
	rows, err := DB.Query("SELECT status_code/100, COUNT(*) FROM api_requests WHERE "+where+" GROUP BY status_code/100", args...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var cls, n int
		if err := rows.Scan(&cls, &n); err != nil {
			rows.Close()
			return nil, err
		}
		switch cls {
		case 2:
			out.Count2xx = n
		case 3:
			out.Count3xx = n
		case 4:
			out.Count4xx = n
		case 5:
			out.Count5xx = n
		default:
			out.CountOther += n
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close() // single connection — close before the next query

	if out.Count5xx > 0 {
		err := DB.QueryRow(
			"SELECT method, COALESCE(NULLIF(path_template,''), path), COUNT(*) AS c FROM api_requests WHERE "+where+
				" AND status_code >= 500 GROUP BY 1, 2 ORDER BY c DESC LIMIT 1", args...,
		).Scan(&out.Top5xxMethod, &out.Top5xxPath, &out.Top5xxCount)
		if err != nil {
			return nil, err
		}
	}
	// Error rate and p95 for the target list, on the same definitions as the
	// trends chart. Runs after the rows above are closed (single connection).
	window, err := r.WindowStats(f)
	if err != nil {
		return nil, err
	}
	out.ErrorCount, out.P95, out.Timed = window.ErrorCount, window.P95, window.Timed
	return out, nil
}

// EndpointStats groups the window by method + path template (the raw path when
// there is no template) for the endpoint table. Percentiles are computed in Go
// like RequestStats, with the same row cap: over the cap it returns no rows and
// Truncated rather than a table built from part of the window.
// bucketMins > 0 also returns each endpoint's per-bucket errors and p95 (Series).
func (r *ApiRequestRepository) EndpointStats(f *models.ApiRequestFilter, bucketMins int) (models.ApiEndpointStats, error) {
	where, args := requestScopeWhere(f)
	bucketDur := time.Duration(bucketMins) * time.Minute
	args = append(args, requestStatsRowCap+1)
	rows, err := DB.Query(
		"SELECT method, COALESCE(NULLIF(path_template,''), path), duration_ms, is_error, created_at FROM api_requests WHERE "+where+
			" LIMIT ?", args...)
	if err != nil {
		return models.ApiEndpointStats{}, err
	}
	defer rows.Close()

	type point struct {
		stat      models.ApiEndpointPoint
		durations []int
	}
	type group struct {
		stat      models.ApiEndpointStat
		durations []int
		points    map[time.Time]*point
	}
	groups := map[[2]string]*group{}
	seen := 0
	for rows.Next() {
		seen++
		if seen > requestStatsRowCap {
			return models.ApiEndpointStats{Endpoints: []models.ApiEndpointStat{}, Truncated: true}, nil
		}
		var (
			method, path string
			duration     int
			isError      bool
			at           time.Time
		)
		if err := rows.Scan(&method, &path, &duration, &isError, &at); err != nil {
			return models.ApiEndpointStats{}, err
		}
		key := [2]string{method, path}
		g := groups[key]
		if g == nil {
			g = &group{stat: models.ApiEndpointStat{Method: method, Path: path}, points: map[time.Time]*point{}}
			groups[key] = g
		}
		g.stat.Count++
		if isError {
			g.stat.ErrorCount++
		}
		if duration > 0 {
			g.durations = append(g.durations, duration)
		}
		if bucketMins > 0 {
			slot := at.Truncate(bucketDur)
			p := g.points[slot]
			if p == nil {
				p = &point{stat: models.ApiEndpointPoint{Time: slot}}
				g.points[slot] = p
			}
			p.stat.Count++
			if isError {
				p.stat.ErrorCount++
			}
			if duration > 0 {
				p.durations = append(p.durations, duration)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return models.ApiEndpointStats{}, err
	}

	out := make([]models.ApiEndpointStat, 0, len(groups))
	for _, g := range groups {
		g.stat.Timed = len(g.durations)
		g.stat.P50 = percentile(g.durations, 50)
		g.stat.P95 = percentile(g.durations, 95)
		g.stat.P99 = percentile(g.durations, 99)
		if bucketMins > 0 {
			g.stat.Series = make([]models.ApiEndpointPoint, 0, len(g.points))
			for _, p := range g.points {
				p.stat.P95 = percentile(p.durations, 95)
				g.stat.Series = append(g.stat.Series, p.stat)
			}
			sort.Slice(g.stat.Series, func(i, j int) bool { return g.stat.Series[i].Time.Before(g.stat.Series[j].Time) })
		}
		out = append(out, g.stat)
	}
	// Problem first: most errors, then slowest p95, then busiest.
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.ErrorCount != b.ErrorCount {
			return a.ErrorCount > b.ErrorCount
		}
		if a.P95 != b.P95 {
			return a.P95 > b.P95
		}
		if a.Count != b.Count {
			return a.Count > b.Count
		}
		return a.Method+" "+a.Path < b.Method+" "+b.Path
	})
	return models.ApiEndpointStats{Endpoints: out}, nil
}

// WindowStats aggregates the whole filter window into one bucket (volume,
// errors, p95, p99) for request alert rules.
func (r *ApiRequestRepository) WindowStats(f *models.ApiRequestFilter) (models.ApiRequestStatBucket, error) {
	where, args := requestScopeWhere(f)
	rows, err := DB.Query("SELECT duration_ms, is_error, status_code FROM api_requests WHERE "+where, args...)
	if err != nil {
		return models.ApiRequestStatBucket{}, err
	}
	defer rows.Close()

	out := models.ApiRequestStatBucket{Time: f.From}
	var durations []int
	for rows.Next() {
		var duration, status int
		var isError bool
		if err := rows.Scan(&duration, &isError, &status); err != nil {
			return models.ApiRequestStatBucket{}, err
		}
		countRequest(&out, status, isError)
		if duration > 0 {
			durations = append(durations, duration)
		}
	}
	out.Timed = len(durations)
	out.P50 = percentile(durations, 50)
	out.P95 = percentile(durations, 95)
	out.P99 = percentile(durations, 99)
	return out, rows.Err()
}

// Both count queries start from the known targets so the existing indexes bound
// the scan to the window; api_requests has no index led by created_at. CROSS JOIN
// keeps SQLite from swapping the join order.
const (
	// is_error IN (0,1) makes idx_api_requests_service_error covering.
	appRequestCountsSQL = `
		SELECT o.id, COUNT(*), SUM(r.is_error)
		FROM observed_services o CROSS JOIN api_requests r
		  ON r.service_id = o.id AND r.is_error IN (0, 1) AND r.created_at >= ? AND r.created_at <= ?
		GROUP BY o.id`
	agentRequestCountsSQL = `
		SELECT r.agent_id, COALESCE(r.service_name, ''), COUNT(*), SUM(r.is_error)
		FROM agents a CROSS JOIN api_requests r
		  ON r.agent_id = a.id AND r.created_at >= ? AND r.created_at <= ?
		GROUP BY r.agent_id, r.service_name`
)

// WindowCounts returns request and error counts of every direct app, Docker
// container and Docker Collector that received requests in [from, to]. Targets
// without requests are left out. A container is matched to its requests by name,
// like the per-container endpoints; the Collector total also counts requests of
// containers that are no longer listed.
func (r *ApiRequestRepository) WindowCounts(from, to time.Time) ([]models.ApiRequestCount, error) {
	// Stored times are compared as text, so the bounds must be UTC like the rows.
	from, to = from.UTC(), to.UTC()
	out := []models.ApiRequestCount{}
	each := func(query string, args []interface{}, scan func(*sql.Rows) error) error {
		rows, err := DB.Query(query, args...)
		if err != nil {
			return err
		}
		defer rows.Close() // single connection: closed before the next query
		for rows.Next() {
			if err := scan(rows); err != nil {
				return err
			}
		}
		return rows.Err()
	}

	if err := each(appRequestCountsSQL, []interface{}{from, to}, func(rows *sql.Rows) error {
		var c models.ApiRequestCount
		err := rows.Scan(&c.ServiceID, &c.Count, &c.ErrorCount)
		out = append(out, c)
		return err
	}); err != nil {
		return nil, err
	}

	type container struct{ agentID, name string }
	byName := map[container]models.ApiRequestCount{}
	totals := map[string]int{} // agent ID -> index in out
	if err := each(agentRequestCountsSQL, []interface{}{from, to}, func(rows *sql.Rows) error {
		var name string
		var c models.ApiRequestCount
		if err := rows.Scan(&c.AgentID, &name, &c.Count, &c.ErrorCount); err != nil {
			return err
		}
		byName[container{c.AgentID, name}] = c
		if i, ok := totals[c.AgentID]; ok {
			out[i].Count += c.Count
			out[i].ErrorCount += c.ErrorCount
			return nil
		}
		totals[c.AgentID] = len(out)
		out = append(out, c)
		return nil
	}); err != nil {
		return nil, err
	}
	if len(byName) == 0 {
		return out, nil
	}
	if err := each(`SELECT agent_id, key, name FROM agent_services ORDER BY agent_id, key`, nil, func(rows *sql.Rows) error {
		var agentID, key, name string
		if err := rows.Scan(&agentID, &key, &name); err != nil {
			return err
		}
		if c, ok := byName[container{agentID, name}]; ok {
			c.ServiceKey = key
			out = append(out, c)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return out, nil
}

// requestScopeWhere is the agent/service/time scope shared by the aggregate queries.
func requestScopeWhere(f *models.ApiRequestFilter) (string, []interface{}) {
	where := "1=1"
	args := []interface{}{}
	if f.ServiceID != "" {
		where += " AND service_id = ?"
		args = append(args, f.ServiceID)
	}
	if f.AgentID != "" {
		where += " AND agent_id = ?"
		args = append(args, f.AgentID)
	}
	if f.ServiceName != "" {
		where += " AND service_name = ?"
		args = append(args, f.ServiceName)
	}
	if !f.From.IsZero() {
		where += " AND created_at >= ?"
		args = append(args, f.From)
	}
	if !f.To.IsZero() {
		where += " AND created_at <= ?"
		args = append(args, f.To)
	}
	return where, args
}

// percentile returns the p-th percentile (nearest-rank) of vals, or 0 when
// empty. Sorts a copy; caller's slice is untouched.
func percentile(vals []int, p int) int {
	if len(vals) == 0 {
		return 0
	}
	sorted := append([]int(nil), vals...)
	sort.Ints(sorted)
	rank := (p*len(sorted) + 99) / 100 // ceil(p/100 * n)
	if rank < 1 {
		rank = 1
	}
	if rank > len(sorted) {
		rank = len(sorted)
	}
	return sorted[rank-1]
}

// DeleteOlderThan deletes all api_requests created before cutoff.
// Returns the number of rows deleted.
func (r *ApiRequestRepository) DeleteOlderThan(ctx context.Context, cutoff time.Time) (int64, error) {
	return deleteBefore(ctx, "api_requests", "created_at", cutoff)
}

// boolToInt converts a bool to 0/1 for SQLite storage.
func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
