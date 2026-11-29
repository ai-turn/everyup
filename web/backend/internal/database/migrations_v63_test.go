package database

import (
	"path/filepath"
	"testing"

	"github.com/aiturn/everyup/internal/models"
)

func seedAlertTypes(t *testing.T, types ...string) {
	t.Helper()
	if _, err := DB.Exec(`INSERT OR IGNORE INTO notification_channels (id, name, type, config) VALUES ('c', 'c', 'slack', '{}')`); err != nil {
		t.Fatal(err)
	}
	for _, alertType := range types {
		if _, err := DB.Exec(`INSERT INTO notification_history (channel_id, channel_name, channel_type, alert_type, message, status, created_at)
			VALUES ('c', 'c', 'slack', ?, 'm', 'sent', CURRENT_TIMESTAMP)`, alertType); err != nil {
			t.Fatalf("seed %s: %v", alertType, err)
		}
	}
}

func storedAlertTypes(t *testing.T) map[string]int {
	t.Helper()
	rows, err := DB.Query(`SELECT alert_type, COUNT(*) FROM notification_history GROUP BY alert_type`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	counts := map[string]int{}
	for rows.Next() {
		var alertType string
		var count int
		if err := rows.Scan(&alertType, &count); err != nil {
			t.Fatal(err)
		}
		counts[alertType] = count
	}
	return counts
}

// Old rows become "uptime", other types stay, and a second run changes nothing.
func TestMigrateV63RenamesHealthcheckAlerts(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	seedAlertTypes(t, "healthcheck", "healthcheck", "endpoint", "log")
	for run := 1; run <= 2; run++ {
		if err := migrateV63(); err != nil {
			t.Fatalf("run %d: %v", run, err)
		}
		got := storedAlertTypes(t)
		if got["uptime"] != 2 || got["healthcheck"] != 0 || got["endpoint"] != 1 || got["log"] != 1 {
			t.Fatalf("run %d: %v", run, got)
		}
	}
}

// A file database restarted after an old server wrote "healthcheck" again (rollback) is converted.
func TestMigrateV63ConvertsOnRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	seedAlertTypes(t, "healthcheck")
	if err := Close(); err != nil {
		t.Fatal(err)
	}
	if err := Connect(path); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if got := storedAlertTypes(t); got["uptime"] != 1 || len(got) != 1 {
		t.Fatalf("after restart: %v", got)
	}
}

// Rows still holding the old value (not yet migrated) read and filter as "uptime".
func TestNotificationHistoryReadsLegacyHealthcheckAsUptime(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	seedAlertTypes(t, "healthcheck", "uptime", "log")
	repo := NewNotificationHistoryRepository()

	for _, filter := range []string{"uptime", "healthcheck", "endpoint,healthcheck"} {
		alertType := filter
		list, err := repo.GetAll(&models.NotificationHistoryFilter{AlertType: &alertType})
		if err != nil {
			t.Fatal(err)
		}
		if len(list) != 2 {
			t.Fatalf("filter %q: %d rows", filter, len(list))
		}
		for _, h := range list {
			if h.AlertType != "uptime" {
				t.Fatalf("filter %q: read %q", filter, h.AlertType)
			}
		}
	}

	stats, err := repo.GetStats(24)
	if err != nil {
		t.Fatal(err)
	}
	if byType := stats["byAlertType"].(map[string]int); byType["uptime"] != 2 || byType["healthcheck"] != 0 {
		t.Fatalf("stats: %v", byType)
	}
}
