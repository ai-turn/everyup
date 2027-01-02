package database

import (
	"cmp"
	"context"
	"database/sql"
	"slices"
	"strconv"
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
	checkedTraffic.changed("api_requests", req.ServiceID, req.AgentID, req.ServiceName, req.CreatedAt)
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
	for i := range stored {
		checkedTraffic.changed("api_requests", stored[i].ServiceID, stored[i].AgentID, stored[i].ServiceName, stored[i].CreatedAt)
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

	scope := trafficScope{source: "api_requests", serviceID: f.ServiceID, agentID: f.AgentID, serviceName: f.ServiceName}
	listed := scope
	listed.selective = f.TraceID != ""
	if f.TraceID != "" {
		listed.narrow += " AND trace_id = ?"
		listed.narrowArgs = append(listed.narrowArgs, f.TraceID)
	}
	if f.ErrorsOnly {
		listed.narrow += " AND is_error = 1"
	}
	if f.MinStatus > 0 && f.MaxStatus > 0 {
		listed.narrow += " AND status_code BETWEEN ? AND ?"
		listed.narrowArgs = append(listed.narrowArgs, f.MinStatus, f.MaxStatus)
	} else if f.MinStatus > 0 {
		listed.narrow += " AND status_code >= ?"
		listed.narrowArgs = append(listed.narrowArgs, f.MinStatus)
	} else if f.MaxStatus > 0 {
		listed.narrow += " AND status_code <= ?"
		listed.narrowArgs = append(listed.narrowArgs, f.MaxStatus)
	}
	if f.PathPrefix != "" {
		listed.narrow += " AND path LIKE ?"
		listed.narrowArgs = append(listed.narrowArgs, f.PathPrefix+"%")
	}
	if f.PathTemplate != "" {
		listed.narrow += " AND COALESCE(NULLIF(path_template,''), path) = ?"
		listed.narrowArgs = append(listed.narrowArgs, f.PathTemplate)
	}
	if f.Search != "" {
		// Search is a path substring. Error-group messages use exact equality below.
		listed.narrow += " AND path LIKE ?"
		listed.narrowArgs = append(listed.narrowArgs, "%"+f.Search+"%")
	}
	if f.ErrorMessage != nil {
		listed.narrow += " AND COALESCE(error, '') = ? AND (is_error = 1 OR status_code >= 400)"
		listed.narrowArgs = append(listed.narrowArgs, *f.ErrorMessage)
	}
	if len(f.Methods) > 0 {
		placeholders := make([]string, len(f.Methods))
		for i, m := range f.Methods {
			placeholders[i] = "?"
			listed.narrowArgs = append(listed.narrowArgs, m)
		}
		listed.narrow += " AND method IN (" + strings.Join(placeholders, ",") + ")"
	}

	limit := f.Limit
	if limit <= 0 {
		limit = 200
	}
	scopes, listedScopes, err := requestScopes(f.ServerID, scope, listed)
	if err != nil {
		return nil, 0, err
	}
	var total, offset int
	var page windowPart
	if listed.narrow == "" {
		total, page, offset, err = keptPageWindow(scopes, listedScopes, countRequestRows, func(p *rowsOnly) int { return int(*p) }, f.From, f.To, f.Offset, limit)
	} else {
		total, page, offset, err = keptPageWindow(scopes, listedScopes, countRequests, countedRequests(f), f.From, f.To, f.Offset, limit)
	}
	if err != nil || total == 0 {
		return nil, 0, err
	}
	where, args := pageRows(listedScopes, page, offset, limit)
	dataQuery := "SELECT id, service_id, agent_id, request_id, method, path, path_template," +
		" status_code, duration_ms, client_ip," +
		" error, is_error, created_at, trace_id, span_id, route, service_name" +
		" FROM api_requests WHERE " + where

	rows, err := Reader.Query(dataQuery, args...)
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

// countedRequests picks from a piece how many of its requests the filter lists, for the filters whose
// requests are counted apart there. Nil for the others.
func countedRequests(f *models.ApiRequestFilter) func(*requestPiece) int {
	anyStatus := f.MinStatus == 0 && f.MaxStatus == 0
	if f.TraceID != "" || f.Search != "" || f.PathPrefix != "" {
		return nil
	}
	of := func(groups []groupPart, key uint64) groupPart {
		for _, g := range groups {
			if g.Key == key {
				return g
			}
		}
		return groupPart{}
	}
	if f.PathTemplate != "" && len(f.Methods) == 1 {
		if f.ErrorMessage != nil && !f.ErrorsOnly && !anyStatus && f.MinStatus == f.MaxStatus {
			key := groupKey(f.Methods[0], f.PathTemplate, strconv.Itoa(f.MinStatus), *f.ErrorMessage)
			return func(p *requestPiece) int { return int(of(p.Failures, key).Count) }
		}
		if f.ErrorMessage != nil || !anyStatus {
			return nil
		}
		key := groupKey(f.Methods[0], f.PathTemplate)
		if f.ErrorsOnly {
			return func(p *requestPiece) int { return int(of(p.Endpoints, key).Errors) }
		}
		return func(p *requestPiece) int { return int(of(p.Endpoints, key).Count) }
	}
	if f.PathTemplate != "" || len(f.Methods) > 0 || f.ErrorMessage != nil {
		return nil
	}
	if class := f.MinStatus/100 - 2; !f.ErrorsOnly && f.MinStatus%100 == 0 && f.MaxStatus == f.MinStatus+99 && class >= 0 && class < 4 {
		return func(p *requestPiece) int { return p.Classes[class] }
	}
	if !anyStatus {
		return nil
	}
	if f.ErrorsOnly {
		return func(p *requestPiece) int { return p.Errors }
	}
	return func(p *requestPiece) int { return p.Count }
}

// requestTraffic is whose requests the filter asks for, as scopes to count.
func requestTraffic(f *models.ApiRequestFilter) ([]trafficScope, error) {
	scope := trafficScope{source: "api_requests", serviceID: f.ServiceID, agentID: f.AgentID, serviceName: f.ServiceName}
	scopes, _, err := requestScopes(f.ServerID, scope, scope)
	return scopes, err
}

// requestScopes returns the scope and the narrowed scope of a list, or, with a serverID, those of each app
// and container of the server.
func requestScopes(serverID string, scope, listed trafficScope) (scopes, listedScopes []trafficScope, err error) {
	if serverID == "" {
		return []trafficScope{scope}, []trafficScope{listed}, nil
	}
	if listedScopes, err = serverScopes(serverID, listed); err == nil && listed.selective {
		listedScopes, err = scopesWith(listedScopes, listed, false)
	}
	for _, s := range listedScopes {
		s.narrow, s.narrowArgs, s.selective = scope.narrow, scope.narrowArgs, scope.selective
		scopes = append(scopes, s)
	}
	return scopes, listedScopes, err
}

// RequestStats returns time-bucketed request aggregates (volume, errors, p50, p95, p99) for the trends
// chart, and for a server the same requests counted for each app and container, most errors first. The
// counts are exact; over a long window the percentiles are up to 1.6% off (see roundDuration).
func (r *ApiRequestRepository) RequestStats(f *models.ApiRequestFilter, bucket time.Duration) (models.ApiRequestStats, error) {
	scopes, err := requestTraffic(f)
	if err != nil {
		return models.ApiRequestStats{}, err
	}
	add, stats := requestTrend(f, scopes, bucket)
	if err := walkRequests(scopes, f.From, f.To, bucket, add); err != nil {
		return models.ApiRequestStats{}, err
	}
	return stats(), nil
}

// RequestOverview is RequestStats, ErrorGroups and EndpointStats of the same window in one answer. They are
// counted from the same pieces, and reading those is most of the work of each.
func (r *ApiRequestRepository) RequestOverview(f *models.ApiRequestFilter, bucket time.Duration) (out models.ApiRequestOverview, err error) {
	scopes, err := requestTraffic(f)
	if err != nil {
		return out, err
	}
	add, stats := requestTrend(f, scopes, bucket)
	failures, endpoints := failureGroups(), endpointGroups()
	if err := walkRequests(scopes, f.From, f.To, bucket, add, failures, endpoints); err != nil {
		return out, err
	}
	out.Stats = stats()
	if out.Errors, err = errorGroups(f, scopes, bucket, failures); err != nil {
		return out, err
	}
	out.Endpoints, err = endpointStats(f, scopes, bucket, endpoints)
	return out, err
}

// requestTrend adds up RequestStats from the pieces of a walk.
func requestTrend(f *models.ApiRequestFilter, scopes []trafficScope, bucket time.Duration) (add func(at time.Time, pieces []counted[requestPiece]), stats func() models.ApiRequestStats) {
	out := models.ApiRequestStats{StepSeconds: int(bucket / time.Second), Buckets: []models.ApiRequestStatBucket{}}
	targets, targetTook := make([]models.ApiRequestTargetCount, len(scopes)), make([][][]int32, len(scopes))
	add = func(at time.Time, pieces []counted[requestPiece]) {
		b := models.ApiRequestStatBucket{Time: at}
		took := make([][]int32, 0, len(pieces))
		n := len(out.Buckets)
		for next := 0; next < len(pieces); { // a target's pieces are next to each other
			of, first, sum := pieces[next].of, next, models.ApiRequestTargetCount{}
			for ; next < len(pieces) && pieces[next].of == of; next++ {
				piece := &pieces[next].piece
				sum.Count += piece.Count
				sum.ErrorCount += piece.Errors
				b.Count2xx += piece.Classes[0]
				b.Count3xx += piece.Classes[1]
				b.Count4xx += piece.Classes[2]
				b.Count5xx += piece.Classes[3]
				took = append(took, piece.Durations)
			}
			b.Count += sum.Count
			b.ErrorCount += sum.ErrorCount
			if f.ServerID == "" {
				continue
			}
			target, p95 := &targets[of], 0
			if p, timed := percentiles(took[first:], 95); timed > 0 {
				p95 = p[0]
			}
			target.Count += sum.Count
			target.ErrorCount += sum.ErrorCount
			target.Series.Count = append(padded(target.Series.Count, n), sum.Count)
			target.Series.ErrorCount = append(padded(target.Series.ErrorCount, n), sum.ErrorCount)
			target.Series.P95 = append(padded(target.Series.P95, n), p95)
			targetTook[of] = append(targetTook[of], took[first:]...)
		}
		p, timed := percentiles(took, 50, 95, 99)
		b.P50, b.P95, b.P99, b.Timed = p[0], p[1], p[2], timed
		out.Buckets = append(out.Buckets, b)
	}
	return add, func() models.ApiRequestStats {
		if f.ServerID == "" {
			return out
		}
		out.Targets = []models.ApiRequestTargetCount{}
		for i, target := range targets {
			if target.Count > 0 {
				p, timed := percentiles(targetTook[i], 95)
				target.TrafficTarget, target.P95, target.Timed = scopes[i].target(), p[0], timed
				n, series := len(out.Buckets), &target.Series
				series.Count, series.ErrorCount, series.P95 = padded(series.Count, n), padded(series.ErrorCount, n), padded(series.P95, n)
				out.Targets = append(out.Targets, target)
			}
		}
		slices.SortStableFunc(out.Targets, func(a, b models.ApiRequestTargetCount) int {
			return cmp.Or(cmp.Compare(b.ErrorCount, a.ErrorCount), cmp.Compare(b.Count, a.Count))
		})
		return out
	}
}

// padded fills a series with zeros up to n buckets.
func padded(series []int, n int) []int {
	return append(series, make([]int, n-len(series))...)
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

// maxRequestGroups is how many endpoints or kinds of failure one answer has.
const maxRequestGroups = 200

// ErrorGroups groups the window's failed requests (5xx or OTel ERROR, plus 4xx)
// by endpoint + status code + message, most frequent first with 5xx before 4xx,
// each with first/last time and per-bucket counts for a sparkline. Only the first
// maxRequestGroups are returned; the totals count all of them.
func (r *ApiRequestRepository) ErrorGroups(f *models.ApiRequestFilter, bucket time.Duration) (models.ApiRequestErrorGroups, error) {
	scopes, err := requestTraffic(f)
	if err != nil {
		return models.ApiRequestErrorGroups{}, err
	}
	failures := failureGroups()
	if err := walkRequests(scopes, f.From, f.To, bucket, nil, failures); err != nil {
		return models.ApiRequestErrorGroups{}, err
	}
	return errorGroups(f, scopes, bucket, failures)
}

func failureGroups() *requestGroups {
	return &requestGroups{
		n:       maxRequestGroups,
		partsOf: func(p *requestPiece) []groupPart { return p.Failures },
		// Server failures first, then the most frequent, then the most recent.
		before: func(a, b *requestGroup) bool {
			if (a.Server > 0) != (b.Server > 0) {
				return a.Server > 0
			}
			return cmp.Or(cmp.Compare(b.Count, a.Count), cmp.Compare(b.LastAt, a.LastAt), cmp.Compare(a.Key, b.Key)) < 0
		},
	}
}

// errorGroups is the answer of ErrorGroups from the groups that were found.
func errorGroups(f *models.ApiRequestFilter, scopes []trafficScope, bucket time.Duration, found *requestGroups) (models.ApiRequestErrorGroups, error) {
	top, all := found.top, found.all
	if err := trendParts(f, scopes, bucket, found); err != nil {
		return models.ApiRequestErrorGroups{}, err
	}
	rows, err := requestTexts(top)
	if err != nil {
		return models.ApiRequestErrorGroups{}, err
	}
	out := models.ApiRequestErrorGroups{
		StepSeconds: int(bucket / time.Second), Groups: []models.ApiRequestErrorGroup{}, Total: found.total,
		Count5xx: int(all.Server), Count4xx: int(all.Client), CountOtel: int(all.Count - all.Server - all.Client),
	}
	for _, group := range top {
		first, last := rows[group.First], rows[group.Last]
		if first == nil || last == nil {
			continue // deleted meanwhile
		}
		g := models.ApiRequestErrorGroup{
			TrafficTarget: targetOf(f, scopes, group),
			Method:        last.method, Path: last.path, StatusCode: last.status, Message: last.message,
			Count: int(group.Count), FirstAt: first.createdAt, LastAt: last.createdAt,
		}
		group.buckets(func(at time.Time, sum requestGroup) {
			g.Series = append(g.Series, models.ApiRequestErrorPoint{Time: at, Count: int(sum.Count)})
		})
		out.Groups = append(out.Groups, g)
	}
	return out, nil
}

// trendParts gives the groups their parts over the window of the trend (SeriesFrom to SeriesTo) when that
// is another one.
func trendParts(f *models.ApiRequestFilter, scopes []trafficScope, bucket time.Duration, found *requestGroups) error {
	if len(found.top) == 0 || f.SeriesFrom.IsZero() {
		return nil
	}
	return withParts(found.top, scopes, f.SeriesFrom, f.SeriesTo, bucket, found.partsOf)
}

// targetOf is whose group it is, in the answer for a server.
func targetOf(f *models.ApiRequestFilter, scopes []trafficScope, g requestGroup) models.TrafficTarget {
	if f.ServerID == "" {
		return models.TrafficTarget{}
	}
	return scopes[g.of].target()
}

type requestText struct {
	method, path, message string
	status                int
	createdAt             time.Time
}

// requestTexts reads the first and last rows of the groups, by id.
func requestTexts(groups []requestGroup) (map[int64]*requestText, error) {
	out := map[int64]*requestText{}
	if len(groups) == 0 {
		return out, nil
	}
	ids := make([]any, 0, 2*len(groups))
	for _, group := range groups {
		ids = append(ids, group.First, group.Last)
	}
	rows, err := Reader.Query(`SELECT id, method, COALESCE(NULLIF(path_template,''), path), status_code, COALESCE(error, ''), created_at
		FROM api_requests WHERE id IN (?`+strings.Repeat(",?", len(ids)-1)+`)`, ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var row requestText
		if err := rows.Scan(&id, &row.method, &row.path, &row.status, &row.message, &row.createdAt); err != nil {
			return nil, err
		}
		out[id] = &row
	}
	return out, rows.Err()
}

// StatusSummary aggregates status-code classes over the filter window, and the error rate and p95 for
// the target list, on the same definitions as the trends chart.
func (r *ApiRequestRepository) StatusSummary(f *models.ApiRequestFilter) (*models.ApiRequestStatusSummary, error) {
	out := &models.ApiRequestStatusSummary{}
	took := [][]int32{}
	total := 0
	scopes, err := requestTraffic(f)
	if err != nil {
		return nil, err
	}
	if err := walkTraffic(scopes, f.From, f.To, time.Hour, countRequests, func(_ time.Time, pieces []counted[requestPiece]) {
		for _, p := range pieces {
			piece := p.piece
			total += piece.Count
			out.ErrorCount += piece.Errors
			out.Count2xx += piece.Classes[0]
			out.Count3xx += piece.Classes[1]
			out.Count4xx += piece.Classes[2]
			out.Count5xx += piece.Classes[3]
			took = append(took, piece.Durations)
		}
	}); err != nil {
		return nil, err
	}
	out.CountOther = total - out.Count2xx - out.Count3xx - out.Count4xx - out.Count5xx
	p, timed := percentiles(took, 95)
	out.P95, out.Timed = p[0], timed
	return out, nil
}

// EndpointStats groups the window by method + path template (the raw path when there is no template)
// for the endpoint table, with counts and percentiles as in RequestStats. Only the first
// maxRequestGroups are returned; the totals count all of them.
// Series has each endpoint's errors and p95 per bucket.
func (r *ApiRequestRepository) EndpointStats(f *models.ApiRequestFilter, bucket time.Duration) (models.ApiEndpointStats, error) {
	scopes, err := requestTraffic(f)
	if err != nil {
		return models.ApiEndpointStats{}, err
	}
	endpoints := endpointGroups()
	if err := walkRequests(scopes, f.From, f.To, bucket, nil, endpoints); err != nil {
		return models.ApiEndpointStats{}, err
	}
	return endpointStats(f, scopes, bucket, endpoints)
}

// endpointOrder is problem first: most errors, then slowest p95, then busiest.
func endpointOrder(a, b *requestGroup) int {
	return cmp.Or(cmp.Compare(b.Errors, a.Errors), cmp.Compare(b.percentiles[1], a.percentiles[1]), cmp.Compare(b.Count, a.Count))
}

func endpointGroups() *requestGroups {
	return &requestGroups{
		n:       maxRequestGroups,
		partsOf: func(p *requestPiece) []groupPart { return p.Endpoints },
		before:  func(a, b *requestGroup) bool { return cmp.Or(endpointOrder(a, b), cmp.Compare(a.Key, b.Key)) < 0 },
	}
}

// endpointStats is the answer of EndpointStats from the groups that were found.
func endpointStats(f *models.ApiRequestFilter, scopes []trafficScope, bucket time.Duration, found *requestGroups) (models.ApiEndpointStats, error) {
	top, all := found.top, found.all
	if err := trendParts(f, scopes, bucket, found); err != nil {
		return models.ApiEndpointStats{}, err
	}
	rows, err := requestTexts(top)
	if err != nil {
		return models.ApiEndpointStats{}, err
	}
	top = slices.DeleteFunc(top, func(g requestGroup) bool { return rows[g.Last] == nil }) // deleted meanwhile
	slices.SortFunc(top, func(a, b requestGroup) int {
		x, y := rows[a.Last], rows[b.Last]
		return cmp.Or(endpointOrder(&a, &b), cmp.Compare(x.method+" "+x.path, y.method+" "+y.path))
	})
	out := models.ApiEndpointStats{StepSeconds: int(bucket / time.Second), Endpoints: make([]models.ApiEndpointStat, len(top)), Total: found.total, Count: int(all.Count), ErrorCount: int(all.Errors)}
	for i, group := range top {
		s := &out.Endpoints[i]
		*s = models.ApiEndpointStat{
			TrafficTarget: targetOf(f, scopes, group),
			Method:        rows[group.Last].method, Path: rows[group.Last].path, Count: int(group.Count), ErrorCount: int(group.Errors),
			P50: group.percentiles[0], P95: group.percentiles[1], P99: group.percentiles[2], Timed: group.timed,
		}
		group.buckets(func(at time.Time, sum requestGroup) {
			s.Series = append(s.Series, models.ApiEndpointPoint{Time: at, Count: int(sum.Count), ErrorCount: int(sum.Errors), P95: sum.percentiles[1]})
		})
	}
	return out, nil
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
		WHERE ?3 = '' OR o.server_id = ?3
		GROUP BY o.id`
	agentRequestCountsSQL = `
		SELECT r.agent_id, COALESCE(r.service_name, ''), COUNT(*), SUM(r.is_error)
		FROM agents a CROSS JOIN api_requests r
		  ON r.agent_id = a.id AND r.created_at >= ? AND r.created_at <= ?
		WHERE ?3 = '' OR a.server_id = ?3
		GROUP BY r.agent_id, r.service_name`
)

// WindowCounts returns request and error counts of every direct app, Docker
// container and Docker Collector that received requests in [from, to]. Targets
// without requests are left out. A container is matched to its requests by name,
// like the per-container endpoints; the Collector total also counts requests of
// containers that are no longer listed. A non-empty serverID keeps that server's targets.
func (r *ApiRequestRepository) WindowCounts(from, to time.Time, serverID string) ([]models.ApiRequestCount, error) {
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

	if err := each(appRequestCountsSQL, []interface{}{from, to, serverID}, func(rows *sql.Rows) error {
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
	if err := each(agentRequestCountsSQL, []interface{}{from, to, serverID}, func(rows *sql.Rows) error {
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
	slices.Sort(sorted)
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
	return deleteTrafficBefore(ctx, "api_requests", cutoff)
}

// boolToInt converts a bool to 0/1 for SQLite storage.
func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
