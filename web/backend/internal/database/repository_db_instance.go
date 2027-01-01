package database

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/dbstatus"
	"github.com/aiturn/everyup/internal/inventory"
	"github.com/aiturn/everyup/internal/models"
)

const (
	// dbSilentAfter is when a database counts as stopped: its collector measures every 30 seconds.
	dbSilentAfter = 3 * time.Minute
	// dbBlockFresh is how long after it was last seen a block counts as still there. Only blocks are sent, so
	// nothing says that one is over.
	dbBlockFresh = 90 * time.Second
	// dbStatsKept is how long query statistics stay as they arrived. A window that starts earlier is made of
	// slots.
	dbStatsKept = 24 * time.Hour
	dbSlot      = 30 * time.Minute // the shortest step of a chart over more than a day
	// What a database may keep one by one. The rest is added up in query 0, so the totals stay right.
	dbQueryKinds     = 2000
	dbSlotQueryKinds = 150
	dbBlocksKept     = 1000
	// A command's counters are read this often at most.
	dbOperationEvery = 55 * time.Second

	dbTooManyPercent = 80
	dbBlockedTooLong = 30 * time.Second
	dbReplicaTooLate = 60 * time.Second
	// A query that is first seen this soon after the first of all was there before.
	dbFirstQueries = 10 * time.Minute

	// A rate needs the sample before it.
	dbSampleBefore = 2 * time.Minute

	dbNowWithin = 15 * time.Minute // the size is measured less often than the rest
)

// DBInstanceRepository stores the databases that are watched, and what arrives about them.
type DBInstanceRepository struct{}

func NewDBInstanceRepository() *DBInstanceRepository { return &DBInstanceRepository{} }

// dbInstance is a stored database with what only the server uses.
type dbInstance struct {
	models.DBInstance
	Num          int64
	version      string
	sender       string
	lastAt       time.Time // zero: nothing arrived yet
	queriesAt    time.Time
	collectorRun string
	problem      string
}

// serverOS reads it from the list of programs that the server's collector sends.
const serverOS = `COALESCE((SELECT CASE WHEN i.name LIKE 'Windows%' THEN 'windows' ELSE 'linux' END FROM hosts h
	JOIN inventory_items i ON i.source = 'infra:' || h.id AND i.kind = 'os' WHERE h.server_id = db_instances.server_id LIMIT 1), '')`

