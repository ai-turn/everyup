package database

import (
	"database/sql"
	"time"
)

// outagePresetsMarker records that the two outage rules were seeded once, so a deleted rule stays
// deleted on later starts and upgrades.
const outagePresetsMarker = "seeded_preset_outages"

// migrateV81 adds the two alert rules that are on from the start, for new installs and upgrades
// alike: a server that stops reporting for 5 minutes, and a container that goes down.
// Only the container rule reads created_at: containers that went down before it do not alert.
func migrateV81() error {
	var seeded int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, outagePresetsMarker).Scan(&seeded); err != nil {
		return err
	}
	if seeded > 0 {
		return nil
	}
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO alert_rules
			(id, name, type, metric, operator, threshold, duration, severity, is_enabled, cooldown, created_at, updated_at)
			VALUES ('preset-no-report', '서버 보고 끊김', 'resource', 'no_report', 'gte', 1, 5, 'critical', 1, 300, ?, ?),
			       ('preset-container-down', '컨테이너 장애', 'service', 'container_down', 'gte', 1, 3, 'critical', 1, 0, ?, ?)`,
			now, now, now, now); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, outagePresetsMarker)
		return err
	})
}
