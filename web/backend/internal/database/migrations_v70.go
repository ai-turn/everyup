package database

// migrateV70 adds metrics.error_detail: the raw error behind a check's readable error_message, shown
// only in the detail view. Older rows keep NULL; their error_message stays as it was. A rerun hits the
// duplicate-column error, which is ignored.
func migrateV70() error {
	if _, err := DB.Exec(`ALTER TABLE metrics ADD COLUMN error_detail TEXT`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	return nil
}
