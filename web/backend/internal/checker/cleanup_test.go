package checker

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
)

// The daily cleanup deletes container checks past 100 days, and a failure there leaves the other
// cleanups and the process running.
func TestCleanupContainerChecks(t *testing.T) {
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := database.DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	count := func(table string) (n int) {
		t.Helper()
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	now := time.Now()
	exec(`INSERT INTO agents(id, name, last_seen_at, created_at, updated_at) VALUES ('a', 'a', ?, ?, ?)`, now, now, now)
	for _, days := range []int{1, 99, 102, 400} {
		exec(`INSERT INTO agent_service_history(agent_id, key, healthy, recorded_at) VALUES ('a', 'k', 1, ?)`, now.AddDate(0, 0, -days))
	}
	oldAudit := func() {
		exec(`INSERT INTO audit_events(action, created_at) VALUES ('x', ?)`, now.AddDate(-2, 0, 0))
	}

	s := NewScheduler()
	exec(`CREATE TRIGGER broken BEFORE DELETE ON agent_service_history BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`)
	oldAudit()
	s.cleanup()
	if checks, audit := count("agent_service_history"), count("audit_events"); checks != 4 || audit != 0 {
		t.Fatalf("failed cleanup left %d checks and %d audit events, want 4 and 0", checks, audit)
	}
	exec(`DROP TRIGGER broken`)
	s.cleanup()
	if n := count("agent_service_history"); n != 2 {
		t.Fatalf("cleanup left %d checks, want the 2 within 100 days", n)
	}

	// Stopping Web ends a cleanup between two batches; one that has not begun deletes nothing.
	exec(`INSERT INTO agent_service_history(agent_id, key, healthy, recorded_at) VALUES ('a', 'k', 1, ?)`, now.AddDate(0, 0, -200))
	s.Stop()
	s.cleanup()
	if n := count("agent_service_history"); n != 3 {
		t.Fatalf("cleanup after Stop left %d checks, want all 3", n)
	}
}
