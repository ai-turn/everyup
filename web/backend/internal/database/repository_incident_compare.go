package database

import (
	"database/sql"
	"log"
	"sort"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

const (
	// compareMin is the shortest time that is compared: host usage is stored once a minute.
	compareMin = 2 * time.Minute
	// compareMax bounds what is read however long the outage lasts. What changed when it began shows in
	// the first hour, and a longer window would set a night against a day.
	compareMax = time.Hour
	// compareLag leaves out the newest seconds, whose requests and logs are still on their way.
	compareLag = 15 * time.Second
	// comparePart is how much one query reads, so that a busy hour is counted side by side.
	comparePart = 10 * time.Minute
)

// failureStart returns the last check that succeeded before the outage and the first one that failed.
// The outage opens only after enough failures in a row, so its start is later than both. Both are zero
// when no such check is kept. normalSince is when the outage before it ended, zero when there is none.
func failureStart(a *Acked) (normalUntil, failedFrom, normalSince time.Time, err error) {
	err = Reader.QueryRow(`SELECT checked_at FROM metrics WHERE service_id = ? AND status = 'success' AND checked_at <= ?
		ORDER BY checked_at DESC LIMIT 1`, a.TargetID, a.StartedAt).Scan(&normalUntil)
	if err == nil {
		err = Reader.QueryRow(`SELECT checked_at FROM metrics WHERE service_id = ? AND status != 'success' AND checked_at >= ?
			ORDER BY checked_at LIMIT 1`, a.TargetID, normalUntil).Scan(&failedFrom)
	}
	if err == sql.ErrNoRows {
		return time.Time{}, time.Time{}, time.Time{}, nil
	}
	if err != nil {
		return
	}
	var ended sql.NullTime
	err = Reader.QueryRow(`SELECT resolved_at FROM incidents WHERE service_id = ? AND id < ? ORDER BY id DESC LIMIT 1`, a.TargetID, a.ID).Scan(&ended)
	if err == sql.ErrNoRows {
		err = nil
	}
	return normalUntil, failedFrom, ended.Time, err
}

// Compare counts the outage's server right before its monitor stopped answering and, for the same
// length, from the first failed check on. The time between the two checks is in neither: nobody knows
// when in it the failure began. Requests and logs are kept for the given times; when the time before the
// outage is already deleted, that part is nil rather than a count of zero.
func (r *IncidentRepository) Compare(a *Acked, serverID string, now time.Time, keepRequests, keepLogs time.Duration) (*models.IncidentCompare, error) {
	out := &models.IncidentCompare{Requests: []models.IncidentSourceChange{}, Logs: []models.IncidentSourceChange{}, Failed: []string{}}
	normalUntil, failedFrom, normalSince, err := failureStart(a)
	if err != nil || normalUntil.IsZero() || normalUntil.Sub(normalSince) < compareMin {
		return out, err
	}
	out.NormalUntil, out.FailedFrom = &normalUntil, &failedFrom
	end := now.Add(-compareLag)
	if a.ResolvedAt != nil {
		end = *a.ResolvedAt // The length of an outage that ended is final at once: its screen asks only once.
	}
	length := min(end.Sub(failedFrom), normalUntil.Sub(normalSince), compareMax).Truncate(time.Minute)
	if length < compareMin || serverID == "" {
		return out, nil
	}
	out.Seconds = int(length / time.Second)
	before, after := normalUntil.Add(-length), failedFrom

	read := func(part string, run func() error) {
		if err := run(); err != nil {
			log.Printf("Failed to compare %s around incident %d: %v", part, a.ID, err)
			out.Failed = append(out.Failed, part)
		}
	}
	read("requests", func() error {
		if now.Sub(before) > keepRequests {
			out.Requests = nil
			return nil
		}
		rows, err := compareSources(before, after, length, serverID, NewApiRequestRepository().WindowCounts)
		if err == nil {
			out.Requests = rows
		}
		return err
	})
	read("logs", func() error {
		if now.Sub(before) > keepLogs {
			out.Logs = nil
			return nil
		}
		rows, err := compareSources(before, after, length, serverID, errorLogCounts)
		if err == nil {
			out.Logs = rows
		}
		return err
	})
	read("usage", func() error {
		var cpu, memory [2]sql.NullFloat64
		for i, from := range []time.Time{before, after} {
			// Usage is stored in local time and compared as text.
			if err := Reader.QueryRow(`SELECT AVG(cpu_usage), AVG(mem_usage) FROM system_metrics
				WHERE host_id IN (SELECT id FROM hosts WHERE server_id = ?) AND created_at >= ? AND created_at < ?`,
				serverID, from.Local(), from.Add(length).Local()).Scan(&cpu[i], &memory[i]); err != nil {
				return err
			}
		}
		if cpu[0].Valid && cpu[1].Valid {
			out.CPU = &models.IncidentUsageChange{Before: cpu[0].Float64, After: cpu[1].Float64}
			out.Memory = &models.IncidentUsageChange{Before: memory[0].Float64, After: memory[1].Float64}
		}
		return nil
	})
	return out, nil
}

// compareSources adds up count's rows for each app and container in the two windows of the given length.
func compareSources(before, after time.Time, length time.Duration, serverID string,
	count func(from, to time.Time, serverID string) ([]models.ApiRequestCount, error)) ([]models.IncidentSourceChange, error) {
	type source struct{ serviceID, agentID, key string }
	sources := map[source]*models.IncidentSourceChange{}
	var mu sync.Mutex
	parts := int((length + comparePart - 1) / comparePart)
	if err := InParallel(2*parts, func(i int) error {
		start := before
		if i >= parts {
			start = after
		}
		from := start.Add(time.Duration(i%parts) * comparePart)
		// The bounds of count are inclusive.
		rows, err := count(from, start.Add(min(length, time.Duration(i%parts+1)*comparePart)-1), serverID)
		if err != nil {
			return err
		}
		mu.Lock()
		defer mu.Unlock()
		for _, row := range rows {
			if row.ServiceID == "" && row.ServiceKey == "" {
				continue // a Collector's total, or a container that is gone
			}
			key := source{row.ServiceID, row.AgentID, row.ServiceKey}
			s := sources[key]
			if s == nil {
				s = &models.IncidentSourceChange{ServiceID: row.ServiceID, AgentID: row.AgentID, ServiceKey: row.ServiceKey}
				sources[key] = s
			}
			side := &s.Before
			if i >= parts {
				side = &s.After
			}
			side.Count += row.Count
			side.Errors += row.ErrorCount
		}
		return nil
	}); err != nil {
		return nil, err
	}
	out := make([]models.IncidentSourceChange, 0, len(sources))
	for _, s := range sources {
		out = append(out, *s)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ServiceID+"\x00"+out[i].AgentID+"\x00"+out[i].ServiceKey < out[j].ServiceID+"\x00"+out[j].AgentID+"\x00"+out[j].ServiceKey
	})
	return out, nil
}

