package database

// migrateV67 adds maintenance windows and tags each check taken during one (metrics.maintenance_id),
// so uptime math can leave those checks out without re-deriving the schedule. Reruns are no-ops.
func migrateV67() error {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS maintenance_windows (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		server_ids TEXT NOT NULL DEFAULT '[]',
		monitor_ids TEXT NOT NULL DEFAULT '[]',
		repeat TEXT NOT NULL,
		starts_at DATETIME,
		ends_at DATETIME,
		weekdays TEXT NOT NULL DEFAULT '[]',
		start_time TEXT NOT NULL DEFAULT '',
		end_time TEXT NOT NULL DEFAULT '',
		timezone TEXT NOT NULL DEFAULT 'UTC',
		suppress_alerts INTEGER NOT NULL DEFAULT 1,
		show_on_status_page INTEGER NOT NULL DEFAULT 1,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL
	)`); err != nil {
		return err
	}
	if _, err := DB.Exec(`ALTER TABLE metrics ADD COLUMN maintenance_id TEXT`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}
