package database

import (
	"path/filepath"
	"testing"
)

// The rules a new install starts with do not come back once the user has deleted them all.
func TestDefaultRulesStayDeleted(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	count := func() (all, usage int) {
		if err := DB.QueryRow(`SELECT COUNT(*), COALESCE(SUM(metric IN ('cpu', 'memory', 'disk', 'disk_forecast', 'db_attention') AND is_enabled = 0), 0)
			FROM alert_rules WHERE id LIKE 'preset-%'`).Scan(&all, &usage); err != nil {
			t.Fatal(err)
		}
		return all, usage
	}
	if _, usage := count(); usage != 5 {
		t.Fatalf("%d usage rules turned off on a new install, want 5", usage)
	}
	if _, err := DB.Exec(`DELETE FROM alert_rules WHERE id LIKE 'preset-%'`); err != nil {
		t.Fatal(err)
	}
	Close()
	if err := Connect(path); err != nil {
		t.Fatalf("second start: %v", err)
	}
	if all, _ := count(); all != 0 {
		t.Fatalf("a restart brought back %d deleted rules", all)
	}
}

// An install from before the disk_forecast rule gets it once, turned off.
// A new database and one from V92 both end up with the container limits (V93) and the disk rule (V94).
func TestV93AndV94RunOnNewAndUpgradedDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	check := func(database string) {
		t.Helper()
		var enabled bool
		var threshold float64
		if err := DB.QueryRow(`SELECT is_enabled, threshold FROM alert_rules WHERE id = 'preset-disk-forecast'`).Scan(&enabled, &threshold); err != nil || enabled || threshold != 24 {
			t.Fatalf("%s: enabled %v, threshold %v, %v", database, enabled, threshold, err)
		}
		for _, q := range []string{`SELECT cpu_limit, memory_limit FROM agent_services`, `SELECT used FROM disk_usage`} {
			if _, err := DB.Exec(q); err != nil {
				t.Fatalf("%s: %v", database, err)
			}
		}
	}
	check("new")
	for _, q := range []string{
		`ALTER TABLE agent_services DROP COLUMN cpu_limit`, `ALTER TABLE agent_services DROP COLUMN memory_limit`,
		`DELETE FROM alert_rules WHERE id = 'preset-disk-forecast'`, `DELETE FROM app_settings WHERE key = '` + diskForecastMarker + `'`, `DROP TABLE disk_usage`,
	} {
		if _, err := DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	Close()
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	check("upgraded from V92")
}