func dbInstances(db interface {
	Query(string, ...any) (*sql.Rows, error)
}, where string, args ...any) ([]dbInstance, error) {
	rows, err := db.Query(`SELECT num, id, server_id, kind, name, address, container, created_at, updated_at, version, sender, last_at, queries_at, collector_run, problem, `+serverOS+`
		FROM db_instances `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []dbInstance
	for rows.Next() {
		var d dbInstance
		var last, queries int64
		if err := rows.Scan(&d.Num, &d.ID, &d.ServerID, &d.Kind, &d.Name, &d.Address, &d.Container, &d.CreatedAt, &d.UpdatedAt,
			&d.version, &d.sender, &last, &queries, &d.collectorRun, &d.problem, &d.OS); err != nil {
			return nil, err
		}
		if last > 0 {
			d.lastAt = time.Unix(last, 0).UTC()
		}
		if queries > 0 {
			d.queriesAt = time.Unix(queries, 0).UTC()
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (r *DBInstanceRepository) one(id string) (*dbInstance, error) {
	list, err := dbInstances(DB, `WHERE id = ?`, id)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

// GetByID returns nil when there is no such database.
func (r *DBInstanceRepository) GetByID(id string) (*models.DBInstance, error) {
	d, err := r.one(id)
	if err != nil || d == nil {
		return nil, err
	}
	return &d.DBInstance, nil
}

// ByServer returns a server's databases, or all of them without one.
func (r *DBInstanceRepository) ByServer(serverID string) ([]models.DBInstance, error) {
	list, err := dbInstances(DB, `WHERE ? IN ('', server_id) ORDER BY name COLLATE NOCASE, num`, serverID)
	out := make([]models.DBInstance, len(list))
	for i := range list {
		out[i] = list[i].DBInstance
	}
	return out, err
}

func (r *DBInstanceRepository) Create(d *models.DBInstance) error {
	_, err := DB.Exec(`INSERT INTO db_instances (id, server_id, kind, name, address, container, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		d.ID, d.ServerID, d.Kind, d.Name, d.Address, d.Container, d.CreatedAt.UTC(), d.UpdatedAt.UTC())
	if err != nil && strings.Contains(err.Error(), "FOREIGN KEY") {
		return ErrServerMissing
	}
	if err != nil {
		return err
	}
	return DB.QueryRow(`SELECT `+serverOS+` FROM db_instances WHERE id = ?`, d.ID).Scan(&d.OS)
}

func (r *DBInstanceRepository) Update(d *models.DBInstance) error {
	_, err := DB.Exec(`UPDATE db_instances SET name = ?, address = ?, updated_at = ? WHERE id = ?`, d.Name, d.Address, d.UpdatedAt.UTC(), d.ID)
	return err
}

// Delete removes the database with everything that was collected of it and the rules about it alone.
func (r *DBInstanceRepository) Delete(ctx context.Context, id string) error {
	d, err := r.one(id)
	if err != nil || d == nil {
		return err
	}
	// The rows first and in parts: in one transaction they would hold up what arrives in the meantime.
	if _, err := r.deleteRows(ctx, 1, d.Num, time.Now().Add(24*time.Hour), time.Now().Add(24*time.Hour)); err != nil {
		return err
	}
	return Transaction(func(tx *sql.Tx) error {
		// alert_rules.service_id has no foreign key.
		if _, err := tx.Exec(`DELETE FROM alert_rules WHERE service_id = ? AND metric = ?`, id, models.AlertMetricDBAttention); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM db_instances WHERE id = ?`, id)
		return err
	})
}

// deleteRows deletes a database's statistics before the two times, and rests rest times as long as it works.
func (r *DBInstanceRepository) deleteRows(ctx context.Context, rest time.Duration, num int64, before, statsBefore time.Time) (total int64, err error) {
	for _, t := range []struct {
		table  string
		before int64
	}{{"db_samples", before.UnixMilli()}, {"db_query_stats", statsBefore.Unix()}, {"db_query_slots", before.Unix()}} {
		n, err := pace(ctx, rest, func(tx *sql.Tx) (int64, bool, error) {
			until := t.before
			err := tx.QueryRow(`SELECT at FROM `+t.table+` WHERE db = ? AND at < ? ORDER BY at LIMIT 1 OFFSET 1000`, num, t.before).Scan(&until)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return 0, false, err
			}
			if until < t.before {
				until++
			}
			result, err := tx.Exec(`DELETE FROM `+t.table+` WHERE db = ? AND at < ?`, num, until)
			if err != nil {
				return 0, false, err
			}
			n, err := result.RowsAffected()
			return n, until == t.before, err
		})
		total += n
		if err != nil {
			return total, err
		}
	}
	return total, nil
}

// DeleteBefore deletes what was measured before cutoff, in whole hours and after those were counted, and the
// statistics that are kept in slots as well.
func (r *DBInstanceRepository) DeleteBefore(ctx context.Context, cutoff time.Time) (total int64, err error) {
	cutoff = cutoff.Truncate(time.Hour)
	if err := countDueUsage(ctx, cutoff, firstDBUsage, dbUsage); err != nil {
		return 0, err
	}
	list, err := dbInstances(DB, ``)
	if err != nil {
		return 0, err
	}
	for _, d := range list {
		n, err := r.deleteRows(ctx, retentionRest, d.Num, cutoff, time.Now().Add(-dbStatsKept-dbSlot))
		total += n
		if err != nil {
			return total, err
		}
		for _, statement := range []string{
			`DELETE FROM db_blocks WHERE db = ? AND last_at < ?`,
			`DELETE FROM db_queries WHERE db = ? AND seen_at < ?`,
		} {
			if _, err := DB.ExecContext(ctx, statement, d.Num, cutoff.Unix()); err != nil {
				return total, err
			}
		}
		if _, err := DB.ExecContext(ctx, `DELETE FROM db_blocks WHERE db = ? AND id <= (SELECT id FROM db_blocks WHERE db = ? ORDER BY id DESC LIMIT 1 OFFSET ?)`,
			d.Num, d.Num, dbBlocksKept); err != nil {
			return total, err
		}
	}
	return total, nil
}

// ── What arrives ─────────────────────────────────────────────────────────────

// DBReport is one export of a database's collector.
type DBReport struct {
	Sender  string // the id of the connection whose key it used
	Kind    string // as the receiver names it, "" when it does not
	Version string
	Run     string // of the collector, see dbstatus.RunAttribute
	Points  []dbstatus.Point
	Events  []dbstatus.Event
}

// SyncCollector keeps what a Docker Collector says about the databases it reads, and returns the ids of those
// that its server still has, so that it forgets the others.
func (r *DBInstanceRepository) SyncCollector(agentID string, problems map[string]string) ([]string, error) {
	server, err := r.SenderServer(agentID, "")
	if err != nil || server == "" {
		return nil, err
	}
	list, err := dbInstances(DB, `WHERE server_id = ?`, server)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(list))
	for i, d := range list {
		ids[i] = d.ID
		if problem, known := problems[d.ID]; known && problem != d.problem {
			if _, err := DB.Exec(`UPDATE db_instances SET problem = ? WHERE num = ?`, problem, d.Num); err != nil {
				return nil, err
			}
		}
	}
	return ids, nil
}

var ErrDBMissing = errors.New("database not found")

// Store keeps what the report says about the database.
func (r *DBInstanceRepository) Store(id string, report *DBReport) error {
	now := time.Now()
	return Transaction(func(tx *sql.Tx) error {
		list, err := dbInstances(tx, `WHERE id = ?`, id)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return ErrDBMissing
		}
		d := &list[0]
		// MySQL and MariaDB are told apart by the server itself, whatever was chosen when it was added.
		if dbstatus.SameFamily(report.Kind, d.Kind) {
			d.Kind = report.Kind
		}
		samples, operations := dbstatus.Read(d.Kind, report.Points)
		if len(samples) > 0 {
			d.lastAt = now
			if err := storeDBSamples(tx, d.Num, samples); err != nil {
				return err
			}
		}
		if len(operations) > 0 {
			stats, err := operationStats(tx, d.Num, operations, report.Points[len(report.Points)-1].At)
			if err != nil {
				return err
			}
			if err := storeDBQueries(tx, d.Num, stats, now); err != nil {
				return err
			}
		}
		if stats := dbstatus.ReadQueries(d.Kind, report.Events); len(stats) > 0 {
			first := false
			if dbstatus.CumulativeFirst(d.Kind) {
				// Without the run's id, as on Windows, a pause or the database's own counter says that the collector is new.
				first = d.queriesAt.IsZero() || report.Run != d.collectorRun || report.Run == "" && now.Sub(d.queriesAt) > 5*time.Minute
				if !first && report.Run == "" {
					ran, err := queriesSince(tx, d.Num, d.queriesAt)
					if err != nil {
						return err
					}
					first = dbstatus.SinceTheStart(stats, ran)
				}
			}
			d.queriesAt, d.collectorRun = now, report.Run
			if !first {
				if err := storeDBQueries(tx, d.Num, stats, now); err != nil {
					return err
				}
			}
		}
		for _, block := range dbstatus.ReadBlocks(d.Kind, report.Events) {
			if err := storeDBBlock(tx, d.Num, block); err != nil {
				return err
			}
		}
		_, err = tx.Exec(`UPDATE db_instances SET kind = ?, version = COALESCE(NULLIF(?, ''), version), sender = ?, last_at = ?, queries_at = ?, collector_run = ? WHERE num = ?`,
			d.Kind, report.Version, report.Sender, max(d.lastAt.Unix(), 0), max(d.queriesAt.Unix(), 0), d.collectorRun, d.Num)
		return err
	})
}

