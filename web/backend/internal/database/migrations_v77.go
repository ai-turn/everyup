package database

// migrateV77 records which outage ("12") or rule breach ("b-5") each delivery belongs to, so the
// history list can link a row to its incident page. Old rows stay NULL (no link). Reruns are no-ops.
func migrateV77() error {
	if _, err := DB.Exec(`ALTER TABLE notification_history ADD COLUMN incident_id TEXT`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}
