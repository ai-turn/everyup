package database

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// APITokenPrefix starts every API token, so log and secret scanners can spot one and the Bearer
// middleware can tell it from a login JWT.
const APITokenPrefix = "eu_"

const (
	apiTokenLen   = 40 // base62 characters after the prefix (~238 bits)
	base62        = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
	tokenTouchGap = time.Minute
)

// APITokenRepository stores API tokens. Only sha256(token) and a display prefix are kept.
// Every change to a token is written to the audit log here, not in the handler: tokens also change
// outside requests (a disabled owner, expiry), and those paths have no handler.
type APITokenRepository struct{}

func recordToken(actor models.Actor, action string, t *models.APIToken, changes []models.AuditChange) {
	NewAuditRepository().Record(actor, models.AuditToken, action, t.Name, strconv.FormatInt(t.ID, 10), changes)
}

func NewAPITokenRepository() *APITokenRepository { return &APITokenRepository{} }

// GenerateAPIToken returns "eu_" + 40 base62 characters from crypto/rand. Bytes at or above 248
// (= 4*62) are skipped so every character is equally likely.
func GenerateAPIToken() (string, error) {
	out := make([]byte, 0, apiTokenLen)
	buf := make([]byte, 64)
	for len(out) < apiTokenLen {
		if _, err := rand.Read(buf); err != nil {
			return "", err
		}
		for _, b := range buf {
			if b < 248 && len(out) < apiTokenLen {
				out = append(out, base62[b%62])
			}
		}
	}
	return APITokenPrefix + string(out), nil
}

// HashAPIToken is what api_tokens.token_hash stores. A 238-bit random token needs no slow hash.
func HashAPIToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// displayPrefix keeps "eu_" + the first and last four characters: enough to recognise, not to guess.
func displayPrefix(token string) string {
	body := strings.TrimPrefix(token, APITokenPrefix)
	return APITokenPrefix + body[:4] + "…" + body[len(body)-4:]
}

const apiTokenColumns = `t.id, t.name, t.prefix, t.scope, t.created_by, COALESCE(u.name, ''), COALESCE(u.role, ''), t.expires_at,
	t.last_used_at, t.last_used_ip, t.revoked_at, t.created_at`
const apiTokenFrom = ` FROM api_tokens t LEFT JOIN users u ON u.id = t.created_by`

func scanAPIToken(row interface{ Scan(...any) error }) (*models.APIToken, error) {
	t := &models.APIToken{}
	var expires, used, revoked sql.NullTime
	if err := row.Scan(&t.ID, &t.Name, &t.Prefix, &t.Scope, &t.CreatedBy, &t.CreatorName, &t.CreatorRole, &expires,
		&used, &t.LastUsedIP, &revoked, &t.CreatedAt); err != nil {
		return nil, err
	}
	ptr := func(v sql.NullTime) *time.Time {
		if !v.Valid {
			return nil
		}
		return &v.Time
	}
	t.ExpiresAt, t.LastUsedAt, t.RevokedAt = ptr(expires), ptr(used), ptr(revoked)
	return t, nil
}

