package models

import "time"

// StatusPage is a public status page: which uptime monitors visitors see and under what names.
type StatusPage struct {
	ID        int64  `json:"id"`
	Slug      string `json:"slug"`
	Name      string `json:"name"`
	HasLogo   bool   `json:"hasLogo"`
	Theme     string `json:"theme"` // visitor | light | dark
	Timezone  string `json:"timezone"`
	Published bool   `json:"published"`

	ShowUptime       bool `json:"showUptime"`
	ShowIncidents    bool `json:"showIncidents"`
	ShowMaintenance  bool `json:"showMaintenance"`
	ShowResponseTime bool `json:"showResponseTime"`

	Entries   []StatusPageEntry `json:"entries"`
	UpdatedAt time.Time         `json:"updatedAt"`
}

// StatusPageEntry is one ordered row: a published monitor, or a section title when ServiceID is empty.
// Sections are headings stored with the page, not the removed group concept (ADR 0013).
type StatusPageEntry struct {
	ServiceID string `json:"serviceId,omitempty"`
	Name      string `json:"name"`
	// BadgeSlug is the monitor's path segment in badge URLs, made from Name. Read-only.
	BadgeSlug string `json:"badgeSlug,omitempty"`
}

// StatusPageSummary is a row in the status page list.
type StatusPageSummary struct {
	ID           int64  `json:"id"`
	Slug         string `json:"slug"`
	Name         string `json:"name"`
	Published    bool   `json:"published"`
	MonitorCount int    `json:"monitorCount"`
}
