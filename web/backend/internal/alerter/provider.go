package alerter

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// AlertProvider defines the interface for sending notifications
type AlertProvider interface {
	Send(notification Notification) error
}

// ProductName is used as the visible sender/brand in outbound notifications.
const ProductName = "EVERYUP"

// Alert types
const (
	AlertTypeUptime     = "uptime" // "healthcheck" before v1.2.0
	AlertTypeLog        = "log"
	AlertTypeResource   = "resource"
	AlertTypeEndpoint   = "endpoint"
	AlertTypeSystem     = "system"
	AlertTypeApiRequest = "api_request"
	AlertTypeOtelMetric = "otel_metric"
	AlertTypeTest       = "test" // the channel form's test send; never stored in history
)

// Channel types — mirror the notification_channels.type column in the database.
// NewProvider switches on these to pick the AlertProvider.
const (
	ChannelTypeDiscord  = "discord"
	ChannelTypeTelegram = "telegram"
	ChannelTypeSlack    = "slack"
	ChannelTypeWebhook  = "webhook"
	ChannelTypeEmail    = "email"
	ChannelTypeNtfy     = "ntfy"
)

// sendTimeout bounds one delivery attempt. The manager retries on top of it.
const sendTimeout = 10 * time.Second

// httpClient serves the fixed-host providers (Telegram, Discord, Slack). Their
// hosts are pinned (api.telegram.org, ValidateWebhookURL), so no SSRF dialer.
// Providers that call a user-chosen host use netguard.HTTPClient instead.
var httpClient = &http.Client{Timeout: sendTimeout}

// redactURL drops the request URL net/http puts in its errors. Channel URLs carry
// secrets (bot token, webhook token) and send errors are logged and stored in
// notification history.
func redactURL(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err
	}
	return err
}

// NewProvider builds the provider for a channel from its stored JSON config.
// The manager and the channel test endpoints share it, so a channel that tests
// fine is sent the same way.
func NewProvider(channelType, configJSON string) (AlertProvider, error) {
	parse := func(v interface{}) error {
		if err := json.Unmarshal([]byte(configJSON), v); err != nil {
			return fmt.Errorf("invalid %s configuration", channelType)
		}
		return nil
	}
	switch channelType {
	case ChannelTypeTelegram:
		var c models.TelegramConfig
		if err := parse(&c); err != nil {
			return nil, err
		}
		if c.BotToken == "" || c.ChatID == "" {
			return nil, fmt.Errorf("Telegram bot token and chat ID are required")
		}
		return NewTelegramProvider(c.BotToken, c.ChatID), nil
	case ChannelTypeDiscord, ChannelTypeSlack:
		var c models.DiscordConfig // Slack has the same single field
		if err := parse(&c); err != nil {
			return nil, err
		}
		if err := ValidateWebhookURL(channelType, c.WebhookURL); err != nil {
			return nil, err
		}
		if channelType == ChannelTypeSlack {
			return NewSlackProvider(c.WebhookURL), nil
		}
		return NewDiscordProvider(c.WebhookURL), nil
	case ChannelTypeWebhook:
		var c models.WebhookConfig
		if err := parse(&c); err != nil {
			return nil, err
		}
		return NewWebhookProvider(c)
	case ChannelTypeEmail:
		var c models.EmailConfig
		if err := parse(&c); err != nil {
			return nil, err
		}
		return NewEmailProvider(c)
	case ChannelTypeNtfy:
		var c models.NtfyConfig
		if err := parse(&c); err != nil {
			return nil, err
		}
		return NewNtfyProvider(c)
	}
	return nil, fmt.Errorf("unsupported channel type: %s", channelType)
}

