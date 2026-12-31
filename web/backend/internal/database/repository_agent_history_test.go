package database_test

import (
	"fmt"
	"math/rand"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type historyCheck struct {
	agent, server, key, name string
	healthy                  bool
	at                       time.Time
}

// historySince reads every check of the window in order, the way both queries used to.
func historySince(t *testing.T, agentID string, days int) []historyCheck {
	t.Helper()
	rows, err := database.DB.Query(`
SELECT h.agent_id, COALESCE(a.server_id, ''), h.key, COALESCE(s.name, h.key), h.healthy, h.recorded_at
FROM agent_service_history h
LEFT JOIN agent_services s ON s.agent_id = h.agent_id AND s.key = h.key
LEFT JOIN agents a ON a.id = h.agent_id
WHERE h.recorded_at >= ? AND ? IN ('', h.agent_id)
ORDER BY h.agent_id, h.key, h.recorded_at`, time.Now().AddDate(0, 0, -days), agentID)
	if err != nil {
		t.Fatalf("read history: %v", err)
	}
	defer rows.Close()
	var out []historyCheck
	for rows.Next() {
		var c historyCheck
		if err := rows.Scan(&c.agent, &c.server, &c.key, &c.name, &c.healthy, &c.at); err != nil {
			t.Fatalf("scan history: %v", err)
		}
		out = append(out, c)
	}
	return out
}

// incidentsByReading walks every check: a run of failures is an incident, closed by the next healthy one.
// It belongs to the days when one of its failures does.
func incidentsByReading(t *testing.T, agentID string, days int) []models.AgentIncident {
	t.Helper()
	starts := map[string]time.Time{}
	services, err := database.NewAgentRepository().GetAllServicesFlat()
	if err != nil {
		t.Fatalf("GetAllServicesFlat: %v", err)
	}
	for _, s := range services {
		if s.OutageSec != nil {
			var at time.Time
			if err := database.DB.QueryRow(`SELECT down_since FROM agent_services WHERE agent_id = ? AND key = ?`, s.AgentID, s.Key).Scan(&at); err != nil {
				t.Fatalf("down_since: %v", err)
			}
			starts[s.AgentID+"/"+s.Key] = at
		}
	}
	out := []models.AgentIncident{}
	var open *models.AgentIncident
	var failed time.Time // the last one of the open run
	since := time.Now().AddDate(0, 0, -days)
	flush := func() {
		if open != nil {
			if start, ok := starts[open.AgentID+"/"+open.Key]; ok {
				open.StartedAt = start
			}
			if !failed.Before(since) {
				out = append(out, *open)
			}
			open = nil
		}
	}
	for _, c := range historySince(t, agentID, 3650) {
		if open != nil && (open.AgentID != c.agent || open.Key != c.key) {
			flush()
		}
		if !c.healthy && open == nil {
			open = &models.AgentIncident{AgentID: c.agent, ServerID: c.server, Key: c.key, ServiceName: c.name, StartedAt: c.at, Active: true}
		} else if c.healthy && open != nil {
			ended := c.at
			open.EndedAt, open.Active, open.DurationSec = &ended, false, int64(ended.Sub(open.StartedAt).Seconds())
			if !failed.Before(since) {
				out = append(out, *open)
			}
			open = nil
		}
		if !c.healthy {
			failed = c.at
		}
	}
	flush()
	return out
}

func incidentLines(incidents []models.AgentIncident) []string {
	lines := []string{}
	for _, in := range incidents {
		end := "active"
		if in.EndedAt != nil {
			end = fmt.Sprintf("%s %ds", in.EndedAt.Format(time.RFC3339Nano), in.DurationSec)
		}
		lines = append(lines, fmt.Sprintf("%s/%s/%s/%s %s → %s %v", in.AgentID, in.ServerID, in.Key, in.ServiceName, in.StartedAt.Format(time.RFC3339Nano), end, in.Active))
	}
	sort.Strings(lines)
	return lines
}

func uptimeByReading(t *testing.T, agentID, key string, days int) []models.ServiceUptimeDay {
	t.Helper()
	byDay := map[string]models.ServiceUptimeDay{}
	since := time.Now().AddDate(0, 0, -days)
	for _, c := range historySince(t, agentID, days+1) { // it compares texts, up to a zone apart
		if key != "" && c.key != key || c.at.Before(since) {
			continue
		}
		date := c.at.In(models.KST).Format("2006-01-02")
		d := byDay[date]
		d.Date = date
		d.TotalChecks++
		if c.healthy {
			d.HealthyChecks++
		}
		d.UptimePct = float64(d.HealthyChecks) * 100.0 / float64(d.TotalChecks)
		byDay[d.Date] = d
	}
	out := []models.ServiceUptimeDay{}
	for _, d := range byDay {
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out
}

func compareWithReading(t *testing.T, repo *database.AgentRepository, step string) {
	t.Helper()
	for _, days := range []int{1, 2, 7, 30, 90} {
		for _, agentID := range []string{"", "agent-a", "agent-b"} {
			got, err := repo.GetAllAgentIncidents(time.Now().AddDate(0, 0, -days), time.Now(), 100)
			if agentID != "" {
				got, err = repo.GetAgentIncidents(agentID, time.Now().AddDate(0, 0, -days), time.Now(), 100)
			}
			if err != nil {
				t.Fatalf("%s: incidents: %v", step, err)
			}
			if want := incidentLines(incidentsByReading(t, agentID, days)); !reflect.DeepEqual(incidentLines(got), want) {
				t.Fatalf("%s: %d-day incidents of %q\n got %v\nwant %v", step, days, agentID, incidentLines(got), want)
			}
			if agentID == "" {
				continue
			}
			uptime, err := repo.GetAgentUptimeByDay(agentID, days)
			if err != nil {
				t.Fatalf("%s: agent uptime: %v", step, err)
			}
			if want := uptimeByReading(t, agentID, "", days); !reflect.DeepEqual(uptime, want) {
				t.Fatalf("%s: %d-day uptime of %s\n got %+v\nwant %+v", step, days, agentID, uptime, want)
			}
			for _, key := range []string{"random-0", "old-open", "missing"} {
				uptime, err := repo.GetServiceUptimeByDay(agentID, key, days)
				if err != nil {
					t.Fatalf("%s: service uptime: %v", step, err)
				}
				if want := uptimeByReading(t, agentID, key, days); !reflect.DeepEqual(uptime, want) {
					t.Fatalf("%s: %d-day uptime of %s/%s\n got %+v\nwant %+v", step, days, agentID, key, uptime, want)
				}
			}
		}
	}
}

// Incidents and uptime are read from the failed checks alone; they must equal what reading
// every check gives, for each shape an outage can take.
func TestHistoryQueriesEqualReadingEveryCheck(t *testing.T) {
	openTestDB(t)
	repo := database.NewAgentRepository()
	now := time.Now().UTC()
	day := 24 * time.Hour
	for _, id := range []string{"agent-a", "agent-b"} {
		if err := repo.CreateAgent(models.Agent{ID: id, Name: id, LastSeenAt: now}, "hash-"+id, "enc"); err != nil {
			t.Fatalf("CreateAgent: %v", err)
		}
	}
	rng := rand.New(rand.NewSource(1))
	random := [3]bool{true, true, true}
	const step = 11 * time.Hour
	// 100 days, a check every 11 hours; no check lands within minutes of a window's edge.
	for ago := 100*day + 5*time.Hour; ago > time.Hour; ago -= step {
		if ago > 40*day && ago < 45*day {
			continue // the Collector was off
		}
		services := []models.AgentService{
			{Key: "steady", Healthy: true},
			{Key: "never-up", Healthy: false},
			{Key: "old-open", Healthy: ago > 95*day},                   // open since before every window
			{Key: "recent-open", Healthy: ago > 3*day},                 // open, began inside the 7-day window
			{Key: "crosses-30", Healthy: ago > 33*day || ago < 28*day}, // recovered, began before the window
			{Key: "crosses-gap", Healthy: ago > 47*day || ago < 39*day},
			{Key: "down-before-gap", Healthy: ago > 47*day || ago < 40*day},
			{Key: "repeats", Healthy: ago > 20*day || (ago < 15*day && ago > 2*day)}, // recovered, then open again
		}
		if ago > 5*day {
			services = append(services, models.AgentService{Key: "removed-while-down", Healthy: ago > 8*day})
		}
		for i := range random {
			if rng.Intn(4) == 0 {
				random[i] = !random[i]
			}
			services = append(services, models.AgentService{Key: fmt.Sprintf("random-%d", i), Healthy: random[i]})
		}
		for i := range services {
			services[i].Name = services[i].Key + "-name"
		}
		if err := repo.UpsertServices("agent-a", now.Add(-ago), services); err != nil {
			t.Fatalf("UpsertServices: %v", err)
		}
		if ago > 5*day && ago <= 5*day+step { // its last report arrives twice, then the service is gone
			if err := repo.UpsertServices("agent-a", now.Add(-ago), services); err != nil {
				t.Fatalf("UpsertServices again: %v", err)
			}
		}
		if ago > 10*day { // agent-b stopped reporting while its service was down
			if err := repo.UpsertServices("agent-b", now.Add(-ago).In(models.KST), []models.AgentService{
				{Key: "old-open", Name: "old-open", Healthy: ago > 12*day}, {Key: "random-0", Name: "random-0", Healthy: !random[0]},
			}); err != nil {
				t.Fatalf("UpsertServices agent-b: %v", err)
			}
		}
	}
	compareWithReading(t, repo, "after the syncs")

	// The same report twice, down then up, and a late one for a day whose count is already kept.
	for _, s := range []struct {
		name    string
		ago     time.Duration
		healthy bool
	}{
		{"down", 40 * time.Minute, false}, {"down again", 40 * time.Minute, false}, {"still down", 30 * time.Minute, false},
		{"up", 20 * time.Minute, true}, {"late", 10*day + time.Hour, false}, {"up after late", 10 * time.Minute, true},
	} {
		if err := repo.UpsertServices("agent-a", now.Add(-s.ago), []models.AgentService{
			{Key: "old-open", Name: "old-open-name", Healthy: s.healthy}, {Key: "random-0", Name: "random-0-name", Healthy: s.healthy},
		}); err != nil {
			t.Fatalf("UpsertServices %s: %v", s.name, err)
		}
		if s.name != "late" { // until the next report, the late one is the service's current state
			compareWithReading(t, repo, s.name)
		}
	}

	// A Collector whose clock is ahead (agent-b runs in another zone).
	if err := repo.UpsertServices("agent-b", now.Add(5*day).In(models.KST), []models.AgentService{
		{Key: "old-open", Name: "old-open"}, {Key: "random-0", Name: "random-0", Healthy: true},
	}); err != nil {
		t.Fatalf("UpsertServices ahead: %v", err)
	}
	compareWithReading(t, repo, "clock ahead")

	// The limit keeps the newest ones.
	all, err := repo.GetAllAgentIncidents(time.Now().AddDate(0, 0, -90), time.Now(), 100)
	if err != nil {
		t.Fatalf("GetAllAgentIncidents: %v", err)
	}
	top, err := repo.GetAllAgentIncidents(time.Now().AddDate(0, 0, -90), time.Now(), 3)
	if err != nil {
		t.Fatalf("GetAllAgentIncidents: %v", err)
	}
	if len(top) != 3 || !reflect.DeepEqual(incidentLines(top), incidentLines(all[:3])) {
		t.Fatalf("limit 3 = %v, want the newest of %v", incidentLines(top), incidentLines(all))
	}
}

// A day runs from 00:00 to 24:00 in KST, whatever zone the Collector reports in, and the counts kept
// from before midnight still hold after it.
func TestContainerUptimeDaysAreKST(t *testing.T) {
	for _, zone := range []*time.Location{time.UTC, models.KST, time.FixedZone("EST", -5*3600)} {
		t.Run(zone.String(), func(t *testing.T) {
			openTestDB(t)
			t.Cleanup(func() { database.SetClockForTest(time.Now) })
			repo := database.NewAgentRepository()
			addAgent(t, repo, "a")
			at := func(day, hour, minute, second int) time.Time {
				return time.Date(2026, 12, day, hour, minute, second, 0, models.KST)
			}
			check := func(at time.Time, healthy bool) {
				t.Helper()
				if err := repo.UpsertServices("a", at.In(zone), []models.AgentService{{Key: "k", Name: "k", Healthy: healthy}}); err != nil {
					t.Fatal(err)
				}
			}
			expect := func(step string, now time.Time, want string) {
				t.Helper()
				database.SetClockForTest(func() time.Time { return now })
				for name, r := range map[string]*database.AgentRepository{"same process": repo, "restarted": database.NewAgentRepository()} {
					agent, err := r.GetAgentUptimeByDay("a", 90)
					if err != nil {
						t.Fatal(err)
					}
					service, err := r.GetServiceUptimeByDay("a", "k", 90)
					if err != nil {
						t.Fatal(err)
					}
					for query, days := range map[string][]models.ServiceUptimeDay{"agent": agent, "service": service} {
						got := []string{}
						for _, d := range days {
							got = append(got, fmt.Sprintf("%s:%d/%d", d.Date[8:], d.HealthyChecks, d.TotalChecks))
						}
						if line := strings.Join(got, " "); line != want {
							t.Errorf("%s, %s, %s: got %q, want %q", step, name, query, line, want)
						}
					}
				}
			}
			check(at(23, 0, 0, 0), true)
			check(at(23, 23, 59, 59), true)
			check(at(24, 0, 0, 0), false)
			check(at(24, 8, 30, 0), true)
			expect("before midnight", at(25, 23, 50, 0), "23:2/2 24:1/2")
			check(at(25, 23, 59, 59), true)
			check(at(26, 0, 0, 0), true)
			check(at(26, 0, 30, 0), false)
			expect("after midnight", at(26, 0, 31, 0), "23:2/2 24:1/2 25:1/1 26:1/2")
			check(at(24, 23, 59, 59), true)
			expect("a late check for a counted day", at(26, 0, 32, 0), "23:2/2 24:2/3 25:1/1 26:1/2")
			check(at(27, 0, 10, 0), true)
			check(at(27, 23, 0, 0), true)
			expect("a clock ahead", at(26, 0, 33, 0), "23:2/2 24:2/3 25:1/1 26:1/2 27:2/2")
		})
	}
}