// errorLogCountsSQL reads idx_logs_problems alone, for all of a server's apps and containers at once.
const errorLogCountsSQL = `
	SELECT service_id, agent_id, COALESCE((SELECT key FROM agent_services s WHERE s.agent_id = l.agent_id AND s.name = l.service_name LIMIT 1), ''), n
	FROM (
		SELECT COALESCE(service_id, '') service_id, COALESCE(agent_id, '') agent_id, COALESCE(service_name, '') service_name, COUNT(*) n
		FROM logs
		WHERE level IN ('error', 'warn') AND level = 'error' AND created_at >= ?1 AND created_at <= ?2
			AND (agent_id IN (SELECT id FROM agents WHERE server_id = ?3)
				OR (COALESCE(agent_id, '') = '' AND service_id IN (SELECT id FROM observed_services WHERE server_id = ?3)))
		GROUP BY 1, 2, CASE WHEN COALESCE(agent_id, '') = '' THEN '' ELSE service_name END
	) l`

func errorLogCounts(from, to time.Time, serverID string) ([]models.ApiRequestCount, error) {
	rows, err := Reader.Query(errorLogCountsSQL, from.UTC(), to.UTC(), serverID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []models.ApiRequestCount
	for rows.Next() {
		var c models.ApiRequestCount
		if err := rows.Scan(&c.ServiceID, &c.AgentID, &c.ServiceKey, &c.ErrorCount); err != nil {
			return nil, err
		}
		if c.AgentID != "" {
			c.ServiceID = ""
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
