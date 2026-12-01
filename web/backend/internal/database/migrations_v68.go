package database

// migrateV68 adds public status pages and their ordered rows. A row with no service_id is a section
// title. Deleting a monitor drops its rows; IF NOT EXISTS makes reruns no-ops.
func migrateV68() error {
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS status_pages (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			slug TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			logo BLOB,
			logo_type TEXT NOT NULL DEFAULT '',
			theme TEXT NOT NULL DEFAULT 'visitor',
			timezone TEXT NOT NULL DEFAULT 'UTC',
			published INTEGER NOT NULL DEFAULT 0,
			show_uptime INTEGER NOT NULL DEFAULT 1,
			show_incidents INTEGER NOT NULL DEFAULT 1,
			show_maintenance INTEGER NOT NULL DEFAULT 1,
			show_response_time INTEGER NOT NULL DEFAULT 0,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
		)`,
		`CREATE TABLE IF NOT EXISTS status_page_entries (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			page_id INTEGER NOT NULL REFERENCES status_pages(id) ON DELETE CASCADE,
			position INTEGER NOT NULL,
			service_id TEXT REFERENCES services(id) ON DELETE CASCADE,
			name TEXT NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_status_page_entries_page ON status_page_entries(page_id, position)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
