package database

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/aiturn/everyup/internal/models"
)

// ErrLastAdmin is returned when a change would leave no active admin.
var ErrLastAdmin = errors.New("last active admin")

// Login lockout: this many failures in a row lock the account for LockDuration.
const (
	MaxFailedLogins = 10
	LockDuration    = 15 * time.Minute
)

// One-time link purposes and lifetimes.
const (
	LinkInvite = "invite"
	LinkReset  = "reset"
	InviteTTL  = 72 * time.Hour
	ResetTTL   = 24 * time.Hour
)

// UserRepository handles all user DB operations.
type UserRepository struct{}

func NewUserRepository() *UserRepository { return &UserRepository{} }

// otherActiveAdmins counts admins other than the row being changed (bind the row id) that can log in.
const otherActiveAdmins = `(SELECT COUNT(*) FROM users o WHERE o.role = 'admin' AND o.deleted_at IS NULL
	AND o.disabled_at IS NULL AND o.password_hash != '' AND o.id != ?)`

const userColumns = `u.id, u.username, u.name, u.password_hash, u.role, u.must_change_password, u.token_version,
	u.failed_logins, u.locked_until, u.last_login_at, u.disabled_at, u.deleted_at, u.created_at, l.expires_at, rl.expires_at`

// The joins add when the open invite and reset links expire; CreateLink keeps at most one open link per purpose.
const userFrom = ` FROM users u LEFT JOIN user_links l
	ON l.user_id = u.id AND l.purpose = 'invite' AND l.used_at IS NULL
	LEFT JOIN user_links rl ON rl.user_id = u.id AND rl.purpose = 'reset' AND rl.used_at IS NULL`

func scanUser(row interface{ Scan(...any) error }) (*models.User, error) {
	u := &models.User{}
	var locked, lastLogin, disabled, deleted, inviteExp, resetExp sql.NullTime
	if err := row.Scan(&u.ID, &u.Username, &u.Name, &u.PasswordHash, &u.Role, &u.MustChangePassword, &u.TokenVersion,
		&u.FailedLogins, &locked, &lastLogin, &disabled, &deleted, &u.CreatedAt, &inviteExp, &resetExp); err != nil {
		return nil, err
	}
	ptr := func(t sql.NullTime) *time.Time {
		if !t.Valid {
			return nil
		}
		return &t.Time
	}
	u.LockedUntil, u.LastLoginAt, u.DisabledAt, u.DeletedAt, u.InviteExpiresAt, u.ResetExpiresAt =
		ptr(locked), ptr(lastLogin), ptr(disabled), ptr(deleted), ptr(inviteExp), ptr(resetExp)
	switch {
	case u.DisabledAt != nil:
		u.Status = models.UserDisabled
	case u.PasswordHash == "":
		u.Status = models.UserInvited
	case u.MustChangePassword:
		u.Status = models.UserPending
	default:
		u.Status = models.UserActive
	}
	return u, nil
}

// Count returns the total number of users, deleted ones included (first-run setup stays done).
func (r *UserRepository) Count() (int, error) {
	var n int
	err := DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

// Create inserts the first-run admin and returns it.
func (r *UserRepository) Create(username, passwordHash, role string) (*models.User, error) {
	return r.CreateMember(username, username, role, passwordHash, false)
}

// CreateMember inserts a user. An empty passwordHash means "invited": no login until the invite link is used.
func (r *UserRepository) CreateMember(name, username, role, passwordHash string, mustChange bool) (*models.User, error) {
	res, err := DB.Exec(
		`INSERT INTO users (name, username, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, ?)`,
		name, username, passwordHash, role, mustChange,
	)
	if err != nil {
		return nil, fmt.Errorf("create user: %w", err)
	}
	id, _ := res.LastInsertId()
	return r.FindByID(id)
}

// FindByUsername returns a live (not deleted) user by login ID, or sql.ErrNoRows.
func (r *UserRepository) FindByUsername(username string) (*models.User, error) {
	return scanUser(DB.QueryRow(`SELECT `+userColumns+userFrom+` WHERE u.username = ? AND u.deleted_at IS NULL`, username))
}

// FindByID returns a user by ID, deleted ones included (callers check DeletedAt).
func (r *UserRepository) FindByID(id int64) (*models.User, error) {
	return scanUser(DB.QueryRow(`SELECT `+userColumns+userFrom+` WHERE u.id = ?`, id))
}

// List returns every user that is not deleted, oldest first.
func (r *UserRepository) List() ([]models.User, error) {
	rows, err := DB.Query(`SELECT ` + userColumns + userFrom + ` WHERE u.deleted_at IS NULL ORDER BY u.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	users := []models.User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, *u)
	}
	return users, rows.Err()
}

// AdminNames lists the display names of active admins (a viewer is told whom to ask).
func (r *UserRepository) AdminNames() ([]string, error) {
	rows, err := DB.Query(`SELECT name FROM users WHERE role = 'admin' AND deleted_at IS NULL
		AND disabled_at IS NULL AND password_hash != '' ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	names := []string{}
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			return nil, err
		}
		names = append(names, n)
	}
	return names, rows.Err()
}

