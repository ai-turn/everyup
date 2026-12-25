package models

import "time"

// API token scopes. Neither scope reaches user management, API tokens, the audit log or /auth
// (enforced by middleware.RoleGuard), so a token can never mint another token.
const (
	TokenScopeRead  = "read"  // GET and HEAD only
	TokenScopeWrite = "write" // like an admin, minus the above
)

// APIToken is a long-lived Bearer credential for scripts and CI (환경 설정 › API 토큰). It is not
// an ingest key: OTLP and agent keys only push data in. The secret itself is never stored.
type APIToken struct {
	ID          int64      `json:"id"`
	Name        string     `json:"name"`
	Prefix      string     `json:"prefix"` // "eu_a1b2…9xyz", for recognising the token in the list
	Scope       string     `json:"scope"`
	CreatedBy   int64      `json:"created_by"`
	CreatorName string     `json:"creator_name"`
	CreatorRole string     `json:"creator_role"` // current role: a write token of a viewer only reads
	ExpiresAt   *time.Time `json:"expires_at"`
	LastUsedAt  *time.Time `json:"last_used_at"`
	LastUsedIP  string     `json:"last_used_ip"`
	RevokedAt   *time.Time `json:"-"`
	CreatedAt   time.Time  `json:"created_at"`
}

// Expired reports whether the token has passed its expiry (no expiry never expires).
func (t *APIToken) Expired(now time.Time) bool {
	return t.ExpiresAt != nil && !now.Before(*t.ExpiresAt)
}
