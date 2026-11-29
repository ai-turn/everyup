package database

// migrateV63 renames the stored uptime alert type "healthcheck" to "uptime" (v1.2.0 finished the
// 헬스체크 → 업타임 rename). A plain UPDATE, so a rerun or a database a rolled-back v1.1 wrote
// "healthcheck" into again is converted on the next start; readers map the old value meanwhile.
func migrateV63() error {
	_, err := DB.Exec(`UPDATE notification_history SET alert_type = 'uptime' WHERE alert_type = ?`, legacyUptimeAlertType)
	return err
}