// RecordLoginFailure counts a wrong password. The MaxFailedLogins-th failure in a row locks the
// account for LockDuration and restarts the count; it reports whether this call locked it.
func (r *UserRepository) RecordLoginFailure(id int64, now time.Time) (bool, error) {
	var n int
	if err := DB.QueryRow(`UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ? RETURNING failed_logins`, id).Scan(&n); err != nil {
		return false, err
	}
	if n < MaxFailedLogins {
		return false, nil
	}
	_, err := DB.Exec(`UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?`, now.Add(LockDuration), id)
	return err == nil, err
}

// RecordLoginSuccess clears the failure count and stamps the last login.
func (r *UserRepository) RecordLoginSuccess(id int64, now time.Time) error {
	_, err := DB.Exec(`UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?`, now, id)
	return err
}

// SetPassword stores a new hash. endSessions bumps token_version so every JWT issued before stops working.
// An unused reset link dies first: it would still replace the new password.
func (r *UserRepository) SetPassword(id int64, hash string, mustChange, endSessions bool) error {
	bump := 0
	if endSessions {
		bump = 1
	}
	if _, err := DB.Exec(`DELETE FROM user_links WHERE user_id = ? AND purpose = ? AND used_at IS NULL`, id, LinkReset); err != nil {
		return err
	}
	_, err := DB.Exec(`UPDATE users SET password_hash = ?, must_change_password = ?, token_version = token_version + ?,
		failed_logins = 0, locked_until = NULL WHERE id = ?`, hash, mustChange, bump, id)
	return err
}

// guardedUpdate runs an UPDATE on a live user that must leave another active admin when the
// target is one. The check and the write are one statement, so two admins demoting each other
// at once cannot both succeed.
func guardedUpdate(id int64, set string, args ...any) error {
	args = append(args, id, id)
	res, err := DB.Exec(`UPDATE users SET `+set+` WHERE id = ? AND deleted_at IS NULL
		AND (role != 'admin' OR disabled_at IS NOT NULL OR password_hash = '' OR `+otherActiveAdmins+` > 0)`, args...)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		if u, err := (&UserRepository{}).FindByID(id); err != nil || u.DeletedAt != nil {
			return sql.ErrNoRows
		}
		return ErrLastAdmin
	}
	return nil
}

// SetRole changes a role; demoting the last active admin returns ErrLastAdmin.
func (r *UserRepository) SetRole(id int64, role string) error {
	if role == models.RoleAdmin {
		res, err := DB.Exec(`UPDATE users SET role = ? WHERE id = ? AND deleted_at IS NULL`, role, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return sql.ErrNoRows
		}
		return nil
	}
	return guardedUpdate(id, `role = ?`, role)
}

// SetDisabled blocks or restores login. Disabling the last active admin returns ErrLastAdmin.
// Disabling also ends every session (token_version), drops open links and revokes the user's API
// tokens; enabling brings none of them back. Enabling a disabled account bumps token_version too:
// versions up to 1.8.0 did not when disabling, and their sessions live for 7 days.
func (r *UserRepository) SetDisabled(id int64, disabled bool, now time.Time) error {
	if !disabled {
		res, err := DB.Exec(`UPDATE users SET token_version = token_version + (disabled_at IS NOT NULL), disabled_at = NULL
			WHERE id = ? AND deleted_at IS NULL`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return sql.ErrNoRows
		}
		return nil
	}
	if err := guardedUpdate(id, `disabled_at = ?, token_version = token_version + 1`, now); err != nil {
		return err
	}
	return dropAccess(id, now)
}

// SoftDelete hides the user and frees the login ID for a new invite. The row stays, so the audit
// log and incident acknowledgements keep pointing at a name. Open links and API tokens die with it.
func (r *UserRepository) SoftDelete(id int64, now time.Time) error {
	if err := guardedUpdate(id, `deleted_at = ?, username = username || '#deleted-' || id`, now); err != nil {
		return err
	}
	return dropAccess(id, now)
}

