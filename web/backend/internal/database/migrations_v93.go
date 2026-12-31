package database

import (
	"database/sql"
	"time"
)

// diskForecastMarker records that the rule was seeded once, so a deleted rule stays deleted.
const diskForecastMarker = "seeded_preset_disk_forecast"

// migrateV93 keeps a small history of every disk (system_metrics has only the fullest one) and adds
// the rule that alerts before a disk is full. Like the other usage rules it starts turned off, for new
// installs and upgrades alike.
func migrateV93() error {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS disk_usage (
		host_id TEXT NOT NULL,
		at      INTEGER NOT NULL, -- unix seconds
		mount   TEXT NOT NULL,
		used    INTEGER NOT NULL, -- bytes
		size    INTEGER NOT NULL, -- bytes that can be filled: without the space set aside for root
		PRIMARY KEY (host_id, at, mount)
	) WITHOUT ROWID`); err != nil {
		return err
	}
	var seeded int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, diskForecastMarker).Scan(&seeded); err != nil || seeded > 0 {
		return err
	}
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO alert_rules
			(id, name, type, metric, operator, threshold, duration, severity, is_enabled, cooldown, created_at, updated_at)
			VALUES ('preset-disk-forecast', '디스크가 곧 가득 참', 'resource', 'disk_forecast', 'lte', 24, 1, 'warning', 0, 300, ?, ?)`, now, now); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, diskForecastMarker)
		return err
	})
}
