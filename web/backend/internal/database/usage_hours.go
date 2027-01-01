package database

import (
	"context"
	"database/sql"
	"log"
	"time"

	"github.com/aiturn/everyup/internal/dbstatus"
)

// The usage of servers, containers and databases in hours. What is measured every minute is deleted after the days
// set for it; one row per hour with the average and the maximum stays for 13 months, for the charts that
// look further back.
const (
	// UsageHoursMonths is how long the hours stay.
	UsageHoursMonths = 13
	// usageHoursEvery is how often the hours that still change are counted again.
	usageHoursEvery = 10 * time.Minute
	// usageHoursBack is how far back that goes, for what arrives late.
	usageHoursBack = 3 * time.Hour
)

// What an hour_series is about. The Docker Collector's id is that of its server.
const (
	hoursOfServer    = "server"    // target_id is the host
	hoursOfContainer = "container" // target_id is the Docker Collector, name the container
	hoursOfDB        = "database"  // target_id is the database
)

// The metrics of an hour_series. usageDisk is the fullest disk of a server, usageMount the one that part names.
const (
	usageCPU    = "cpu"
	usageMemory = "memory"
	usageDisk   = "disk"
	usageMount  = "mount"
	usageNetIn  = "net_in"
	usageNetOut = "net_out"

	usageQueries     = "queries_per_second"
	usageResponse    = "response_ms"
	usageConnections = "connections"
	usageSize        = "size_bytes"
)

