package database

// migrateV66 gives resource and request rules saved with a cooldown of 0 or less the 300s default.
// Their evaluators read the cooldown, so 0 re-alerted on every check; the update API used to accept it.
// Ingest-time rules (service, log) keep 0: they dedup instead. Reruns match nothing.
func migrateV66() error {
	_, err := DB.Exec(`UPDATE alert_rules SET cooldown = 300 WHERE type IN ('resource', 'request') AND cooldown <= 0`)
	return err
}
