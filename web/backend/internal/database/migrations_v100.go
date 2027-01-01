package database

import (
	"database/sql"
	"time"
)

// dbAttentionMarker records that the rule was seeded once, so a deleted rule stays deleted.
const dbAttentionMarker = "seeded_preset_db_attention"

// migrateV100 adds the rule that alerts when a database needs attention. It starts turned off, for new
// installs and upgrades alike.
func migrateV100() error {
	var seeded int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, dbAttentionMarker).Scan(&seeded); err != nil || seeded > 0 {
		return err
	}
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO alert_rules
			(id, name, type, metric, operator, threshold, duration, severity, is_enabled, cooldown, created_at, updated_at)
			VALUES ('preset-db-attention', 'DB 확인 필요', 'resource', 'db_attention', 'gte', 1, 2, 'warning', 0, 300, ?, ?)`, now, now); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, dbAttentionMarker)
		return err
	})
}
