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
		if err := DB.QueryRow(`SELECT COUNT(*), COALESCE(SUM(metric IN ('cpu', 'memory', 'disk', 'disk_forecast') AND is_enabled = 0), 0)
			FROM alert_rules WHERE id LIKE 'preset-%'`).Scan(&all, &usage); err != nil {
			t.Fatal(err)
		}
		return all, usage
	}
	if _, usage := count(); usage != 4 {
		t.Fatalf("%d usage rules turned off on a new install, want 4", usage)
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
func TestUpgradeAddsDiskForecastRule(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{`DELETE FROM alert_rules WHERE id = 'preset-disk-forecast'`, `DELETE FROM app_settings WHERE key = '` + diskForecastMarker + `'`, `DROP TABLE disk_usage`} {
		if _, err := DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	Close()
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	var enabled bool
	var threshold float64
	if err := DB.QueryRow(`SELECT is_enabled, threshold FROM alert_rules WHERE id = 'preset-disk-forecast'`).Scan(&enabled, &threshold); err != nil || enabled || threshold != 24 {
		t.Fatalf("enabled %v, threshold %v, %v", enabled, threshold, err)
	}
}
