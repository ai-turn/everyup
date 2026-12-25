package database

import (
	"path/filepath"
	"testing"
)

// The outage rules are seeded enabled once. One the user deleted or turned off stays that way.
func TestMigrateV81SeedsOutageRulesOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	count := func(where string) (n int) {
		if err := DB.QueryRow(`SELECT COUNT(*) FROM alert_rules WHERE id IN ('preset-no-report', 'preset-container-down') AND ` + where).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := count(`is_enabled = 1`); n != 2 {
		t.Fatalf("%d enabled outage rules on a new install, want 2", n)
	}
	repo := NewAlertRuleRepository()
	if err := repo.Delete("preset-no-report"); err != nil {
		t.Fatal(err)
	}
	if err := repo.SetEnabled("preset-container-down", false); err != nil {
		t.Fatal(err)
	}
	Close()
	if err := Connect(path); err != nil {
		t.Fatalf("second start: %v", err)
	}
	if count(`1 = 1`) != 1 || count(`is_enabled = 1`) != 0 {
		t.Fatal("a restart brought back a deleted rule or turned one on")
	}
}
