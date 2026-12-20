package database

import (
	"database/sql"
	"fmt"
	"sort"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// MetricRepository handles metric data operations
type MetricRepository struct{}

// NewMetricRepository creates a new metric repository
func NewMetricRepository() *MetricRepository {
	return &MetricRepository{}
}

// Create creates a new metric
func (r *MetricRepository) Create(m *models.Metric) error {
	result, err := DB.Exec(`
		INSERT INTO metrics (service_id, status, response_time, status_code, error_message, error_detail, checked_at, maintenance_id)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, m.ServiceID, m.Status, m.ResponseTime, m.StatusCode, m.ErrorMessage, nullableID(m.ErrorDetail), m.CheckedAt, nullableID(m.MaintenanceID))
	if err != nil {
		return err
	}

	id, _ := result.LastInsertId()
	m.ID = id
	return nil
}

// GetByServiceID returns metrics for a service
func (r *MetricRepository) GetByServiceID(serviceID string, limit int) ([]models.Metric, error) {
	if limit <= 0 {
		limit = 100
	}

	rows, err := DB.Query(`
		SELECT id, service_id, status, response_time, status_code, error_message, checked_at
		FROM metrics
		WHERE service_id = ?
		ORDER BY checked_at DESC
		LIMIT ?
	`, serviceID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var metrics []models.Metric
	for rows.Next() {
		var m models.Metric
		var statusCode, responseTime sql.NullInt64
		var errorMsg sql.NullString
		if err := rows.Scan(&m.ID, &m.ServiceID, &m.Status, &responseTime, &statusCode, &errorMsg, &m.CheckedAt); err != nil {
			return nil, err
		}
		if statusCode.Valid {
			m.StatusCode = int(statusCode.Int64)
		}
		if responseTime.Valid {
			m.ResponseTime = int(responseTime.Int64)
		}
		if errorMsg.Valid {
			m.ErrorMessage = errorMsg.String
		}
		metrics = append(metrics, m)
	}
	return metrics, nil
}

// GetRecentChecksBatch uses the service/time index to read at most limit checks
// per HTTP/TCP monitor, including failed checks and paused monitors' history.
func (r *MetricRepository) GetRecentChecksBatch(limit int) (map[string][]models.Metric, error) {
	if limit <= 0 {
		limit = 10
	}
	rows, err := DB.Query(`
		SELECT m.id, m.service_id, m.status, m.response_time, m.status_code, m.error_message, COALESCE(m.error_detail, ''), m.checked_at
		FROM services s
		JOIN metrics m ON m.id IN (
			SELECT id FROM metrics WHERE service_id = s.id ORDER BY checked_at DESC, id DESC LIMIT ?
		)
		WHERE s.type IN (`+models.UptimeMonitorTypesSQL+`)
		ORDER BY m.service_id, m.checked_at DESC, m.id DESC
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string][]models.Metric)
	for rows.Next() {
		var metric models.Metric
		var responseTime, statusCode sql.NullInt64
		var message sql.NullString
		if err := rows.Scan(&metric.ID, &metric.ServiceID, &metric.Status, &responseTime, &statusCode, &message, &metric.ErrorDetail, &metric.CheckedAt); err != nil {
			return nil, err
		}
		metric.ResponseTime = int(responseTime.Int64)
		metric.StatusCode = int(statusCode.Int64)
		metric.ErrorMessage = message.String
		result[metric.ServiceID] = append(result[metric.ServiceID], metric)
	}
	return result, rows.Err()
}

