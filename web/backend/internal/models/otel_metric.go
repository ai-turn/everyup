package models

import (
	"encoding/json"
	"time"
)

// MetricExemplar is a single measurement a data point kept a trace ID for.
// Exemplars are the standard bridge from an aggregate back to one request:
// without them a p95 names a number but no way to see what was slow.
type MetricExemplar struct {
	TraceID string    `json:"traceId"`
	SpanID  string    `json:"spanId,omitempty"`
	Value   float64   `json:"value"`
	Time    time.Time `json:"time"`
}

// OtelMetric is one OTLP metric data point flattened into a row. Gauges and
// sums carry Value; the histogram family (histogram, exponential histogram,
// summary) carries Count and Total with Value set to the average. Explicit
// bucket histograms additionally keep BucketBounds/BucketCounts so quantiles
// stay recoverable — the average alone hides tail latency.
type OtelMetric struct {
	ID           int64           `json:"id"`
	ServiceID    string          `json:"serviceId,omitempty"`
	AgentID      string          `json:"agentId,omitempty"`
	ServiceName  string          `json:"serviceName,omitempty"`
	MetricName   string          `json:"metricName"`
	MetricType   string          `json:"metricType"`
	Unit         string          `json:"unit,omitempty"`
	Attributes   json.RawMessage `json:"attributes,omitempty"`
	Value        float64         `json:"value"`
	Count        uint64          `json:"count,omitempty"`
	Total        float64         `json:"total,omitempty"`
	TimeUnixNano uint64          `json:"timeUnixNano"`
	CreatedAt    time.Time       `json:"createdAt"`
	ReceivedAt   *time.Time      `json:"receivedAt,omitempty"`
	Description  string          `json:"description,omitempty"`
	Resource     json.RawMessage `json:"resource,omitempty"`
	Scope        json.RawMessage `json:"scope,omitempty"`

	// BucketBounds holds the N upper bounds of an explicit histogram and
	// BucketCounts the N+1 per-bucket observation counts (the extra slot is the
	// +Inf overflow). Temporality mirrors OTLP: 1 = delta, 2 = cumulative.
	BucketBounds      json.RawMessage `json:"bucketBounds,omitempty"`
	BucketCounts      json.RawMessage `json:"bucketCounts,omitempty"`
	Temporality       int             `json:"temporality,omitempty"`
	StartTimeUnixNano uint64          `json:"startTimeUnixNano,omitempty"`
	IsMonotonic       bool            `json:"isMonotonic,omitempty"`
	StreamKey         string          `json:"streamKey,omitempty"`
	StreamLabel       string          `json:"streamLabel,omitempty"`
	// Exemplars is a JSON array of MetricExemplar, kept only for points whose
	// exemplars carry a trace ID.
	Exemplars json.RawMessage `json:"exemplars,omitempty"`
}

// OtelHistogramQuantiles is the latency distribution recovered from stored
// explicit histogram buckets over a time window. Count is the number of
// observations the quantiles were computed from.
type OtelHistogramQuantiles struct {
	Truncated  bool    `json:"truncated,omitempty"`
	MetricName string  `json:"metricName"`
	Unit       string  `json:"unit,omitempty"`
	Count      uint64  `json:"count"`
	P50        float64 `json:"p50"`
	P95        float64 `json:"p95"`
	P99        float64 `json:"p99"`
	// Exemplars are tail measurements (at or above p95) that carry a trace ID,
	// slowest first — the jump from "p95 is 350ms" to the request that was.
	Exemplars []MetricExemplar `json:"exemplars,omitempty"`
}

// OtelMetricName describes one metric a service exports, for the picker UI.
type OtelMetricName struct {
	MetricName     string     `json:"metricName"`
	MetricType     string     `json:"metricType"`
	Unit           string     `json:"unit,omitempty"`
	LastAt         time.Time  `json:"lastAt"`
	LastReceivedAt *time.Time `json:"lastReceivedAt,omitempty"`
	Description    string     `json:"description,omitempty"`
	Breached       bool       `json:"breached,omitempty"`
	Conflicting    bool       `json:"conflicting,omitempty"`
	FreshSeries    int        `json:"freshSeries"`
}

