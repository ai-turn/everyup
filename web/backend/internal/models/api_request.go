package models

import (
	"time"
)

// ApiRequest represents an HTTP request projected from an OTel SERVER span.
// Direct ingest paths were removed; do not write to this table outside the
// OTLP traces handler.
type ApiRequest struct {
	ID           int64     `json:"id"`
	ServiceID    string    `json:"serviceId"`
	AgentID      string    `json:"agentId,omitempty"`
	ServiceName  string    `json:"serviceName,omitempty"`
	RequestID    string    `json:"requestId"`
	TraceID      string    `json:"traceId,omitempty"`
	SpanID       string    `json:"spanId,omitempty"`
	Method       string    `json:"method"`
	Path         string    `json:"path"`
	PathTemplate string    `json:"pathTemplate"`
	Route        string    `json:"route,omitempty"`
	StatusCode   int       `json:"statusCode"`
	DurationMs   int       `json:"durationMs"`
	ClientIP     string    `json:"clientIp,omitempty"`
	Error        string    `json:"error,omitempty"`
	IsError      bool      `json:"isError"`
	CreatedAt    time.Time `json:"createdAt"`
}

// ApiRequestStatBucket is one time bucket of request aggregates for the trends
// chart. Percentiles are computed only over requests with a known duration
// (durationMs > 0); access-log synthetic rows have no duration and are counted
// for volume/errors but excluded from latency.
type ApiRequestStatBucket struct {
	Time       time.Time `json:"time"`
	Count      int       `json:"count"`
	ErrorCount int       `json:"errorCount"`
	// Status-code classes for the stacked volume bars (2xx·3xx·4xx·5xx, the
	// rest is Count minus these four). ErrorCount stays 5xx-or-OTel-ERROR.
	Count2xx int `json:"count2xx"`
	Count3xx int `json:"count3xx"`
	Count4xx int `json:"count4xx"`
	Count5xx int `json:"count5xx"`
	P50      int `json:"p50"`
	P95      int `json:"p95"`
	P99      int `json:"p99"`
	Timed    int `json:"timed"` // requests contributing to percentiles
}

// ApiRequestStats is the request volume, errors and percentiles over a window.
type ApiRequestStats struct {
	StepSeconds int                    `json:"stepSeconds"` // the length of a bucket
	Buckets     []ApiRequestStatBucket `json:"buckets"`
	// Targets is, for a server, the same requests counted for each app and container that received any.
	Targets []ApiRequestTargetCount `json:"targets,omitempty"`
}

// ApiRequestTargetCount is what one app or container has of a server's requests.
type ApiRequestTargetCount struct {
	TrafficTarget
	Count      int `json:"count"`
	ErrorCount int `json:"errorCount"`
	P95        int `json:"p95"`
	Timed      int `json:"timed"`
	// The same for each bucket of the answer, in the same order. A p95 of 0 is not measured.
	Series ApiRequestTargetSeries `json:"series"`
}

// ApiRequestTargetSeries has a number per bucket: a week of a server's targets is thousands of them.
type ApiRequestTargetSeries struct {
	Count      []int `json:"count"`
	ErrorCount []int `json:"errorCount"`
	P95        []int `json:"p95"`
}

// ApiRequestStatusSummary aggregates status-code classes over a window.
type ApiRequestStatusSummary struct {
	Count2xx   int `json:"count2xx"`
	Count3xx   int `json:"count3xx"`
	Count4xx   int `json:"count4xx"`
	Count5xx   int `json:"count5xx"`
	CountOther int `json:"countOther"` // 1xx / unknown status
	// Same definitions as the trends chart (WindowStats): errors are 5xx or an
	// OTel ERROR status, p95 covers only requests with a known duration.
	ErrorCount int `json:"errorCount"`
	P95        int `json:"p95"`
	Timed      int `json:"timed"`
}

// ApiRequestCount is the number of requests and errors in a window for one
// target: a direct app (ServiceID), a Docker container (AgentID + ServiceKey),
// or everything one Docker Collector received (AgentID alone).
type ApiRequestCount struct {
	ServiceID  string `json:"serviceId,omitempty"`
	AgentID    string `json:"agentId,omitempty"`
	ServiceKey string `json:"serviceKey,omitempty"`
	Count      int    `json:"count"`
	ErrorCount int    `json:"errorCount"`
}

