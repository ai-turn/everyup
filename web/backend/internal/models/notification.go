package models

import (
	"encoding/json"
	"time"
)

// NotificationChannel represents a configured alert channel
type NotificationChannel struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Type      string    `json:"type"`   // "telegram" | "discord" | "slack" | "webhook" | "email" | "ntfy"
	Config    string    `json:"config"` // JSON string
	IsEnabled bool      `json:"isEnabled"`
	CreatedAt time.Time `json:"createdAt"`
}

// NotificationChannelHealth holds aggregated health/usage stats for a channel
type NotificationChannelHealth struct {
	ChannelID    string     `json:"channelId"`
	LastSentAt   *time.Time `json:"lastSentAt,omitempty"`
	SuccessCount int        `json:"successCount"`
	FailedCount  int        `json:"failedCount"`
	RuleCount    int        `json:"ruleCount"`
}

// TelegramConfig holds Telegram bot configuration
type TelegramConfig struct {
	BotToken string `json:"botToken"`
	ChatID   string `json:"chatId"`
}

// DiscordConfig holds Discord webhook configuration
type DiscordConfig struct {
	WebhookURL string `json:"webhookUrl"`
}

// SlackConfig holds Slack incoming webhook configuration
type SlackConfig struct {
	WebhookURL string `json:"webhookUrl"`
}

// WebhookConfig is a generic JSON POST target. HeaderName/HeaderValue are an
// optional secret header (e.g. "Authorization" / "Bearer …").
type WebhookConfig struct {
	URL         string `json:"url"`
	HeaderName  string `json:"headerName,omitempty"`
	HeaderValue string `json:"headerValue,omitempty"`
}

// SMTP security modes for EmailConfig.Security.
const (
	SMTPSecurityStartTLS = "starttls"
	SMTPSecurityTLS      = "tls"
	SMTPSecurityNone     = "none"
)

// EmailConfig is an SMTP account that sends alert mail to one or more addresses.
type EmailConfig struct {
	Host     string   `json:"host"`
	Port     int      `json:"port"`
	Security string   `json:"security"` // SMTPSecurity*; empty means starttls
	Username string   `json:"username,omitempty"`
	Password string   `json:"password,omitempty"`
	From     string   `json:"from"`
	To       []string `json:"to"`
}

// NtfyConfig publishes to a ntfy topic (https://ntfy.sh or a self-hosted server).
type NtfyConfig struct {
	ServerURL string `json:"serverUrl,omitempty"` // empty means https://ntfy.sh
	Topic     string `json:"topic"`
	Token     string `json:"token,omitempty"`
}

// NotificationChannelCreateRequest represents the request to create a channel
type NotificationChannelCreateRequest struct {
	Name   string                 `json:"name"`
	Type   string                 `json:"type"`
	Config map[string]interface{} `json:"config"`
}

// secretConfigKeys are the config fields that hold each channel type's secrets.
// MaskConfig redacts them and KeepStoredSecret restores them, so they share one list.
// A webhook URL often carries its own token (n8n, Teams), so it is a secret too.
var secretConfigKeys = map[string][]string{
	"telegram": {"botToken"},
	"discord":  {"webhookUrl"},
	"slack":    {"webhookUrl"},
	"webhook":  {"url", "headerValue"},
	"email":    {"password"},
	"ntfy":     {"token"},
}

const maskedSecret = "***"

// MaskConfig returns a copy of the channel with sensitive config fields redacted.
// Use this before returning channels in API responses.
func (ch *NotificationChannel) MaskConfig() NotificationChannel {
	masked := *ch
	keys := secretConfigKeys[ch.Type]
	var cfg map[string]interface{}
	if len(keys) == 0 || json.Unmarshal([]byte(ch.Config), &cfg) != nil {
		return masked
	}
	for _, key := range keys {
		if v, _ := cfg[key].(string); v != "" {
			cfg[key] = maskedSecret
		}
	}
	if b, err := json.Marshal(cfg); err == nil {
		masked.Config = string(b)
	}
	return masked
}

// KeepStoredSecret fills the request's secrets from the stored channel when the
// client sent them back empty or masked. The edit form never sees the real
// secrets, so saving without retyping them must not overwrite them. A type change
// has nothing to fall back on and is left for validation to reject.
// ponytail: an optional secret (ntfy token, webhook header value) cannot be
// cleared by sending it empty; clear the header name or recreate the channel.
func (ch *NotificationChannel) KeepStoredSecret(req *NotificationChannelCreateRequest) {
	keys := secretConfigKeys[req.Type]
	if len(keys) == 0 || req.Type != ch.Type {
		return
	}
	var stored map[string]interface{}
	if json.Unmarshal([]byte(ch.Config), &stored) != nil {
		return
	}
	if req.Config == nil {
		req.Config = map[string]interface{}{}
	}
	for _, key := range keys {
		if v, _ := req.Config[key].(string); v != "" && v != maskedSecret {
			continue
		}
		if v, ok := stored[key]; ok {
			req.Config[key] = v
		} else {
			delete(req.Config, key)
		}
	}
}
