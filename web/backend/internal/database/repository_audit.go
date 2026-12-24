package database

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// AuditRepository persists the audit log (환경 설정 › 감사 로그). There is no update and no delete
// by id: rows only leave through retention (DeleteOlderThan).
type AuditRepository struct{}

// NewAuditRepository creates a new audit repository.
func NewAuditRepository() *AuditRepository {
	return &AuditRepository{}
}

// Create inserts an audit event.
func (r *AuditRepository) Create(event *models.AuditEvent) error {
	if event == nil {
		return nil
	}
	if event.CreatedAt.IsZero() {
		event.CreatedAt = time.Now()
	}
	if event.ActorKind == "" {
		event.ActorKind = models.ActorUser
	}
	changes := ""
	if len(event.Changes) > 0 {
		b, err := json.Marshal(event.Changes)
		if err != nil {
			return err
		}
		changes = string(b)
	}
	result, err := DB.Exec(`
		INSERT INTO audit_events (actor_kind, user_id, username, kind, action, target, target_id, changes, ip, trace_id, metadata, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, event.ActorKind, event.UserID, event.Username, event.Kind, event.Action, event.Target, event.TargetID,
		changes, event.IP, event.TraceID, event.Metadata, event.CreatedAt)
	if err != nil {
		return err
	}
	if id, err := result.LastInsertId(); err == nil {
		event.ID = id
	}
	return nil
}

// Record writes one event for actor. Best effort by design: the change it describes has already
// been saved, and failing the request now would tell the caller it was not.
func (r *AuditRepository) Record(actor models.Actor, kind, action, target, targetID string, changes []models.AuditChange) {
	_ = r.Create(&models.AuditEvent{
		ActorKind: actor.Kind, UserID: actor.UserID, Username: actor.Name, IP: actor.IP,
		Kind: kind, Action: action, Target: target, TargetID: targetID, Changes: changes,
	})
}

// AuditFilter narrows List. Actor is "user:<id>", "token:<name>", "system" or "anonymous".
// Every term must match.
type AuditFilter struct {
	Since  time.Time
	Kind   string
	Action string
	Actor  string
	Terms  []AuditTerm
	Limit  int
}

// AuditTerm is one search word. Rows hold codes ("auth.login.failed"), the screen shows Korean words
// built from them, and only the screen knows those words: it sends along the codes each word stands
// for. A row matches on the word itself or on any of the codes.
type AuditTerm struct {
	Text    string   `json:"q"`
	Actions []string `json:"actions,omitempty"`
	Actors  []string `json:"actors,omitempty"` // actor_kind values
	Fields  []string `json:"fields,omitempty"` // changed field names
	Parts   []string `json:"parts,omitempty"`  // JSON fragments of changes or metadata
}

func (t AuditTerm) where() (string, []any) {
	conds, args := []string{}, []any{}
	in := func(col string, vals []string) {
		if len(vals) == 0 {
			return
		}
		conds = append(conds, col+" IN (?"+strings.Repeat(",?", len(vals)-1)+")")
		for _, v := range vals {
			args = append(args, v)
		}
	}
	in("e.action", t.Actions)
	in("e.actor_kind", t.Actors)
	if t.Text != "" {
		like := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(t.Text) + "%"
		for _, col := range []string{"e.username", "e.target", "e.changes", "e.ip", "e.trace_id"} {
			conds = append(conds, col+` LIKE ? ESCAPE '\'`)
			args = append(args, like)
		}
		// The screen names a token's owner under the token.
		conds = append(conds, `(e.actor_kind = 'token' AND e.user_id IN (SELECT id FROM users WHERE COALESCE(NULLIF(name, ''), username) LIKE ? ESCAPE '\'))`)
		args = append(args, like)
	}
	for _, f := range t.Fields {
		conds = append(conds, "instr(e.changes, ?) > 0")
		args = append(args, `"field":"`+f+`"`)
	}
	for _, p := range t.Parts {
		conds = append(conds, "instr(e.changes, ?) > 0", "instr(e.metadata, ?) > 0")
		args = append(args, p, p)
	}
	if len(conds) == 0 {
		return "1=1", nil
	}
	return "(" + strings.Join(conds, " OR ") + ")", args
}

func (f AuditFilter) where() (string, []any) {
	conds := []string{"1=1"}
	args := []any{}
	if !f.Since.IsZero() {
		conds = append(conds, "e.created_at >= ?")
		args = append(args, f.Since)
	}
	if f.Kind != "" {
		conds = append(conds, "e.kind = ?")
		args = append(args, f.Kind)
	}
	if f.Action != "" {
		conds = append(conds, "e.action = ?")
		args = append(args, f.Action)
	}
	if kind, val, _ := strings.Cut(f.Actor, ":"); f.Actor != "" {
		switch kind {
		case models.ActorUser:
			id, _ := strconv.ParseInt(val, 10, 64)
			conds = append(conds, "e.actor_kind = 'user' AND e.user_id = ?")
			args = append(args, id)
		case models.ActorToken:
			conds = append(conds, "e.actor_kind = 'token' AND e.username = ?")
			args = append(args, val)
		default:
			conds = append(conds, "e.actor_kind = ?")
			args = append(args, kind)
		}
	}
	for _, t := range f.Terms {
		cond, a := t.where()
		conds = append(conds, cond)
		args = append(args, a...)
	}
	return strings.Join(conds, " AND "), args
}

