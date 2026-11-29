package alerter

import (
	"time"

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
	AlertTypeUptime     = "uptime" // "healthcheck" before v1.2.0; providers fall back to the uptime message for it
	AlertTypeLog        = "log"
	AlertTypeResource   = "resource"
	AlertTypeEndpoint   = "endpoint"
	AlertTypeSystem     = "system"
	AlertTypeApiRequest = "api_request"
	AlertTypeOtelMetric = "otel_metric"
)

// Channel types — mirror the notification_channels.type column in the database.
// Manager.sendToChannel() (manager.go) switches on these to pick the AlertProvider:
//
//	ChannelTypeDiscord  → NewDiscordProvider  (discord.go)
//	ChannelTypeTelegram → NewTelegramProvider (telegram.go)
//	ChannelTypeSlack    → NewSlackProvider    (slack.go)
const (
	ChannelTypeDiscord  = "discord"
	ChannelTypeTelegram = "telegram"
	ChannelTypeSlack    = "slack"
)

// Notification represents an alert notification
type Notification struct {
	RuleID      string // alert rule ID that triggered this notification (empty for non-rule alerts)
	ServiceID   string
	ServiceName string
	Status      models.ServiceStatus // "healthy" | "unhealthy"
	Message     string
	Time        time.Time

	// Log alert fields
	AlertType string // "uptime" | "log" | "resource" | "endpoint" | ...
	LogLevel  string // "error" | "warn" (info/debug/trace are not currently dispatched)
	Metadata  map[string]interface{}

	// Resource alert fields
	HostID    string
	HostName  string
	Metric    string // "cpu" | "memory" | "disk" | "http_status" | "response_time"
	Value     float64
	Threshold float64
	Severity  string // "critical" | "warning" | "info"

	// Endpoint alert fields
	StatusCode int // HTTP status code (endpoint rules)
}
