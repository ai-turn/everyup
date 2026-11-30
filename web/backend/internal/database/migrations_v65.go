package database

// migrateV65 adds push (heartbeat) monitors: a secret token per monitor for its signal URL, how late
// a signal may be, and when the last one arrived. Column adds tolerate a rerun; the index is IF NOT EXISTS.
func migrateV65() error {
	for _, column := range []string{
		`push_token TEXT`,
		`grace_period INTEGER NOT NULL DEFAULT 0`,
		`last_push_at DATETIME`,
	} {
		if _, err := DB.Exec(`ALTER TABLE services ADD COLUMN ` + column); err != nil && !isDuplicateColumnError(err) {
			return err
		}
	}
	_, err := DB.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_services_push_token ON services(push_token) WHERE push_token IS NOT NULL`)
	return err
}
