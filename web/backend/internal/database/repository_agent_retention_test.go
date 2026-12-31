package database_test

import (
	"context"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func addAgent(t *testing.T, repo *database.AgentRepository, id string) {
	t.Helper()
	if err := repo.CreateAgent(models.Agent{ID: id, Name: id, LastSeenAt: time.Now()}, "hash-"+id, "enc"); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}
}

func addCheck(t *testing.T, agentID, key string, recordedAt any) {
	t.Helper()
	if _, err := database.DB.Exec(`INSERT INTO agent_service_history(agent_id, key, healthy, latency_ms, recorded_at) VALUES (?, ?, 0, 1, ?)`,
		agentID, key, recordedAt); err != nil {
		t.Fatalf("insert check: %v", err)
	}
}

func historyKeys(t *testing.T) map[string]bool {
	t.Helper()
	rows, err := database.DB.Query(`SELECT key FROM agent_service_history`)
	if err != nil {
		t.Fatalf("read keys: %v", err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			t.Fatalf("scan key: %v", err)
		}
		out[key] = true
	}
	return out
}

// Deleted checks cannot be brought back, so this pins which ones go. Text in a zone ahead of UTC
// may stay up to 26 hours longer; nothing goes early.
func TestServiceHistoryRetentionBoundary(t *testing.T) {
	if database.ServiceHistoryRetention != 100*24*time.Hour {
		t.Fatalf("retention = %v, want 100 days", database.ServiceHistoryRetention)
	}
	openTestDB(t)
	repo := database.NewAgentRepository()
	addAgent(t, repo, "live")
	addAgent(t, repo, "disconnected")
	if err := repo.DeactivateAgent("disconnected"); err != nil {
		t.Fatalf("DeactivateAgent: %v", err)
	}
	zone := func(hours int) *time.Location { return time.FixedZone("", hours*3600) }
	kst := time.FixedZone("KST", 9*3600)

	// Every hour of the clock, so the date boundary of each zone is crossed.
	for hour := 0; hour < 24; hour++ {
		now := time.Date(2026, 12, 24, hour, 30, 0, 0, time.UTC)
		cutoff := now.Add(-database.ServiceHistoryRetention)
		if _, err := database.DB.Exec(`DELETE FROM agent_service_history`); err != nil {
			t.Fatal(err)
		}
		keep := map[string]any{
			"at cutoff UTC":     cutoff,
			"at cutoff KST":     cutoff.In(kst),
			"at cutoff -12":     cutoff.In(zone(-12)),
			"at cutoff +14":     cutoff.In(zone(14)),
			"inside UTC":        cutoff.Add(time.Second),
			"inside KST":        cutoff.Add(time.Second).In(kst),
			"now":               now,
			"clock ahead":       now.AddDate(0, 0, 5).In(kst),
			"clock years ahead": now.AddDate(20, 0, 0),
			"clock never set":   time.Unix(0, 0).UTC(),
			"zero time":         time.Time{},
			"empty":             "",
			"words":             "not a time",
			"starts like one":   "2020-01-01 garbage",
			"no such day":       "2020-02-31 00:00:00 +0000 UTC",
			"no such hour":      "2020-02-01 25:00:00 +0000 UTC",
			"number":            1600000000,
			"bare year":         "2020",
		}
		remove := map[string]any{
			"old UTC":          cutoff.Add(-12*time.Hour - time.Second),
			"old KST":          cutoff.Add(-21*time.Hour - time.Second).In(kst),
			"old -12":          cutoff.Add(-time.Second).In(zone(-12)),
			"old +14":          cutoff.Add(-26*time.Hour - time.Second).In(zone(14)),
			"old with nanos":   cutoff.Add(-48*time.Hour + 123456789),
			"years old":        cutoff.AddDate(-3, 0, 0),
			"disconnected old": cutoff.AddDate(0, 0, -30),
		}
		for key, at := range keep {
			addCheck(t, "live", key, at)
		}
		for key, at := range remove {
			agent := "live"
			if strings.HasPrefix(key, "disconnected") {
				agent = "disconnected"
			}
			addCheck(t, agent, key, at)
		}
		deleted, err := repo.DeleteServiceHistoryBefore(context.Background(), cutoff)
		if err != nil {
			t.Fatalf("DeleteServiceHistoryBefore: %v", err)
		}
		left := historyKeys(t)
		for key := range keep {
			if !left[key] {
				t.Errorf("hour %d: deleted %q", hour, key)
			}
		}
		for key := range remove {
			if left[key] {
				t.Errorf("hour %d: kept %q", hour, key)
			}
		}
		if deleted != int64(len(remove)) {
			t.Errorf("hour %d: deleted = %d, want %d", hour, deleted, len(remove))
		}
	}
}