const auditSelect = `
	SELECT e.id, e.actor_kind, e.user_id, e.username, COALESCE(NULLIF(u.name, ''), u.username, ''),
	       e.kind, e.action, e.target, e.target_id, e.changes, e.ip, e.trace_id, e.metadata, e.created_at
	FROM audit_events e
	LEFT JOIN users u ON e.actor_kind = 'token' AND u.id = e.user_id
	WHERE `

// List returns matching events newest first (at most Limit, default 200, cap 500) and the total
// number that match. The CSV export takes everything: MatchingIDs, then ByIDs page by page.
func (r *AuditRepository) List(f AuditFilter) ([]models.AuditEvent, int, error) {
	if f.Limit <= 0 {
		f.Limit = 200
	}
	if f.Limit > 500 {
		f.Limit = 500
	}
	where, args := f.where()
	var total int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM audit_events e WHERE `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	events, err := auditEvents(where+` ORDER BY e.created_at DESC, e.id DESC LIMIT ?`, append(args, f.Limit)...)
	return events, total, err
}

// MatchingIDs returns the id of every matching event, newest first. Eight bytes a row, so a year of
// log can be exported from a fixed snapshot without holding it, or the one DB connection, for long.
func (r *AuditRepository) MatchingIDs(f AuditFilter) ([]int64, error) {
	where, args := f.where()
	rows, err := DB.Query(`SELECT e.id FROM audit_events e WHERE `+where+` ORDER BY e.created_at DESC, e.id DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// ByIDs reads events newest first. Rows retention has removed meanwhile are simply missing.
func (r *AuditRepository) ByIDs(ids []int64) ([]models.AuditEvent, error) {
	b, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	return auditEvents(`e.id IN (SELECT value FROM json_each(?)) ORDER BY e.created_at DESC, e.id DESC`, string(b))
}

func auditEvents(tail string, args ...any) ([]models.AuditEvent, error) {
	rows, err := DB.Query(auditSelect+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := []models.AuditEvent{}
	for rows.Next() {
		var e models.AuditEvent
		var changes string
		if err := rows.Scan(&e.ID, &e.ActorKind, &e.UserID, &e.Username, &e.OwnerName, &e.Kind, &e.Action,
			&e.Target, &e.TargetID, &changes, &e.IP, &e.TraceID, &e.Metadata, &e.CreatedAt); err != nil {
			return nil, err
		}
		if changes != "" {
			_ = json.Unmarshal([]byte(changes), &e.Changes)
		}
		events = append(events, e)
	}
	return events, rows.Err()
}

// AuditActorOption is one entry of the "누가" filter.
type AuditActorOption struct {
	Value string `json:"value"`
	Kind  string `json:"kind"`
	Name  string `json:"name"`
}

// Actors lists who appears in the log since the cutoff (people by id, tokens by name).
func (r *AuditRepository) Actors(since time.Time) ([]AuditActorOption, error) {
	rows, err := DB.Query(`
		SELECT actor_kind, CASE WHEN actor_kind = 'user' THEN user_id ELSE 0 END AS uid,
		       CASE WHEN actor_kind = 'token' THEN username ELSE '' END AS tname, MAX(username)
		FROM audit_events
		WHERE created_at >= ? AND actor_kind IN ('user', 'token', 'system')
		GROUP BY actor_kind, uid, tname
		ORDER BY actor_kind, MAX(username)`, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditActorOption{}
	for rows.Next() {
		var kind, tname, name string
		var uid int64
		if err := rows.Scan(&kind, &uid, &tname, &name); err != nil {
			return nil, err
		}
		o := AuditActorOption{Kind: kind, Name: name, Value: kind}
		switch kind {
		case models.ActorUser:
			o.Value = "user:" + strconv.FormatInt(uid, 10)
		case models.ActorToken:
			o.Value = "token:" + tname
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

// GetRecent returns the most recent events, newest first, optionally of one action.
func (r *AuditRepository) GetRecent(action string, limit int) ([]models.AuditEvent, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	events, _, err := r.List(AuditFilter{Action: action, Limit: limit})
	return events, err
}

// DeleteOlderThan removes audit events older than the cutoff (retention only).
func (r *AuditRepository) DeleteOlderThan(cutoff time.Time) (int64, error) {
	result, err := DB.Exec(`DELETE FROM audit_events WHERE created_at < ?`, cutoff)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}
