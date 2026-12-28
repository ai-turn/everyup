package database

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func openCountsDB(t *testing.T) {
	t.Helper()
	if err := Connect(filepath.Join(t.TempDir(), "counts.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
}

func countsPlan(t *testing.T, query string) string {
	t.Helper()
	rows, err := DB.Query("EXPLAIN QUERY PLAN "+query, "a", "b", "")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		plan = append(plan, detail)
	}
	return strings.Join(plan, "\n")
}

// The single connection waits for these queries, so both must read only the window.
func TestWindowCountsSeekTheWindow(t *testing.T) {
	openCountsDB(t)
	for query, want := range map[string]string{
		appRequestCountsSQL:   "SEARCH r USING COVERING INDEX idx_api_requests_service_error (service_id=? AND is_error=? AND created_at>? AND created_at<?)",
		agentRequestCountsSQL: "SEARCH r USING INDEX idx_api_requests_agent_time (agent_id=? AND created_at>? AND created_at<?)",
	} {
		if plan := countsPlan(t, query); !strings.Contains(plan, want) {
			t.Fatalf("plan=\n%s\nwant %s", plan, want)
		}
	}
}

// Timing on a full database, run by hand:
// EVERYUP_COUNTS_TIMING=1 go test ./internal/database -run TestWindowCountsTiming -v
func TestWindowCountsTiming(t *testing.T) {
	if os.Getenv("EVERYUP_COUNTS_TIMING") == "" {
		t.Skip("set EVERYUP_COUNTS_TIMING=1")
	}
	openCountsDB(t)
	exec := func(query string, args ...interface{}) {
		t.Helper()
		if _, err := DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Now().UTC()
	exec(`PRAGMA foreign_keys = OFF`)
	exec(`INSERT INTO agents (id, name, api_key_hash, last_seen_at, created_at, updated_at) VALUES ('ag', 'ag', 'h', ?, ?, ?)`, now, now, now)
	for i := 0; i < 50; i++ {
		name := fmt.Sprintf("svc-%02d", i)
		exec(`INSERT INTO observed_services (id, name, server_id, created_at, updated_at) VALUES (?, ?, 's', ?, ?)`, name, name, now, now)
		exec(`INSERT INTO agent_services (agent_id, key, name, check_type, endpoint, updated_at, observed_at) VALUES ('ag', ?, ?, 'http', 'x', ?, ?)`, name, name, now, now)
	}
	// n requests spread evenly over the last `seconds`, for the 50 apps or the 50 containers.
	add := func(n, seconds int, docker bool) {
		service, agent, name := "printf('svc-%02d', i % 50)", "''", "''"
		if docker {
			service, agent, name = "''", "'ag'", service
		}
		exec(fmt.Sprintf(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < %d)
			INSERT INTO api_requests (service_id, agent_id, service_name, request_id, method, path, path_template, status_code, duration_ms, is_error, created_at, trace_id, span_id)
			SELECT %s, %s, %s, printf('%%016x', i), 'GET', '/api/orders/' || i, '/api/orders/{id}', 200, i %% 900, i %% 7 < 2,
				strftime('%%Y-%%m-%%d %%H:%%M:%%f', 'now', '-' || (%d.0 * (%d - i) / %d) || ' seconds') || ' +0000 UTC', printf('%%032x', i), printf('%%016x', i) FROM n`,
			n, service, agent, name, seconds, n, n))
	}
	measure := func(label string) {
		t.Helper()
		for i := 0; i < 5; i++ {
			to := time.Now()
			counts, err := NewApiRequestRepository().WindowCounts(to.Add(-10*time.Minute), to, "")
			if err != nil {
				t.Fatal(err)
			}
			total := 0
			for _, c := range counts {
				if c.ServiceKey == "" {
					total += c.Count
				}
			}
			t.Logf("%s: %d requests in the window, %s", label, total, time.Since(to))
		}
	}
	add(500_000, 7*86400, false)
	add(500_000, 7*86400, true)
	measure("1M requests over 7 days")
	add(30_000, 600, false)
	add(30_000, 600, true)
	measure("plus 100/s, half apps half containers")
	add(30_000, 600, true)
	exec(`DELETE FROM api_requests WHERE service_id <> '' AND created_at >= ?`, time.Now().UTC().Add(-11*time.Minute))
	measure("plus 100/s, containers only")
}