// ApiEndpointPoint is one time bucket of an endpoint's sparklines (errors and
// p95). Only buckets with requests are returned; the client fills the rest.
type ApiEndpointPoint struct {
	Time       time.Time `json:"time"`
	Count      int       `json:"count"`
	ErrorCount int       `json:"errorCount"`
	P95        int       `json:"p95"`
}

// ApiEndpointStat aggregates one method + path template over a window.
// Path is the raw path when the request had no template.
type ApiEndpointStat struct {
	TrafficTarget        // for a server: whose endpoint it is
	Method        string `json:"method"`
	Path          string `json:"path"`
	Count         int    `json:"count"`
	ErrorCount    int    `json:"errorCount"`
	P50           int    `json:"p50"`
	P95           int    `json:"p95"`
	P99           int    `json:"p99"`
	Timed         int    `json:"timed"`
	// The trend, one per bucket of the answer.
	Series []ApiEndpointPoint `json:"series,omitempty"`
}

// ApiEndpointStats is the first endpoints of a window, and all of them added up.
type ApiEndpointStats struct {
	StepSeconds int               `json:"stepSeconds"` // the length of a bucket
	Endpoints   []ApiEndpointStat `json:"endpoints"`
	Total       int               `json:"total"` // how many endpoints
	Count       int               `json:"count"` // requests of all of them
	ErrorCount  int               `json:"errorCount"`
}

// ApiRequestErrorGroup is one "same failure" bucket: an endpoint failing with the
// same status code and message. Answers "which API failed, with what, when".
type ApiRequestErrorGroup struct {
	TrafficTarget           // for a server: whose endpoint it is
	Method        string    `json:"method"`
	Path          string    `json:"path"` // template, or the raw path without one
	StatusCode    int       `json:"statusCode"`
	Message       string    `json:"message"` // span status message, empty when none
	Count         int       `json:"count"`
	FirstAt       time.Time `json:"firstAt"`
	LastAt        time.Time `json:"lastAt"`
	// Counts per time bucket (only non-empty buckets); the client fills gaps.
	Series []ApiRequestErrorPoint `json:"series"`
}

// ApiRequestErrorPoint is one time bucket of an error group.
type ApiRequestErrorPoint struct {
	Time  time.Time `json:"time"`
	Count int       `json:"count"`
}

// ApiRequestErrorGroups is the first kinds of failure of a window, and all of them added up.
type ApiRequestErrorGroups struct {
	StepSeconds int                    `json:"stepSeconds"` // the length of a bucket
	Groups      []ApiRequestErrorGroup `json:"groups"`
	Total       int                    `json:"total"` // how many kinds
	Count5xx    int                    `json:"count5xx"`
	Count4xx    int                    `json:"count4xx"`
	CountOtel   int                    `json:"countOtel"` // answered below 400, but recorded as an error
}

// ApiRequestFilter holds query parameters for listing captured requests.
type ApiRequestFilter struct {
	// ServerID asks for the requests of all apps and containers of a server.
	ServerID    string
	ServiceID   string
	AgentID     string
	ServiceName string
	TraceID     string
	MinStatus   int
	MaxStatus   int
	Methods     []string
	PathPrefix  string
	Search      string
	ErrorsOnly  bool
	From        time.Time
	To          time.Time
	// The window of the per-bucket trends, when it is wider than the one counted.
	SeriesFrom time.Time
	SeriesTo   time.Time
	Limit      int
	Offset     int

	// Exact endpoint match: path_template, or path when the template is empty.
	PathTemplate string
	// Exact failure message; nil means no filter, pointer to empty means no message.
	ErrorMessage *string
}

// ApiRequestOverview is the trend, the kinds of failure and the endpoints of one window.
type ApiRequestOverview struct {
	Stats     ApiRequestStats       `json:"stats"`
	Errors    ApiRequestErrorGroups `json:"errors"`
	Endpoints ApiEndpointStats      `json:"endpoints"`
}
