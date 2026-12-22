package database

// migrateV78 stores the selected metric's display unit. Existing rules retain an unknown unit.
func migrateV78() error {
	if _, err := DB.Exec(`ALTER TABLE alert_rules ADD COLUMN metric_unit TEXT NOT NULL DEFAULT ''`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}