// What the screens show must be the same before and after, from the process that already counted
// the days (#409) and from a fresh one.
func TestServiceHistoryRetentionKeepsScreens(t *testing.T) {
	openTestDB(t)
	repo := database.NewAgentRepository()
	now := time.Now().UTC()
	day := 24 * time.Hour
	for _, id := range []string{"agent-a", "agent-b", "stopped"} {
		addAgent(t, repo, id)
	}
	kst := time.FixedZone("KST", 9*3600)
	sync := func(agentID string, at time.Time, services ...models.AgentService) {
		t.Helper()
		for i := range services {
			services[i].Name = services[i].Key
		}
		if err := repo.UpsertServices(agentID, at, services); err != nil {
			t.Fatalf("UpsertServices: %v", err)
		}
	}
	for ago := 160*day + 5*time.Hour; ago > time.Hour; ago -= 7 * time.Hour {
		services := []models.AgentService{
			{Key: "steady", Healthy: true},
			{Key: "old-open", Healthy: ago > 150*day}, // down for longer than the history is kept
			{Key: "never-up"},
			{Key: "random-0", Healthy: int(ago/time.Hour)%5 != 0},
			{Key: "crosses-cutoff", Healthy: ago > 105*day || ago < 95*day},
		}
		if ago > 120*day {
			services = append(services, models.AgentService{Key: "removed", Healthy: true})
		}
		sync("agent-a", now.Add(-ago), services...)
		sync("agent-b", now.Add(-ago).In(kst), models.AgentService{Key: "old-open", Healthy: ago > 20*day}, models.AgentService{Key: "random-0", Healthy: int(ago/time.Hour)%3 != 0})
		if ago > 130*day { // this installation was turned off 130 days ago
			sync("stopped", now.Add(-ago), models.AgentService{Key: "up", Healthy: true}, models.AgentService{Key: "down", Healthy: ago > 140*day})
		}
	}

	agents := []string{"agent-a", "agent-b", "stopped"}
	screens := func(repo *database.AgentRepository) map[string]any {
		t.Helper()
		out := map[string]any{}
		must := func(name string, v any, err error) {
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			out[name] = v
		}
		for _, days := range []int{7, 30, 90} {
			all, err := repo.GetAllAgentIncidents(time.Now().AddDate(0, 0, -days), time.Now(), 100)
			must("incidents "+time.Duration(days).String(), incidentLines(all), err)
			for _, id := range agents {
				uptime, err := repo.GetAgentUptimeByDay(id, days)
				must("uptime "+id+time.Duration(days).String(), uptime, err)
				uptime, err = repo.GetServiceUptimeByDay(id, "old-open", days)
				must("service uptime "+id+time.Duration(days).String(), uptime, err)
			}
		}
		for _, id := range agents {
			services, err := repo.GetServices(id)
			must("services "+id, services, err)
		}
		flat, err := repo.GetAllServicesFlat()
		for i := range flat {
			if flat[i].OutageSec != nil { // it grows while the test runs
				hours := *flat[i].OutageSec / 3600
				flat[i].OutageSec = &hours
			}
		}
		must("service list", flat, err)
		return out
	}
	before := screens(repo)
	deleted, err := repo.DeleteServiceHistoryBefore(context.Background(), now.Add(-database.ServiceHistoryRetention))
	if err != nil || deleted == 0 {
		t.Fatalf("deleted %d, err %v", deleted, err)
	}
	for name, r := range map[string]*database.AgentRepository{"same process": repo, "restarted": database.NewAgentRepository()} {
		after := screens(r)
		for screen := range before {
			if !reflect.DeepEqual(after[screen], before[screen]) {
				t.Errorf("%s: %s\n got %+v\nwant %+v", name, screen, after[screen], before[screen])
			}
		}
	}
	if left := historyKeys(t); left["removed"] || left["up"] || left["down"] {
		t.Errorf("checks of removed services and the stopped installation are still there: %v", left)
	}

	// The start of an outage that began before the kept history survives the next syncs, also on
	// the installation that comes back with no history at all.
	downSince := func(agentID, key string) time.Time {
		t.Helper()
		var at time.Time
		if err := database.DB.QueryRow(`SELECT down_since FROM agent_services WHERE agent_id = ? AND key = ?`, agentID, key).Scan(&at); err != nil {
			t.Fatalf("down_since of %s/%s: %v", agentID, key, err)
		}
		return at
	}
	openStart, stoppedStart := downSince("agent-a", "old-open"), downSince("stopped", "down")
	if age := now.Sub(openStart); age < 149*day {
		t.Fatalf("old-open went down %v ago, want about 150 days", age)
	}
	sync("agent-a", now, models.AgentService{Key: "old-open"})
	sync("stopped", now, models.AgentService{Key: "up"}, models.AgentService{Key: "down"})
	if got := downSince("agent-a", "old-open"); !got.Equal(openStart) {
		t.Errorf("old-open start moved from %v to %v", openStart, got)
	}
	if got := downSince("stopped", "down"); !got.Equal(stoppedStart) {
		t.Errorf("start on the stopped installation moved from %v to %v", stoppedStart, got)
	}
	if got := downSince("stopped", "up"); !got.Equal(now) {
		t.Errorf("a service that went down after the pause started at %v, want %v", got, now)
	}
	incidents, err := repo.GetAgentIncidents("stopped", time.Now().AddDate(0, 0, -7), time.Now(), 20)
	if err != nil || len(incidents) != 2 || !incidents[0].Active || !incidents[1].StartedAt.Equal(stoppedStart) {
		t.Errorf("incidents after the pause = %+v, err %v", incidents, err)
	}
}

