package database

import (
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// DiskSampleInterval is how often the usage of each disk is kept: one row per disk and interval.
const DiskSampleInterval = 10 * time.Minute

// DiskTarget is the target of a breach that is about one disk of a server. Host IDs have no ':'.
func DiskTarget(hostID, mount string) string { return hostID + ":" + mount }

// SplitDiskTarget undoes DiskTarget; for the breach of a whole server disk is false.
func SplitDiskTarget(target string) (hostID, mount string, disk bool) {
	return strings.Cut(target, ":")
}

// addDiskUsage keeps the first report of each interval.
func addDiskUsage(hostID string, at time.Time, disks []models.DiskUsage) error {
	if len(disks) == 0 {
		return nil
	}
	step := int64(DiskSampleInterval / time.Second)
	from := at.Unix() / step * step
	var kept bool
	if err := DB.QueryRow(`SELECT EXISTS (SELECT 1 FROM disk_usage WHERE host_id = ? AND at >= ? AND at < ?)`, hostID, from, from+step).Scan(&kept); err != nil || kept {
		return err
	}
	args := make([]interface{}, 0, 5*len(disks))
	for _, d := range disks {
		args = append(args, hostID, at.Unix(), d.Mount, int64(d.Used), int64(d.Size))
	}
	_, err := DB.Exec(`INSERT OR IGNORE INTO disk_usage (host_id, at, mount, used, size) VALUES `+
		strings.TrimSuffix(strings.Repeat("(?, ?, ?, ?, ?),", len(disks)), ","), args...)
	return err
}

// DiskHistory is the kept usage of a host's disks in the window, by mount, oldest first.
func (r *SystemMetricRepository) DiskHistory(hostID string, from, to time.Time) (map[string][]models.DiskUsage, error) {
	rows, err := Reader.Query(`SELECT at, mount, used, size FROM disk_usage WHERE host_id = ? AND at >= ? AND at <= ? ORDER BY at`, hostID, from.Unix(), to.Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]models.DiskUsage{}
	for rows.Next() {
		var d models.DiskUsage
		var at int64
		if err := rows.Scan(&at, &d.Mount, &d.Used, &d.Size); err != nil {
			return nil, err
		}
		d.At = time.Unix(at, 0)
		out[d.Mount] = append(out[d.Mount], d)
	}
	return out, rows.Err()
}

// DiskGone reports whether the host went on reporting its disks for an hour without this one: it was
// unmounted, so nothing will report its recovery.
func DiskGone(hostID, mount string) (gone bool, err error) {
	err = DB.QueryRow(`SELECT COALESCE((SELECT MAX(at) FROM disk_usage WHERE host_id = ?1), 0) >=
		COALESCE((SELECT MAX(at) FROM disk_usage WHERE host_id = ?1 AND mount = ?2), 0) + 3600`, hostID, mount).Scan(&gone)
	return gone, err
}

// OpenDiskBreaches are the mounts of a host with an open breach of a disk_forecast rule.
func (r *IncidentRepository) OpenDiskBreaches(hostID string) (map[string]bool, error) {
	rows, err := DB.Query(`SELECT b.target_id FROM alert_breaches b JOIN alert_rules r ON r.id = b.rule_id
		WHERE b.resolved_at IS NULL AND r.metric = ?`, models.AlertMetricDiskForecast)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var target string
		if err := rows.Scan(&target); err != nil {
			return nil, err
		}
		if host, mount, _ := SplitDiskTarget(target); host == hostID {
			out[mount] = true
		}
	}
	return out, rows.Err()
}