// GetSummary returns metric summary for a service. Checks taken during maintenance are left out.
func (r *MetricRepository) GetSummary(serviceID string, duration time.Duration) (*models.MetricSummary, error) {
	since := time.Now().Add(-duration)

	var summary models.MetricSummary
	summary.ServiceID = serviceID

	err := DB.QueryRow(`
		SELECT
			COUNT(*) as total,
			COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) as success,
			-- A failed check's response_time is its timeout, not a response.
			COALESCE(AVG(CASE WHEN status = 'success' AND response_time > 0 THEN response_time END), 0) as avg_rt,
			COALESCE(MIN(CASE WHEN status = 'success' AND response_time > 0 THEN response_time END), 0) as min_rt,
			COALESCE(MAX(CASE WHEN status = 'success' THEN response_time END), 0) as max_rt
		FROM metrics
		WHERE service_id = ? AND checked_at >= ? AND maintenance_id IS NULL
	`, serviceID, since).Scan(
		&summary.TotalChecks,
		&summary.SuccessfulChecks,
		&summary.AvgResponseTime,
		&summary.MinResponseTime,
		&summary.MaxResponseTime,
	)
	if err != nil {
		return nil, err
	}

	summary.FailedChecks = summary.TotalChecks - summary.SuccessfulChecks
	if summary.TotalChecks > 0 {
		summary.Uptime = float64(summary.SuccessfulChecks) / float64(summary.TotalChecks) * 100
	}

	return &summary, nil
}

