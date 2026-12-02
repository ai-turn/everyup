package database

// migrateV74 adds incident acknowledgement and repeat alerts (team feature 4).
//   - incidents: who acknowledged an open uptime outage, when and from where (screen or alert link).
//   - alert_breaches: one row per open breach of a resource or request rule, so it can be
//     acknowledged like an outage (those rules re-alert every cooldown; an acknowledged breach stays
//     quiet until it recovers). Uptime outages stay in incidents.
//   - alert_rules.repeat_interval / repeat_max: resend an unacknowledged uptime rule alert every
//     interval seconds (0 = off, the default), at most repeat_max times (0 = until recovery).
//   - notification_history.note: "반복 2/6", "확인 알림" and other remarks for the history list.
//
// Every column is nullable or defaulted, so old rows read as "not acknowledged, repeat off".
// Reruns are no-ops.
func migrateV74() error {
	cols := map[string][]string{
		"incidents": {
			`acknowledged_at DATETIME`,
			`acknowledged_by TEXT`,
			`acknowledged_by_user_id INTEGER`,
			`ack_source TEXT`,
		},
		"alert_rules": {
			`repeat_interval INTEGER NOT NULL DEFAULT 0`,
			`repeat_max INTEGER NOT NULL DEFAULT 6`,
		},
		"notification_history": {
			`note TEXT`,
		},
	}
	for _, table := range []string{"incidents", "alert_rules", "notification_history"} {
		for _, col := range cols[table] {
			if _, err := DB.Exec(`ALTER TABLE ` + table + ` ADD COLUMN ` + col); err != nil && !isDuplicateColumnError(err) {
				return err
			}
		}
	}
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS alert_breaches (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			rule_id TEXT NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
			target_id TEXT NOT NULL,
			target_name TEXT NOT NULL DEFAULT '',
			message TEXT NOT NULL DEFAULT '',
			started_at DATETIME NOT NULL,
			resolved_at DATETIME,
			acknowledged_at DATETIME,
			acknowledged_by TEXT,
			acknowledged_by_user_id INTEGER,
			ack_source TEXT
		)`,
		`CREATE INDEX IF NOT EXISTS idx_alert_breaches_open ON alert_breaches(rule_id, target_id) WHERE resolved_at IS NULL`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
