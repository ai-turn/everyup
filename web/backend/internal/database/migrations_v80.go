package database

// migrateV80 indexes only the failed Docker checks. Outages and uptime are derived from them, and
// without it every refresh of the overview and the server page read each check in the window.
func migrateV80() error {
	_, err := DB.Exec(`CREATE INDEX IF NOT EXISTS idx_ash_failed ON agent_service_history(agent_id, key, recorded_at DESC) WHERE healthy = 0`)
	return err
}
