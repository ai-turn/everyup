package database

import (
	"path/filepath"
	"testing"
)

// The certificate preset is seeded disabled once; deleting it survives the next start.
func TestMigrateV64SeedsCertPresetOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	var enabled int
	if err := DB.QueryRow(`SELECT is_enabled FROM alert_rules WHERE id = 'preset-cert-expiry' AND metric = 'cert_days_left'`).Scan(&enabled); err != nil {
		t.Fatalf("preset missing: %v", err)
	}
	if enabled != 0 {
		t.Fatal("preset must start disabled")
	}
	if _, err := DB.Exec(`DELETE FROM alert_rules WHERE id = 'preset-cert-expiry'`); err != nil {
		t.Fatal(err)
	}
	Close()
	if err := Connect(path); err != nil {
		t.Fatalf("second start: %v", err)
	}
	var n int
	DB.QueryRow(`SELECT COUNT(*) FROM alert_rules WHERE id = 'preset-cert-expiry'`).Scan(&n)
	if n != 0 {
		t.Fatal("deleted preset came back on restart")
	}
}
