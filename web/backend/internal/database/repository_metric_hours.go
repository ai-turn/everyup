package database

import (
	"database/sql"
	"time"
)

// MetricHoursRetention is fixed, not a setting, for the same reason as ServiceHistoryRetention: the
// longest window a screen shows is 90 days.
const MetricHoursRetention = ServiceHistoryRetention

// metricCounts are the figures an hour keeps. Checks taken during maintenance count only as
// maintenance, and a failed check's response_time is its timeout, not a response.
const metricCounts = `
	COALESCE(SUM(maintenance_id IS NULL), 0),
	COALESCE(SUM(maintenance_id IS NULL AND status = 'success'), 0),
	COALESCE(SUM(maintenance_id IS NOT NULL), 0),
	COALESCE(SUM(maintenance_id IS NOT NULL AND status != 'success'), 0),
	COALESCE(SUM(maintenance_id IS NULL AND status = 'success' AND response_time > 0), 0),
	COALESCE(SUM(CASE WHEN maintenance_id IS NULL AND status = 'success' AND response_time > 0 THEN response_time END), 0),
	MIN(CASE WHEN maintenance_id IS NULL AND status = 'success' AND response_time > 0 THEN response_time END),
	MAX(CASE WHEN maintenance_id IS NULL AND status = 'success' AND response_time > 0 THEN response_time END)`

// hourStart is the start of t's hour in the server's zone. Days are cut in that zone, and cutting the
// hours there too keeps them whole in zones with a half-hour offset.
func hourStart(t time.Time) time.Time {
	t = t.In(time.Local)
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), 0, 0, 0, time.Local)
}

type metricHour struct {
	serviceID, hour                                         string
	checks, success, maintenance, maintFailures, count, sum int64
	min, max                                                sql.NullInt64
	lastID                                                  int64
}

// addMetricHours counts the checks matching where into their hours. The caller passes each check once.
//
// checked_at is stored as Go's time.String() ("2026-12-01 22:00:12.27 +0900 KST"), which SQLite's
// date functions cannot parse, so the checks are grouped by the stored hour text and read back in the
// server's zone, the one the checker writes.
func addMetricHours(tx *sql.Tx, where string, args ...any) error {
	rows, err := tx.Query(`SELECT service_id, substr(checked_at, 1, 13), `+metricCounts+`, MAX(id)
		FROM metrics WHERE `+where+` AND service_id IN (SELECT id FROM services) GROUP BY 1, 2`, args...)
	if err != nil {
		return err
	}
	var hours []metricHour
	for rows.Next() {
		var h metricHour
		if err := rows.Scan(&h.serviceID, &h.hour, &h.checks, &h.success, &h.maintenance, &h.maintFailures,
			&h.count, &h.sum, &h.min, &h.max, &h.lastID); err != nil {
			rows.Close()
			return err
		}
		hours = append(hours, h)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil || len(hours) == 0 {
		return err
	}
	stmt, err := tx.Prepare(`INSERT INTO metric_hours VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(service_id, hour) DO UPDATE SET
			checks = checks + excluded.checks, success = success + excluded.success,
			maintenance = maintenance + excluded.maintenance,
			maintenance_failures = maintenance_failures + excluded.maintenance_failures,
			rt_count = rt_count + excluded.rt_count, rt_sum = rt_sum + excluded.rt_sum,
			rt_min = MIN(COALESCE(rt_min, excluded.rt_min), COALESCE(excluded.rt_min, rt_min)),
			rt_max = MAX(COALESCE(rt_max, excluded.rt_max), COALESCE(excluded.rt_max, rt_max)),
			last_id = MAX(last_id, excluded.last_id)`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, h := range hours {
		at, err := time.ParseInLocation("2006-01-02 15", h.hour, time.Local)
		if err != nil {
			continue
		}
		if _, err := stmt.Exec(h.serviceID, at.Unix(), h.checks, h.success, h.maintenance, h.maintFailures,
			h.count, h.sum, h.min, h.max, h.lastID); err != nil {
			return err
		}
	}
	return nil
}

// metricHoursSince selects a monitor's hours from since on (arguments: sinceArgs). since rarely falls
// on an hour, so the part of its first hour comes from the checks; once those are deleted, that part
// hour is left out.
const metricHoursSince = `
	SELECT hour, checks, success, maintenance, maintenance_failures, rt_count, rt_sum, rt_min, rt_max
	FROM metric_hours WHERE service_id = ? AND hour >= ?
	UNION ALL
	SELECT ?, ` + metricCounts + `
	FROM metrics WHERE service_id = ? AND checked_at >= ? AND checked_at < ?`

func metricHoursSinceArgs(serviceID string, since time.Time) []any {
	since = since.In(time.Local)
	first := hourStart(since)
	next := first
	if since.After(first) {
		next = first.Add(time.Hour)
	}
	return []any{serviceID, next.Unix(), first.Unix(), serviceID, since, next}
}

// metricHoursBetween is metricHoursSince with an end, whose part hour comes from the checks too.
const metricHoursBetween = `
	SELECT checks, success, maintenance, maintenance_failures, rt_count, rt_sum, rt_min, rt_max
	FROM metric_hours WHERE service_id = ?1 AND hour >= ?4 AND hour < ?5
	UNION ALL
	SELECT ` + metricCounts + `
	FROM metrics WHERE service_id = ?1 AND checked_at >= ?2 AND checked_at < ?3 AND (checked_at < ?6 OR checked_at >= ?7)`

func metricHoursBetweenArgs(serviceID string, from, to time.Time) []any {
	from, to = from.In(time.Local), to.In(time.Local)
	first, last := hourStart(from), hourStart(to)
	if from.After(first) {
		first = first.Add(time.Hour)
	}
	if first.After(last) { // less than an hour
		first, last = to, to
	}
	return []any{serviceID, from, to, first.Unix(), last.Unix(), first, last}
}