// queriesSince is how far the database's counter of queries went on since then. nil: not known.
func queriesSince(tx *sql.Tx, num int64, since time.Time) (ran *float64, err error) {
	return ran, tx.QueryRow(`SELECT (SELECT queries FROM db_samples WHERE db = ? AND queries IS NOT NULL ORDER BY at DESC LIMIT 1) -
		(SELECT queries FROM db_samples WHERE db = ? AND queries IS NOT NULL AND at <= ? ORDER BY at DESC LIMIT 1)`, num, num, since.UnixMilli()).Scan(&ran)
}

var dbSampleUpsert = func() string {
	set := make([]string, len(dbstatus.Columns))
	for i, column := range dbstatus.Columns {
		set[i] = column + " = COALESCE(excluded." + column + ", " + column + ")"
	}
	return `INSERT INTO db_samples (db, at, ` + strings.Join(dbstatus.Columns[:], ", ") + `) VALUES (?, ?` + strings.Repeat(", ?", len(dbstatus.Columns)) + `)
		ON CONFLICT(db, at) DO UPDATE SET ` + strings.Join(set, ", ")
}()

// storeDBSamples adds the values to the row of the same round, which two receivers fill in two requests.
func storeDBSamples(tx *sql.Tx, num int64, samples []dbstatus.Sample) error {
	for _, s := range samples {
		at, within := s.At.UnixMilli(), dbstatus.JoinWithin.Milliseconds()
		if err := tx.QueryRow(`SELECT at FROM db_samples WHERE db = ? AND at > ? AND at < ? ORDER BY ABS(at - ?) LIMIT 1`, num, at-within, at+within, at).
			Scan(&at); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		args := []any{num, at}
		for _, v := range s.V {
			args = append(args, v)
		}
		if _, err := tx.Exec(dbSampleUpsert, args...); err != nil {
			return err
		}
	}
	return nil
}