// targetLink is the EveryUp page for the notification's target, or "" when
// EVERYUP_PUBLIC_URL is not set (the server cannot know its own address).
// Paths are the legacy per-target routes; the frontend looks up the server and
// redirects (LegacyTargetRedirect, LegacyContainerRedirect).
func targetLink(n Notification) string {
	cfg := config.Get()
	if cfg == nil || cfg.Server.PublicURL == "" {
		return ""
	}
	path := HistoryPath
	switch {
	case n.Metric == string(models.AlertMetricDBAttention) && n.ServerID != "":
		// Its tab shows the block, its session and the queries of that time, which the outage's screen does not.
		at := n.StartedAt
		if at.IsZero() {
			at = n.Time
		}
		path = atTime(DatabasePath(n.ServerID, n.ServiceID), at, url.Values{})
	case strings.HasPrefix(n.AckID, "b-") || n.AckID != "" && n.Recovered:
		// The outage's own screen says since when, why and what was sent. A monitor that is still down
		// shows the same on its page.
		path = "/incidents/" + url.PathEscape(n.AckID)
	case n.AlertType == AlertTypeResource && n.HostID != "":
		path = "/infrastructure/" + url.PathEscape(n.HostID)
	case n.AlertType == AlertTypeEndpoint && n.ServiceID != "":
		// Docker Collector services are "agentID/serviceKey" (ServiceRuleEvaluator.EvaluateAgent).
		if agentID, key, ok := strings.Cut(n.ServiceID, "/"); ok {
			path = containerPath(agentID, key)
		} else {
			path = "/uptime/" + url.PathEscape(n.ServiceID)
		}
	case n.App != "":
		query := url.Values{}
		if n.AlertType == AlertTypeLog {
			query.Set("level", strings.ToLower(n.LogLevel))
		}
		path = atTime(AppPath(n.AlertType, n.App), n.Time, query)
	case n.AlertType == AlertTypeApiRequest && n.ServerID != "":
		path = atTime(ServerRequestsPath(n.ServerID), n.Time, url.Values{})
	}
	return strings.TrimRight(cfg.Server.PublicURL, "/") + path
}

// atTime adds when the alert was sent. The screen turns it into the shortest range that still holds that
// moment (alertRange in incidentRange.ts), so the link works hours later too.
func atTime(path string, at time.Time, query url.Values) string {
	query.Set("at", at.UTC().Format(time.RFC3339))
	sep := "?"
	if strings.Contains(path, "?") {
		sep = "&"
	}
	return path + sep + query.Encode()
}

// ServerRequestsPath is the API requests of a whole server, for a rule on all of its containers.
func ServerRequestsPath(serverID string) string {
	return "/servers/" + url.PathEscape(serverID) + "/api"
}

// DatabasePath is the tab of a server with the database chosen.
func DatabasePath(serverID, id string) string {
	return "/servers/" + url.PathEscape(serverID) + "/databases?db=" + url.QueryEscape(id)
}

// HistoryPath is where an alert without a known target leads.
const HistoryPath = "/alerts?tab=history"

func containerPath(agentID, key string) string {
	return "/services/" + url.PathEscape(agentID) + "/" + url.PathEscape(key)
}

// AppPath is the screen of an app (Notification.App) that shows what a log, API request or metric
// alert is about.
func AppPath(alertType, app string) string {
	var route, tab string
	switch alertType {
	case AlertTypeLog:
		route, tab = "/logs/", "logs"
	case AlertTypeApiRequest:
		route, tab = "/api/", "requests"
	case AlertTypeOtelMetric:
		route, tab = "/metrics/", "metrics"
	}
	if app == "" || route == "" {
		return HistoryPath
	}
	if agentID, key, ok := strings.Cut(app, "/"); ok {
		return containerPath(agentID, key) + "?tab=" + tab
	}
	return route + url.PathEscape(app)
}

// appOf is Notification.App for telemetry that came in with an app's own key (serviceID) or through a
// Docker Collector, which names only the container. "" when no such app or container is known.
func appOf(serviceID, agentID, name string) string {
	if serviceID != "" {
		// A log service from before the direct connections has no app screen.
		if app, err := database.NewObservedServiceRepository().GetByID(serviceID); err != nil || app == nil {
			return ""
		}
		return serviceID
	}
	if key := database.NewAgentRepository().ServiceKeyByName(agentID, name); key != "" {
		return agentID + "/" + key
	}
	return ""
}

