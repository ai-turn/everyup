package database

import (
	"context"
	"database/sql"
	"math"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// SystemMetricRepository handles system metric data operations
type SystemMetricRepository struct{}

// NewSystemMetricRepository creates a new system metric repository
func NewSystemMetricRepository() *SystemMetricRepository {
	return &SystemMetricRepository{}
}

// Create stores a 1-minute aggregate system metric and, every DiskSampleInterval, each disk's usage. created_at is compared as text and the range
// queries bind local time, so every row is written in the server's zone, whatever zone the source sent.
func (r *SystemMetricRepository) Create(m *models.SystemMetric) error {
	result, err := DB.Exec(`
		INSERT INTO system_metrics (host_id, cpu_usage, mem_total, mem_used, mem_usage,
		                            disk_total, disk_used, disk_usage,
		                            disk_read, disk_write, net_in, net_out, created_at, load_average, swap_used, disk_mount, net_errors, net_drops)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, m.HostID, m.CPUUsage, m.MemTotal, m.MemUsed, m.MemUsage,
		m.DiskTotal, m.DiskUsed, m.DiskUsage,
		m.DiskRead, m.DiskWrite, m.NetIn, m.NetOut, m.CreatedAt.Local(), m.LoadAverage, m.SwapUsed, m.DiskMount, m.NetErrors, m.NetDrops)
	if err != nil {
		return err
	}

	id, _ := result.LastInsertId()
	m.ID = id
	return addDiskUsage(m.HostID, m.CreatedAt, m.Disks)
}

// GetHistory returns a host's metrics in the window as they were measured: of each step the rows with the
// lowest and the highest of each value. The summary is over all rows.
func (r *SystemMetricRepository) GetHistory(hostID string, from, to time.Time, step time.Duration) ([]models.SystemMetricPoint, *SystemMetricsSummary, error) {
	// Stored in local time and compared as text.
	rows, err := Reader.Query(`
		SELECT created_at, cpu_usage, mem_usage, disk_usage, net_in, net_out, load_average, swap_used, disk_mount, net_errors, net_drops
		FROM system_metrics
		WHERE host_id = ? AND created_at >= ? AND created_at <= ?
		ORDER BY created_at ASC, id ASC
	`, hostID, from.Local(), to.Local())
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	type row struct {
		models.SystemMetricPoint
		at time.Time
	}
	var all []row
	var totals [5]usageTotal
	var errors, drops *float64 // so far: they are increments, and a row that is left out must not take its own along
	for rows.Next() {
		var m row
		if err := rows.Scan(&m.at, &m.CPU, &m.MemUsage, &m.DiskUsage, &m.NetIn, &m.NetOut, &m.LoadAverage, &m.SwapUsed, &m.DiskMount, &m.NetErrors, &m.NetDrops); err != nil {
			return nil, nil, err
		}
		for i, v := range []*float64{&m.CPU, &m.MemUsage, &m.DiskUsage, m.NetIn, m.NetOut} {
			if v != nil {
				totals[i].add(*v)
				*v = roundTo(*v, map[bool]int{true: 1, false: 3}[i < 3])
			}
		}
		errors, drops = addSignal(errors, m.NetErrors), addSignal(drops, m.NetDrops)
		m.NetErrors, m.NetDrops = errors, drops
		m.Timestamp = m.at.UTC().Format("2006-01-02T15:04:05Z")
		all = append(all, m)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	points := []models.SystemMetricPoint{}
	errors, drops = nil, nil
	for _, m := range thinRows(all, step, func(m *row) time.Time { return m.at },
		func(m *row) *float64 { return &m.CPU }, func(m *row) *float64 { return &m.MemUsage }, func(m *row) *float64 { return &m.DiskUsage },
		func(m *row) *float64 { return m.NetIn }, func(m *row) *float64 { return m.NetOut }) {
		m.NetErrors, errors = since(errors, m.NetErrors), m.NetErrors
		m.NetDrops, drops = since(drops, m.NetDrops), m.NetDrops
		points = append(points, m.SystemMetricPoint)
	}
	return points, &SystemMetricsSummary{CPU: totals[0].summary(1), MemUsage: totals[1].summary(1), DiskUsage: totals[2].summary(1),
		NetIn: totals[3].summary(3), NetOut: totals[4].summary(3)}, nil
}

// GetLongHistory is GetHistory from the hours that outlive the measurements: a point has the average and the
// highest of its step. disks are the same for each disk, by mount.
func (r *SystemMetricRepository) GetLongHistory(hostID string, from, to time.Time, step time.Duration) (points []models.SystemMetricPoint, summary *SystemMetricsSummary, disks map[string][]UsageStep, err error) {
	lines, err := usageHours(hoursOfServer, hostID, "", from, to, step, func(metric string) int {
		if metric == usageNetIn || metric == usageNetOut {
			return 3
		}
		return 1
	})
	if err != nil {
		return nil, nil, nil, err
	}
	// Every report has a CPU, so its steps are the points.
	points = make([]models.SystemMetricPoint, len(lines[usageKind{metric: usageCPU}].steps))
	byTime := map[time.Time]*models.SystemMetricPoint{}
	for i, step := range lines[usageKind{metric: usageCPU}].steps {
		points[i] = models.SystemMetricPoint{Timestamp: step.At.Format("2006-01-02T15:04:05Z"), CPU: step.Average, Max: &models.SystemMetricMax{CPU: step.Max}}
		byTime[step.At] = &points[i]
	}
	disks = map[string][]UsageStep{}
	for key, line := range lines {
		if key.metric == usageMount {
			disks[key.part] = line.steps
			continue
		}
		for i := range line.steps {
			step := &line.steps[i]
			p := byTime[step.At]
			if p == nil {
				continue
			}
			switch key.metric {
			case usageMemory:
				p.MemUsage, p.Max.MemUsage = step.Average, step.Max
			case usageDisk:
				p.DiskUsage, p.Max.DiskUsage = step.Average, step.Max
			case usageNetIn:
				p.NetIn, p.Max.NetIn = &step.Average, &step.Max
			case usageNetOut:
				p.NetOut, p.Max.NetOut = &step.Average, &step.Max
			}
		}
	}
	of := func(metric string) *UsageSummary { return lines[usageKind{metric: metric}].summary }
	return points, &SystemMetricsSummary{CPU: of(usageCPU), MemUsage: of(usageMemory), DiskUsage: of(usageDisk), NetIn: of(usageNetIn), NetOut: of(usageNetOut)}, disks, nil
}

// SystemMetricsSummary has the average and the highest of each line of a host.
type SystemMetricsSummary struct {
	CPU       *UsageSummary `json:"cpu"`
	MemUsage  *UsageSummary `json:"memUsage"`
	DiskUsage *UsageSummary `json:"diskUsage"`
	NetIn     *UsageSummary `json:"netIn"`
	NetOut    *UsageSummary `json:"netOut"`
}

// since is what a running total grew by, nil before the first value.
func since(before, now *float64) *float64 {
	if before == nil || now == nil {
		return now
	}
	grown := *now - *before
	return &grown
}

func addSignal(total, sample *float64) *float64 {
	if sample == nil {
		return total
	}
	if total == nil {
		return sample
	}
	sum := *total + *sample
	return &sum
}

// roundTo rounds v to the given number of decimal places.
func roundTo(v float64, decimals int) float64 {
	p := math.Pow(10, float64(decimals))
	return math.Round(v*p) / p
}

// GetLatestByHosts returns the most recent metric for each host ID.
func (r *SystemMetricRepository) GetLatestByHosts(hostIDs []string) (map[string]models.SystemMetric, error) {
	latest := make(map[string]models.SystemMetric, len(hostIDs))
	if len(hostIDs) == 0 {
		return latest, nil
	}

	placeholders := strings.TrimRight(strings.Repeat("?,", len(hostIDs)), ",")
	args := make([]interface{}, len(hostIDs))
	for i, id := range hostIDs {
		args[i] = id
	}

	rows, err := DB.Query(`
		SELECT sm.id, sm.host_id, sm.cpu_usage, sm.mem_total, sm.mem_used, sm.mem_usage,
		       sm.disk_total, sm.disk_used, sm.disk_usage, sm.disk_read, sm.disk_write,
		       sm.net_in, sm.net_out, sm.created_at
		FROM system_metrics sm
		INNER JOIN (
			SELECT host_id, MAX(created_at) AS created_at
			FROM system_metrics
			WHERE host_id IN (`+placeholders+`)
			GROUP BY host_id
		) latest
			ON latest.host_id = sm.host_id AND latest.created_at = sm.created_at
		ORDER BY sm.id -- rows sharing the newest time: the last one inserted wins below
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var m models.SystemMetric
		var ts time.Time
		if err := rows.Scan(&m.ID, &m.HostID, &m.CPUUsage, &m.MemTotal, &m.MemUsed, &m.MemUsage,
			&m.DiskTotal, &m.DiskUsed, &m.DiskUsage, &m.DiskRead, &m.DiskWrite,
			&m.NetIn, &m.NetOut, &ts); err != nil {
			return nil, err
		}
		m.CreatedAt = ts
		latest[m.HostID] = m
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return latest, nil
}

// GetNetTrendByHosts returns recent total network throughput (net_in + net_out,
// MB/s) per host since the given cutoff, ordered oldest-first. Used for the
// compact network sparkline on infra cards.
func (r *SystemMetricRepository) GetNetTrendByHosts(hostIDs []string, since time.Time) (map[string][]float64, error) {
	trends := make(map[string][]float64, len(hostIDs))
	if len(hostIDs) == 0 {
		return trends, nil
	}

	placeholders := strings.TrimRight(strings.Repeat("?,", len(hostIDs)), ",")
	args := make([]interface{}, 0, len(hostIDs)+1)
	for _, id := range hostIDs {
		args = append(args, id)
	}
	args = append(args, since)

	rows, err := DB.Query(`
		SELECT host_id, net_in, net_out
		FROM system_metrics
		WHERE host_id IN (`+placeholders+`) AND created_at >= ? AND net_in IS NOT NULL AND net_out IS NOT NULL
		ORDER BY created_at ASC, id ASC
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var hostID string
		var netIn, netOut float64
		if err := rows.Scan(&hostID, &netIn, &netOut); err != nil {
			return nil, err
		}
		trends[hostID] = append(trends[hostID], roundTo(netIn+netOut, 3))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return trends, nil
}

// GetLatestByHost returns the most recent metric for a host
func (r *SystemMetricRepository) GetLatestByHost(hostID string) (*models.SystemMetric, error) {
	var m models.SystemMetric
	var ts time.Time
	err := DB.QueryRow(`
		SELECT id, host_id, cpu_usage, mem_total, mem_used, mem_usage,
		       disk_total, disk_used, disk_usage, disk_read, disk_write,
		       net_in, net_out, created_at
		FROM system_metrics
		WHERE host_id = ?
		ORDER BY created_at DESC, id DESC
		LIMIT 1
	`, hostID).Scan(&m.ID, &m.HostID, &m.CPUUsage, &m.MemTotal, &m.MemUsed, &m.MemUsage,
		&m.DiskTotal, &m.DiskUsed, &m.DiskUsage, &m.DiskRead, &m.DiskWrite,
		&m.NetIn, &m.NetOut, &ts)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	m.CreatedAt = ts
	return &m, nil
}

// DeleteOld deletes system metrics and disk usage older than the specified duration, in whole hours, after
// those hours were counted.
func (r *SystemMetricRepository) DeleteOld(ctx context.Context, retention time.Duration) (int64, error) {
	cutoff := time.Now().Add(-retention).Truncate(time.Hour)
	if err := countDueUsage(ctx, cutoff, firstHostUsage, hostUsage); err != nil {
		return 0, err
	}
	n, err := deleteBefore(ctx, "system_metrics", "created_at", cutoff)
	if err == nil {
		_, err = DB.ExecContext(ctx, `DELETE FROM disk_usage WHERE at < ?`, cutoff.Unix())
	}
	return n, err
}