// operationStats is what ran since the last reading of the counters, which it replaces. After a restart or a
// long pause there is nothing to compare with.
func operationStats(tx *sql.Tx, num int64, operations []dbstatus.Operation, at time.Time) (stats []dbstatus.QueryStat, err error) {
	for _, o := range operations {
		var seen int64
		var calls, ms float64
		err := tx.QueryRow(`SELECT seen_at, calls, ms FROM db_queries WHERE db = ? AND key = ? AND database = ''`, num, o.Name).Scan(&seen, &calls, &ms)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		since := at.Sub(time.Unix(seen, 0))
		if err == nil && since < dbOperationEvery {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO db_queries (db, key, database, text, first_at, seen_at, calls, ms) VALUES (?, ?, '', ?, ?, ?, ?, ?)
			ON CONFLICT(db, key, database) DO UPDATE SET seen_at = excluded.seen_at, calls = excluded.calls, ms = excluded.ms`,
			num, o.Name, o.Name, at.Unix(), at.Unix(), o.Calls, o.Ms); err != nil {
			return nil, err
		}
		if err == nil && since <= 10*time.Minute && o.Calls > calls && o.Ms >= ms {
			stats = append(stats, dbstatus.QueryStat{At: at, Key: o.Name, Text: o.Name, Calls: int64(o.Calls - calls), Ms: o.Ms - ms})
		}
	}
	return stats, nil
}

// storeDBQueries keeps the statistics as they are and adds them to their slots. What was sent twice counts once.
func storeDBQueries(tx *sql.Tx, num int64, stats []dbstatus.QueryStat, now time.Time) error {
	var kinds int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM db_queries WHERE db = ?`, num).Scan(&kinds); err != nil {
		return err
	}
	type key struct{ at, query int64 }
	rows := map[key]*dbstatus.QueryStat{}
	var order []key
	put := func(k key, s dbstatus.QueryStat) {
		if sum := rows[k]; sum != nil {
			sum.Calls, sum.Ms, sum.Examined, sum.Returned, sum.Bytes = sum.Calls+s.Calls, sum.Ms+s.Ms, nil, nil, nil
			return
		}
		rows[k], order = &s, append(order, k)
	}
	for _, s := range stats {
		var id, seen int64
		err := tx.QueryRow(`SELECT id, seen_at FROM db_queries WHERE db = ? AND key = ? AND database = ?`, num, s.Key, s.Database).Scan(&id, &seen)
		switch {
		case errors.Is(err, sql.ErrNoRows) && kinds < dbQueryKinds:
			result, err := tx.Exec(`INSERT INTO db_queries (db, key, database, text, first_at, seen_at) VALUES (?, ?, ?, ?, ?, ?)`, num, s.Key, s.Database, s.Text, s.At.Unix(), now.Unix())
			if err != nil {
				return err
			}
			if id, err = result.LastInsertId(); err != nil {
				return err
			}
			kinds++
		case errors.Is(err, sql.ErrNoRows): // id 0
		case err != nil:
			return err
		case now.Unix()-seen > 3600:
			if _, err := tx.Exec(`UPDATE db_queries SET seen_at = ? WHERE id = ?`, now.Unix(), id); err != nil {
				return err
			}
		}
		put(key{s.At.Unix(), id}, s)
	}
	inSlot := map[int64]map[int64]bool{}
	for _, k := range order {
		s := rows[k]
		result, err := tx.Exec(`INSERT OR IGNORE INTO db_query_stats VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, num, k.at, k.query, s.Calls, s.Ms, s.Examined, s.Returned, s.Bytes)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n == 0 {
			if err != nil {
				return err
			}
			continue
		}
		slot, query := time.Unix(k.at, 0).Truncate(dbSlot).Unix(), k.query
		if inSlot[slot] == nil {
			ids, err := queryIDs(tx, num, slot)
			if err != nil {
				return err
			}
			inSlot[slot] = ids
		}
		if !inSlot[slot][query] && len(inSlot[slot]) >= dbSlotQueryKinds {
			query = 0
		}
		inSlot[slot][query] = true
		if _, err := tx.Exec(`INSERT INTO db_query_slots VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(db, at, query) DO UPDATE SET
			calls = calls + excluded.calls, ms = ms + excluded.ms, examined = examined + excluded.examined, returned = returned + excluded.returned,
			bytes = bytes + excluded.bytes`, num, slot, query, s.Calls, s.Ms, s.Examined, s.Returned, s.Bytes); err != nil {
			return err
		}
	}
	return nil
}

func queryIDs(tx *sql.Tx, num, slot int64) (map[int64]bool, error) {
	rows, err := tx.Query(`SELECT query FROM db_query_slots WHERE db = ? AND at = ?`, num, slot)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids[id] = true
	}
	return ids, rows.Err()
}

// storeDBBlock continues the block of the same session, or starts one.
func storeDBBlock(tx *sql.Tx, num int64, block dbstatus.Block) error {
	detail, err := json.Marshal(block)
	if err != nil {
		return err
	}
	at := block.At.Unix()
	result, err := tx.Exec(`UPDATE db_blocks SET last_at = MAX(last_at, ?), seconds = MAX(seconds, ?), detail = ? WHERE db = ? AND session = ? AND last_at >= ? AND started_at <= ?`,
		at, block.Seconds, string(detail), num, block.Blocker.ID, at-int64(dbBlockFresh.Seconds()), at)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n > 0 {
		return err
	}
	_, err = tx.Exec(`INSERT INTO db_blocks (db, session, started_at, last_at, seconds, detail) VALUES (?, ?, ?, ?, ?, ?)`,
		num, block.Blocker.ID, at-int64(block.Seconds), at, block.Seconds, string(detail))
	return err
}

// SenderServer returns the server that a Docker Collector's or an infrastructure connection's key belongs to.
func (r *DBInstanceRepository) SenderServer(agentID, infrastructureID string) (serverID string, err error) {
	err = DB.QueryRow(`SELECT COALESCE((SELECT server_id FROM agents WHERE id = ?), (SELECT server_id FROM hosts WHERE id = ?), '')`, agentID, infrastructureID).Scan(&serverID)
	return serverID, err
}

// ── What the screens ask ─────────────────────────────────────────────────────

func dbSamples(num int64, from, to time.Time) ([]dbstatus.Sample, error) {
	rows, err := Reader.Query(`SELECT at, `+strings.Join(dbstatus.Columns[:], ", ")+` FROM db_samples WHERE db = ? AND at >= ? AND at < ? ORDER BY at`,
		num, from.UnixMilli(), to.UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []dbstatus.Sample
	var at int64
	var values [dbstatus.ValueCount]sql.NullFloat64
	into := []any{&at}
	for i := range values {
		into = append(into, &values[i])
	}
	for rows.Next() {
		if err := rows.Scan(into...); err != nil {
			return nil, err
		}
		s := dbstatus.Sample{At: time.UnixMilli(at).UTC()}
		for i := range values {
			if values[i].Valid {
				v := values[i].Float64
				s.V[i] = &v
			}
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// Trends returns the database's values from from to to, in steps that keep the lowest and the highest.
func (r *DBInstanceRepository) Trends(id string, from, to time.Time, step time.Duration) ([]dbstatus.Trend, error) {
	d, err := r.one(id)
	if err != nil || d == nil {
		return nil, cmp.Or(err, ErrDBMissing)
	}
	// The first point needs a sample before it. Two weeks are 40,000 rows, which are read in parts.
	parts := make([][]dbstatus.Sample, 1+min(int(to.Sub(from)/(4*24*time.Hour)), 3))
	part := to.Sub(from) / time.Duration(len(parts))
	if err := InParallel(len(parts), func(i int) (err error) {
		begin, end := from.Add(time.Duration(i)*part), from.Add(time.Duration(i+1)*part)
		if i == 0 {
			begin = begin.Add(-dbSampleBefore)
		}
		if i == len(parts)-1 {
			end = to
		}
		parts[i], err = dbSamples(d.Num, begin, end)
		return err
	}); err != nil {
		return nil, err
	}
	points := dbstatus.Since(dbstatus.Trends(slices.Concat(parts...)), from)
	points = thinRows(points, step, func(p *dbstatus.Trend) time.Time { return p.At },
		func(p *dbstatus.Trend) *float64 { return p.QueriesPerSecond },
		func(p *dbstatus.Trend) *float64 { return p.ResponseMs },
		func(p *dbstatus.Trend) *float64 { return p.Connections },
		func(p *dbstatus.Trend) *float64 { return p.ReplicationLagSeconds },
		func(p *dbstatus.Trend) *float64 { return p.DiskReadPerSecond },
		func(p *dbstatus.Trend) *float64 { return p.BlockedSessions })
	dbstatus.CountEvents(points)
	return points, nil
}

// LongTrends is Trends from the hours that outlive the samples. A point has the average and the highest of its
// step, and only the values that are kept that long.
func (r *DBInstanceRepository) LongTrends(id string, from, to time.Time, step time.Duration) ([]dbstatus.Trend, error) {
	if d, err := r.one(id); err != nil || d == nil {
		return nil, cmp.Or(err, ErrDBMissing)
	}
	lines, err := usageHours(hoursOfDB, id, "", from, to, step, func(string) int { return 3 })
	if err != nil {
		return nil, err
	}
	byTime := map[time.Time]*dbstatus.Trend{}
	for key, line := range lines {
		for _, step := range line.steps {
			p := byTime[step.At]
			if p == nil {
				p = &dbstatus.Trend{At: step.At, Max: &dbstatus.TrendMax{}}
				byTime[step.At] = p
			}
			switch key.metric {
			case usageQueries:
				p.QueriesPerSecond, p.Max.QueriesPerSecond = &step.Average, &step.Max
			case usageResponse:
				p.ResponseMs, p.Max.ResponseMs = &step.Average, &step.Max
			case usageConnections:
				p.Connections, p.Max.Connections = &step.Average, &step.Max
			case usageSize:
				p.SizeBytes, p.Max.SizeBytes = &step.Average, &step.Max
			}
		}
	}
	points := make([]dbstatus.Trend, 0, len(byTime))
	for _, p := range byTime {
		points = append(points, *p)
	}
	slices.SortFunc(points, func(a, b dbstatus.Trend) int { return a.At.Compare(b.At) })
	return points, nil
}

// Queries returns the queries that ran from from to to, sorted by "time", "avg" or "calls". With query it is only that one.
func (r *DBInstanceRepository) Queries(id string, from, to time.Time, step time.Duration, sort string, limit int, query int64) (*models.DBQueryList, error) {
	d, err := r.one(id)
	if err != nil || d == nil {
		return nil, cmp.Or(err, ErrDBMissing)
	}
	table := "db_query_stats"
	if time.Since(from) > dbStatsKept+dbSlot/2 {
		table, from, step = "db_query_slots", from.Truncate(dbSlot), max(step, dbSlot)
	}
	list := &models.DBQueryList{StepSeconds: int(step / time.Second), Queries: []models.DBQuery{}}

	var first sql.NullInt64
	if err := Reader.QueryRow(`SELECT MIN(at) FROM `+table+` WHERE db = ? AND at >= ? AND at < ?`, d.Num, from.Unix(), to.Unix()).Scan(&first); err != nil || !first.Valid {
		return list, err
	}
	// A database that was added an hour ago did not run its queries over the whole day.
	seconds := min(to.Sub(from), max(to.Sub(time.Unix(first.Int64, 0))+time.Minute, time.Minute)).Seconds()

	where, args := ` WHERE db = ? AND at >= ? AND at < ?`, []any{d.Num, from.Unix(), to.Unix()}
	rows, err := Reader.Query(`SELECT query, SUM(calls), SUM(ms), SUM(examined), SUM(returned), SUM(bytes) FROM `+table+where+` GROUP BY query`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	all := 0.0
	var queries []models.DBQuery
	for rows.Next() {
		var q models.DBQuery
		var examined, returned, bytes sql.NullInt64
		if err := rows.Scan(&q.ID, &q.Calls, &q.TotalMs, &examined, &returned, &bytes); err != nil {
			return nil, err
		}
		all += q.TotalMs
		q.CallsPerSecond, q.AvgMs = float64(q.Calls)/seconds, q.TotalMs/float64(max(q.Calls, 1))
		q.RowsExamined, q.RowsReturned, q.BytesRead = perCall(examined, q.Calls), perCall(returned, q.Calls), perCall(bytes, q.Calls)
		q.Trend = []models.DBQueryPoint{}
		queries = append(queries, q)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range queries {
		if all > 0 {
			queries[i].SharePercent = 100 * queries[i].TotalMs / all
		}
	}
	if i := slices.IndexFunc(queries, func(q models.DBQuery) bool { return q.ID == 0 }); i >= 0 {
		other := queries[i]
		list.Other, queries = &other, slices.Delete(queries, i, i+1)
	}
	list.Total = len(queries)
	if query > 0 {
		queries = slices.DeleteFunc(queries, func(q models.DBQuery) bool { return q.ID != query })
	}
	slices.SortFunc(queries, func(a, b models.DBQuery) int {
		order := cmp.Compare(b.TotalMs, a.TotalMs)
		switch sort {
		case "avg":
			order = cmp.Compare(b.AvgMs, a.AvgMs)
		case "calls":
			order = cmp.Compare(b.Calls, a.Calls)
		}
		return cmp.Or(order, cmp.Compare(a.ID, b.ID))
	})
	list.Queries = append(list.Queries, queries[:min(limit, len(queries))]...)
	if len(list.Queries) == 0 {
		return list, nil
	}

	index := map[int64]*models.DBQuery{}
	ids := make([]any, len(list.Queries))
	for i := range list.Queries {
		q := &list.Queries[i]
		index[q.ID], ids[i] = q, q.ID
	}
	in := ` IN (?` + strings.Repeat(", ?", len(ids)-1) + `)`
	texts, err := Reader.Query(`SELECT id, database, text, first_at, (SELECT MIN(first_at) FROM db_queries WHERE db = ?) FROM db_queries WHERE id`+in, append([]any{d.Num}, ids...)...)
	if err != nil {
		return nil, err
	}
	defer texts.Close()
	for texts.Next() {
		var id, first, all int64
		var database, text string
		if err := texts.Scan(&id, &database, &text, &first, &all); err != nil {
			return nil, err
		}
		index[id].Database, index[id].Text = database, text
		if first-all > int64(dbFirstQueries.Seconds()) {
			at := time.Unix(first, 0).UTC()
			index[id].FirstSeenAt = &at
		}
	}
	if err := texts.Err(); err != nil {
		return nil, err
	}
	trend, err := Reader.Query(`SELECT query, at / ? * ?, SUM(calls), SUM(ms) FROM `+table+where+` AND query`+in+` GROUP BY 1, 2 ORDER BY 2`,
		append(append([]any{list.StepSeconds, list.StepSeconds}, args...), ids...)...)
	if err != nil {
		return nil, err
	}
	defer trend.Close()
	for trend.Next() {
		var id, at int64
		var p models.DBQueryPoint
		if err := trend.Scan(&id, &at, &p.Calls, &p.TotalMs); err != nil {
			return nil, err
		}
		p.At, p.CallsPerSecond, p.AvgMs = time.Unix(at, 0).UTC(), float64(p.Calls)/step.Seconds(), p.TotalMs/float64(max(p.Calls, 1))
		index[id].Trend = append(index[id].Trend, p)
	}
	return list, trend.Err()
}

func perCall(rows sql.NullInt64, calls int64) *float64 {
	if !rows.Valid || calls == 0 {
		return nil
	}
	n := float64(rows.Int64) / float64(calls)
	return &n
}

// Blocks returns the blocks that were there from from to to, the ones still there first.
func (r *DBInstanceRepository) Blocks(id string, from, to time.Time, limit int) ([]models.DBBlock, error) {
	d, err := r.one(id)
	if err != nil || d == nil {
		return nil, cmp.Or(err, ErrDBMissing)
	}
	return dbBlocks(d, from, to, limit)
}

func dbBlocks(d *dbInstance, from, to time.Time, limit int) ([]models.DBBlock, error) {
	rows, err := Reader.Query(`SELECT id, started_at, last_at, seconds, detail FROM db_blocks WHERE db = ? AND last_at >= ? AND started_at < ? ORDER BY last_at DESC, id DESC LIMIT ?`,
		d.Num, from.Unix(), to.Unix(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.DBBlock{}
	fresh := time.Now().Add(-dbBlockFresh)
	for rows.Next() {
		var b models.DBBlock
		var started, last int64
		var seconds float64
		var detail string
		if err := rows.Scan(&b.ID, &started, &last, &seconds, &detail); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(detail), &b.Block); err != nil {
			return nil, err
		}
		b.StartedAt, b.LastAt, b.Seconds = time.Unix(started, 0).UTC(), time.Unix(last, 0).UTC(), seconds
		b.Active = b.LastAt.After(fresh)
		out = append(out, b)
	}
	return out, rows.Err()
}

// Statuses returns the databases of a server, or all of them, with what is known about them now.
func (r *DBInstanceRepository) Statuses(serverID string) ([]models.DBStatus, error) {
	return r.statuses(`WHERE ? IN ('', server_id) ORDER BY name COLLATE NOCASE, num`, serverID)
}

// Status returns nil when there is no such database.
func (r *DBInstanceRepository) Status(id string) (*models.DBStatus, error) {
	list, err := r.statuses(`WHERE id = ?`, id)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

func (r *DBInstanceRepository) statuses(where string, args ...any) ([]models.DBStatus, error) {
	list, err := dbInstances(Reader, where, args...)
	if err != nil {
		return nil, err
	}
	out := make([]models.DBStatus, len(list))
	err = InParallel(len(list), func(i int) (err error) {
		out[i], err = dbStatus(&list[i], time.Now())
		return err
	})
	return out, err
}

func dbStatus(d *dbInstance, now time.Time) (models.DBStatus, error) {
	s := models.DBStatus{DBInstance: d.DBInstance, Status: models.DBWaiting, Version: d.version, Attention: []models.DBAttention{}, Missing: []models.DBMissing{}}
	if d.lastAt.IsZero() {
		if d.problem != "" { // it was connected, but never read since
			s.Attention = append(s.Attention, models.DBAttention{Reason: models.DBUnreachable, Problem: d.problem})
		}
		return s, nil
	}
	s.LastSeenAt = &d.lastAt
	if now.Sub(d.lastAt) > dbSilentAfter {
		s.Status = models.DBStopped
		var seen sql.NullTime
		if err := Reader.QueryRow(`SELECT last_seen_at FROM hosts WHERE id = ? UNION ALL SELECT last_seen_at FROM agents WHERE id = ? LIMIT 1`, d.sender, d.sender).
			Scan(&seen); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return s, err
		}
		attention := models.DBAttention{Reason: models.DBCollectorSilent, Since: s.LastSeenAt}
		if seen.Valid && now.Sub(seen.Time) <= dbSilentAfter {
			attention.Reason, attention.Problem = models.DBUnreachable, d.problem
		}
		s.Attention = append(s.Attention, attention)
		return s, nil
	}
	s.Status = models.DBCollecting
	samples, err := dbSamples(d.Num, now.Add(-dbNowWithin), now.Add(time.Minute))
	if err != nil {
		return s, err
	}
	s.Now = dbstatus.Latest(dbstatus.Trends(samples))
	if s.Now == nil {
		return s, nil
	}
	if size := s.Now.SizeBytes; size != nil {
		var at int64
		var before float64
		err := Reader.QueryRow(`SELECT at, size_bytes FROM db_samples WHERE db = ? AND at >= ? AND size_bytes IS NOT NULL ORDER BY at LIMIT 1`, d.Num, now.AddDate(0, 0, -7).UnixMilli()).Scan(&at, &before)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return s, err
		}
		if since := time.UnixMilli(at).UTC(); err == nil && now.Sub(since) >= time.Hour {
			s.SizeGrowth = &models.DBSizeGrowth{Bytes: *size - before, Since: since}
		}
	}
	blocks, err := dbBlocks(d, now.Add(-dbBlockFresh), now.Add(time.Minute), 100)
	if err != nil {
		return s, err
	}
	longest, waiting, blocker := 0.0, 0, ""
	var since time.Time
	for _, b := range blocks {
		waiting += b.WaiterCount
		if b.Seconds > longest {
			longest, since, blocker = b.Seconds, b.StartedAt, b.Blocker.User
		}
	}
	if longest > dbBlockedTooLong.Seconds() {
		s.Attention = append(s.Attention, models.DBAttention{Reason: models.DBBlockedQueries, Value: longest, Limit: dbBlockedTooLong.Seconds(), Count: waiting, Since: &since, Blocker: blocker})
	}
	if used, most := s.Now.Connections, s.Now.MaxConnections; used != nil && most != nil && *most > 0 && *used*100 >= *most*dbTooManyPercent {
		s.Attention = append(s.Attention, models.DBAttention{Reason: models.DBTooManyConnections, Value: *used, Limit: *most})
	}
	if s.Now.ReplicationStopped {
		s.Attention = append(s.Attention, models.DBAttention{Reason: models.DBReplicationStopped})
	} else if lag := s.Now.ReplicationLagSeconds; lag != nil && *lag >= dbReplicaTooLate.Seconds() {
		s.Attention = append(s.Attention, models.DBAttention{Reason: models.DBReplicationLag, Value: *lag, Limit: dbReplicaTooLate.Seconds()})
	}
	s.Missing = dbMissing(d, s.Now, samples)
	return s, nil
}

// dbMissing explains the values of the screen that are not there.
func dbMissing(d *dbInstance, now *dbstatus.Trend, samples []dbstatus.Sample) []models.DBMissing {
	out := []models.DBMissing{}
	latest := func(v dbstatus.Value) *float64 {
		for i := len(samples) - 1; i >= 0; i-- {
			if at := samples[i].V[v]; at != nil {
				return at
			}
		}
		return nil
	}
	// The setting itself where our SQL reads it, or what follows from it.
	kept, statistics := latest(dbstatus.QueryStats), ""
	off := kept != nil && *kept == 0
	switch d.Kind {
	case dbstatus.MySQL, dbstatus.MariaDB:
		ms := latest(dbstatus.ExecMs)
		if off || kept == nil && ms != nil && *ms == 0 {
			statistics = models.DBPerformanceSchemaOff
		}
	case dbstatus.PostgreSQL:
		if off || kept == nil && latest(dbstatus.Queries) == nil {
			statistics = models.DBPgStatStatementsOff
		}
	}
	for _, v := range []struct {
		name  string
		there bool
	}{
		{"queriesPerSecond", now.QueriesPerSecond != nil || latest(dbstatus.Queries) != nil}, // one sample has no rate yet
		{"responseMs", now.ResponseMs != nil || statistics == "" && latest(dbstatus.ExecMs) != nil},
		{"connections", now.Connections != nil}, {"maxConnections", now.MaxConnections != nil},
		{"activeConnections", now.ActiveConnections != nil}, {"diskReadBytesPerSecond", now.DiskReadPerSecond != nil || latest(dbstatus.DiskRead) != nil},
		{"queries", statistics == "" && (!d.queriesAt.IsZero() || latest(dbstatus.Queries) != nil && time.Since(d.CreatedAt) < 5*time.Minute)},
		{"cacheHitPercent", now.CacheHitPercent != nil || latest(dbstatus.CacheHits) != nil},
		{"sizeBytes", now.SizeBytes != nil}, {"deadlocks", latest(dbstatus.Deadlocks) != nil || latest(dbstatus.DeadlockRate) != nil},
		{"replicationLagSeconds", now.ReplicationLagSeconds != nil}, {"memoryBytes", now.MemoryBytes != nil},
		{"uptimeSeconds", now.UptimeSeconds != nil}, {"blocks", true},
	} {
		never := slices.Contains(dbstatus.NotProvided[d.Kind], v.name)
		if v.there && !never || v.name == "queries" && slices.Contains([]string{dbstatus.Redis, dbstatus.Elasticsearch, dbstatus.MongoDB}, d.Kind) { // commands, or only the slow ones
			continue
		}
		reason := models.DBNotReceived
		switch {
		case never:
			reason = models.DBNotProvided
		case v.name == "replicationLagSeconds":
			reason = models.DBNoReplication
		case statistics == models.DBPerformanceSchemaOff && (v.name == "responseMs" || v.name == "queries"),
			statistics == models.DBPgStatStatementsOff && (v.name == "responseMs" || v.name == "queries" || v.name == "queriesPerSecond"):
			reason = statistics
		}
		out = append(out, models.DBMissing{Value: v.name, Reason: reason})
	}
	return out
}

// Found returns the databases that the server's versions and containers show, without those that are watched.
func (r *DBInstanceRepository) Found(serverID string) ([]models.FoundDB, error) {
	versions, err := NewInventoryRepository().List("", serverID, 5000)
	if err != nil {
		return nil, err
	}
	out := []models.FoundDB{}
	add := func(kind, name, version, container string) {
		i := slices.IndexFunc(out, func(f models.FoundDB) bool { return f.Container == container && (container != "" || f.Kind == kind) })
		if i < 0 {
			out = append(out, models.FoundDB{Kind: kind, Name: name, Version: version, Container: container})
		} else if out[i].Version == "" {
			out[i].Version = version
		}
	}
	for _, row := range versions.Rows {
		kind := dbstatus.KindOfProduct(inventory.Product(row.Name))
		if kind == "" {
			continue
		}
		for _, place := range row.Places {
			switch place.Kind {
			case "server":
				add(kind, dbstatus.Labels[kind], row.Version, "")
			case "container":
				add(kind, place.Name, row.Version, place.ID)
			}
		}
	}
	err = eachRow(`SELECT s.key, s.name, s.image FROM agent_services s JOIN agents a ON a.id = s.agent_id WHERE a.server_id = ? AND s.seen = 1`, []any{serverID},
		func(scan func(...any) error) error {
			var key, name, image string
			if err := scan(&key, &name, &image); err != nil {
				return err
			}
			if kind, version := dbstatus.KindOfImage(image); kind != "" {
				add(kind, name, version, key)
			}
			return nil
		})
	if err != nil {
		return nil, err
	}
	watched, err := r.ByServer(serverID)
	if err != nil {
		return nil, err
	}
	out = slices.DeleteFunc(out, func(f models.FoundDB) bool {
		return slices.ContainsFunc(watched, func(d models.DBInstance) bool {
			if f.Container != "" {
				return d.Container == f.Container
			}
			return d.Container == "" && dbstatus.SameServer(d.Address) && dbstatus.SameFamily(d.Kind, f.Kind)
		})
	})
	slices.SortFunc(out, func(a, b models.FoundDB) int {
		return cmp.Or(cmp.Compare(a.Container, b.Container), cmp.Compare(a.Kind, b.Kind))
	})
	return out, nil
}
