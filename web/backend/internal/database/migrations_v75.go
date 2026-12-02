package database

// migrateV75 indexes delivery history by target, for the monitor page's "이번 장애의 기록" timeline
// (the sends of one outage). Reruns are no-ops.
func migrateV75() error {
	_, err := DB.Exec(`CREATE INDEX IF NOT EXISTS idx_notification_history_service ON notification_history(service_id, created_at)`)
	return err
}
