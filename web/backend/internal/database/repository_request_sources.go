package database

import (
	"bytes"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// requestSourceTolerance is how far apart two sources may place the same request: an access log
// line is written, and read by Docker, a little after the response.
const requestSourceTolerance = 2 * time.Second

// requestSourceRank orders the ways the Docker Collector learns about one request, least detailed
// first: an access log line, the eBPF Observer, the app's own OpenTelemetry.
func requestSourceRank(attributes, resource []byte) int {
	switch {
	case bytes.Contains(attributes, []byte(`"everyup.source":"access_log"`)):
		return 0
	case bytes.Contains(resource, []byte(`"everyup.source":"ebpf"`)):
		return 1
	default:
		return 2
	}
}

type sourcedRequest struct {
	id         int64
	traceID    string
	spanID     string
	signature  string
	rank       int
	start, end time.Time
	matched    bool
}

func newSourcedRequest(id int64, traceID, method, path string, status, durationMs int, start time.Time, attributes, resource []byte) sourcedRequest {
	path, _, _ = strings.Cut(path, "?")
	return sourcedRequest{
		id: id, traceID: traceID, signature: fmt.Sprintf("%s %s %d", method, path, status),
		rank: requestSourceRank(attributes, resource), start: start, end: start.Add(time.Duration(durationMs) * time.Millisecond),
	}
}

func (r sourcedRequest) sameRequest(other sourcedRequest) bool {
	if r.rank == other.rank || r.signature != other.signature {
		return false
	}
	gap := r.start.Sub(other.start)
	if r.rank == 0 || other.rank == 0 { // an access log line only knows when the request ended
		gap = r.end.Sub(other.end)
	}
	return gap.Abs() <= requestSourceTolerance
}

// KeepOneSource counts a request once when it reaches Web from two sources. The Collector stops
// the less detailed source only after the better one has arrived, so the requests before that come
// twice. Each incoming request is paired with at most one stored request of another source: a less
// detailed stored one is deleted, a less detailed incoming one is left out of the returned spans
// and requests. The requests come in two parts: better replaces what another source had reported, and
// fresh holds the ones no other source had, which have not been checked against alert rules yet.
// A request sent again is fresh too, and CreateBatch leaves it out.
func (r *ApiRequestRepository) KeepOneSource(agentID string, spans []models.Span, reqs []models.ApiRequest) (keptSpans []models.Span, better, fresh []models.ApiRequest, err error) {
	if agentID == "" || len(reqs) == 0 {
		return spans, nil, reqs, nil
	}
	type spanKey struct{ trace, span string }
	bySpan := make(map[spanKey]*models.Span, len(spans))
	for i := range spans {
		bySpan[spanKey{spans[i].TraceID, spans[i].SpanID}] = &spans[i]
	}
	type traceKey struct{ service, trace string }
	dropped := make(map[traceKey]bool)
	var changed []func() // after the transaction

	err = Transaction(func(tx *sql.Tx) error {
		stored := make(map[string][]sourcedRequest)
		for _, req := range reqs {
			if _, ok := stored[req.ServiceName]; ok {
				continue
			}
			// A Docker Collector before v1.11.0 names shop:api and blog:api both "api". Requests of two
			// containers cannot be told from one request reported twice, so none is removed.
			var containers int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM agent_services WHERE agent_id = ? AND name = ?`, agentID, req.ServiceName).Scan(&containers); err != nil {
				return err
			}
			if containers > 1 {
				stored[req.ServiceName] = nil
				continue
			}
			rows, err := storedRequestsAround(tx, agentID, req.ServiceName, reqs)
			if err != nil {
				return err
			}
			stored[req.ServiceName] = rows
		}
		for _, req := range reqs {
			span := bySpan[spanKey{req.TraceID, req.SpanID}]
			incoming := newSourcedRequest(0, req.TraceID, req.Method, req.Path, req.StatusCode, req.DurationMs, req.CreatedAt, span.Attributes, span.Resource)
			var match *sourcedRequest
			for i := range stored[req.ServiceName] {
				other := &stored[req.ServiceName][i]
				if req.SpanID != "" && other.spanID == req.SpanID && other.traceID == req.TraceID {
					match = nil // sent again: what looks like it from another source is another request
					break
				}
				if match == nil && !other.matched && incoming.sameRequest(*other) {
					match = other
				}
			}
			if match == nil {
				fresh = append(fresh, req)
				continue
			}
			match.matched = true
			if incoming.rank < match.rank {
				dropped[traceKey{req.ServiceName, req.TraceID}] = true
				continue
			}
			better = append(better, req)
			if _, err := tx.Exec(`DELETE FROM api_requests WHERE id = ?`, match.id); err != nil {
				return err
			}
			changed = append(changed, func() { checkedTraffic.changed("api_requests", "", agentID, req.ServiceName, match.start) })
			// The source is part of the condition: with context propagation the app's own spans share the trace.
			starts, err := tx.Query(`DELETE FROM spans WHERE trace_id = ? AND agent_id = ? AND service_name = ?
				AND (CAST(attributes AS TEXT) LIKE '%"everyup.source":"access_log"%' OR CAST(resource AS TEXT) LIKE '%"everyup.source":"ebpf"%') RETURNING start_unix_nano`,
				match.traceID, agentID, req.ServiceName)
			if err != nil {
				return err
			}
			for starts.Next() {
				var start int64
				if err := starts.Scan(&start); err != nil {
					starts.Close()
					return err
				}
				changed = append(changed, func() { checkedTraffic.changed("spans", "", agentID, req.ServiceName, time.Unix(0, start)) })
			}
			if err := starts.Close(); err != nil {
				return err
			}
			if err := starts.Err(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, nil, err
	}
	for _, change := range changed {
		change()
	}
	for _, span := range spans {
		if !dropped[traceKey{span.ServiceName, span.TraceID}] {
			keptSpans = append(keptSpans, span)
		}
	}
	return keptSpans, better, fresh, nil
}

// storedRequestsAround reads the service's stored requests near the incoming ones, oldest first.
func storedRequestsAround(tx *sql.Tx, agentID, serviceName string, reqs []models.ApiRequest) ([]sourcedRequest, error) {
	var from, to time.Time
	accessLog := true // only access log lines come without a duration
	for _, req := range reqs {
		if req.ServiceName != serviceName {
			continue
		}
		accessLog = accessLog && req.DurationMs == 0
		if from.IsZero() || req.CreatedAt.Before(from) {
			from = req.CreatedAt
		}
		if end := req.CreatedAt.Add(time.Duration(req.DurationMs) * time.Millisecond); end.After(to) {
			to = end
		}
	}
	from = from.Add(-requestSourceTolerance - time.Second)
	if accessLog {
		// ponytail: the better source stored the start, the line has the end. A request that took
		// over a minute is not found and stays counted twice.
		from = from.Add(-time.Minute)
	}
	rows, err := tx.Query(`
		SELECT r.id, r.trace_id, r.span_id, r.method, r.path, r.status_code, r.duration_ms, r.created_at, COALESCE(s.attributes,''), COALESCE(s.resource,'')
		FROM api_requests r JOIN spans s ON s.trace_id = r.trace_id AND s.span_id = r.span_id
		WHERE r.agent_id = ? AND r.service_name = ? AND r.created_at >= ? AND r.created_at <= ? AND (NOT ? OR r.duration_ms > 0)
		ORDER BY r.created_at`, agentID, serviceName, from.UTC(), to.Add(requestSourceTolerance+time.Second).UTC(), accessLog)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var found []sourcedRequest
	for rows.Next() {
		var id int64
		var status, durationMs int
		var traceID, spanID, method, path, attributes, resource string
		var start time.Time
		if err := rows.Scan(&id, &traceID, &spanID, &method, &path, &status, &durationMs, &start, &attributes, &resource); err != nil {
			return nil, err
		}
		request := newSourcedRequest(id, traceID, method, path, status, durationMs, start, []byte(attributes), []byte(resource))
		request.spanID = spanID
		found = append(found, request)
	}
	return found, rows.Err()
}
