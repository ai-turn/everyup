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
		req.Error, boolToInt(req.IsError), req.CreatedAt.UTC(),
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
				req.Error, boolToInt(req.IsError), req.CreatedAt.UTC(),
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
	if len(f.Methods) > 0 {
		placeholders := make([]string, len(f.Methods))
		for i, m := range f.Methods {
			placeholders[i] = "?"
			args = append(args, m)
		}
		where += " AND method IN (" + strings.Join(placeholders, ",") + ")"
	}

	limit := f.Limit
	if limit <= 0 {
		limit = 200
	}
	total, where, args, offset, err := pageWindow("api_requests", where, args, f.From, f.To, f.Offset, limit)
	if err != nil || total == 0 {
		return nil, 0, err
	}
	dataQuery := "SELECT id, service_id, agent_id, request_id, method, path, path_template," +
		" status_code, duration_ms, client_ip," +
		" error, is_error, created_at, trace_id, span_id, route, service_name" +
		" FROM api_requests WHERE " + where +
		" ORDER BY created_at DESC LIMIT ? OFFSET ?"
	dataArgs := append(args, limit, offset)

	rows, err := Reader.Query(dataQuery, dataArgs...)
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

// requestTraffic is the filter's agent and service as a scope to count.
func requestTraffic(f *models.ApiRequestFilter) trafficScope {
	return trafficScope{source: "api_requests", serviceID: f.ServiceID, agentID: f.AgentID, serviceName: f.ServiceName}
}