// migrateV98 adds the hours that outlive the measurements. KeepUsageHours fills them; the key leaves room
// for other targets.
// Added: 2027-01-01
func migrateV98() error {
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS hour_series (
			id          INTEGER PRIMARY KEY AUTOINCREMENT, -- an id is not used again: its hours are deleted later
			target_kind TEXT NOT NULL,
			target_id   TEXT NOT NULL,
			name        TEXT NOT NULL, -- of what is within the target, else ''
			metric      TEXT NOT NULL,
			part        TEXT NOT NULL, -- of the metric, such as one disk, else ''
			UNIQUE (target_kind, target_id, name, metric, part)
		)`,
		`CREATE TABLE IF NOT EXISTS hour_values (
			series_id INTEGER NOT NULL,
			hour      INTEGER NOT NULL, -- unix seconds of its start
			samples   INTEGER NOT NULL,
			average   REAL NOT NULL,
			highest   REAL NOT NULL,
			PRIMARY KEY (series_id, hour)
		) WITHOUT ROWID`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}

// KeepUsageHours keeps the hours up to date until ctx ends: first everything that is still stored by the
// minute, which after an upgrade is all there is, then only the last hours.
func KeepUsageHours(ctx context.Context) {
	all := true
	for {
		now := time.Now()
		from := now.Add(-usageHoursBack)
		var err error
		if all {
			from, err = firstUsage(ctx, now)
		}
		if err == nil {
			err = countUsageHours(ctx, from, now, hostUsage, containerUsage, dbUsage)
		}
		if err == nil {
			all = false
		} else if ctx.Err() == nil {
			log.Printf("Failed to count the usage of servers by the hour: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(usageHoursEvery):
		}
	}
}

// firstUsage is the time of the oldest measurement, now without any.
func firstUsage(ctx context.Context, now time.Time) (time.Time, error) {
	first := now
	for _, find := range []func(context.Context) (time.Time, error){firstHostUsage, firstContainerUsage, firstDBUsage} {
		at, err := find(ctx)
		if err != nil {
			return first, err
		}
		if !at.IsZero() && at.Before(first) {
			first = at
		}
	}
	return first, nil
}

func firstHostUsage(ctx context.Context) (at time.Time, err error) {
	err = Reader.QueryRowContext(ctx, `SELECT created_at FROM system_metrics ORDER BY created_at LIMIT 1`).Scan(&at)
	var disk sql.NullInt64
	if err == nil || err == sql.ErrNoRows {
		err = Reader.QueryRowContext(ctx, `SELECT MIN(at) FROM disk_usage`).Scan(&disk)
	}
	if disk.Valid && (at.IsZero() || disk.Int64 < at.Unix()) {
		at = time.Unix(disk.Int64, 0)
	}
	return at, err
}

func firstContainerUsage(ctx context.Context) (at time.Time, err error) {
	var first sql.NullInt64
	err = Reader.QueryRowContext(ctx, `SELECT MIN((SELECT at FROM otel_metric_points WHERE series_id = id ORDER BY at LIMIT 1))
		FROM otel_metric_series WHERE agent_id != '' AND metric_name IN (?, ?)`, containerCPU, containerMemory).Scan(&first)
	if first.Valid {
		at = time.Unix(0, first.Int64)
	}
	return at, err
}

// countDueUsage counts what is about to be deleted. KeepUsageHours has done so before, except when Web was
// off, or a measurement came late.
func countDueUsage(ctx context.Context, cutoff time.Time, first func(context.Context) (time.Time, error), source usageSource) error {
	from, err := first(ctx)
	if err != nil || from.IsZero() {
		return err
	}
	return countUsageHours(ctx, from, cutoff, source)
}

type usageHour struct {
	kind, target, name, metric, part string
	samples                          int64
	average, highest                 float64
}

// usageSource reads the measurements in [from, to) as one usageHour per series.
type usageSource func(ctx context.Context, from, to time.Time, add func(usageHour)) error

// countUsageHours writes the hours from the one of from up to to, oldest first, and rests after each as
// long as it took. An hour that is there is only replaced by one of at least as many samples: when a few
// measurements arrive after the others were deleted, they must not take the place of the whole hour.
func countUsageHours(ctx context.Context, from, to time.Time, sources ...usageSource) error {
	if oldest := time.Now().AddDate(0, -UsageHoursMonths, 0); from.Before(oldest) {
		from = oldest
	}
	for hour := from.Truncate(time.Hour); hour.Before(to); hour = hour.Add(time.Hour) {
		if err := ctx.Err(); err != nil {
			return err
		}
		began := time.Now()
		var hours []usageHour
		for _, source := range sources {
			if err := source(ctx, hour, hour.Add(time.Hour), func(h usageHour) { hours = append(hours, h) }); err != nil {
				return err
			}
		}
		if len(hours) > 0 {
			if err := Transaction(func(tx *sql.Tx) error { return storeUsageHours(tx, hour, hours) }); err != nil {
				return err
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Since(began)):
		}
	}
	return nil
}

func storeUsageHours(tx *sql.Tx, hour time.Time, hours []usageHour) error {
	const key = ` WHERE target_kind = ?1 AND target_id = ?2 AND name = ?3 AND metric = ?4 AND part = ?5`
	series, err := tx.Prepare(`INSERT INTO hour_series (target_kind, target_id, name, metric, part) SELECT ?1, ?2, ?3, ?4, ?5
		WHERE NOT EXISTS (SELECT 1 FROM hour_series` + key + `)`)
	if err != nil {
		return err
	}
	defer series.Close()
	row, err := tx.Prepare(`INSERT INTO hour_values (series_id, hour, samples, average, highest)
		SELECT id, ?6, ?7, ?8, ?9 FROM hour_series` + key + `
		ON CONFLICT DO UPDATE SET samples = excluded.samples, average = excluded.average, highest = excluded.highest
			WHERE excluded.samples >= samples`)
	if err != nil {
		return err
	}
	defer row.Close()
	for _, h := range hours {
		if _, err := series.Exec(h.kind, h.target, h.name, h.metric, h.part); err != nil {
			return err
		}
		if _, err := row.Exec(h.kind, h.target, h.name, h.metric, h.part, hour.Unix(), h.samples, h.average, h.highest); err != nil {
			return err
		}
	}
	return nil
}

// A Docker Collector that was removed leaves its measurements until they are due. They are not counted again.
const usageOfRemoved = `(SELECT id FROM agents WHERE status = 'inactive')`

func hostUsage(ctx context.Context, from, to time.Time, add func(usageHour)) error {
	// Stored in local time and compared as text. The + keeps the time index in use.
	rows, err := Reader.QueryContext(ctx, `SELECT host_id, COUNT(*), AVG(cpu_usage), MAX(cpu_usage), AVG(mem_usage), MAX(mem_usage),
			AVG(disk_usage), MAX(disk_usage), COUNT(net_in), AVG(net_in), MAX(net_in), COUNT(net_out), AVG(net_out), MAX(net_out)
		FROM system_metrics WHERE created_at >= ? AND created_at < ? AND host_id NOT IN `+usageOfRemoved+`
		GROUP BY +host_id`, from.Local(), to.Local())
	if err != nil {
		return err
	}
	var hosts []string
	for rows.Next() {
		metrics := []usageHour{{metric: usageCPU}, {metric: usageMemory}, {metric: usageDisk}, {metric: usageNetIn}, {metric: usageNetOut}}
		var host string
		var samples int64
		var in, out [2]sql.NullFloat64
		if err := rows.Scan(&host, &samples, &metrics[0].average, &metrics[0].highest, &metrics[1].average, &metrics[1].highest,
			&metrics[2].average, &metrics[2].highest, &metrics[3].samples, &in[0], &in[1], &metrics[4].samples, &out[0], &out[1]); err != nil {
			rows.Close()
			return err
		}
		metrics[0].samples, metrics[1].samples, metrics[2].samples = samples, samples, samples
		metrics[3].average, metrics[3].highest = in[0].Float64, in[1].Float64
		metrics[4].average, metrics[4].highest = out[0].Float64, out[1].Float64
		for _, h := range metrics {
			if h.samples > 0 {
				h.kind, h.target = hoursOfServer, host
				add(h)
			}
		}
		hosts = append(hosts, host)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, host := range hosts {
		rows, err := Reader.QueryContext(ctx, `SELECT mount, COUNT(*), AVG(MIN(100.0, 100.0 * used / size)), MAX(MIN(100.0, 100.0 * used / size))
			FROM disk_usage WHERE host_id = ? AND at >= ? AND at < ? AND size > 0 GROUP BY mount`, host, from.Unix(), to.Unix())
		if err != nil {
			return err
		}
		for rows.Next() {
			h := usageHour{kind: hoursOfServer, target: host, metric: usageMount}
			if err := rows.Scan(&h.part, &h.samples, &h.average, &h.highest); err != nil {
				rows.Close()
				return err
			}
			add(h)
		}
		if err := rows.Close(); err != nil {
			return err
		}
		if err := rows.Err(); err != nil {
			return err
		}
	}
	return nil
}

func containerUsage(ctx context.Context, from, to time.Time, add func(usageHour)) error {
	rows, err := Reader.QueryContext(ctx, `SELECT s.agent_id, s.service_name, s.metric_name, COUNT(*), AVG(p.value), MAX(p.value)
		FROM otel_metric_series s CROSS JOIN otel_metric_points p ON p.series_id = s.id AND p.at >= ? AND p.at < ?
		WHERE s.agent_id != '' AND s.metric_name IN (?, ?) AND s.agent_id NOT IN `+usageOfRemoved+`
		GROUP BY 1, 2, 3`, from.UnixNano(), to.UnixNano(), containerCPU, containerMemory)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		h := usageHour{kind: hoursOfContainer, metric: usageCPU}
		var metric string
		if err := rows.Scan(&h.target, &h.name, &metric, &h.samples, &h.average, &h.highest); err != nil {
			return err
		}
		if metric == containerMemory {
			h.metric = usageMemory
		}
		add(h)
	}
	return rows.Err()
}

// firstDBUsage and dbUsage are of the databases that are watched.
func firstDBUsage(ctx context.Context) (at time.Time, err error) {
	var first sql.NullInt64
	err = Reader.QueryRowContext(ctx, `SELECT MIN((SELECT at FROM db_samples WHERE db = num ORDER BY at LIMIT 1)) FROM db_instances`).Scan(&first)
	if first.Valid {
		at = time.UnixMilli(first.Int64)
	}
	return at, err
}

func dbUsage(ctx context.Context, from, to time.Time, add func(usageHour)) error {
	list, err := dbInstances(Reader, ``)
	if err != nil {
		return err
	}
	for _, d := range list {
		if err := ctx.Err(); err != nil {
			return err
		}
		samples, err := dbSamples(d.Num, from.Add(-dbSampleBefore), to)
		if err != nil {
			return err
		}
		metrics := []usageHour{{metric: usageQueries}, {metric: usageResponse}, {metric: usageConnections}, {metric: usageSize}}
		for _, p := range dbstatus.Since(dbstatus.Trends(samples), from) {
			for i, v := range []*float64{p.QueriesPerSecond, p.ResponseMs, p.Connections, p.SizeBytes} {
				if v == nil {
					continue
				}
				h, weight := &metrics[i], int64(1)
				if metrics[i].metric == usageResponse && p.QueriesPerSecond != nil {
					weight = max(1, int64(*p.QueriesPerSecond*60)) // a busy minute counts for more, as in the average of all queries
				}
				h.samples += weight
				h.average += *v * float64(weight)
				h.highest = max(h.highest, *v)
			}
		}
		for _, h := range metrics {
			if h.samples > 0 {
				h.kind, h.target, h.average = hoursOfDB, d.ID, h.average/float64(h.samples)
				add(h)
			}
		}
	}
	return nil
}

// deleteUsageHoursTx forgets a server and its containers. Their hours, which can be half a million, are
// left to DeleteUsageHours.
func deleteUsageHoursTx(tx *sql.Tx, hostID string) error {
	_, err := tx.Exec(`DELETE FROM hour_series WHERE target_id = ? AND target_kind IN (?, ?)`, hostID, hoursOfServer, hoursOfContainer)
	return err
}

// DeleteUsageHours deletes the hours before cutoff and all of a target that is gone.
func DeleteUsageHours(ctx context.Context, cutoff time.Time) (int64, error) {
	// A database goes with its server, without a word to this file.
	if _, err := DB.ExecContext(ctx, `DELETE FROM hour_series WHERE target_kind = ? AND target_id NOT IN (SELECT id FROM db_instances)`, hoursOfDB); err != nil {
		return 0, err
	}
	var series int64
	return deletePaced(ctx, func(tx *sql.Tx) (int64, bool, error) {
		for range retentionScan {
			if err := tx.QueryRow(`SELECT series_id FROM hour_values WHERE series_id >= ? ORDER BY series_id LIMIT 1`, series).Scan(&series); err == sql.ErrNoRows {
				_, err := tx.Exec(`DELETE FROM hour_series WHERE NOT EXISTS (SELECT 1 FROM hour_values WHERE series_id = id)`)
				return 0, true, err
			} else if err != nil {
				return 0, false, err
			}
			result, err := tx.Exec(`DELETE FROM hour_values WHERE series_id = ?1 AND hour IN (SELECT hour FROM hour_values WHERE series_id = ?1
				AND (hour < ?2 OR NOT EXISTS (SELECT 1 FROM hour_series WHERE id = ?1)) ORDER BY hour LIMIT ?3)`, series, cutoff.Unix(), retentionScan)
			if err != nil {
				return 0, false, err
			}
			if n, err := result.RowsAffected(); err != nil || n > 0 {
				return n, false, err // the same series again
			}
			series++
		}
		return 0, false, nil
	})
}

// UsageStep is a stretch of a long chart: the average and the highest of what was measured in it.
type UsageStep struct {
	At           time.Time
	Average, Max float64
}

// usageLine is one line of a long chart.
type usageLine struct {
	steps   []UsageStep
	summary *UsageSummary
}

type usageKind struct{ metric, part string }

// usageHours reads the lines of a target in steps of whole hours. The steps
// are cut at midnight of the server's zone. Averages are weighted by the number of measurements.
func usageHours(kind, target, name string, from, to time.Time, step time.Duration, decimals func(metric string) int) (map[usageKind]usageLine, error) {
	_, offset := to.Local().Zone()
	rows, err := Reader.Query(`SELECT s.metric, s.part, (h.hour + ?1) / ?2 * ?2 - ?1 AS step, SUM(h.samples), SUM(h.average * h.samples), MAX(h.highest)
		FROM hour_series s CROSS JOIN hour_values h ON h.series_id = s.id AND h.hour >= ?3 AND h.hour <= ?4
		WHERE s.target_kind = ?5 AND s.target_id = ?6 AND s.name = ?7 GROUP BY s.id, step ORDER BY s.id, step`,
		offset, int64(step/time.Second), from.Truncate(time.Hour).Unix(), to.Unix(), kind, target, name)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	lines, totals := map[usageKind]usageLine{}, map[usageKind]usageTotal{}
	for rows.Next() {
		var key usageKind
		var at, samples int64
		var sum, highest float64
		if err := rows.Scan(&key.metric, &key.part, &at, &samples, &sum, &highest); err != nil {
			return nil, err
		}
		total := totals[key]
		if total.n == 0 || highest > total.max {
			total.max = highest
		}
		total.sum, total.n = total.sum+sum, total.n+int(samples)
		totals[key] = total
		line, digits := lines[key], decimals(key.metric)
		line.steps = append(line.steps, UsageStep{At: time.Unix(max(at, from.Unix()), 0).UTC(),
			Average: roundTo(sum/float64(samples), digits), Max: roundTo(highest, digits)})
		line.summary = total.summary(digits)
		lines[key] = line
	}
	return lines, rows.Err()
}