// ObservedServiceMetricName is a retained metric definition in the catalog.
// Direct services set ServiceID; Docker containers set AgentID and ServiceKey
// (ServiceID is empty) so the server list can flag a Docker server's metrics.
type ObservedServiceMetricName struct {
	ServiceID  string `json:"serviceId"`
	AgentID    string `json:"agentId,omitempty"`
	ServiceKey string `json:"serviceKey,omitempty"`
	OtelMetricName
}

// OtelMetricFilter scopes data point reads. AgentID+ServiceName is the
// connected-agent path; ServiceID is the direct or legacy service path.
type OtelMetricFilter struct {
	ServiceID   string
	AgentID     string
	ServiceName string
	MetricName  string
	From        time.Time
	To          time.Time
	Limit       int
	MetricType  string
	Unit        string
	Attributes  map[string]interface{}
	// Series contains opaque series IDs, as returned by Query. Nil
	// means automatic selection; an empty non-nil slice selects no series.
	Series []string
	// MaxSamples is how many steps the asking chart can show. With it, Query answers with Streams and
	// Samples instead of Points.
	MaxSamples int
}

type OtelMetricSeries struct {
	ID          string          `json:"id"`
	Attributes  json.RawMessage `json:"attributes"`
	StreamKey   string          `json:"streamKey,omitempty"`
	StreamLabel string          `json:"streamLabel,omitempty"`
}

type OtelMetricQueryResult struct {
	Points          []OtelMetric       `json:"points"`
	Series          []OtelMetricSeries `json:"series"`
	SelectedSeries  []string           `json:"selectedSeries"`
	SeriesTruncated bool               `json:"seriesTruncated"`
	PointsTruncated bool               `json:"pointsTruncated"`
	PointLimit      int                `json:"pointLimit"`
	// Streams and Samples replace Points when the caller says how many samples it can show.
	Streams []OtelMetricStream `json:"streams,omitempty"`
	Samples []OtelMetricSample `json:"samples,omitempty"`
}

// OtelMetricStream is what the samples of one stored series share.
type OtelMetricStream struct {
	MetricName   string          `json:"metricName"`
	MetricType   string          `json:"metricType"`
	Unit         string          `json:"unit,omitempty"`
	Description  string          `json:"description,omitempty"`
	Attributes   json.RawMessage `json:"attributes,omitempty"`
	StreamKey    string          `json:"streamKey,omitempty"`
	StreamLabel  string          `json:"streamLabel,omitempty"`
	Temporality  int             `json:"temporality,omitempty"`
	IsMonotonic  bool            `json:"isMonotonic,omitempty"`
	BucketBounds json.RawMessage `json:"bucketBounds,omitempty"`
	Resource     json.RawMessage `json:"resource,omitempty"`
	Scope        json.RawMessage `json:"scope,omitempty"`
}

// OtelMetricSample is one point of Streams[Stream]. A chart gets hundreds, so the names are short.
type OtelMetricSample struct {
	Stream  int      `json:"s"`
	At      string   `json:"t"`
	Value   float64  `json:"v"`
	Count   uint64   `json:"c,omitempty"`
	Total   float64  `json:"sum,omitempty"`
	Start   uint64   `json:"start,omitempty"`
	Buckets []uint64 `json:"b,omitempty"`
}

type OtelMetricHealth struct {
	Metrics          []OtelMetricName `json:"metrics"`
	CheckedAt        time.Time        `json:"checkedAt"`
	FreshnessSeconds int              `json:"freshnessSeconds"`
	// SeriesLimit is how many new series a day are stored, set only while the app is beyond it.
	SeriesLimit int `json:"seriesLimit,omitempty"`
	// Cores of the host of a container: its CPU is shown as a share of them. 0 when unknown.
	Cores int `json:"cores,omitempty"`
}