// RequestStats returns time-bucketed request aggregates (volume, errors, p50, p95, p99) for the trends
// chart. The counts are exact; over a long window the percentiles are up to 1.6% off (see roundDuration).
func (r *ApiRequestRepository) RequestStats(f *models.ApiRequestFilter, bucketMins int) (models.ApiRequestStats, error) {
	out := models.ApiRequestStats{Buckets: []models.ApiRequestStatBucket{}}
	err := walkTraffic(requestTraffic(f), f.From, f.To, bucketLength(bucketMins, 5), countRequests, func(at time.Time, pieces []requestPiece) {
		b := models.ApiRequestStatBucket{Time: at}
		took := durationCounts{}
		for _, piece := range pieces {
			for _, e := range piece.Endpoints {
				b.Count += e.Count
				b.ErrorCount += e.Errors
				b.Count2xx += e.Classes[0]
				b.Count3xx += e.Classes[1]
				b.Count4xx += e.Classes[2]
				b.Count5xx += e.Classes[3]
				took.add(e.Durations)
			}
		}
		p := took.percentiles(50, 95, 99)
		b.P50, b.P95, b.P99, b.Timed = p[0], p[1], p[2], took.total()
		out.Buckets = append(out.Buckets, b)
	})
	return out, err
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
// each with first/last time and per-bucket counts for a sparkline.
func (r *ApiRequestRepository) ErrorGroups(f *models.ApiRequestFilter, bucketMins int) (models.ApiRequestErrorGroups, error) {
	type key struct {
		method, path, message string
		status                int
	}
	index := map[key]int{}
	out := []models.ApiRequestErrorGroup{}
	if err := walkTraffic(requestTraffic(f), f.From, f.To, bucketLength(bucketMins, 5), countRequests, func(at time.Time, pieces []requestPiece) {
		for _, piece := range pieces {
			for _, e := range piece.Errors {
				k := key{e.Method, e.Path, e.Message, e.Status}
				i, ok := index[k]
				if !ok {
					i = len(out)
					index[k] = i
					out = append(out, models.ApiRequestErrorGroup{Method: e.Method, Path: e.Path, StatusCode: e.Status, Message: e.Message, FirstAt: e.First})
				}
				g := &out[i]
				g.Count += e.Count
				g.LastAt = e.Last // pieces come oldest first
				if n := len(g.Series); n == 0 || !g.Series[n-1].Time.Equal(at) {
					g.Series = append(g.Series, models.ApiRequestErrorPoint{Time: at})
				}
				g.Series[len(g.Series)-1].Count += e.Count
			}
		}
	}); err != nil {
		return models.ApiRequestErrorGroups{}, err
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

// StatusSummary aggregates status-code classes over the filter window plus the most frequent 5xx
// endpoint, for the "상태코드 분포" strip on the trends card, and the error rate and p95 for the target
// list, on the same definitions as the trends chart.
func (r *ApiRequestRepository) StatusSummary(f *models.ApiRequestFilter) (*models.ApiRequestStatusSummary, error) {
	out := &models.ApiRequestStatusSummary{}
	took := durationCounts{}
	failed := map[[2]string]int{}
	total := 0
	if err := walkTraffic(requestTraffic(f), f.From, f.To, slotLength, countRequests, func(_ time.Time, pieces []requestPiece) {
		for _, piece := range pieces {
			for _, e := range piece.Endpoints {
				total += e.Count
				out.ErrorCount += e.Errors
				out.Count2xx += e.Classes[0]
				out.Count3xx += e.Classes[1]
				out.Count4xx += e.Classes[2]
				out.Count5xx += e.Classes[3]
				took.add(e.Durations)
				if e.Classes[3] > 0 {
					failed[[2]string{e.Method, e.Path}] += e.Classes[3]
				}
			}
		}
	}); err != nil {
		return nil, err
	}
	out.CountOther = total - out.Count2xx - out.Count3xx - out.Count4xx - out.Count5xx
	for endpoint, n := range failed {
		if n > out.Top5xxCount || n == out.Top5xxCount && endpoint[0]+" "+endpoint[1] < out.Top5xxMethod+" "+out.Top5xxPath {
			out.Top5xxMethod, out.Top5xxPath, out.Top5xxCount = endpoint[0], endpoint[1], n
		}
	}
	out.P95, out.Timed = took.percentiles(95)[0], took.total()
	return out, nil
}

// EndpointStats groups the window by method + path template (the raw path when there is no template)
// for the endpoint table, with counts and percentiles as in RequestStats.
// bucketMins > 0 also returns each endpoint's per-bucket errors and p95 (Series).
func (r *ApiRequestRepository) EndpointStats(f *models.ApiRequestFilter, bucketMins int) (models.ApiEndpointStats, error) {
	index := map[[2]string]int{}
	out := []models.ApiEndpointStat{}
	took := []durationCounts{}
	if err := walkTraffic(requestTraffic(f), f.From, f.To, bucketLength(bucketMins, int(slotLength/time.Minute)), countRequests, func(at time.Time, pieces []requestPiece) {
		tookNow := map[int]durationCounts{}
		for _, piece := range pieces {
			for _, e := range piece.Endpoints {
				key := [2]string{e.Method, e.Path}
				i, ok := index[key]
				if !ok {
					i = len(out)
					index[key] = i
					out = append(out, models.ApiEndpointStat{Method: e.Method, Path: e.Path})
					took = append(took, durationCounts{})
				}
				s := &out[i]
				s.Count += e.Count
				s.ErrorCount += e.Errors
				took[i].add(e.Durations)
				if bucketMins <= 0 {
					continue
				}
				if tookNow[i] == nil {
					tookNow[i] = durationCounts{}
					s.Series = append(s.Series, models.ApiEndpointPoint{Time: at})
				}
				p := &s.Series[len(s.Series)-1]
				p.Count += e.Count
				p.ErrorCount += e.Errors
				tookNow[i].add(e.Durations)
			}
		}
		for i, durations := range tookNow {
			out[i].Series[len(out[i].Series)-1].P95 = durations.percentiles(95)[0]
		}
	}); err != nil {
		return models.ApiEndpointStats{}, err
	}
	for i := range out {
		p := took[i].percentiles(50, 95, 99)
		out[i].P50, out[i].P95, out[i].P99, out[i].Timed = p[0], p[1], p[2], took[i].total()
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
	rows, err := Reader.Query("SELECT duration_ms, is_error, status_code FROM api_requests WHERE "+where, args...)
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
		rows, err := Reader.Query(query, args...)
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

// requestScopeWhere is the agent/service/time scope of WindowStats.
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
		args = append(args, f.From.UTC())
	}
	if !f.To.IsZero() {
		where += " AND created_at <= ?"
		args = append(args, f.To.UTC())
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
	if err := deleteSlotsBefore("api_requests", cutoff); err != nil {
		return 0, err
	}
	return deleteBefore(ctx, "api_requests", "created_at", cutoff.UTC())
}

// boolToInt converts a bool to 0/1 for SQLite storage.
func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
