package database

// migrateV79 stores when each unhealthy Docker service went down. Deriving it from
// agent_service_history reads every check of the outage, and the service list asks on each refresh.
// The fill touches only down services without a start, so later startups find nothing to do.
func migrateV79() error {
	if _, err := DB.Exec(`ALTER TABLE agent_services ADD COLUMN down_since DATETIME`); err != nil && !isDuplicateColumnError(err) {
		return err
	}
	_, err := DB.Exec(fillDownSince)
	return err
}
