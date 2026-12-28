package models

import "time"

// IncidentCompare sets a server's traffic and usage while its monitor last answered against the same
// length of time from the first failed check.
type IncidentCompare struct {
	// NormalUntil is the last check that succeeded before the outage. nil when none is kept, or when an
	// earlier outage ended too shortly before it.
	NormalUntil *time.Time `json:"normalUntil"`
	// FailedFrom is the first failed check. The outage itself opens later, when enough checks failed.
	FailedFrom *time.Time `json:"failedFrom"`
	// Seconds is the length of both sides, 0 while it is too early to compare.
	Seconds  int                    `json:"seconds"`
	Requests []IncidentSourceChange `json:"requests"`
	Logs     []IncidentSourceChange `json:"logs"` // Errors only
	CPU      *IncidentUsageChange   `json:"cpu"`
	Memory   *IncidentUsageChange   `json:"memory"`
	// Failed names the parts that could not be read (requests, logs, usage). The others still count.
	Failed []string `json:"failed"`
}

// IncidentSourceChange is one app (ServiceID) or container (AgentID and ServiceKey) before and after.
type IncidentSourceChange struct {
	ServiceID  string         `json:"serviceId,omitempty"`
	AgentID    string         `json:"agentId,omitempty"`
	ServiceKey string         `json:"serviceKey,omitempty"`
	Before     IncidentCounts `json:"before"`
	After      IncidentCounts `json:"after"`
}

type IncidentCounts struct {
	Count  int `json:"count"`
	Errors int `json:"errors"`
}

// IncidentUsageChange is the average usage in percent on both sides.
type IncidentUsageChange struct {
	Before float64 `json:"before"`
	After  float64 `json:"after"`
}