// A run that stops halfway keeps what it deleted, and the next one finishes.
func TestServiceHistoryRetentionResumes(t *testing.T) {
	openTestDB(t)
	repo := database.NewAgentRepository()
	addAgent(t, repo, "a")
	cutoff := time.Now().Add(-database.ServiceHistoryRetention)
	const old = 1300
	for i := 0; i < old; i++ {
		addCheck(t, "a", "k", cutoff.Add(-48*time.Hour-time.Duration(i)*time.Minute))
	}
	addCheck(t, "a", "k", time.Now())
	if _, err := database.DB.Exec(`CREATE TRIGGER stop BEFORE DELETE ON agent_service_history
		WHEN (SELECT COUNT(*) FROM agent_service_history) <= 700 BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`); err != nil {
		t.Fatal(err)
	}
	first, err := repo.DeleteServiceHistoryBefore(context.Background(), cutoff)
	if err == nil || first == 0 || first >= old {
		t.Fatalf("interrupted run deleted %d, err %v", first, err)
	}
	if _, err := database.DB.Exec(`DROP TRIGGER stop`); err != nil {
		t.Fatal(err)
	}
	second, err := repo.DeleteServiceHistoryBefore(context.Background(), cutoff)
	if err != nil || first+second != old {
		t.Fatalf("runs deleted %d + %d of %d, err %v", first, second, old, err)
	}
	if again, err := repo.DeleteServiceHistoryBefore(context.Background(), cutoff); err != nil || again != 0 {
		t.Fatalf("third run deleted %d, err %v", again, err)
	}
}

func TestServiceHistoryRetentionSeeksAnIndex(t *testing.T) {
	openTestDB(t)
	rows, err := database.DB.Query(`EXPLAIN QUERY PLAN `+database.DeleteDueHistoryForTest, "a", "k", "2026", 5)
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
	got := strings.Join(plan, "\n")
	if strings.Contains(got, "SCAN") || strings.Contains(got, "TEMP B-TREE") ||
		!strings.Contains(got, "idx_ash_agent_key_time (agent_id=? AND key=? AND recorded_at>? AND recorded_at<?)") {
		t.Fatalf("plan reads more than the due checks:\n%s", got)
	}
}
