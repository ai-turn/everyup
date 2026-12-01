package database

import (
	"database/sql"
	"encoding/json"
	"sort"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// MaintenanceRepository stores maintenance windows (점검 시간).
type MaintenanceRepository struct{}

func NewMaintenanceRepository() *MaintenanceRepository { return &MaintenanceRepository{} }

const maintenanceColumns = `id, name, server_ids, monitor_ids, repeat, starts_at, ends_at, weekdays, start_time, end_time,
	timezone, suppress_alerts, show_on_status_page, created_at, updated_at`

func scanMaintenance(scan func(...interface{}) error) (models.MaintenanceWindow, error) {
	var w models.MaintenanceWindow
	var servers, monitors, weekdays sql.NullString
	var startsAt, endsAt sql.NullTime
	var suppress, show int
	if err := scan(&w.ID, &w.Name, &servers, &monitors, &w.Repeat, &startsAt, &endsAt, &weekdays, &w.StartTime, &w.EndTime,
		&w.Timezone, &suppress, &show, &w.CreatedAt, &w.UpdatedAt); err != nil {
		return w, err
	}
	w.ServerIDs = unmarshalStringList(servers)
	w.MonitorIDs = unmarshalStringList(monitors)
	if weekdays.Valid {
		_ = json.Unmarshal([]byte(weekdays.String), &w.Weekdays)
	}
	if startsAt.Valid {
		w.StartsAt = &startsAt.Time
	}
	if endsAt.Valid {
		w.EndsAt = &endsAt.Time
	}
	w.SuppressAlerts, w.ShowOnStatusPage = suppress == 1, show == 1
	if w.ServerIDs == nil {
		w.ServerIDs = []string{}
	}
	if w.MonitorIDs == nil {
		w.MonitorIDs = []string{}
	}
	if w.Weekdays == nil {
		w.Weekdays = []int{}
	}
	return w, nil
}

// List returns every window, newest first.
// ponytail: the scheduler reads the whole table on every check. Windows are a handful; cache when that changes.
func (r *MaintenanceRepository) List() ([]models.MaintenanceWindow, error) {
	rows, err := DB.Query(`SELECT ` + maintenanceColumns + ` FROM maintenance_windows ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.MaintenanceWindow{}
	for rows.Next() {
		w, err := scanMaintenance(rows.Scan)
		if err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

// Get returns one window, nil when missing.
func (r *MaintenanceRepository) Get(id string) (*models.MaintenanceWindow, error) {
	w, err := scanMaintenance(DB.QueryRow(`SELECT `+maintenanceColumns+` FROM maintenance_windows WHERE id = ?`, id).Scan)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &w, nil
}

func maintenanceArgs(w *models.MaintenanceWindow) []interface{} {
	weekdays, _ := json.Marshal(w.Weekdays)
	if len(w.Weekdays) == 0 {
		weekdays = []byte("[]")
	}
	var startsAt, endsAt interface{}
	if w.StartsAt != nil {
		startsAt = *w.StartsAt
	}
	if w.EndsAt != nil {
		endsAt = *w.EndsAt
	}
	return []interface{}{w.Name, marshalStringList(w.ServerIDs), marshalStringList(w.MonitorIDs), w.Repeat, startsAt, endsAt,
		string(weekdays), w.StartTime, w.EndTime, w.Timezone, boolInt(w.SuppressAlerts), boolInt(w.ShowOnStatusPage)}
}

func (r *MaintenanceRepository) Create(w *models.MaintenanceWindow) error {
	args := append([]interface{}{w.ID}, maintenanceArgs(w)...)
	_, err := DB.Exec(`INSERT INTO maintenance_windows (`+maintenanceColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		append(args, w.CreatedAt, w.UpdatedAt)...)
	return err
}

func (r *MaintenanceRepository) Update(w *models.MaintenanceWindow) error {
	args := append(maintenanceArgs(w), w.UpdatedAt, w.ID)
	res, err := DB.Exec(`UPDATE maintenance_windows SET name = ?, server_ids = ?, monitor_ids = ?, repeat = ?, starts_at = ?, ends_at = ?,
		weekdays = ?, start_time = ?, end_time = ?, timezone = ?, suppress_alerts = ?, show_on_status_page = ?, updated_at = ? WHERE id = ?`, args...)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// Delete removes a window. Checks it tagged stay out of uptime: they were taken during maintenance.
func (r *MaintenanceRepository) Delete(id string) error {
	res, err := DB.Exec(`DELETE FROM maintenance_windows WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

// ActiveFor is the window the monitor is in at now, nil when none.
func (r *MaintenanceRepository) ActiveFor(monitorID, serverID string, now time.Time) (*models.ActiveMaintenance, error) {
	windows, err := r.List()
	if err != nil {
		return nil, err
	}
	return models.ActiveMaintenanceFor(windows, monitorID, serverID, now), nil
}

// MonitorMaintenance is one run of a window over one monitor, for its outage history and 90-day bar.
type MonitorMaintenance struct {
	WindowID string    `json:"windowId"`
	Name     string    `json:"name"`
	StartsAt time.Time `json:"startsAt"`
	EndsAt   time.Time `json:"endsAt"`
	Active   bool      `json:"active"`
	// Checks taken during the run and how many failed. Neither counts toward uptime.
	Checks   int `json:"checks"`
	Failures int `json:"failures"`
}

// ForMonitor lists the runs that covered a monitor since `since` and have started by now, newest first,
// with the checks each one kept out of uptime.
func (r *MaintenanceRepository) ForMonitor(monitorID, serverID string, since, now time.Time) ([]MonitorMaintenance, error) {
	windows, err := r.List()
	if err != nil {
		return nil, err
	}
	out := []MonitorMaintenance{}
	for _, w := range windows {
		if !w.Covers(monitorID, serverID) {
			continue
		}
		for _, o := range w.Occurrences(since, now) {
			out = append(out, MonitorMaintenance{WindowID: w.ID, Name: w.Name, StartsAt: o.Start, EndsAt: o.End,
				Active: !now.Before(o.Start) && now.Before(o.End)})
		}
	}
	if len(out) == 0 {
		return out, nil
	}
	// The tagged checks are only those taken in maintenance, so this stays small.
	rows, err := DB.Query(`SELECT maintenance_id, status, checked_at FROM metrics
		WHERE service_id = ? AND maintenance_id IS NOT NULL AND checked_at >= ?`, monitorID, since.In(time.Local))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var windowID, status string
		var at time.Time
		if err := rows.Scan(&windowID, &status, &at); err != nil {
			return nil, err
		}
		for i := range out {
			o := &out[i]
			if o.WindowID == windowID && !at.Before(o.StartsAt) && at.Before(o.EndsAt) {
				o.Checks++
				if status != string(models.CheckStatusSuccess) {
					o.Failures++
				}
				break
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].StartsAt.After(out[j].StartsAt) })
	return out, rows.Err()
}

// PublicForMonitors is the ongoing and upcoming maintenance a status page shows for its published
// monitors. displayNames maps monitor ID to the name the page shows; only windows marked for the
// status page that cover one of them and run before now+horizon are listed, soonest first.
func (r *MaintenanceRepository) PublicForMonitors(displayNames map[string]string, now time.Time, horizon time.Duration) ([]models.PublicMaintenance, error) {
	out := []models.PublicMaintenance{}
	if len(displayNames) == 0 {
		return out, nil
	}
	windows, err := r.List()
	if err != nil {
		return nil, err
	}
	servers := map[string]string{}
	rows, err := DB.Query(`SELECT id, COALESCE(server_id, '') FROM services WHERE type IN (` + models.UptimeMonitorTypesSQL + `)`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id, server string
		if err := rows.Scan(&id, &server); err != nil {
			rows.Close()
			return nil, err
		}
		servers[id] = server
	}
	rows.Close()
	ids := make([]string, 0, len(displayNames))
	for id := range displayNames {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, w := range windows {
		if !w.ShowOnStatusPage {
			continue
		}
		var names []string
		for _, id := range ids {
			if w.Covers(id, servers[id]) {
				names = append(names, displayNames[id])
			}
		}
		if len(names) == 0 {
			continue
		}
		for _, o := range w.Occurrences(now, now.Add(horizon)) {
			out = append(out, models.PublicMaintenance{Name: w.Name, StartsAt: o.Start, EndsAt: o.End,
				Ongoing: !now.Before(o.Start), Monitors: names})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].StartsAt.Before(out[j].StartsAt) })
	return out, nil
}
