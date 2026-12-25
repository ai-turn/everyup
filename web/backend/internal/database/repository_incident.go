package database

import (
	"database/sql"
	"errors"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// IncidentRepository handles incident data operations
type IncidentRepository struct{}

// NewIncidentRepository creates a new incident repository
func NewIncidentRepository() *IncidentRepository {
	return &IncidentRepository{}
}

// UptimeIncident is one episode from the `incidents` table joined to the uptime
// monitor that produced it. Unlike Docker episodes these are stored explicitly
// by the checker, so start/end and message are recorded rather than derived.
type UptimeIncident struct {
	ID          int64
	Ack         *models.Acknowledgement
	ServiceID   string
	ServiceName string
	ServerID    string // empty when the monitor row is gone or has no server
	Message     string
	StartedAt   time.Time
	ResolvedAt  *time.Time
}

// GetRecentUptimeIncidents returns uptime-monitor episodes started within the
// window, newest first. Episodes that began before the window but are still
// open are included — an outage running for a week is exactly what a timeline
// must not hide.
func (r *IncidentRepository) GetRecentUptimeIncidents(days, limit int) ([]UptimeIncident, error) {
	return r.uptimeIncidents("", days, limit)
}

// GetUptimeIncidentsForService is GetRecentUptimeIncidents for one monitor.
func (r *IncidentRepository) GetUptimeIncidentsForService(serviceID string, days, limit int) ([]UptimeIncident, error) {
	return r.uptimeIncidents(serviceID, days, limit)
}

// uptimeIncidents filters by monitor when serviceID is non-empty.
func (r *IncidentRepository) uptimeIncidents(serviceID string, days, limit int) ([]UptimeIncident, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	since := time.Now().AddDate(0, 0, -days)
	rows, err := DB.Query(`
SELECT i.id, i.service_id, COALESCE(s.name, i.service_id), COALESCE(s.server_id, ''), COALESCE(i.message, ''), i.started_at, i.resolved_at,
	i.acknowledged_at, i.acknowledged_by, i.acknowledged_by_user_id, i.ack_source
FROM incidents i
LEFT JOIN services s ON s.id = i.service_id
WHERE (i.started_at >= ? OR i.resolved_at IS NULL) AND (? = '' OR i.service_id = ?)
ORDER BY i.started_at DESC
LIMIT ?`, since, serviceID, serviceID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]UptimeIncident, 0)
	for rows.Next() {
		var in UptimeIncident
		var resolved, ackAt sql.NullTime
		var ackBy, ackSource sql.NullString
		var ackUser sql.NullInt64
		if err := rows.Scan(&in.ID, &in.ServiceID, &in.ServiceName, &in.ServerID, &in.Message, &in.StartedAt, &resolved,
			&ackAt, &ackBy, &ackUser, &ackSource); err != nil {
			return nil, err
		}
		in.Ack = scanAck(ackAt, ackBy, ackUser, ackSource)
		if resolved.Valid {
			in.ResolvedAt = &resolved.Time
		}
		out = append(out, in)
	}
	return out, rows.Err()
}

// Create creates a new incident
func (r *IncidentRepository) Create(i *models.Incident) error {
	result, err := DB.Exec(`
		INSERT INTO incidents (service_id, type, message, started_at)
		VALUES (?, ?, ?, ?)
	`, i.ServiceID, i.Type, i.Message, i.StartedAt)
	if err != nil {
		return err
	}

	id, _ := result.LastInsertId()
	i.ID = id
	return nil
}

// Open creates the incident unless its service already has one open. It reports whether it did.
func (r *IncidentRepository) Open(i *models.Incident) (bool, error) {
	result, err := DB.Exec(`
		INSERT INTO incidents (service_id, type, message, started_at)
		SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM incidents WHERE service_id = ? AND resolved_at IS NULL)
	`, i.ServiceID, i.Type, i.Message, i.StartedAt, i.ServiceID)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n > 0, err
}

// CloseRecovered ends the incidents that stayed open although their monitor recovered: versions up
// to v1.8.0 forgot an open incident on restart and when the failure threshold was raised. Each ends at
// the first success after it started. When that check is past its retention, metric_hours still has
// its hour. An incident with no success after it is still going on and stays open.
func (r *IncidentRepository) CloseRecovered() error {
	open, err := r.GetActive()
	if err != nil {
		return err
	}
	for _, in := range open {
		var check sql.NullTime
		err := DB.QueryRow(`SELECT checked_at FROM metrics WHERE service_id = ? AND status = ? AND checked_at > ? ORDER BY checked_at LIMIT 1`,
			in.ServiceID, models.CheckStatusSuccess, in.StartedAt).Scan(&check)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		var hour sql.NullInt64
		if err := DB.QueryRow(`SELECT MIN(hour) FROM metric_hours WHERE service_id = ? AND success > 0 AND hour > ?`,
			in.ServiceID, in.StartedAt.Unix()).Scan(&hour); err != nil {
			return err
		}
		end := check.Time
		if hour.Valid && (!check.Valid || time.Unix(hour.Int64, 0).Add(time.Hour).Before(end)) {
			end = time.Unix(hour.Int64, 0)
		}
		if end.IsZero() {
			continue
		}
		if _, err := DB.Exec(`UPDATE incidents SET resolved_at = ? WHERE id = ?`, end, in.ID); err != nil {
			return err
		}
	}
	return nil
}

// GetActive returns all active (unresolved) incidents
func (r *IncidentRepository) GetActive() ([]models.Incident, error) {
	rows, err := DB.Query(`
		SELECT id, service_id, type, message, started_at, resolved_at
		FROM incidents
		WHERE resolved_at IS NULL
		ORDER BY started_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var incidents []models.Incident
	for rows.Next() {
		var i models.Incident
		var resolvedAt sql.NullTime
		var message sql.NullString
		if err := rows.Scan(&i.ID, &i.ServiceID, &i.Type, &message, &i.StartedAt, &resolvedAt); err != nil {
			return nil, err
		}
		if message.Valid {
			i.Message = message.String
		}
		if resolvedAt.Valid {
			i.ResolvedAt = &resolvedAt.Time
		}
		incidents = append(incidents, i)
	}
	return incidents, nil
}

// Resolve resolves an incident
func (r *IncidentRepository) Resolve(serviceID string) error {
	_, err := DB.Exec(`
		UPDATE incidents SET resolved_at = ?
		WHERE service_id = ? AND resolved_at IS NULL
	`, time.Now(), serviceID)
	return err
}

// GetTimeline returns recent events as a timeline
func (r *IncidentRepository) GetTimeline(limit int) ([]models.TimelineEvent, error) {
	if limit <= 0 {
		limit = 20
	}

	rows, err := DB.Query(`
		SELECT i.id, i.started_at, i.type, s.name, i.message, i.service_id
		FROM incidents i
		JOIN services s ON i.service_id = s.id
		ORDER BY i.started_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var events []models.TimelineEvent
	for rows.Next() {
		var e models.TimelineEvent
		var message sql.NullString
		if err := rows.Scan(&e.ID, &e.Time, &e.Type, &e.Service, &message, &e.ServiceID); err != nil {
			return nil, err
		}
		if message.Valid {
			e.Message = message.String
		}
		events = append(events, e)
	}
	return events, nil
}
