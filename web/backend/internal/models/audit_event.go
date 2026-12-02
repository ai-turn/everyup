package models

import "time"

// Who did it (audit_events.actor_kind).
const (
	ActorUser      = "user"
	ActorToken     = "token"     // username holds the token name, user_id its owner
	ActorSystem    = "system"    // expiry, retention cleanup, a Collector joining
	ActorAnonymous = "anonymous" // failed login: username holds the identifier that was typed
)

// What kind of change (audit_events.kind) — the filter on 환경 설정 › 감사 로그.
const (
	AuditAuth     = "auth"
	AuditUser     = "user"
	AuditToken    = "token"
	AuditAlert    = "alert"    // alert rules and notification channels
	AuditMonitor  = "monitor"  // monitors, servers, Docker environments, services
	AuditSettings = "settings" // settings, maintenance windows, status pages, the audit log itself
	AuditBody     = "body"     // captured request/response body views
	AuditIncident = "incident" // acknowledgements
)

// AuditChange is one changed field. Secrets are stored as "(바뀜)", never their values.
type AuditChange struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

// Actor is who made a change. Name is stored as it was then, so a renamed or deleted user still reads right.
type Actor struct {
	Kind   string
	UserID int64
	Name   string
	IP     string
}

// SystemActor is used by background work (token expiry, retention, a Collector joining).
var SystemActor = Actor{Kind: ActorSystem}

// AuditEvent is one row of the audit log.
type AuditEvent struct {
	ID        int64         `json:"id"`
	ActorKind string        `json:"actorKind"`
	UserID    int64         `json:"userId"`
	Username  string        `json:"username"`            // actor label (see ActorToken / ActorAnonymous)
	OwnerName string        `json:"ownerName,omitempty"` // read only: the user behind a token
	Kind      string        `json:"kind"`
	Action    string        `json:"action"`
	Target    string        `json:"target,omitempty"`
	TargetID  string        `json:"targetId,omitempty"`
	Changes   []AuditChange `json:"changes,omitempty"`
	IP        string        `json:"ip,omitempty"`
	TraceID   string        `json:"traceId,omitempty"`
	Metadata  string        `json:"metadata,omitempty"`
	CreatedAt time.Time     `json:"createdAt"`
}
