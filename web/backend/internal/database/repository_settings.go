package database

import (
	"database/sql"
	"strings"
)

// settingsPrefix marks the app_settings rows holding values changed on the settings screen,
// e.g. "settings.retention.logs". A field nobody changed has no row and keeps following config.json.
const settingsPrefix = "settings."

// SavedSettings returns the values changed on the settings screen, without the prefix.
func SavedSettings() (map[string]string, error) {
	rows, err := DB.Query(`SELECT key, value FROM app_settings WHERE key LIKE ?`, settingsPrefix+"%")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	saved := map[string]string{}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		saved[strings.TrimPrefix(k, settingsPrefix)] = v
	}
	return saved, rows.Err()
}

// SaveSettings stores the given values; the others keep theirs. What also does is part of the same
// save: when it fails, nothing is stored.
func SaveSettings(values map[string]string, also func(*sql.Tx) error) error {
	return Transaction(func(tx *sql.Tx) error {
		for k, v := range values {
			if _, err := tx.Exec(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, settingsPrefix+k, v); err != nil {
				return err
			}
		}
		return also(tx)
	})
}
