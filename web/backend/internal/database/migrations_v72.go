package database

// migrateV72 adds API tokens (환경 설정 › API 토큰): long-lived Bearer credentials for scripts and
// CI, separate from the OTLP/agent ingest keys. Only the SHA-256 of a token and a display prefix are
// stored; revoked rows stay so the audit log keeps a name to point at. Reruns are no-ops.
func migrateV72() error {
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS api_tokens (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			prefix TEXT NOT NULL,
			scope TEXT NOT NULL,
			created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			expires_at DATETIME,
			last_used_at DATETIME,
			last_used_ip TEXT NOT NULL DEFAULT '',
			revoked_at DATETIME,
			created_at DATETIME NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_api_tokens_creator ON api_tokens(created_by)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
