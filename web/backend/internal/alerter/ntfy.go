package alerter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// DefaultNtfyServer is used when the channel leaves the server URL empty.
const DefaultNtfyServer = "https://ntfy.sh"

// ntfyMessageLimit is in bytes; a longer message arrives as a file or not at all (docs.ntfy.sh/publish).
const ntfyMessageLimit = 4096

// ntfy's own topic rule.
var ntfyTopicPattern = regexp.MustCompile(`^[-_A-Za-z0-9]{1,64}$`)

// NtfyProvider publishes to a ntfy topic with the JSON API (UTF-8 safe titles).
type NtfyProvider struct {
	cfg    models.NtfyConfig
	client *http.Client
}

// NewNtfyProvider validates the config and builds the provider.
func NewNtfyProvider(cfg models.NtfyConfig) (*NtfyProvider, error) {
	cfg.ServerURL = strings.TrimRight(strings.TrimSpace(cfg.ServerURL), "/")
	if cfg.ServerURL == "" {
		cfg.ServerURL = DefaultNtfyServer
	}
	cfg.Topic = strings.TrimSpace(cfg.Topic)
	if !ntfyTopicPattern.MatchString(cfg.Topic) {
		return nil, fmt.Errorf("ntfy topic must be 1-64 letters, digits, '-' or '_'")
	}
	if strings.ContainsAny(cfg.Token, "\r\n") {
		return nil, fmt.Errorf("invalid ntfy access token")
	}
	if err := netguard.ValidateURL(cfg.ServerURL); err != nil {
		return nil, err
	}
	return &NtfyProvider{cfg: cfg, client: netguard.HTTPClient(sendTimeout)}, nil
}

// ntfyPriority maps severity to ntfy's 1-5 scale; recoveries and tests use the default 3.
func ntfyPriority(n Notification) (int, []string) {
	switch {
	case n.Recovered:
		return 3, []string{"white_check_mark"}
	case n.AlertType == AlertTypeTest:
		return 3, []string{"bell"}
	case n.Severity == "critical" || n.LogLevel == "error":
		return 5, []string{"rotating_light"}
	case n.Severity == "warning" || n.LogLevel == "warn":
		return 4, []string{"warning"}
	}
	return 3, nil
}

// Send publishes one message.
func (p *NtfyProvider) Send(n Notification) error {
	priority, tags := ntfyPriority(n)
	link := targetLink(n)
	msg := map[string]interface{}{
		"topic":    p.cfg.Topic,
		"title":    plainTitle(n),
		"message":  plainText(n, ntfyMessageLimit, byteLen),
		"priority": priority,
	}
	if len(tags) > 0 {
		msg["tags"] = tags
	}
	if link != "" {
		msg["click"] = link
	}
	if ack := ackLink(n); ack != "" {
		msg["actions"] = []map[string]interface{}{{"action": "view", "label": "확인 처리", "url": ack, "clear": true}}
	}
	body, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("failed to marshal ntfy message: %w", err)
	}
	req, err := http.NewRequest(http.MethodPost, p.cfg.ServerURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("invalid ntfy request: %w", redactURL(err))
	}
	req.Header.Set("Content-Type", "application/json")
	if p.cfg.Token != "" {
		req.Header.Set("Authorization", "Bearer "+p.cfg.Token)
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to send ntfy message: %w", redactURL(err))
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return fmt.Errorf("ntfy returned status %d", resp.StatusCode)
	}
	return nil
}
