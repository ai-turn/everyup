package database

import (
	"database/sql"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

const dayFormat = "2006-01-02"

// clock is the time the uptime days are read at; tests move it.
var clock = time.Now

// Days are days in KST. dayOf names the day of a time, dayStart is when a day begins.
func dayOf(t time.Time) string { return t.In(models.KST).Format(dayFormat) }

func dayStart(day string) time.Time {
	t, _ := time.ParseInLocation(dayFormat, day, models.KST)
	return t
}

// checkZone is the zone an agent's recorded_at texts are written in: the one its Collector reports,
// UTC unless TZ is set there.
// ponytail: taken from its latest report, so after a Collector changes TZ the checks from before are
// counted up to that many hours off. Storing recorded_at in UTC would end this, at the price of rewriting the table.
func checkZone(agentID string) (*time.Location, error) {
	var at time.Time
	err := DB.QueryRow(`SELECT observed_at FROM agent_services WHERE agent_id = ? ORDER BY observed_at DESC LIMIT 1`, agentID).Scan(&at)
	if err == sql.ErrNoRows {
		return time.UTC, nil
	}
	_, offset := at.Zone()
	return time.FixedZone("", offset), err
}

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

// checksByDay counts checks per day from `from` up to the day `to`. recorded_at is text that starts
// with the date and time in zone, so a day is the text range between its two ends written in that
// zone. Counting a range in an index is several times faster than grouping its rows; only
// days ahead of the server's clock, which cannot be listed, are grouped. One statement keeps both
// counts from the same moment.
func checksByDay(agentID, key string, zone *time.Location, from time.Time, to string) (map[string]models.ServiceUptimeDay, error) {
	targets, args := checkTargets(agentID, key)
	text := func(t time.Time) string { return t.In(zone).Format("2006-01-02 15:04:05.999999999") }
	ahead, end := min(to, nextDay(dayOf(clock()))), to
	if to != noUpperBound {
		end = text(dayStart(to))
	}
	ranges := []string{}
	for day, start := dayOf(from), text(from); day < ahead; {
		next := nextDay(day)
		nextStart := text(dayStart(next))
		ranges = append(ranges, "(?, ?, ?)")
		args = append(args, day, start, nextStart)
		day, start = next, nextStart
	}
	if len(ranges) == 0 {
		return map[string]models.ServiceUptimeDay{}, nil
	}
	_, offset := clock().In(zone).Zone()
	rows, err := DB.Query(targets+`, d(day, lo, hi) AS (VALUES `+strings.Join(ranges, ", ")+`)
SELECT day, SUM(total), SUM(failed) FROM (
	SELECT d.day AS day, (
		SELECT COUNT(*) FROM agent_service_history h INDEXED BY idx_ash_agent_key_time
		WHERE h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= d.lo AND h.recorded_at < d.hi) AS total, (
		SELECT COUNT(*) FROM agent_service_history h INDEXED BY idx_ash_failed
		WHERE h.healthy = 0 AND h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= d.lo AND h.recorded_at < d.hi) AS failed
	FROM k CROSS JOIN d
	UNION ALL
	SELECT COALESCE(date(substr(h.recorded_at, 1, 19), ?), substr(h.recorded_at, 1, 10)), 1, h.healthy = 0
	FROM k CROSS JOIN agent_service_history h INDEXED BY idx_ash_agent_key_time
	WHERE h.agent_id = k.agent_id AND h.key = k.key AND h.recorded_at >= ? AND h.recorded_at < ?
) GROUP BY day HAVING SUM(total) > 0`, append(args, fmt.Sprintf("%+d seconds", 9*60*60-offset), text(dayStart(ahead)), end)...)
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
	zone, err := checkZone(agentID)
	if err != nil {
		return nil, err
	}
	byDay, err := checksByDay(agentID, key, zone, clock().AddDate(0, 0, -days), noUpperBound)
	return sortedDays(byDay), err
}

// GetAgentUptimeByDay rolls daily uptime up across every service of one agent
// (project dashboard: 30-day uptime KPI + 90-day calendar). The server page asks every 30s for
// millions of checks, so days that are over are counted once per process.
func (r *AgentRepository) GetAgentUptimeByDay(agentID string, days int) ([]models.ServiceUptimeDay, error) {
	zone, err := checkZone(agentID)
	if err != nil {
		return nil, err
	}
	since := clock().AddDate(0, 0, -days)
	first, open := nextDay(dayOf(since)), openDay()
	if first >= open {
		byDay, err := checksByDay(agentID, "", zone, since, noUpperBound)
		return sortedDays(byDay), err
	}
	// The window's first day is partial and moves with now; the last ones still get checks.
	byDay, err := checksByDay(agentID, "", zone, since, first)
	if err != nil {
		return nil, err
	}
	closed, err := r.closedDays.get(agentID, zone, first, open)
	if err != nil {
		return nil, err
	}
	recent, err := checksByDay(agentID, "", zone, dayStart(open), noUpperBound)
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

// openDay is the first day that may still get checks: yesterday, since checks from just before
// midnight arrive after it.
func openDay() string { return dayOf(clock().AddDate(0, 0, -1)) }

// closedDays holds one agent's counts for the days in [from, to).
type closedDays struct {
	offset   int // of the zone they were read in
	from, to string
	days     map[string]models.ServiceUptimeDay
}

type closedDayCache struct {
	mu     sync.Mutex
	agents map[string]*closedDays
}

// get returns the counts for the days in [from, to), reading only the days it does not have.
func (c *closedDayCache) get(agentID string, zone *time.Location, from, to string) (map[string]models.ServiceUptimeDay, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	have := c.agents[agentID]
	_, offset := clock().In(zone).Zone()
	if have == nil || offset != have.offset || from < have.from || to < have.to {
		have = &closedDays{offset: offset, from: from, to: from, days: map[string]models.ServiceUptimeDay{}}
	}
	if have.to < to {
		added, err := checksByDay(agentID, "", zone, dayStart(have.to), to)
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
	if have := c.agents[agentID]; have != nil && dayOf(observedAt) < have.to {
		delete(c.agents, agentID)
	}
}
