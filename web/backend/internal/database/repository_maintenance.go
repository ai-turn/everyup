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
	timezone, suppress_alerts, created_at, updated_at`

func scanMaintenance(scan func(...interface{}) error) (models.MaintenanceWindow, error) {
	var w models.MaintenanceWindow
	var servers, monitors, weekdays sql.NullString
	var startsAt, endsAt sql.NullTime
	var suppress int
	if err := scan(&w.ID, &w.Name, &servers, &monitors, &w.Repeat, &startsAt, &endsAt, &weekdays, &w.StartTime, &w.EndTime,
		&w.Timezone, &suppress, &w.CreatedAt, &w.UpdatedAt); err != nil {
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
	w.SuppressAlerts = suppress == 1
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
	// UTC: a zone without letters in its name (+0545) does not read back from the stored text.
	var startsAt, endsAt interface{}
	if w.StartsAt != nil {
		startsAt = w.StartsAt.UTC()
	}
	if w.EndsAt != nil {
		endsAt = w.EndsAt.UTC()
	}
	return []interface{}{w.Name, marshalStringList(w.ServerIDs), marshalStringList(w.MonitorIDs), w.Repeat, startsAt, endsAt,
		string(weekdays), w.StartTime, w.EndTime, w.Timezone, boolInt(w.SuppressAlerts)}
}

type execer interface {
	Exec(query string, args ...interface{}) (sql.Result, error)
}

func (r *MaintenanceRepository) Create(w *models.MaintenanceWindow) error {
	return createMaintenance(DB, w)
}

func createMaintenance(db execer, w *models.MaintenanceWindow) error {
	args := append([]interface{}{w.ID}, maintenanceArgs(w)...)
	_, err := db.Exec(`INSERT INTO maintenance_windows (`+maintenanceColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		append(args, w.CreatedAt, w.UpdatedAt)...)
	return err
}

func (r *MaintenanceRepository) Update(w *models.MaintenanceWindow) error {
	return updateMaintenance(DB, w)
}

// Replace saves a window that ended and the one that goes on from it (nil when nothing does), both or neither.
func (r *MaintenanceRepository) Replace(ended, next *models.MaintenanceWindow) error {
	return Transaction(func(tx *sql.Tx) error {
		if err := updateMaintenance(tx, ended); err != nil || next == nil {
			return err
		}
		return createMaintenance(tx, next)
	})
}

func updateMaintenance(db execer, w *models.MaintenanceWindow) error {
	args := append(maintenanceArgs(w), w.UpdatedAt, w.ID)
	res, err := db.Exec(`UPDATE maintenance_windows SET name = ?, server_ids = ?, monitor_ids = ?, repeat = ?, starts_at = ?, ends_at = ?,
		weekdays = ?, start_time = ?, end_time = ?, timezone = ?, suppress_alerts = ?, updated_at = ? WHERE id = ?`, args...)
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

// ActiveFor is the window the target is in at now, nil when none: an uptime monitor, or anything else
// that belongs to the server.
func (r *MaintenanceRepository) ActiveFor(targetID, serverID string, now time.Time) (*models.ActiveMaintenance, error) {
	windows, err := r.List()
	if err != nil {
		return nil, err
	}
	return models.ActiveMaintenanceFor(windows, targetID, serverID, now), nil
}

// LastSilentEnd is when the latest run that silenced the target's alerts between from and now ended;
// zero when there was none. Rules that judge a span of time look only at what came after it.
func (r *MaintenanceRepository) LastSilentEnd(targetID, serverID string, from, now time.Time) (time.Time, error) {
	windows, err := r.List()
	var last time.Time
	for _, w := range windows {
		if !w.SuppressAlerts || !w.Covers(targetID, serverID) {
			continue
		}
		for _, o := range w.Occurrences(from, now) {
			if !o.End.After(now) && o.End.After(last) {
				last = o.End
			}
		}
	}
	return last, err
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
