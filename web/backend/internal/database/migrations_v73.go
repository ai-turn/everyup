package database

// migrateV73 widens the body-view audit trail (migrateV36) into the team audit log: who (user,
// API token, system, or an unknown login identifier), what kind, the target, the changed fields
// as JSON, and the source IP. Old rows keep working: they were all people, and their kind is
// derived from the action. api_tokens.expiry_logged marks a token whose expiry is already in the
// log (expiry happens by time, not by a request, so a sweep writes it once). Reruns are no-ops.
func migrateV73() error {
	if _, err := DB.Exec(`ALTER TABLE api_tokens ADD COLUMN expiry_logged INTEGER NOT NULL DEFAULT 0`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	for _, col := range []string{
		`actor_kind TEXT NOT NULL DEFAULT 'user'`,
		`kind TEXT NOT NULL DEFAULT ''`,
		`target TEXT NOT NULL DEFAULT ''`,
		`target_id TEXT NOT NULL DEFAULT ''`,
		`changes TEXT NOT NULL DEFAULT ''`,
		`ip TEXT NOT NULL DEFAULT ''`,
	} {
		if _, err := DB.Exec(`ALTER TABLE audit_events ADD COLUMN ` + col); err != nil && !isDuplicateColumnError(err) {
			return err
		}
	}
	for _, stmt := range []string{
		`UPDATE audit_events SET kind = 'body' WHERE kind = '' AND action = 'trace.body.view'`,
		`UPDATE audit_events SET kind = 'auth' WHERE kind = '' AND action LIKE 'auth.%'`,
		`CREATE INDEX IF NOT EXISTS idx_audit_events_time ON audit_events(created_at DESC)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
