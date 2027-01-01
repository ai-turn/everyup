package database

import (
	"database/sql"
	"errors"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Acknowledgement ("확인") of open uptime outages (incidents) and resource/request rule breaches
// (alert_breaches). Both tables carry the same four ack columns; ackTable picks one.

// ErrNotOpen is returned when acknowledging something that has already recovered.
var ErrNotOpen = errors.New("already recovered")

// Acked is the ack target the handler works with, from either table.
type Acked struct {
	ID         int64
	Breach     bool   // alert_breaches row (resource/request rule), else an uptime incident
	TargetID   string // monitor ID, or the breach's target (host, agent, service)
	TargetName string
	RuleID     string // breaches only
	Message    string
	StartedAt  time.Time
	ResolvedAt *time.Time
	Ack        *models.Acknowledgement
}

func ackTable(breach bool) string {
	if breach {
		return "alert_breaches"
	}
	return "incidents"
}

// scanAck turns the four nullable ack columns into an Acknowledgement (nil when not acknowledged).
func scanAck(at sql.NullTime, by sql.NullString, userID sql.NullInt64, source sql.NullString) *models.Acknowledgement {
	if !at.Valid {
		return nil
	}
	a := &models.Acknowledgement{By: by.String, At: at.Time, Source: source.String}
	if userID.Valid {
		id := userID.Int64
		a.ByUserID = &id
	}
	return a
}

// GetAcked loads one outage or breach. Returns nil, nil when it does not exist.
func (r *IncidentRepository) GetAcked(id int64, breach bool) (*Acked, error) {
	q := `SELECT i.id, i.service_id, COALESCE(s.name, i.service_id), '', COALESCE(i.message, ''), i.started_at, i.resolved_at,
		i.acknowledged_at, i.acknowledged_by, i.acknowledged_by_user_id, i.ack_source
		FROM incidents i LEFT JOIN services s ON s.id = i.service_id WHERE i.id = ?`
	if breach {
		q = `SELECT id, target_id, target_name, rule_id, message, started_at, resolved_at,
		acknowledged_at, acknowledged_by, acknowledged_by_user_id, ack_source
		FROM alert_breaches WHERE id = ?`
	}
	var a Acked
	var resolved, ackAt sql.NullTime
	var by, source sql.NullString
	var userID sql.NullInt64
	err := DB.QueryRow(q, id).Scan(&a.ID, &a.TargetID, &a.TargetName, &a.RuleID, &a.Message, &a.StartedAt, &resolved, &ackAt, &by, &userID, &source)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	a.Breach = breach
	if resolved.Valid {
		a.ResolvedAt = &resolved.Time
	}
	a.Ack = scanAck(ackAt, by, userID, source)
	return &a, nil
}

// Acknowledge records an acknowledgement on an open outage or breach. The first one wins: a second
// acknowledgement leaves the first in place (returns false). An already recovered one is ErrNotOpen.
func (r *IncidentRepository) Acknowledge(id int64, breach bool, ack models.Acknowledgement) (bool, error) {
	res, err := DB.Exec(`UPDATE `+ackTable(breach)+`
		SET acknowledged_at = ?, acknowledged_by = ?, acknowledged_by_user_id = ?, ack_source = ?
		WHERE id = ? AND resolved_at IS NULL AND acknowledged_at IS NULL`,
		ack.At, ack.By, ack.ByUserID, ack.Source, id)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 1 {
		return true, nil
	}
	cur, err := r.GetAcked(id, breach)
	if err != nil {
		return false, err
	}
	if cur == nil || cur.ResolvedAt != nil {
		return false, ErrNotOpen
	}
	return false, nil
}

// Unacknowledge withdraws an acknowledgement. Who may do it is the handler's decision.
func (r *IncidentRepository) Unacknowledge(id int64, breach bool) error {
	_, err := DB.Exec(`UPDATE `+ackTable(breach)+`
		SET acknowledged_at = NULL, acknowledged_by = NULL, acknowledged_by_user_id = NULL, ack_source = NULL
		WHERE id = ?`, id)
	return err
}

// OpenForService is the monitor's open outage (nil when it is up). Alerts link to it.
func (r *IncidentRepository) OpenForService(serviceID string) (*Acked, error) {
	return r.newestOutage(serviceID, " AND resolved_at IS NULL")
}

// LastForService is the monitor's latest outage, open or over (nil when it never had one).
func (r *IncidentRepository) LastForService(serviceID string) (*Acked, error) {
	return r.newestOutage(serviceID, "")
}

func (r *IncidentRepository) newestOutage(serviceID, condition string) (*Acked, error) {
	var id int64
	err := DB.QueryRow(`SELECT id FROM incidents WHERE service_id = ?`+condition+` ORDER BY started_at DESC LIMIT 1`, serviceID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r.GetAcked(id, false)
}

// OpenBreach returns the open breach of a rule on a target, opening one when there is none.
// Rule evaluators call it each time they alert.
func (r *IncidentRepository) OpenBreach(ruleID, targetID, targetName, message string, now time.Time) (*Acked, error) {
	var id int64
	err := DB.QueryRow(`SELECT id FROM alert_breaches WHERE rule_id = ? AND target_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1`, ruleID, targetID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		res, err := DB.Exec(`INSERT INTO alert_breaches (rule_id, target_id, target_name, message, started_at) VALUES (?, ?, ?, ?, ?)`,
			ruleID, targetID, targetName, message, now)
		if err != nil {
			return nil, err
		}
		id, _ = res.LastInsertId()
	} else if err != nil {
		return nil, err
	}
	return r.GetAcked(id, true)
}

// ResolveBreach closes a rule's open breach on a target when it recovers and returns it (nil when none was open).
func (r *IncidentRepository) ResolveBreach(ruleID, targetID string, now time.Time) (*Acked, error) {
	var id int64
	err := DB.QueryRow(`UPDATE alert_breaches SET resolved_at = ? WHERE rule_id = ? AND target_id = ? AND resolved_at IS NULL RETURNING id`, now, ruleID, targetID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r.GetAcked(id, true)
}

// ResolveUntrackedBreaches closes the open breaches no evaluator takes up again after a start: those without a
// saved alert, such as one recorded in silence during maintenance or by the request rules up to v1.8.0, which
// saved nothing. The others stay open, with their acknowledgement, until their evaluator sees the recovery or
// finds nothing left to judge (closeOrphans).
func (r *IncidentRepository) ResolveUntrackedBreaches(now time.Time) error {
	_, err := DB.Exec(`UPDATE alert_breaches SET resolved_at = ? WHERE resolved_at IS NULL AND NOT EXISTS (
		SELECT 1 FROM alert_rule_state s JOIN alert_rules r ON r.id = s.rule_id
		WHERE s.rule_id = alert_breaches.rule_id AND s.host_id = alert_breaches.target_id
			AND s.is_alerting = 1 AND s.last_alerted_at IS NOT NULL AND r.type IN ('resource', 'request'))`, now)
	return err
}

// ackNotifyKey is the app_settings row for "tell the channels who acknowledged" (global, default on).
const ackNotifyKey = "alerts_ack_notify"

// AckNotifyEnabled reports the global setting. A missing row or a read error means on.
func AckNotifyEnabled() bool {
	var v string
	if err := DB.QueryRow(`SELECT value FROM app_settings WHERE key = ?`, ackNotifyKey).Scan(&v); err != nil {
		return true
	}
	return v != "0"
}

// SetAckNotify stores the global setting. db is DB or the transaction of a larger save.
func SetAckNotify(db interface {
	Exec(query string, args ...any) (sql.Result, error)
}, on bool) error {
	v := "0"
	if on {
		v = "1"
	}
	_, err := db.Exec(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, ackNotifyKey, v)
	return err
}

// ServerOf is the server a target belongs to: an uptime monitor (services), an app (observed_services),
// a database (db_instances), an infrastructure resource (hosts) or a Docker Collector (agents), or one
// disk of the last two (DiskTarget). Empty when it has none.
func (r *IncidentRepository) ServerOf(targetID string) (id, name string) {
	targetID, _, _ = SplitDiskTarget(targetID)
	_ = DB.QueryRow(`SELECT id, name FROM servers WHERE id = COALESCE(
		(SELECT server_id FROM services WHERE id = ?1),
		(SELECT server_id FROM observed_services WHERE id = ?1),
		(SELECT server_id FROM hosts WHERE id = ?1),
		(SELECT server_id FROM db_instances WHERE id = ?1),
		(SELECT server_id FROM agents WHERE id = ?1))`, targetID).Scan(&id, &name)
	return id, name
}

// RuleBreach is a breach with the rule fields the overview timeline shows.
type RuleBreach struct {
	Acked
	RuleName  string
	Metric    models.AlertMetric
	Severity  string
	ServerKey string // what ServerOf looks up: the host (resource rule) or the rule's app or Docker Collector (request rule)
}

// GetRecentBreaches returns resource and request rule breaches that overlap the window, newest first.
func (r *IncidentRepository) GetRecentBreaches(from, to time.Time, limit int) ([]RuleBreach, error) {
	const day = 24 * time.Hour // the times are stored in either zone, so the text only narrows the rows down
	rows, err := DB.Query(`SELECT b.id, b.target_id, b.target_name, b.rule_id, b.message, b.started_at, b.resolved_at,
		b.acknowledged_at, b.acknowledged_by, b.acknowledged_by_user_id, b.ack_source, r.name, r.metric, r.severity,
		CASE WHEN r.type = 'request' THEN COALESCE(NULLIF(r.service_id, ''), r.agent_id, '') ELSE b.target_id END
		FROM alert_breaches b JOIN alert_rules r ON r.id = b.rule_id
		WHERE b.started_at <= ? AND (b.resolved_at IS NULL OR b.resolved_at >= ?)
		ORDER BY b.started_at DESC`, to.UTC().Add(day), from.UTC().Add(-day))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []RuleBreach{}
	for rows.Next() {
		var b RuleBreach
		var resolved, ackAt sql.NullTime
		var by, source sql.NullString
		var userID sql.NullInt64
		if err := rows.Scan(&b.ID, &b.TargetID, &b.TargetName, &b.RuleID, &b.Message, &b.StartedAt, &resolved,
			&ackAt, &by, &userID, &source, &b.RuleName, &b.Metric, &b.Severity, &b.ServerKey); err != nil {
			return nil, err
		}
		b.Breach = true
		if resolved.Valid {
			b.ResolvedAt = &resolved.Time
		}
		b.Ack = scanAck(ackAt, by, userID, source)
		if b.StartedAt.After(to) || b.ResolvedAt != nil && b.ResolvedAt.Before(from) {
			continue
		}
		out = append(out, b)
		if len(out) == limit {
			break
		}
	}
	return out, rows.Err()
}
