package models

import "time"

// NotificationHistory represents a record of sent notifications
type NotificationHistory struct {
	ID           int        `json:"id"`
	RuleID       *string    `json:"ruleId,omitempty"` // null for non-rule alerts (uptime checks, logs)
	ChannelID    string     `json:"channelId"`
	ChannelName  string     `json:"channelName"`
	ChannelType  string     `json:"channelType"`        // "discord" | "telegram" | "slack"
	AlertType    string     `json:"alertType"`          // "resource" | "uptime" | "endpoint" | "log" | "api_request" | "otel_metric" | "system"
	Severity     string     `json:"severity,omitempty"` // "critical" | "warning" | "info"
	HostID       *string    `json:"hostId,omitempty"`
	HostName     *string    `json:"hostName,omitempty"`
	ServiceID    *string    `json:"serviceId,omitempty"`
	ServiceName  *string    `json:"serviceName,omitempty"`
	Message      string     `json:"message"`
	Status       string     `json:"status"` // "sent" | "failed" | "pending"
	ErrorMessage *string    `json:"errorMessage,omitempty"`
	RetryCount   int        `json:"retryCount"`
	CreatedAt    time.Time  `json:"createdAt"`
	SentAt       *time.Time `json:"sentAt,omitempty"`
	Note         string     `json:"note,omitempty"` // "반복 2/6", "확인 알림"; empty for a first alert
	// Kind is "alert" | "repeat" | "recovery" | "notice" (alerter.Kind*); empty for rows before v90.
	Kind string `json:"-"`
	// IncidentID is the outage ("12") or rule breach ("b-5") the alert belongs to: the history row
	// links to /incidents/<id>. Empty for recoveries, notices, system alerts and rows before v77.
	IncidentID string `json:"incidentId,omitempty"`
}

// NotificationHistoryFilter represents query filters
type NotificationHistoryFilter struct {
	ChannelID *string
	AlertType *string
	Status    *string
	Search    *string
	FromDate  *time.Time
	ToDate    *time.Time
	Limit     int
	Offset    int
}
