package webclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/aiturn/everyup/agent/internal/capabilities"
	"github.com/aiturn/everyup/agent/internal/state"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	"google.golang.org/protobuf/proto"
)

type Client struct {
	baseURL string
	token   string
	client  *http.Client
}

type EnrollmentRequest struct {
	AgentName string `json:"agentName"`
	Version   string `json:"version,omitempty"`
}

type EnrollmentResponse struct {
	AgentID string `json:"agentId"`
}

type EventRequest struct {
	AgentID string             `json:"agentId"`
	Events  []state.AuditEvent `json:"events"`
}

type ServiceSnapshotRequest struct {
	ConfigHash   string              `json:"configHash,omitempty"`
	AgentID      string              `json:"agentId"`
	AgentName    string              `json:"agentName"`
	ObservedAt   time.Time           `json:"observedAt"`
	Services     []ServiceSnapshot   `json:"services"`
	Capabilities capabilities.Report `json:"capabilities"`
	Databases    []Database          `json:"databases,omitempty"`
}

// Database is one that the Collector reads. Problem is why it cannot, or "".
type Database struct {
	ID      string `json:"id"`
	Problem string `json:"problem"`
}

type ServiceSnapshot struct {
	Key          string    `json:"key"`
	Name         string    `json:"name"`
	CheckType    string    `json:"checkType"`
	Endpoint     string    `json:"endpoint"`
	Runtime      string    `json:"runtime,omitempty"`      // detected language runtime ("java", "node", ...)
	Image        string    `json:"image,omitempty"`        // container image ref incl tag
	RestartCount int       `json:"restartCount,omitempty"` // docker container restart count
	CPULimit     float64   `json:"cpuLimit,omitempty"`     // cores the container may use; absent without a limit
	MemoryLimit  int64     `json:"memoryLimit,omitempty"`  // bytes the container may use; absent without a limit
	StartedAt    time.Time `json:"startedAt,omitempty"`    // container start time; UI derives uptime
	Healthy      bool      `json:"healthy"`
	Seen         bool      `json:"seen"`
	Silenced     bool      `json:"silenced"`
	LastError    string    `json:"lastError,omitempty"`
	LastStatus   int       `json:"lastStatus,omitempty"`
	LastLatency  string    `json:"lastLatency,omitempty"`
	UpdatedAt    time.Time `json:"updatedAt,omitempty"`
}

// StatusError is an answer from Web other than success.
type StatusError struct {
	Code int
	Body string
}

func (e *StatusError) Error() string { return fmt.Sprintf("web returned %d: %s", e.Code, e.Body) }

// Rejected returns the status with which Web refused the data itself. Sending the same data again
// gets the same answer; Web answers 503 when it only could not store it at the moment.
func Rejected(err error) (int, bool) {
	var status *StatusError
	if !errors.As(err, &status) {
		return 0, false
	}
	switch status.Code {
	case http.StatusBadRequest, http.StatusRequestEntityTooLarge, http.StatusUnsupportedMediaType, http.StatusUnprocessableEntity, http.StatusInternalServerError:
		return status.Code, true
	}
	return 0, false
}

type OTLPLogBatch struct {
	ServiceName   string
	ContainerID   string
	ContainerName string
	Entries       []OTLPLogEntry
}

type OTLPLogEntry struct {
	Timestamp  time.Time
	Body       string
	Attributes map[string]string
}

func New(baseURL, token string, timeout time.Duration, client *http.Client) *Client {
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	if client == nil {
		client = &http.Client{Timeout: timeout}
	}
	return &Client{
		baseURL: strings.TrimRight(baseURL, "/"),
		token:   token,
		client:  client,
	}
}

func (c *Client) Enabled() bool {
	return c != nil && c.baseURL != "" && c.token != ""
}

func (c *Client) Enroll(ctx context.Context, req EnrollmentRequest) (EnrollmentResponse, error) {
	var out EnrollmentResponse
	if err := c.post(ctx, "/api/v1/agents/enroll", req, &out); err != nil {
		return EnrollmentResponse{}, err
	}
	if out.AgentID == "" {
		return EnrollmentResponse{}, fmt.Errorf("web enrollment response missing agentId")
	}
	return out, nil
}

func (c *Client) SendEvents(ctx context.Context, req EventRequest) error {
	if req.AgentID == "" {
		return fmt.Errorf("agentId is required")
	}
	if len(req.Events) == 0 {
		return nil
	}
	return c.post(ctx, fmt.Sprintf("/api/v1/agents/%s/events", url.PathEscape(req.AgentID)), req, nil)
}

