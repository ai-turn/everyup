package database

import (
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

const dayFormat = "2006-01-02"

// checkTargets is a CTE k(agent_id, key) of the services that have checks: one service, one
// agent's (key ""), or all (agentID ""). It seeks from key to key instead of reading every check,
// and includes services that are gone from agent_services.
func checkTargets(agentID, key string) (string, []any) {
	if key != "" {
		return `WITH k(agent_id, key) AS (SELECT ?, ?)`, []any{agentID, key}
	}
	return `WITH RECURSIVE seek(agent_id, key) AS (
	SELECT id, (SELECT MIN(h.key) FROM agent_service_history h WHERE h.agent_id = agents.id)
	FROM agents WHERE ? IN ('', id)
	UNION ALL
	SELECT agent_id, (SELECT MIN(h.key) FROM agent_service_history h WHERE h.agent_id = seek.agent_id AND h.key > seek.key)
	FROM seek WHERE key IS NOT NULL
), k(agent_id, key) AS (SELECT agent_id, key FROM seek WHERE key IS NOT NULL)`, []any{agentID}
}

// checksByDay counts checks per day from `from`, which falls on fromDay, up to the day `to`.
// recorded_at is text that starts with the date in the zone the Collector reported, so a day is a
// text range. Counting a range in an index is several times faster than grouping its rows; only
// days ahead of the server's clock, which cannot be listed, are grouped. One statement keeps both
// counts from the same moment.
func checksByDay(agentID, key string, from any, fromDay, to string) (map[string]models.ServiceUptimeDay, error) {
	targets, args := checkTargets(agentID, key)
	ahead := min(to, time.Now().UTC().AddDate(0, 0, 2).Format(dayFormat))
	ranges := []string{}
	for day, start := fromDay, from; day < ahead; {
		next := nextDay(day)
		ranges = append(ranges, "(?, ?, ?)")
		args = append(args, day, start, next)
		day, start = next, next
	}
	if len(ranges) == 0 {
		return map[string]models.ServiceUptimeDay{}, nil
	}
	rows, err := DB.Query(targets+`, d(day, lo, hi) AS (VALUES `+strings.Join(ranges, ", ")+`)
SELECT day, SUM(total), SUM(failed) FROM (
	SELECT d.day AS day, (
		SELECT COUNT(*) FROM agent_service_history h INDEXED BY idx_ash_agent_key_time
		WHERE h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= d.lo AND h.recorded_at < d.hi) AS total, (
		SELECT COUNT(*) FROM agent_service_history h INDEXED BY idx_ash_failed
		WHERE h.healthy = 0 AND h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= d.lo AND h.recorded_at < d.hi) AS failed
	FROM k CROSS JOIN d
	UNION ALL
	SELECT substr(h.recorded_at, 1, 10), 1, h.healthy = 0
	FROM k CROSS JOIN agent_service_history h INDEXED BY idx_ash_agent_key_time
	WHERE h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= ? AND h.recorded_at < ?
) GROUP BY day HAVING SUM(total) > 0`, append(args, ahead, to)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]models.ServiceUptimeDay{}
	for rows.Next() {
		var d models.ServiceUptimeDay
		var failed int
		if err := rows.Scan(&d.Date, &d.TotalChecks, &failed); err != nil {
			return nil, err
		}
		d.HealthyChecks = d.TotalChecks - failed
		d.UptimePct = float64(d.HealthyChecks) * 100.0 / float64(d.TotalChecks)
		out[d.Date] = d
	}
	return out, rows.Err()
}

// noUpperBound sorts after every recorded_at.
const noUpperBound = "~"

// GetServiceUptimeByDay returns per-day uptime percentages for up to `days` days.
func (r *AgentRepository) GetServiceUptimeByDay(agentID, key string, days int) ([]models.ServiceUptimeDay, error) {
	since := time.Now().AddDate(0, 0, -days)
	byDay, err := checksByDay(agentID, key, since, since.Format(dayFormat), noUpperBound)
	return sortedDays(byDay), err
}

// GetAgentUptimeByDay rolls daily uptime up across every service of one agent
// (project dashboard: 30-day uptime KPI + 90-day calendar). The server page asks every 30s for
// millions of checks, so days that are over are counted once per process.
func (r *AgentRepository) GetAgentUptimeByDay(agentID string, days int) ([]models.ServiceUptimeDay, error) {
	since := time.Now().AddDate(0, 0, -days)
	sinceDay, open := since.Format(dayFormat), openDay()
	first := nextDay(sinceDay)
	if first >= open {
		byDay, err := checksByDay(agentID, "", since, sinceDay, noUpperBound)
		return sortedDays(byDay), err
	}
	// The window's first day is partial and moves with now; the last ones still get checks.
	byDay, err := checksByDay(agentID, "", since, sinceDay, first)
	if err != nil {
		return nil, err
	}
	closed, err := r.closedDays.get(agentID, first, open)
	if err != nil {
		return nil, err
	}
	recent, err := checksByDay(agentID, "", open, open, noUpperBound)
	if err != nil {
		return nil, err
	}
	for _, part := range []map[string]models.ServiceUptimeDay{closed, recent} {
		for day, d := range part {
			byDay[day] = d
		}
	}
	return sortedDays(byDay), nil
}

func sortedDays(byDay map[string]models.ServiceUptimeDay) []models.ServiceUptimeDay {
	out := make([]models.ServiceUptimeDay, 0, len(byDay))
	for _, d := range byDay {
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out
}

func nextDay(day string) string {
	t, _ := time.Parse(dayFormat, day)
	return t.AddDate(0, 0, 1).Format(dayFormat)
}

// openDay is the first day that may still get checks: yesterday in UTC, since a Collector's
// zone can be up to 12 hours behind.
func openDay() string { return time.Now().UTC().AddDate(0, 0, -1).Format(dayFormat) }

// closedDays holds one agent's counts for the days in [from, to).
type closedDays struct {
	from, to string
	days     map[string]models.ServiceUptimeDay
}

type closedDayCache struct {
	mu     sync.Mutex
	agents map[string]*closedDays
}

// get returns the counts for the days in [from, to), reading only the days it does not have.
func (c *closedDayCache) get(agentID, from, to string) (map[string]models.ServiceUptimeDay, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	have := c.agents[agentID]
	if have == nil || from < have.from || to < have.to {
		have = &closedDays{from: from, to: from, days: map[string]models.ServiceUptimeDay{}}
	}
	if have.to < to {
		added, err := checksByDay(agentID, "", have.to, have.to, to)
		if err != nil {
			return nil, err
		}
		for day, d := range added {
			have.days[day] = d
		}
		have.to = to
		c.agents[agentID] = have
	}
	out := map[string]models.ServiceUptimeDay{}
	for day, d := range have.days {
		if day >= from {
			out[day] = d
		}
	}
	return out, nil
}

// forgetIfClosed drops the agent's counts when a check arrives for a day that was already counted
// (a Collector whose clock is behind).
func (c *closedDayCache) forgetIfClosed(agentID string, observedAt time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if have := c.agents[agentID]; have != nil && observedAt.Format(dayFormat) < have.to {
		delete(c.agents, agentID)
	}
}