// dropAccess removes the open links and API tokens of a user who was disabled or deleted.
func dropAccess(id int64, now time.Time) error {
	if err := dropLinks(id); err != nil {
		return err
	}
	return revokeAllBy(id, now)
}

// dropLinks removes the user's unused invite and reset links.
func dropLinks(id int64) error {
	_, err := DB.Exec(`DELETE FROM user_links WHERE user_id = ? AND used_at IS NULL`, id)
	return err
}

// DeleteAll removes all users from the database (used for account reset). API tokens go first:
// none may outlive the account that made it (a new admin can get the same id).
func (r *UserRepository) DeleteAll() error {
	for _, table := range []string{"api_tokens", "user_links"} {
		if _, err := DB.Exec(`DELETE FROM ` + table); err != nil {
			return err
		}
	}
	_, err := DB.Exec(`DELETE FROM users`)
	return err
}

// Upsert is the EVERYUP_ADMIN_* break-glass path: it creates the admin, or resets the password
// and makes the account a usable admin again (role, disabled, lockout, forced change). It runs on
// every start, so earlier sessions and open links end only when the stored password differs or the
// account was disabled: a plain restart must not sign the admin out.
func (r *UserRepository) Upsert(username, password, role string) (*models.User, error) {
	existing, err := r.FindByUsername(username)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	hash, hashErr := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if hashErr != nil {
		return nil, fmt.Errorf("hash password: %w", hashErr)
	}
	if err == sql.ErrNoRows {
		return r.Create(username, string(hash), role)
	}
	bump := 0
	if existing.DisabledAt != nil || bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte(password)) != nil {
		bump = 1
		if err := dropLinks(existing.ID); err != nil {
			return nil, err
		}
	}
	_, err = DB.Exec(
		`UPDATE users SET password_hash = ?, role = ?, disabled_at = NULL, must_change_password = 0,
			token_version = token_version + ?, failed_logins = 0, locked_until = NULL WHERE id = ?`,
		string(hash), role, bump, existing.ID,
	)
	if err != nil {
		return nil, fmt.Errorf("update password: %w", err)
	}
	return r.FindByID(existing.ID)
}

// HashLinkToken is what user_links stores; the raw token only ever lives in the URL.
func HashLinkToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// CreateLink issues a one-time link token (32 random bytes) and drops the user's earlier open
// link of the same purpose, so re-issuing invalidates the old URL.
func (r *UserRepository) CreateLink(userID int64, purpose string, now time.Time) (string, time.Time, error) {
	ttl := InviteTTL
	if purpose == LinkReset {
		ttl = ResetTTL
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", time.Time{}, err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	expires := now.Add(ttl)
	if _, err := DB.Exec(`DELETE FROM user_links WHERE user_id = ? AND purpose = ? AND used_at IS NULL`, userID, purpose); err != nil {
		return "", time.Time{}, err
	}
	if _, err := DB.Exec(`INSERT INTO user_links (user_id, purpose, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
		userID, purpose, HashLinkToken(token), expires, now); err != nil {
		return "", time.Time{}, err
	}
	return token, expires, nil
}

// FindLink returns the link's id and live user when the token is open (unused, unexpired), else sql.ErrNoRows.
func (r *UserRepository) FindLink(token, purpose string, now time.Time) (int64, *models.User, error) {
	var id, userID int64
	var expires time.Time
	var used sql.NullTime
	err := DB.QueryRow(`SELECT id, user_id, expires_at, used_at FROM user_links WHERE token_hash = ? AND purpose = ?`,
		HashLinkToken(token), purpose).Scan(&id, &userID, &expires, &used)
	if err != nil {
		return 0, nil, err
	}
	if used.Valid || !now.Before(expires) {
		return 0, nil, sql.ErrNoRows
	}
	u, err := r.FindByID(userID)
	if err != nil || u.DeletedAt != nil || u.DisabledAt != nil {
		return 0, nil, sql.ErrNoRows
	}
	return id, u, nil
}

// UseLink marks a link used; false means another request used it first.
func (r *UserRepository) UseLink(linkID int64, now time.Time) (bool, error) {
	res, err := DB.Exec(`UPDATE user_links SET used_at = ? WHERE id = ? AND used_at IS NULL`, now, linkID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// SetName updates the display name.
func (r *UserRepository) SetName(id int64, name string) error {
	_, err := DB.Exec(`UPDATE users SET name = ? WHERE id = ?`, name, id)
	return err
}