// Disk is one disk in bytes. Size is the space that can be filled.
type Disk struct {
	Mount string  `json:"mount"`
	Used  float64 `json:"used"`
	Size  float64 `json:"size"`
}

type MetricsRequest struct {
	AgentID    string    `json:"agentId"`
	CPUUsage   float64   `json:"cpuUsage"`
	MemTotal   float64   `json:"memTotal"`
	MemUsed    float64   `json:"memUsed"`
	MemUsage   float64   `json:"memUsage"`
	DiskTotal  float64   `json:"diskTotal"`
	DiskUsed   float64   `json:"diskUsed"`
	DiskUsage  float64   `json:"diskUsage"`
	DiskMount  string    `json:"diskMount,omitempty"` // the disk of the three values above: the fullest one
	Disks      []Disk    `json:"disks,omitempty"`
	NetIn      *float64  `json:"netIn"` // null: could not be measured
	NetOut     *float64  `json:"netOut"`
	RecordedAt time.Time `json:"recordedAt"`
}

func (c *Client) SendMetrics(ctx context.Context, req MetricsRequest) error {
	if req.AgentID == "" {
		return fmt.Errorf("agentId is required")
	}
	return c.post(ctx, fmt.Sprintf("/api/v1/agents/%s/metrics", url.PathEscape(req.AgentID)), req, nil)
}

// SendServices returns the databases that Web has for this server. It is nil when Web did not say.
func (c *Client) SendServices(ctx context.Context, req ServiceSnapshotRequest) ([]string, error) {
	if req.AgentID == "" {
		return nil, fmt.Errorf("agentId is required")
	}
	var out struct {
		Databases []string `json:"databases"`
	}
	err := c.post(ctx, fmt.Sprintf("/api/v1/agents/%s/services", url.PathEscape(req.AgentID)), req, &out)
	return out.Databases, err
}

// SendDatabase sends what was read of a database to the address of its own.
func (c *Client) SendDatabase(ctx context.Context, id, signal string, data []byte) error {
	_, err := c.postRaw(ctx, fmt.Sprintf("/api/v1/otlp/databases/%s/v1/%s", url.PathEscape(id), signal), "application/x-protobuf", data)
	return err
}

// SendInventory sends the versions of everything installed (see the inventory package). Web stores a changed
// list before it answers, which can take longer than the other requests may.
func (c *Client) SendInventory(ctx context.Context, report []byte) error {
	client := *c.client
	client.Timeout = max(client.Timeout, time.Minute)
	_, err := (&Client{baseURL: c.baseURL, token: c.token, client: &client}).
		postRaw(ctx, "/api/v1/inventory", "text/tab-separated-values", report)
	return err
}

func (c *Client) ForwardOTLPProtobuf(ctx context.Context, signal string, data []byte) ([]byte, error) {
	path := ""
	switch signal {
	case "logs":
		path = "/api/v1/otlp/v1/logs"
	case "traces":
		path = "/api/v1/otlp/v1/traces"
	case "metrics":
		path = "/api/v1/otlp/v1/metrics"
	default:
		return nil, fmt.Errorf("unsupported OTLP signal %q", signal)
	}
	return c.postRaw(ctx, path, "application/x-protobuf", data)
}

func (c *Client) SendOTLPProtobuf(ctx context.Context, signal string, data []byte) error {
	_, err := c.ForwardOTLPProtobuf(ctx, signal, data)
	return err
}

// SendOTLPLogs sends the logs of several containers in one request.
func (c *Client) SendOTLPLogs(ctx context.Context, batches []OTLPLogBatch) error {
	data, err := encodeOTLPLogs(batches)
	if err != nil || len(data) == 0 {
		return err
	}
	return c.SendOTLPProtobuf(ctx, "logs", data)
}

