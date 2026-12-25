package models

import "time"

// Roles. A viewer sees every screen but cannot change anything (enforced by middleware.RoleGuard).
const (
	RoleAdmin  = "admin"
	RoleViewer = "viewer"
)

// User states shown in the user list. Deleted users are kept (deleted_at) but never listed.
const (
	UserActive   = "active"
	UserInvited  = "invited" // invite link not used yet, no password
	UserPending  = "pending" // temporary password not changed yet
	UserDisabled = "disabled"
)

// User represents a local authenticated user.
type User struct {
	ID                 int64      `json:"id"`
	Username           string     `json:"username"` // login ID, usually an email address
	Name               string     `json:"name"`
	PasswordHash       string     `json:"-"` // never serialised
	Role               string     `json:"role"`
	Status             string     `json:"status"`
	MustChangePassword bool       `json:"must_change_password"`
	TokenVersion       int        `json:"-"`
	FailedLogins       int        `json:"-"`
	LockedUntil        *time.Time `json:"-"`
	LastLoginAt        *time.Time `json:"last_login_at"`
	InviteExpiresAt    *time.Time `json:"invite_expires_at,omitempty"`
	ResetExpiresAt     *time.Time `json:"reset_expires_at,omitempty"` // open password reset link
	DisabledAt         *time.Time `json:"-"`
	DeletedAt          *time.Time `json:"-"`
	CreatedAt          time.Time  `json:"created_at"`
}