// RuleApp is Notification.App for a request rule: its app or container. A rule on a whole Docker
// Collector has none.
func RuleApp(rule *models.AlertRule) string {
	if rule.ServiceID != nil && *rule.ServiceID != "" {
		return *rule.ServiceID
	}
	if rule.AgentID != nil && *rule.AgentID != "" && rule.ServiceKey != nil && *rule.ServiceKey != "" {
		return *rule.AgentID + "/" + *rule.ServiceKey
	}
	return ""
}

// ackLink is the login-required page that acknowledges the alert's outage or breach, or "" when
// there is nothing to acknowledge or EVERYUP_PUBLIC_URL is not set. The link carries only the ID:
// no token or signature, so a forwarded message lets nobody acknowledge without an account.
func ackLink(n Notification) string {
	cfg := config.Get()
	if n.AckID == "" || n.Recovered || n.Acknowledged || cfg == nil || cfg.Server.PublicURL == "" {
		return ""
	}
	return strings.TrimRight(cfg.Server.PublicURL, "/") + "/incidents/" + url.PathEscape(n.AckID) + "?ack=1"
}

// Notification represents an alert notification
type Notification struct {
	RuleID      string // alert rule ID that triggered this notification (empty for non-rule alerts)
	ServiceID   string
	ServiceName string
	Message     string // the sentence, without the target's name; history and webhooks carry it as is
	// Headline is what the title says about the target, when the title alone must tell what happens (a disk
	// of the server and when it is full). Message does not repeat it.
	Headline string
	Time     time.Time

	// App is the app a log, API request or metric alert is about, for its link: an app ID, or
	// "agentID/serviceKey" for a container. Empty when it is not known.
	App string
	// ServerKey is what ServerOf looks up when neither HostID nor ServiceID belongs to the server.
	ServerKey string
	// ServerName goes before the target's name in the title. The manager fills in both.
	ServerID, ServerName string
	// Criterion is the rule's condition as every channel shows it (plain.go).
	Criterion string

	// Log alert fields
	AlertType string // "uptime" | "log" | "resource" | "endpoint" | ...
	LogLevel  string // "error" | "warn" (info/debug/trace are not currently dispatched)
	Metadata  map[string]interface{}

	// Resource alert fields
	HostID    string
	HostName  string
	Metric    string // "cpu" | "memory" | "disk" | "disk_forecast" | "http_status" | "response_time"
	Value     float64
	Threshold float64
	Severity  string // "critical" | "warning" | "info"

	// Endpoint alert fields
	StatusCode int // HTTP status code (endpoint rules)

	// Recovered marks the "back to normal" notification a rule sends after it
	// stops breaching (Severity is "info" then).
	Recovered bool

	// AckID is the outage ("12") or rule breach ("b-5") the alert belongs to. The message then
	// carries a 확인 처리 link to /incidents/<AckID>?ack=1, unless it is over or acknowledged.
	// Empty: the alert has no outage.
	AckID string
	// StartedAt is when the problem began; a recovery says how long it lasted. Zero when that is
	// not known or means nothing (a certificate).
	StartedAt time.Time
	// Acknowledged marks the one-time "<name>이 확인했습니다" notice (webhook status "acknowledged").
	Acknowledged bool
	// Repeat marks a repeat of an alert that was sent before (repeat.go).
	Repeat bool
	// Note is stored in notification_history.note ("반복 2/6", "확인 알림"); empty for a first alert.
	Note string
}

// record is the sentence for the screens, which show no title: history and the outage.
func (n Notification) record() string {
	if n.Headline == "" {
		return n.Message
	}
	return n.Headline + ". " + n.Message
}

// Kinds of a send, stored in notification_history.kind. The outage timeline reads them.
const (
	KindAlert    = "alert"
	KindRepeat   = "repeat"
	KindRecovery = "recovery"
	KindNotice   = "notice" // someone acknowledged the outage
)

func (n Notification) kind() string {
	switch {
	case n.Acknowledged:
		return KindNotice
	case n.Recovered:
		return KindRecovery
	case n.Repeat:
		return KindRepeat
	}
	return KindAlert
}