// SendOTLPLogBatch acknowledges contiguous input entries after each successful
// request. The caller can persist its cursor before the next request starts.
func (c *Client) SendOTLPLogBatch(ctx context.Context, batch OTLPLogBatch, acknowledge func(int) error) error {
	accepted := 0
	var send func(OTLPLogBatch) error
	send = func(part OTLPLogBatch) error {
		data, err := encodeOTLPLogs([]OTLPLogBatch{part})
		if err != nil {
			return err
		}
		// Leave room below the backend's 4 MiB request limit.
		if len(data) > 3<<20 {
			if len(part.Entries) < 2 {
				return fmt.Errorf("single OTLP log exceeds 3 MiB request limit")
			}
			left, right := part, part
			middle := len(part.Entries) / 2
			left.Entries, right.Entries = part.Entries[:middle], part.Entries[middle:]
			if err := send(left); err != nil {
				return err
			}
			return send(right)
		}
		if len(data) > 0 {
			err := c.SendOTLPProtobuf(ctx, "logs", data)
			if code, rejected := Rejected(err); rejected {
				// Kept, these lines would hold back every later line of the container.
				log.Printf("EveryUp Web refused %d log lines of %s with status %d; continuing with the next lines", len(part.Entries), part.ServiceName, code)
			} else if err != nil {
				return err
			}
		}
		accepted += len(part.Entries)
		if acknowledge != nil {
			return acknowledge(accepted)
		}
		return nil
	}
	return send(batch)
}

func encodeOTLPLogs(batches []OTLPLogBatch) ([]byte, error) {
	if len(batches) == 0 {
		return nil, nil
	}

	req := &collectorlogspb.ExportLogsServiceRequest{}
	for _, batch := range batches {
		if batch.ServiceName == "" || len(batch.Entries) == 0 {
			continue
		}
		resourceAttrs := []*commonpb.KeyValue{{Key: "service.name", Value: stringValue(batch.ServiceName)}}
		if batch.ContainerID != "" {
			resourceAttrs = append(resourceAttrs, &commonpb.KeyValue{Key: "container.id", Value: stringValue(batch.ContainerID)})
		}
		if batch.ContainerName != "" {
			resourceAttrs = append(resourceAttrs, &commonpb.KeyValue{Key: "container.name", Value: stringValue(batch.ContainerName)})
		}

		records := make([]*logspb.LogRecord, 0, len(batch.Entries))
		for _, entry := range batch.Entries {
			body := strings.ToValidUTF8(strings.TrimSpace(entry.Body), "�")
			if body == "" {
				continue
			}
			record := &logspb.LogRecord{
				Body: stringValue(body),
				Attributes: []*commonpb.KeyValue{
					{Key: "log.source", Value: stringValue("docker")},
				},
			}
			if !entry.Timestamp.IsZero() {
				record.TimeUnixNano = uint64(entry.Timestamp.UnixNano())
				record.ObservedTimeUnixNano = uint64(time.Now().UnixNano())
			}
			for key, value := range entry.Attributes {
				key = strings.TrimSpace(key)
				if key == "" {
					continue
				}
				record.Attributes = append(record.Attributes, &commonpb.KeyValue{Key: key, Value: stringValue(value)})
			}
			records = append(records, record)
		}
		if len(records) == 0 {
			continue
		}
		req.ResourceLogs = append(req.ResourceLogs, &logspb.ResourceLogs{
			Resource: &resourcepb.Resource{Attributes: resourceAttrs},
			ScopeLogs: []*logspb.ScopeLogs{{
				LogRecords: records,
			}},
		})
	}
	if len(req.ResourceLogs) == 0 {
		return nil, nil
	}

	data, err := proto.Marshal(req)
	if err != nil {
		return nil, fmt.Errorf("encode OTLP logs: %w", err)
	}
	return data, nil
}

func (c *Client) postRaw(ctx context.Context, path, contentType string, data []byte) ([]byte, error) {
	if !c.Enabled() {
		return nil, fmt.Errorf("web client is not configured")
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("create web request: %w", err)
	}
	httpReq.Header.Set("Content-Type", contentType)
	httpReq.Header.Set("Authorization", "Bearer "+c.token)

	resp, err := c.client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("send web request: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("read web response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, &StatusError{Code: resp.StatusCode, Body: strings.TrimSpace(string(body))}
	}
	return body, nil
}

func stringValue(value string) *commonpb.AnyValue {
	return &commonpb.AnyValue{Value: &commonpb.AnyValue_StringValue{StringValue: value}}
}
func (c *Client) post(ctx context.Context, path string, payload interface{}, out interface{}) error {
	if !c.Enabled() {
		return fmt.Errorf("web client is not configured")
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode web request: %w", err)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, bytes.NewReader(data))
	if err != nil {
		return fmt.Errorf("create web request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+c.token)

	resp, err := c.client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("send web request: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("read web response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("web returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	if out != nil && len(body) > 0 {
		if err := json.Unmarshal(body, out); err != nil {
			return fmt.Errorf("decode web response: %w", err)
		}
	}
	return nil
}
