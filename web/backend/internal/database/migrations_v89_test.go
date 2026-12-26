package database

import (
	"path/filepath"
	"testing"
)

// The rules EveryUp named itself get the new names on a new install and on an upgrade, once.
// A name the user gave stays.
func TestMigrateV89RenamesOwnRules(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	restart := func() {
		t.Helper()
		Close()
		if err := Connect(path); err != nil {
			t.Fatal(err)
		}
	}
	exec := func(q string) {
		t.Helper()
		if _, err := DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	want := func(id, name string) {
		t.Helper()
		var got string
		if err := DB.QueryRow(`SELECT name FROM alert_rules WHERE id = ?`, id).Scan(&got); err != nil || got != name {
			t.Fatalf("rule %s is named %q (%v), want %q", id, got, err, name)
		}
	}
	restart()
	want("preset-no-report", "서버 데이터 수신 끊김")

	// An install from before the rename.
	exec(`DELETE FROM app_settings WHERE key = '` + ruleNamesMarker + `'`)
	exec(`UPDATE alert_rules SET name = '서버 보고 끊김' WHERE id = 'preset-no-report'`)
	exec(`INSERT INTO services (id, name, type) VALUES ('m1', '결제 다운 API', 'http')`)
	exec(`INSERT INTO alert_rules (id, name, type, metric, operator, threshold, duration, severity, service_id) VALUES
		('own', '결제 다운 API 다운', 'service', 'http_status', 'gte', 400, 3, 'critical', 'm1'),
		('mine', '결제 서버 다운', 'service', 'http_status', 'gte', 400, 3, 'critical', 'm1'),
		('slow', '결제 다운 API 다운', 'service', 'response_time', 'gt', 3000, 3, 'warning', 'm1')`)
	restart()
	want("preset-no-report", "서버 데이터 수신 끊김")
	want("own", "결제 다운 API 장애")
	want("mine", "결제 서버 다운")
	want("slow", "결제 다운 API 다운")

	// Renamed back by the user.
	exec(`UPDATE alert_rules SET name = '서버 보고 끊김' WHERE id = 'preset-no-report'`)
	restart()
	want("preset-no-report", "서버 보고 끊김")
}
