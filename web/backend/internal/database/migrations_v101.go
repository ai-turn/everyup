package database

// migrateV101 keeps why a Docker Collector cannot read a database.
// Added: 2027-01-01
func migrateV101() error {
	_, err := DB.Exec(`ALTER TABLE db_instances ADD COLUMN problem TEXT NOT NULL DEFAULT ''`)
	if isDuplicateColumnError(err) {
		return nil
	}
	return err
}
