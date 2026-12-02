package database

// migrateV76 removes public status pages: the tables migrateV68 created (v1.5.0) and the
// maintenance_windows.show_on_status_page column migrateV67 created. Reruns are no-ops.
func migrateV76() error {
	for _, stmt := range []string{
		`DROP TABLE IF EXISTS status_page_entries`,
		`DROP TABLE IF EXISTS status_pages`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	if _, err := DB.Exec(`ALTER TABLE maintenance_windows DROP COLUMN show_on_status_page`); err != nil && !isNoSuchColumnError(err) {
		return err
	}
	return nil
}