// GetUptimeData returns daily uptime for the last `days` days, newest first, with days cut in loc.
//
// checked_at is stored as Go's time.String() ("2026-12-01 22:00:12.27 +0900 KST"), which SQLite's DATE()
// cannot parse: it returned NULL and this query used to return no day at all, so every 90-day bar was empty.
// Grouping by the stored hour text keeps the scan in SQL; Go folds the hours into days. The checker writes
// time.Now(), so the hour text is read back in the server's zone.
// Checks/Success leave out checks taken during maintenance; Maintenance counts them, so a day spent in
// maintenance has Checks 0.
// ponytail: hour granularity, so a zone with a half-hour offset shifts by 30 minutes at the day edge.
func (r *MetricRepository) GetUptimeData(serviceID string, days int, loc *time.Location) ([]models.UptimeData, error) {
	rows, err := DB.Query(`
		SELECT substr(checked_at, 1, 13),
			SUM(CASE WHEN maintenance_id IS NULL THEN 1 ELSE 0 END),
			SUM(CASE WHEN maintenance_id IS NULL AND status = 'success' THEN 1 ELSE 0 END),
			SUM(CASE WHEN maintenance_id IS NOT NULL THEN 1 ELSE 0 END),
			SUM(CASE WHEN maintenance_id IS NOT NULL AND status != 'success' THEN 1 ELSE 0 END)
		FROM metrics
		WHERE service_id = ? AND checked_at >= ?
		GROUP BY 1
	`, serviceID, time.Now().AddDate(0, 0, -days))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byDay := make(map[string]*models.UptimeData)
	for rows.Next() {
		var hour string
		var checks, success, maintenance, maintenanceFailures int
		if err := rows.Scan(&hour, &checks, &success, &maintenance, &maintenanceFailures); err != nil {
			return nil, err
		}
		at, err := time.ParseInLocation("2006-01-02 15", hour, time.Local)
		if err != nil {
			continue
		}
		date := at.In(loc).Format("2006-01-02")
		d, ok := byDay[date]
		if !ok {
			d = &models.UptimeData{Date: date}
			byDay[date] = d
		}
		d.Checks += checks
		d.Success += success
		d.Maintenance += maintenance
		d.MaintenanceFailures += maintenanceFailures
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	data := make([]models.UptimeData, 0, len(byDay))
	for _, d := range byDay {
		d.Failure = d.Checks - d.Success
		if d.Checks > 0 {
			d.Uptime = float64(d.Success) / float64(d.Checks) * 100
		}
		data = append(data, *d)
	}
	sort.Slice(data, func(i, j int) bool { return data[i].Date > data[j].Date })
	return data, nil
}

// GetRecentChecks returns recent check results (success + failure) across all non-log services
func (r *MetricRepository) GetRecentChecks(limit int) ([]models.CheckEntry, error) {
	if limit <= 0 {
		limit = 100
	}

	rows, err := DB.Query(`
		SELECT m.id, m.service_id, COALESCE(s.name, m.service_id),
		       COALESCE(s.type, 'http'), m.status,
		       m.response_time, m.status_code, m.error_message, m.checked_at
		FROM metrics m
		LEFT JOIN services s ON s.id = m.service_id
		WHERE (s.type IS NULL OR s.type != 'log')
		ORDER BY m.checked_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []models.CheckEntry
	for rows.Next() {
		var e models.CheckEntry
		var statusCode, responseTime sql.NullInt64
		var errorMsg sql.NullString
		if err := rows.Scan(&e.ID, &e.ServiceID, &e.ServiceName, &e.ServiceType, &e.Status,
			&responseTime, &statusCode, &errorMsg, &e.CheckedAt); err != nil {
			return nil, err
		}
		if statusCode.Valid {
			e.StatusCode = int(statusCode.Int64)
		}
		if responseTime.Valid {
			e.ResponseTime = int(responseTime.Int64)
		}
		if errorMsg.Valid {
			e.ErrorMessage = errorMsg.String
		}
		results = append(results, e)
	}
	return results, nil
}

// GetAllFailures returns recent failures across all services, joined with service name
func (r *MetricRepository) GetAllFailures(limit int) ([]models.FailureWithService, error) {
	if limit <= 0 {
		limit = 50
	}

	rows, err := DB.Query(`
		SELECT m.id, m.service_id, COALESCE(s.name, m.service_id), m.status,
		       m.response_time, m.status_code, m.error_message, m.checked_at
		FROM metrics m
		LEFT JOIN services s ON s.id = m.service_id
		WHERE m.status = 'failure'
		ORDER BY m.checked_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []models.FailureWithService
	for rows.Next() {
		var f models.FailureWithService
		var statusCode, responseTime sql.NullInt64
		var errorMsg sql.NullString
		if err := rows.Scan(&f.ID, &f.ServiceID, &f.ServiceName, &f.Status,
			&responseTime, &statusCode, &errorMsg, &f.CheckedAt); err != nil {
			return nil, err
		}
		if statusCode.Valid {
			f.StatusCode = int(statusCode.Int64)
		}
		if responseTime.Valid {
			f.ResponseTime = int(responseTime.Int64)
		}
		if errorMsg.Valid {
			f.ErrorMessage = errorMsg.String
		}
		results = append(results, f)
	}
	return results, nil
}

// GetUptimeSummaryAll returns per-service uptime percentages over the last N days
func (r *MetricRepository) GetUptimeSummaryAll(days int) ([]models.ServiceUptimeSummary, error) {
	if days <= 0 {
		days = 90
	}

	rows, err := DB.Query(`
		SELECT m.service_id, COALESCE(s.name, m.service_id),
		       COUNT(*) as total,
		       SUM(CASE WHEN m.status = 'success' THEN 1 ELSE 0 END) as success
		FROM metrics m
		LEFT JOIN services s ON s.id = m.service_id
		WHERE m.checked_at >= DATE('now', ?)
		  AND s.type != 'log' AND m.maintenance_id IS NULL
		GROUP BY m.service_id
		ORDER BY COALESCE(s.name, m.service_id) ASC
	`, fmt.Sprintf("-%d days", days))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []models.ServiceUptimeSummary
	for rows.Next() {
		var sum models.ServiceUptimeSummary
		var total, success int
		if err := rows.Scan(&sum.ServiceID, &sum.ServiceName, &total, &success); err != nil {
			return nil, err
		}
		sum.TotalChecks = total
		sum.Failures = total - success
		if total > 0 {
			sum.Uptime = float64(success) / float64(total) * 100
		}
		results = append(results, sum)
	}
	return results, nil
}

// GetRecentResponseTimesBatch returns the last `limit` response times per service,
// ordered oldest→newest, for all services with data in the last 7 days.
func (r *MetricRepository) GetRecentResponseTimesBatch(limit int) (map[string][]int, error) {
	if limit <= 0 {
		limit = 24
	}
	rows, err := DB.Query(`
		SELECT service_id, response_time
		FROM metrics
		WHERE checked_at >= datetime('now', '-7 days') AND status = 'success' AND response_time > 0
		ORDER BY service_id, checked_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	counts := map[string]int{}
	result := map[string][]int{}
	for rows.Next() {
		var sid string
		var rt int
		if err := rows.Scan(&sid, &rt); err != nil {
			return nil, err
		}
		if counts[sid] < limit {
			result[sid] = append(result[sid], rt)
			counts[sid]++
		}
	}

	// Reverse each slice so it goes oldest→newest for sparkline rendering
	for sid, v := range result {
		for i, j := 0, len(v)-1; i < j; i, j = i+1, j-1 {
			v[i], v[j] = v[j], v[i]
		}
		result[sid] = v
	}
	return result, nil
}

// GetKpiSummary returns aggregate KPI statistics for uptime monitors (non-log type).
func (r *MetricRepository) GetKpiSummary() (*models.UptimeKpiSummary, error) {
	var kpi models.UptimeKpiSummary

	// 1. Count services by latest metric status
	row := DB.QueryRow(`
		SELECT
			COUNT(*) AS total,
			SUM(CASE WHEN is_active = 1 AND last_status = 'success' THEN 1 ELSE 0 END) AS healthy,
			SUM(CASE WHEN is_active = 1 AND last_status = 'failure' THEN 1 ELSE 0 END) AS unhealthy,
			SUM(CASE WHEN is_active = 0 OR last_status IS NULL THEN 1 ELSE 0 END) AS unknown_cnt
		FROM (
			SELECT s.id, s.is_active,
				(SELECT m.status FROM metrics m WHERE m.service_id = s.id ORDER BY m.checked_at DESC LIMIT 1) AS last_status
			FROM services s
			WHERE s.type != 'log'
		)
	`)
	if err := row.Scan(&kpi.Total, &kpi.Healthy, &kpi.Unhealthy, &kpi.Unknown); err != nil {
		return nil, err
	}

	// 2. Avg uptime and avg latency over last 24h across all uptime monitors
	row2 := DB.QueryRow(`
		SELECT
			COALESCE(AVG(CAST(succ AS REAL) / NULLIF(cnt, 0) * 100), 100.0) AS avg_uptime,
			COALESCE(AVG(avg_rt), 0.0) AS avg_latency
		FROM (
			SELECT service_id,
				COUNT(*) AS cnt,
				SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS succ,
				AVG(CASE WHEN response_time > 0 THEN response_time END) AS avg_rt
			FROM metrics
			WHERE checked_at >= datetime('now', '-24 hours') AND maintenance_id IS NULL
			GROUP BY service_id
		) t
		JOIN services s ON s.id = t.service_id
		WHERE s.type != 'log'
	`)
	if err := row2.Scan(&kpi.AvgUptime, &kpi.AvgLatency); err != nil {
		kpi.AvgUptime = 100.0
	}

	// 3. Active incidents count
	DB.QueryRow(`SELECT COUNT(*) FROM incidents WHERE resolved_at IS NULL OR resolved_at = ''`).Scan(&kpi.ActiveIncidents)

	// 4. 24-point hourly sparkline (avg response time per hour, last 24h)
	sparkRows, err := DB.Query(`
		SELECT
			CAST((julianday('now') - julianday(m.checked_at)) * 24 AS INTEGER) AS hours_ago,
			AVG(m.response_time) AS avg_rt
		FROM metrics m
		JOIN services s ON s.id = m.service_id
		WHERE m.checked_at >= datetime('now', '-24 hours')
			AND s.type != 'log'
			AND m.response_time > 0
		GROUP BY hours_ago
		ORDER BY hours_ago DESC
	`)
	if err == nil {
		defer sparkRows.Close()
		buckets := make(map[int]float64)
		for sparkRows.Next() {
			var hoursAgo int
			var avgRt float64
			if sparkRows.Scan(&hoursAgo, &avgRt) == nil && hoursAgo >= 0 && hoursAgo < 24 {
				buckets[hoursAgo] = avgRt
			}
		}
		// Build 24-slot array oldest→newest (index 0 = 23h ago, index 23 = current hour)
		history := make([]float64, 24)
		for i := 0; i < 24; i++ {
			hoursAgo := 23 - i
			if v, ok := buckets[hoursAgo]; ok {
				history[i] = v
			}
		}
		kpi.LatencyHistory = history
	}

	return &kpi, nil
}

// DeleteOld deletes metrics older than the specified duration
func (r *MetricRepository) DeleteOld(retention time.Duration) (int64, error) {
	result, err := DB.Exec(`
		DELETE FROM metrics WHERE checked_at < ?
	`, time.Now().Add(-retention))
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}

// GetHistoryBuckets groups a monitor's checks since `since` into bucketMins-minute
// buckets, oldest first. The latency average and p95 cover successful checks only — a
// failed check's time is its timeout. Checks taken during maintenance are counted
// apart (Maintenance) and left out of Total, UptimePct and the p95s.
func (r *MetricRepository) GetHistoryBuckets(serviceID string, since time.Time, bucketMins int) (models.ResponseHistory, error) {
	rows, err := DB.Query(`
		SELECT status, response_time, checked_at, maintenance_id IS NOT NULL
		FROM metrics
		WHERE service_id = ? AND checked_at >= ?
		ORDER BY checked_at`, serviceID, since)
	if err != nil {
		return models.ResponseHistory{}, err
	}
	defer rows.Close()

	type bucket struct {
		t                                  time.Time
		total, success, sumMs, maintenance int
		ms                                 []int
	}
	var buckets []*bucket
	var all []int
	for rows.Next() {
		var status string
		var ms int
		var at time.Time
		var inMaintenance bool
		if err := rows.Scan(&status, &ms, &at, &inMaintenance); err != nil {
			return models.ResponseHistory{}, err
		}
		t := at.Truncate(time.Duration(bucketMins) * time.Minute)
		// Rows arrive in time order, so a bucket only ever extends the last one.
		if len(buckets) == 0 || !buckets[len(buckets)-1].t.Equal(t) {
			buckets = append(buckets, &bucket{t: t})
		}
		b := buckets[len(buckets)-1]
		if inMaintenance {
			b.maintenance++
			continue
		}
		b.total++
		if status == string(models.CheckStatusSuccess) {
			b.success++
			b.sumMs += ms
			b.ms = append(b.ms, ms)
			all = append(all, ms)
		}
	}
	if err := rows.Err(); err != nil {
		return models.ResponseHistory{}, err
	}

	points := make([]models.ServiceHistoryPoint, 0, len(buckets))
	for _, b := range buckets {
		p := models.ServiceHistoryPoint{Time: b.t.UTC().Format(time.RFC3339), Total: b.total, Maintenance: b.maintenance, P95Ms: checkP95(b.ms)}
		if b.total > 0 {
			p.UptimePct = float64(b.success) * 100 / float64(b.total)
		}
		if b.success > 0 {
			p.LatencyMs = float64(b.sumMs) / float64(b.success)
		}
		points = append(points, p)
	}
	return models.ResponseHistory{Points: points, P95Ms: checkP95(all)}, nil
}

// minP95Checks: with fewer successful checks than this the p95 is in effect the
// maximum (one slow check decides it), so it is left out.
const minP95Checks = 20

// checkP95 is the nearest-rank p95 of successful checks' response times, or nil
// when there are fewer than minP95Checks of them.
func checkP95(ms []int) *int {
	if len(ms) < minP95Checks {
		return nil
	}
	p95 := percentile(ms, 95)
	return &p95
}

// GetFailuresSince returns a monitor's failed checks since `since`, newest first. Failures during
// maintenance are left out: the outage history shows them on the maintenance row.
func (r *MetricRepository) GetFailuresSince(serviceID string, since time.Time, limit int) ([]models.Metric, error) {
	rows, err := DB.Query(`
		SELECT id, service_id, status, response_time, COALESCE(status_code, 0), COALESCE(error_message, ''), COALESCE(error_detail, ''), checked_at
		FROM metrics
		WHERE service_id = ? AND status = 'failure' AND checked_at >= ? AND maintenance_id IS NULL
		ORDER BY checked_at DESC
		LIMIT ?`, serviceID, since, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]models.Metric, 0)
	for rows.Next() {
		var m models.Metric
		if err := rows.Scan(&m.ID, &m.ServiceID, &m.Status, &m.ResponseTime, &m.StatusCode, &m.ErrorMessage, &m.ErrorDetail, &m.CheckedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
