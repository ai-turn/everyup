package database

import (
	"database/sql"
	"strings"
	"time"
)

// certExpiryPresetMarker records that the certificate preset was seeded once, so deleting
// the rule is not undone by the next start.
const certExpiryPresetMarker = "seeded_preset_cert_expiry"

// migrateV64 adds the HTTP keyword check columns and seeds a disabled "certificate expires
// within 14 days" rule for every uptime monitor. Disabled, so an upgrade sends nothing new.
func migrateV64() error {
	for _, statement := range []string{
		`ALTER TABLE services ADD COLUMN keyword TEXT DEFAULT ''`,
		`ALTER TABLE services ADD COLUMN keyword_mode TEXT DEFAULT ''`,
		`ALTER TABLE services ADD COLUMN keyword_case_sensitive INTEGER DEFAULT 0`,
	} {
		if _, err := DB.Exec(statement); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			return err
		}
	}

	var seeded int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, certExpiryPresetMarker).Scan(&seeded); err != nil {
		return err
	}
	if seeded > 0 {
		return nil
	}
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO alert_rules
			(id, name, type, metric, operator, threshold, duration, severity, is_enabled, cooldown, created_at, updated_at)
			VALUES ('preset-cert-expiry', '인증서 만료 14일 이내', 'service', 'cert_days_left', 'lte', 14, 1, 'warning', 0, 0, ?, ?)`,
			now, now); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, certExpiryPresetMarker)
		return err
	})
}
