package database

// migrateV91 adds what the 버전 screen shows: the list each Docker Collector and infrastructure connection
// sends, the language runtime apps report through OpenTelemetry, and the entries people add by hand.
func migrateV91() error {
	for _, statement := range []string{
		// source is "agent:<id>" or "infra:<id>": the server is looked up through its owner, so a list
		// follows its connection when servers are merged or the connection moves.
		`CREATE TABLE IF NOT EXISTS inventory_reports (
			source       TEXT PRIMARY KEY,
			agent_id     TEXT REFERENCES agents(id) ON DELETE CASCADE,
			host_id      TEXT REFERENCES hosts(id) ON DELETE CASCADE,
			digest       TEXT NOT NULL,
			collected_at DATETIME NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS inventory_items (
			source    TEXT NOT NULL REFERENCES inventory_reports(source) ON DELETE CASCADE,
			container TEXT NOT NULL,
			kind      TEXT NOT NULL,
			name      TEXT NOT NULL,
			version   TEXT NOT NULL,
			origin    TEXT NOT NULL,
			terms     TEXT NOT NULL,
			main      INTEGER NOT NULL,
			PRIMARY KEY (source, container, kind, name, version)
		) WITHOUT ROWID`,
		`CREATE INDEX IF NOT EXISTS idx_inventory_items_main ON inventory_items(source) WHERE main = 1`,
		// owner is the app's id, or the Docker Collector's with the container's name in service_name.
		`CREATE TABLE IF NOT EXISTS app_runtimes (
			owner        TEXT NOT NULL,
			service_name TEXT NOT NULL,
			name         TEXT NOT NULL,
			version      TEXT NOT NULL,
			seen_at      DATETIME NOT NULL,
			PRIMARY KEY (owner, service_name, name, version)
		)`,
		`CREATE TABLE IF NOT EXISTS manual_versions (
			id         TEXT PRIMARY KEY,
			name       TEXT NOT NULL,
			version    TEXT NOT NULL,
			server_id  TEXT REFERENCES servers(id) ON DELETE CASCADE,
			place      TEXT NOT NULL DEFAULT '',
			created_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL
		)`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}
