package database

import (
	"path/filepath"
	"testing"
)

// Resource and request rules saved with cooldown <= 0 get 300s; ingest-time rules keep 0; a rerun changes nothing.
func TestMigrateV66FixesZeroCooldowns(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	for _, row := range []struct {
		id, ruleType string
		cooldown     int
	}{
		{"res-zero", "resource", 0}, {"req-neg", "request", -10}, {"res-ok", "resource", 60},
		{"svc-zero", "service", 0}, {"log-zero", "log", 0},
	} {
		if _, err := DB.Exec(`INSERT INTO alert_rules (id, name, type, metric, operator, threshold, duration, severity, is_enabled, cooldown, created_at, updated_at)
			VALUES (?, ?, ?, 'cpu', 'gt', 1, 1, 'warning', 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`, row.id, row.id, row.ruleType, row.cooldown); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 2; i++ {
		if err := migrateV66(); err != nil {
			t.Fatal(err)
		}
	}
	want := map[string]int{"res-zero": 300, "req-neg": 300, "res-ok": 60, "svc-zero": 0, "log-zero": 0}
	for id, cooldown := range want {
		var got int
		if err := DB.QueryRow(`SELECT cooldown FROM alert_rules WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != cooldown {
			t.Errorf("%s: cooldown = %d, want %d", id, got, cooldown)
		}
	}
}
