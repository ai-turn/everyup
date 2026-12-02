package database

// migrateV71 turns the single-admin users table into a team: display name, account state
// (disabled/deleted, soft), lockout counters, a session version that ends every JWT when it
// changes, and one-time invite/reset links (only the SHA-256 of the link token is stored).
// The existing admin keeps working: every new column defaults to "active admin, version 0",
// and old JWTs carry no version claim, which decodes as 0. Reruns are no-ops.
func migrateV71() error {
	for _, col := range []string{
		`name TEXT NOT NULL DEFAULT ''`,
		`disabled_at DATETIME`,
		`deleted_at DATETIME`,
		`last_login_at DATETIME`,
		`must_change_password INTEGER NOT NULL DEFAULT 0`,
		`token_version INTEGER NOT NULL DEFAULT 0`,
		`failed_logins INTEGER NOT NULL DEFAULT 0`,
		`locked_until DATETIME`,
	} {
		if _, err := DB.Exec(`ALTER TABLE users ADD COLUMN ` + col); err != nil && !isDuplicateColumnError(err) {
			return err
		}
	}
	for _, stmt := range []string{
		`UPDATE users SET name = username WHERE name = ''`,
		`CREATE TABLE IF NOT EXISTS user_links (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			purpose TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			expires_at DATETIME NOT NULL,
			used_at DATETIME,
			created_at DATETIME NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_user_links_user ON user_links(user_id)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
