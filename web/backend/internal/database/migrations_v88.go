package database

// migrateV88 remembers which apps get their logs from a Collector on the server instead of from
// environment variables, and the keys such an app had before they were reissued: a log line sent with
// one of them waits on its server instead of being thrown away (see middleware/otlp_auth.go).
func migrateV88() error {
	if _, err := DB.Exec(`ALTER TABLE observed_services ADD COLUMN setup TEXT NOT NULL DEFAULT ''`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	_, err := DB.Exec(`CREATE TABLE IF NOT EXISTS reissued_api_keys (
		api_key_hash        TEXT PRIMARY KEY,
		observed_service_id TEXT NOT NULL REFERENCES observed_services(id) ON DELETE CASCADE
	)`)
	return err
}