// Create issues a token and returns the raw value once; it is not recoverable afterwards.
// A nil expiresAt means the token does not expire.
func (r *APITokenRepository) Create(name, scope string, createdBy int64, expiresAt *time.Time, now time.Time, actor models.Actor) (*models.APIToken, string, error) {
	raw, err := GenerateAPIToken()
	if err != nil {
		return nil, "", err
	}
	res, err := DB.Exec(`INSERT INTO api_tokens (name, token_hash, prefix, scope, created_by, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, name, HashAPIToken(raw), displayPrefix(raw), scope, createdBy, expiresAt, now)
	if err != nil {
		return nil, "", err
	}
	id, _ := res.LastInsertId()
	t, err := r.FindByID(id)
	if err == nil {
		recordToken(actor, "token.create", t, []models.AuditChange{{Field: "scope", After: t.Scope}, {Field: "expiresAt", After: t.ExpiresAt}})
	}
	return t, raw, err
}

// FindByID returns a token, revoked ones included (callers check RevokedAt).
func (r *APITokenRepository) FindByID(id int64) (*models.APIToken, error) {
	return scanAPIToken(DB.QueryRow(`SELECT `+apiTokenColumns+apiTokenFrom+` WHERE t.id = ?`, id))
}

// FindByToken looks a raw token up by its hash, revoked and expired ones included.
func (r *APITokenRepository) FindByToken(raw string) (*models.APIToken, error) {
	return scanAPIToken(DB.QueryRow(`SELECT `+apiTokenColumns+apiTokenFrom+` WHERE t.token_hash = ?`, HashAPIToken(raw)))
}

// List returns every token that is not revoked (expired ones stay until removed), newest first.
func (r *APITokenRepository) List() ([]models.APIToken, error) {
	rows, err := DB.Query(`SELECT ` + apiTokenColumns + apiTokenFrom + ` WHERE t.revoked_at IS NULL ORDER BY t.id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tokens := []models.APIToken{}
	for rows.Next() {
		t, err := scanAPIToken(rows)
		if err != nil {
			return nil, err
		}
		tokens = append(tokens, *t)
	}
	return tokens, rows.Err()
}

// Rename changes a live token's name; sql.ErrNoRows when it is revoked or missing.
func (r *APITokenRepository) Rename(id int64, name string, actor models.Actor) error {
	old, err := r.FindByID(id)
	if err != nil {
		return err
	}
	if err := affectedOne(DB.Exec(`UPDATE api_tokens SET name = ? WHERE id = ? AND revoked_at IS NULL`, name, id)); err != nil {
		return err
	}
	if old.Name != name {
		renamed := *old
		renamed.Name = name
		recordToken(actor, "token.rename", &renamed, []models.AuditChange{{Field: "name", Before: old.Name, After: name}})
	}
	return nil
}

// Revoke ends a token at once; sql.ErrNoRows when it is already revoked or missing.
func (r *APITokenRepository) Revoke(id int64, now time.Time, actor models.Actor) error {
	t, err := r.FindByID(id)
	if err != nil {
		return err
	}
	if err := affectedOne(DB.Exec(`UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, now, id)); err != nil {
		return err
	}
	recordToken(actor, "token.revoke", t, nil)
	return nil
}

// revokeAllBy ends every token a user made (the user was disabled or deleted). The person who
// disabled the user has their own row; these are the system following on.
func revokeAllBy(userID int64, now time.Time) error {
	live, err := liveTokens(`t.created_by = ?`, userID)
	if err != nil {
		return err
	}
	if _, err := DB.Exec(`UPDATE api_tokens SET revoked_at = ? WHERE created_by = ? AND revoked_at IS NULL`, now, userID); err != nil {
		return err
	}
	for i := range live {
		recordToken(models.SystemActor, "token.revoke", &live[i], []models.AuditChange{{Field: "reason", After: "owner_disabled"}})
	}
	return nil
}

// liveTokens reads unrevoked tokens matching where. Rows are closed before the caller writes
// (one SQLite connection: a write inside rows.Next() would deadlock).
func liveTokens(where string, args ...any) ([]models.APIToken, error) {
	rows, err := DB.Query(`SELECT `+apiTokenColumns+apiTokenFrom+` WHERE t.revoked_at IS NULL AND `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []models.APIToken
	for rows.Next() {
		t, err := scanAPIToken(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *t)
	}
	return out, rows.Err()
}

// RecordExpired writes one "expired" row per token that has passed its expiry, dated at the
// expiry itself. Runs from the daily cleanup and when an expired token is turned away.
func (r *APITokenRepository) RecordExpired(now time.Time) error {
	expired, err := liveTokens(`t.expires_at IS NOT NULL AND t.expires_at <= ? AND t.expiry_logged = 0`, now)
	if err != nil {
		return err
	}
	for _, t := range expired {
		res, err := DB.Exec(`UPDATE api_tokens SET expiry_logged = 1 WHERE id = ? AND expiry_logged = 0`, t.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			_ = NewAuditRepository().Create(&models.AuditEvent{ActorKind: models.ActorSystem, Kind: models.AuditToken,
				Action: "token.expire", Target: t.Name, TargetID: strconv.FormatInt(t.ID, 10), CreatedAt: *t.ExpiresAt})
		}
	}
	return nil
}

// rejectedWindow folds repeated tries of one dead token from one IP into a single row.
const rejectedWindow = time.Hour

// RecordRejected notes a request made with a revoked or expired token. Within an hour the same
// token and IP only bump the count on the first row, so a forgotten cron job cannot flood the log.
func (r *APITokenRepository) RecordRejected(t *models.APIToken, ip string, now time.Time) {
	id := strconv.FormatInt(t.ID, 10)
	res, err := DB.Exec(`UPDATE audit_events SET metadata = json_set(COALESCE(NULLIF(metadata, ''), '{}'), '$.count',
			COALESCE(json_extract(NULLIF(metadata, ''), '$.count'), 1) + 1)
		WHERE id = (SELECT id FROM audit_events WHERE action = 'token.rejected' AND target_id = ? AND ip = ?
			AND created_at >= ? ORDER BY id DESC LIMIT 1)`, id, ip, now.Add(-rejectedWindow))
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			return
		}
	}
	reason := "revoked"
	if t.RevokedAt == nil {
		reason = "expired"
	}
	_ = NewAuditRepository().Create(&models.AuditEvent{ActorKind: models.ActorToken, UserID: t.CreatedBy, Username: t.Name,
		IP: ip, Kind: models.AuditToken, Action: "token.rejected", Target: t.Name, TargetID: id,
		Metadata: `{"reason":"` + reason + `","count":1}`, CreatedAt: now})
}

// Touch records a use. It writes at most once a minute per token so busy scripts do not turn
// every read into a write; ponytail: the check is in Go, two racing requests may both write.
func (r *APITokenRepository) Touch(t *models.APIToken, ip string, now time.Time) error {
	if t.LastUsedAt != nil && now.Sub(*t.LastUsedAt) < tokenTouchGap {
		return nil
	}
	_, err := DB.Exec(`UPDATE api_tokens SET last_used_at = ?, last_used_ip = ? WHERE id = ?`, now, ip, t.ID)
	return err
}

func affectedOne(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}
