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
		if err := DB.QueryRow(`SELECT COUNT(*), COALESCE(SUM(metric IN ('cpu', 'memory', 'disk') AND is_enabled = 0), 0)
			FROM alert_rules WHERE id LIKE 'preset-%'`).Scan(&all, &usage); err != nil {
			t.Fatal(err)
		}
		return all, usage
	}
	if _, usage := count(); usage != 3 {
		t.Fatalf("%d CPU, memory and disk rules turned off on a new install, want 3", usage)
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
