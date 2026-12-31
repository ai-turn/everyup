package alerter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// WebhookPayload is the JSON body of a generic webhook. It is a public contract
// (docs/guide/notifications.md): add fields, never rename or remove them, and
// bump Version only for a breaking change.
type WebhookPayload struct {
	Version   int                    `json:"version"`            // 1
	Event     string                 `json:"event"`              // "alert" | "test"
	Status    string                 `json:"status"`             // "firing" | "resolved"
	AlertType string                 `json:"alertType"`          // "uptime" | "endpoint" | "resource" | "log" | "api_request" | "otel_metric" | "system" | "test"
	Severity  string                 `json:"severity,omitempty"` // "critical" | "warning" | "info"
	Title     string                 `json:"title"`
	Message   string                 `json:"message"`
	RuleID    string                 `json:"ruleId,omitempty"`
	Target    WebhookTarget          `json:"target"`
	Metric    string                 `json:"metric,omitempty"`
	Value     *float64               `json:"value,omitempty"`
	Threshold *float64               `json:"threshold,omitempty"`
	LogLevel  string                 `json:"logLevel,omitempty"`
	Metadata  map[string]interface{} `json:"metadata,omitempty"`
	Time      time.Time              `json:"time"`                // RFC 3339
	StartedAt *time.Time             `json:"startedAt,omitempty"` // recoveries: when the problem began
	URL       string                 `json:"url,omitempty"`       // EveryUp page; needs EVERYUP_PUBLIC_URL
	AckURL    string                 `json:"ackUrl,omitempty"`    // login-required 확인 처리 page; needs EVERYUP_PUBLIC_URL
	Note      string                 `json:"note,omitempty"`      // "반복 2/6", "확인 알림"
}

// WebhookTarget is what the alert is about.
type WebhookTarget struct {
	Type string `json:"type"` // "service" | "host" | "system"
	ID   string `json:"id,omitempty"`
	Name string `json:"name"`
}

// WebhookProvider POSTs WebhookPayload to a user-chosen URL through the SSRF guard.
type WebhookProvider struct {
	cfg    models.WebhookConfig
	client *http.Client
}

// NewWebhookProvider validates the config and builds the provider.
func NewWebhookProvider(cfg models.WebhookConfig) (*WebhookProvider, error) {
	cfg.URL = strings.TrimSpace(cfg.URL)
	cfg.HeaderName = strings.TrimSpace(cfg.HeaderName)
	if cfg.URL == "" {
		return nil, fmt.Errorf("webhook URL is required")
	}
	if err := netguard.ValidateURL(cfg.URL); err != nil {
		return nil, err
	}
	if cfg.HeaderName != "" {
		if strings.ContainsAny(cfg.HeaderName, " :\r\n") {
			return nil, fmt.Errorf("invalid header name")
		}
		if strings.ContainsAny(cfg.HeaderValue, "\r\n") {
			return nil, fmt.Errorf("invalid header value")
		}
	}
	return &WebhookProvider{cfg: cfg, client: netguard.HTTPClient(sendTimeout)}, nil
}

func buildWebhookPayload(n Notification) WebhookPayload {
	kind, id, name := notificationTarget(n)
	p := WebhookPayload{
		Version:   1,
		Event:     "alert",
		Status:    "firing",
		AlertType: n.AlertType,
		Severity:  n.Severity,
		Title:     plainTitle(n),
		Message:   n.Message,
		RuleID:    n.RuleID,
		Target:    WebhookTarget{Type: kind, ID: id, Name: name},
		Metric:    n.Metric,
		LogLevel:  n.LogLevel,
		Metadata:  n.Metadata,
		Time:      n.Time,
		URL:       targetLink(n),
		AckURL:    ackLink(n),
		Note:      n.Note,
	}
	if n.AlertType == AlertTypeTest {
		p.Event = "test"
	}
	if n.Recovered {
		p.Status = "resolved"
		if !n.StartedAt.IsZero() {
			p.StartedAt = &n.StartedAt
		}
	}
	if n.Acknowledged {
		p.Status = "acknowledged"
	}
	if n.Metric != "" && n.AlertType != AlertTypeLog {
		v, t := n.Value, n.Threshold
		p.Threshold = &t
		if !math.IsInf(v, 0) { // a disk that does not grow has no hours left to tell, and JSON no infinity
			p.Value = &v
		}
	}
	return p
}

// Send posts the payload. Any 2xx is success.
func (p *WebhookProvider) Send(n Notification) error {
	body, err := json.Marshal(buildWebhookPayload(n))
	if err != nil {
		return fmt.Errorf("failed to marshal webhook payload: %w", err)
	}
	req, err := http.NewRequest(http.MethodPost, p.cfg.URL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("invalid webhook request: %w", redactURL(err))
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", ProductName)
	if p.cfg.HeaderName != "" {
		req.Header.Set(p.cfg.HeaderName, p.cfg.HeaderValue)
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to send webhook: %w", redactURL(err))
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("webhook returned status %d", resp.StatusCode)
	}
	return nil
}
