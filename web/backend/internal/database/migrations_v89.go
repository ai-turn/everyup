package database

import "database/sql"

const ruleNamesMarker = "renamed_outage_rules"

// migrateV89 brings the names of the rules EveryUp made itself up to the screens' words: the seeded
// no-report rule and the rule added with a monitor ("<monitor> 다운"). It matches the old name exactly
// and runs once, so a name the user gave stays, even the old one given back later. New installs get
// here too: migrateV81 seeds the old name just before.
func migrateV89() error {
	var done int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, ruleNamesMarker).Scan(&done); err != nil {
		return err
	}
	if done > 0 {
		return nil
	}
	return Transaction(func(tx *sql.Tx) error {
		for _, q := range []string{
			`UPDATE alert_rules SET name = '서버 데이터 수신 끊김' WHERE id = 'preset-no-report' AND name = '서버 보고 끊김'`,
			`UPDATE alert_rules SET name = substr(name, 1, length(name) - length('다운')) || '장애'
				WHERE metric = 'http_status' AND name = (SELECT s.name || ' 다운' FROM services s WHERE s.id = alert_rules.service_id)`,
		} {
			if _, err := tx.Exec(q); err != nil {
				return err
			}
		}
		_, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, ruleNamesMarker)
		return err
	})
}
