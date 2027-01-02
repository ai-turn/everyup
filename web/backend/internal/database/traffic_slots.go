package database

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/gob"
	"errors"
	"log"
	"math"
	"math/bits"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// A busy app stores more than a million requests a day, and reading them all takes seconds. So the
// finished ten-minute slots of busy apps are counted once and kept in traffic_slots. The rows stay the
// truth: a kept slot counts only while the number of its rows and the sum of their ids still match,
// which notices late arrivals, retention, deletes and rows written by an older version.
//
// Even that comparison takes most of a second for a server's day or an app's week. So what was compared
// once is not compared again until this process writes or deletes a row of it (see trafficChecks), and the
// longer windows are made of whole hours, kept in traffic_hours in the same way.
const (
	slotLength = 10 * time.Minute
	// keptMinRows is where keeping a slot or an hour pays off: a smaller one is counted from its rows every
	// time. Low, because a server's screen adds up those of all its apps, and most apps are quiet.
	keptMinRows = 20
	// slotMinWindow keeps short windows exact: up to this long, only the rows are read.
	slotMinWindow = time.Hour
	// slotSettle is how long after its end a slot still fills up: a request is stored after it ended.
	slotSettle = time.Minute
)

// migrateV92 adds the kept slots and the log indexes the screens need: a direct app's logs by time, and
// the errors and warnings of all apps without reading the messages. Both cover a small part of the
// rows, so they are built in seconds. They replace two indexes over every row.
// Added: 2026-12-28
func migrateV92() error {
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS traffic_slots (
			source       TEXT NOT NULL, -- the table counted: api_requests, logs or spans
			service_id   TEXT NOT NULL,
			agent_id     TEXT NOT NULL,
			service_name TEXT NOT NULL, -- '' with an agent_id: all of its containers together
			slot         INTEGER NOT NULL, -- unix seconds of the slot's start
			row_count    INTEGER NOT NULL,
			id_sum       INTEGER NOT NULL,
			data         BLOB NOT NULL,
			PRIMARY KEY (source, service_id, agent_id, service_name, slot)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_logs_service_time ON logs(service_id, created_at DESC) WHERE service_id != ''`,
		`CREATE INDEX IF NOT EXISTS idx_logs_problems ON logs(created_at, level, agent_id, service_id, service_name, fingerprint) WHERE level IN ('error', 'warn')`,
		`DROP INDEX IF EXISTS idx_logs_service`,
		`DROP INDEX IF EXISTS idx_logs_level_time`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}

// trafficScope is whose requests or logs are counted: a direct app, a container, or, without a
// service name, every container of a Docker Collector.
type trafficScope struct {
	source                          string
	serviceID, agentID, serviceName string
	// narrow is a further condition (" AND ..."), such as a search. Its rows are always counted again.
	narrow     string
	narrowArgs []any
	// selective says that the narrowing leaves few rows and has an index of its own. Without stored
	// statistics SQLite would rather go through all rows of the app.
	selective bool
	// ctx ends the counting of rows that takes too long. Without one it has no limit.
	ctx context.Context
}

func (s trafficScope) context() context.Context {
	if s.ctx == nil {
		return context.Background()
	}
	return s.ctx
}

// ErrQueryTooLong is the answer of a query that was still going through rows at its deadline.
var ErrQueryTooLong = errors.New("the query takes too long")

// inTime is the error of a query that ran with ctx. A query that is stopped may also end early without one,
// so what it found counts only if its time was not up.
func inTime(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ErrQueryTooLong
	}
	return err
}

func (s trafficScope) where() (string, []any) {
	where, args := "1=1", []any{}
	and := " AND "
	if s.selective {
		and = " AND +" // the sign keeps an index from being used for the column
	}
	if s.serviceID != "" {
		where += and + "service_id = ?"
		if s.source == "logs" && !s.selective {
			where += " AND service_id != ''" // idx_logs_service_time covers only these
		}
		args = append(args, s.serviceID)
	}
	if s.agentID != "" {
		where += and + "agent_id = ?"
		args = append(args, s.agentID)
	}
	if s.serviceName != "" {
		where += and + "service_name = ?"
		args = append(args, s.serviceName)
	}
	return where + s.narrow, append(args, s.narrowArgs...)
}

// countFunc counts the rows matching where into a piece. coarse asks for the form that is kept.
type countFunc[P any] func(ctx context.Context, where string, args []any, coarse bool) (piece P, rows, idSum int64, err error)

// counted is the piece of one of the scopes that were walked together.
type counted[P any] struct {
	of    int // index of the scope
	piece P
}

// walkTraffic counts the scopes' rows in [from, to] and calls visit for every bucket that has any,
// oldest first, with the pieces the bucket is made of. A zero from or to leaves that end open.
func walkTraffic[P any](scopes []trafficScope, from, to time.Time, bucket time.Duration, count countFunc[P], visit func(at time.Time, pieces []counted[P])) error {
	type part struct {
		of               int
		bucket, from, to time.Time
		slot, last       bool
		piece            P
		rows             int64
	}
	byScope, now := make([][]part, len(scopes)), time.Now()
	ahead := make([]keptAhead, len(scopes))
	if err := InParallel(len(scopes), func(of int) error {
		scope := scopes[of]
		where, args := scope.where()
		from, to, err := occupied(scope.context(), scope.source, where, args, from, to)
		if err != nil || from.IsZero() {
			return err
		}
		kept := scope.narrow == "" && to.Sub(from) > slotMinWindow && bucket%slotLength == 0
		hourly := kept && bucket%time.Hour == 0
		for start := from; !start.After(to); {
			at := start.Truncate(bucket)
			end := at.Add(bucket)
			if kept {
				end = start.Truncate(slotLength).Add(slotLength)
				if hour := start.Add(time.Hour); hourly && start.Equal(start.Truncate(time.Hour)) && !hour.After(to) && now.Sub(hour) >= slotSettle {
					end = hour
				}
			}
			p := part{of: of, bucket: at, from: start, to: end, last: end.After(to), slot: kept && end.Sub(start) >= slotLength && !end.After(to)}
			if p.last {
				p.to = to
			}
			byScope[of] = append(byScope[of], p)
			start = end
		}
		return nil
	}); err != nil {
		return err
	}
	parts := slices.Concat(byScope...)
	if len(scopes) > 1 {
		slices.SortStableFunc(parts, func(a, b part) int { return a.bucket.Compare(b.bucket) })
	}
	for len(parts) > 0 {
		// A few buckets at a time: a day of a busy app's pieces would take tens of megabytes.
		n := 1
		for n < len(parts) && (n < 2*readers || parts[n].bucket.Equal(parts[n-1].bucket)) {
			n++
		}
		now := parts[:n]
		parts = parts[n:]
		if err := InParallel(n, func(i int) (err error) {
			p := &now[i]
			scope := scopes[p.of]
			if err := scope.context().Err(); err != nil {
				return err
			}
			if p.slot {
				p.piece, p.rows, err = countKept(scope, p.from, p.to.Sub(p.from), count, ahead[p.of].read)
				return err
			}
			where, args := scope.where()
			if p.last {
				where += " AND created_at >= ? AND created_at <= ?"
			} else {
				where += " AND created_at >= ? AND created_at < ?"
			}
			p.piece, p.rows, _, err = count(scope.context(), where, append(args, p.from, p.to), false)
			return err
		}); err != nil {
			return err
		}
		for i := 0; i < n; {
			at, pieces := now[i].bucket, []counted[P](nil)
			for ; i < n && now[i].bucket.Equal(at); i++ {
				if now[i].rows > 0 {
					pieces = append(pieces, counted[P]{now[i].of, now[i].piece})
				}
			}
			if len(pieces) > 0 {
				visit(at, pieces)
			}
		}
		clear(now)
	}
	return nil
}

// occupied narrows [from, to] to the slots that hold the scope's first and last row in it. Both are zero
// when there is none.
func occupied(ctx context.Context, table, where string, args []any, from, to time.Time) (first, last time.Time, err error) {
	if !from.IsZero() {
		where += " AND created_at >= ?"
		args = append(args[:len(args):len(args)], from.UTC())
	}
	if !to.IsZero() {
		where += " AND created_at <= ?"
		args = append(args[:len(args):len(args)], to.UTC())
	}
	query := "SELECT created_at FROM " + table + " WHERE " + where + " ORDER BY created_at "
	if err := Reader.QueryRowContext(ctx, query+"LIMIT 1", args...).Scan(&first); err != nil {
		if err == sql.ErrNoRows {
			err = nil
		}
		return time.Time{}, time.Time{}, err
	}
	if err := Reader.QueryRowContext(ctx, query+"DESC LIMIT 1", args...).Scan(&last); err != nil {
		return time.Time{}, time.Time{}, err
	}
	first, last = first.UTC().Truncate(slotLength), last.UTC().Truncate(slotLength).Add(slotLength)
	if first.Before(from) {
		first = from.UTC()
	}
	if !to.IsZero() && last.After(to) {
		last = to.UTC()
	}
	return first, last, nil
}

// countKept returns the counts of the slot or hour at start, kept or counted now. A finished one with
// enough rows is kept for the next time. read is readKept, or a reader ahead for many in a row.
// It is never stopped halfway: what is kept and remembered must be whole.
func countKept[P any](scope trafficScope, start time.Time, length time.Duration, count countFunc[P], read func(trafficScope, time.Time, time.Duration) (keptData, error)) (piece P, rows int64, err error) {
	var stored keptData
	decode := func() (kept P, ok bool) { // apart: a failed decode may leave half a piece
		return kept, decodePiece(stored.data, &kept)
	}
	ctx, end := context.Background(), start.Add(length)
	where, args := scope.where()
	where += " AND created_at >= ? AND created_at < ?"
	args = append(args, start, end)
	key := scope.key(length)
	rowsAre := func(n int64) bool { // whether that is the whole piece
		only, ok := any(&piece).(*rowsOnly)
		if ok {
			*only = rowsOnly(n)
		}
		return ok
	}
	if sum, ok := checkedTraffic.get(key, start); ok {
		if sum.rows == 0 || rowsAre(sum.rows) {
			return piece, sum.rows, nil
		}
		if sum.rows < keptMinRows {
			piece, rows, _, err = count(ctx, where, args, false)
			return piece, rows, err
		}
		if stored, err = read(scope, start, length); err != nil {
			return piece, 0, err
		}
		if stored.data != nil && sum == stored.rowSum {
			if kept, ok := decode(); ok {
				return kept, sum.rows, nil
			}
		}
	}
	check := checkedTraffic.begin(key, start)
	defer checkedTraffic.end(check)
	var idSum int64
	settled := time.Since(end) >= slotSettle
	if err := Reader.QueryRow("SELECT COUNT(*), COALESCE(SUM(id), 0) FROM "+scope.source+" WHERE "+where, args...).Scan(&rows, &idSum); err != nil {
		return piece, 0, err
	}
	if only := rowsAre(rows); only || rows < keptMinRows || !settled {
		if settled {
			checkedTraffic.done(check, rows, idSum)
		}
		if only || rows == 0 {
			return piece, rows, nil
		}
		piece, rows, _, err = count(ctx, where, args, false)
		return piece, rows, err
	}
	if stored, err = read(scope, start, length); err != nil {
		return piece, 0, err
	}
	if stored.data != nil && stored.rowSum == (rowSum{rows, idSum}) {
		if kept, ok := decode(); ok {
			checkedTraffic.done(check, rows, idSum)
			return kept, rows, nil
		}
	}
	if piece, rows, idSum, err = count(ctx, where, args, true); err != nil {
		return piece, 0, err
	}
	var encoded bytes.Buffer
	if err := gob.NewEncoder(&encoded).Encode(piece); err != nil {
		return piece, 0, err
	}
	if _, err := DB.Exec(`INSERT OR REPLACE INTO `+keptTable(length)+` VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		scope.source, scope.serviceID, scope.agentID, scope.serviceName, start.Unix(), rows, idSum, encoded.Bytes()); err != nil {
		log.Printf("Failed to keep counted %s: %v", scope.source, err) // the counts themselves are right
		return piece, rows, nil
	}
	checkedTraffic.done(check, rows, idSum)
	return piece, rows, nil
}

// How far back KeepTrafficSlots counts after a start. In slots, a day, and for requests the same day last
// week, which the trends chart draws behind it. In hours, a week and the week before it. Later runs only
// revisit the last hours, for what arrived late.
const (
	requestSlotsBack = 8 * 24 * time.Hour
	logSlotsBack     = 24 * time.Hour // and for traces
	hoursBack        = 14*24*time.Hour + time.Hour
	recentSlotsBack  = 2 * time.Hour
	recentHoursBack  = 4 * time.Hour
)

// KeepTrafficSlots counts finished slots before a screen asks for them, until ctx ends. It rests as long
// as it worked, so that an upgrade with days of rows to count leaves half of one processor free.
func KeepTrafficSlots(ctx context.Context) {
	requestsBack, logsBack, back := requestSlotsBack, logSlotsBack, hoursBack
	for {
		now := time.Now().UTC()
		if err := keepSlots(ctx, now, requestsBack, logsBack, back); err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("Failed to count traffic ahead: %v", err)
		} else {
			requestsBack, logsBack, back = recentSlotsBack, recentSlotsBack, recentHoursBack
		}
		next := now.Truncate(slotLength).Add(slotLength + slotSettle + time.Second)
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Until(next)):
		}
	}
}

func keepSlots(ctx context.Context, now time.Time, requestsBack, logsBack, hoursBack time.Duration) error {
	var apps []trafficScope
	rows, err := Reader.QueryContext(ctx, `SELECT id, '', '' FROM observed_services UNION SELECT '', agent_id, name FROM agent_services`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var app trafficScope
		if err := rows.Scan(&app.serviceID, &app.agentID, &app.serviceName); err != nil {
			rows.Close()
			return err
		}
		apps = append(apps, app)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	collectors := map[string]bool{}
	for _, app := range apps {
		if app.agentID != "" && !collectors[app.agentID] {
			collectors[app.agentID] = true
			apps = append(apps, trafficScope{agentID: app.agentID})
		}
	}
	// The newest first, and a day of slots before the weeks of hours: that is what screens ask for first.
	for _, pass := range []struct{ length, requestsBack, othersBack time.Duration }{
		{slotLength, min(requestsBack, logSlotsBack), logsBack},
		{time.Hour, hoursBack, hoursBack},
		{slotLength, requestsBack, 0},
	} {
		last := now.Add(-slotSettle).Truncate(pass.length).Add(-pass.length)
		for start := last; now.Sub(start) < max(pass.requestsBack, pass.othersBack); start = start.Add(-pass.length) {
			for _, app := range apps {
				if err := ctx.Err(); err != nil {
					return err
				}
				began := time.Now()
				if now.Sub(start) < pass.requestsBack {
					if err := keep(app, "api_requests", start, pass.length, countRequests); err != nil {
						return err
					}
				}
				if now.Sub(start) < pass.othersBack && (app.serviceID != "" || app.serviceName != "") {
					if err := keep(app, "logs", start, pass.length, countLogs); err != nil {
						return err
					}
					if err := keep(app, "spans", start, pass.length, countTraces(app)); err != nil {
						return err
					}
				}
				select {
				case <-ctx.Done():
				case <-time.After(time.Since(began)):
				}
			}
		}
	}
	return nil
}

func keep[P any](app trafficScope, source string, start time.Time, length time.Duration, count countFunc[P]) error {
	app.source = source
	if _, checked := checkedTraffic.get(app.key(length), start); checked {
		return nil
	}
	_, _, err := countKept(app, start, length, count, readKept)
	return err
}

// deleteTrafficBefore deletes a source's rows that are past their retention, and what was counted of them.
func deleteTrafficBefore(ctx context.Context, source string, cutoff time.Time) (int64, error) {
	forget := func() error {
		checkedTraffic.forget(source, func(_ trafficKey, start time.Time) bool { return start.Before(cutoff) })
		for _, table := range []string{"traffic_slots", "traffic_hours"} {
			if _, err := DB.Exec(`DELETE FROM `+table+` WHERE source = ? AND slot < ?`, source, cutoff.Unix()); err != nil {
				return err
			}
		}
		return nil
	}
	if err := forget(); err != nil {
		return 0, err
	}
	n, err := deleteBefore(ctx, source, "created_at", cutoff.UTC())
	if err == nil && n > 0 {
		err = forget() // a screen may have counted an hour that was half deleted
	}
	return n, err
}

// requestPiece is the requests of a stretch of time: all together, and the part of each endpoint and of
// each kind of failure (one endpoint failing with the same status and message).
type requestPiece struct {
	Count, Errors int
	Classes       [4]int  // 2xx to 5xx
	Durations     []int32 // a duration in ms, then how many requests took it; and so on
	Endpoints     []groupPart
	Failures      []groupPart
}

// groupPart is what one group has in a piece. It has no text: every path a bot tries and every message
// with a number in it is a group of its own, so a slot may hold as many groups as rows. The text of the
// few that are shown is read from the group's rows.
type groupPart struct {
	Key         uint64 // hash of the group's text
	First, Last int64  // row ids
	LastAt      int64  // unix ms; failures only
	Count       int32
	Errors      int32
	Client      int32 // 4xx
	Server      int32 // 5xx
	Durations   []int32
}

func groupKey(text ...string) uint64 {
	sum := sha256.Sum256([]byte(strings.Join(text, "\x00")))
	return binary.LittleEndian.Uint64(sum[:])
}

// countRequests is the countFunc of api_requests.
func countRequests(ctx context.Context, where string, args []any, coarse bool) (piece requestPiece, count, idSum int64, err error) {
	rows, err := Reader.QueryContext(ctx, `SELECT id, method, COALESCE(NULLIF(path_template,''), path), status_code, is_error, duration_ms,
		CASE WHEN is_error = 1 OR status_code >= 400 THEN COALESCE(error, '') END,
		CASE WHEN is_error = 1 OR status_code >= 400 THEN created_at END
		FROM api_requests WHERE `+where+` ORDER BY created_at`, args...)
	if err != nil {
		return piece, 0, 0, err
	}
	defer rows.Close()
	type endpointKey struct{ method, path string }
	type failureKey struct {
		endpointKey
		status  int
		message string
	}
	endpoints, failures := map[endpointKey]int{}, map[failureKey]int{}
	all, took := map[int32]int32{}, []map[int32]int32{}
	for rows.Next() {
		var (
			id               int64
			key              endpointKey
			status, duration int
			isError          bool
			message, at      sql.NullString
		)
		if err := rows.Scan(&id, &key.method, &key.path, &status, &isError, &duration, &message, &at); err != nil {
			return piece, 0, 0, err
		}
		count++
		idSum += id
		i, ok := endpoints[key]
		if !ok {
			i = len(piece.Endpoints)
			endpoints[key] = i
			piece.Endpoints = append(piece.Endpoints, groupPart{Key: groupKey(key.method, key.path), First: id})
			took = append(took, map[int32]int32{})
		}
		piece.Endpoints[i].add(id, status, isError)
		if isError {
			piece.Errors++
		}
		if class := status/100 - 2; class >= 0 && class < len(piece.Classes) {
			piece.Classes[class]++
		}
		if duration > 0 {
			if coarse {
				duration = roundDuration(duration)
			}
			ms := int32(min(duration, math.MaxInt32))
			took[i][ms]++
			all[ms]++
		}
		if !at.Valid {
			continue
		}
		created, err := parseStoredTime(at.String)
		if err != nil {
			return piece, 0, 0, err
		}
		failure := failureKey{key, status, message.String}
		i, ok = failures[failure]
		if !ok {
			i = len(piece.Failures)
			failures[failure] = i
			piece.Failures = append(piece.Failures, groupPart{Key: groupKey(key.method, key.path, strconv.Itoa(status), message.String), First: id})
		}
		piece.Failures[i].add(id, status, isError)
		piece.Failures[i].LastAt = created.UnixMilli()
	}
	piece.Count, piece.Durations = int(count), durationPairs(all)
	for i, durations := range took {
		piece.Endpoints[i].Durations = durationPairs(durations)
	}
	return piece, count, idSum, rows.Err()
}

// rowsOnly is the piece of a list without a filter: how many rows there are. That is known of a slot or
// hour without reading what is kept of it.
type rowsOnly int

// countRequestRows is the countFunc of api_requests for rowsOnly.
func countRequestRows(ctx context.Context, where string, args []any, _ bool) (piece rowsOnly, count, idSum int64, err error) {
	err = Reader.QueryRowContext(ctx, "SELECT COUNT(*), COALESCE(SUM(id), 0) FROM api_requests WHERE "+where, args...).Scan(&count, &idSum)
	return rowsOnly(count), count, idSum, err
}

// scopedKey tells the same endpoint or failure of several apps apart.
func scopedKey(key uint64, of int) uint64 { return key + uint64(of)*0x9e3779b97f4a7c15 }

func (p *groupPart) add(id int64, status int, isError bool) {
	p.Last = id
	p.Count++
	if isError {
		p.Errors++
	}
	if status >= 500 {
		p.Server++
	} else if status >= 400 {
		p.Client++
	}
}

func durationPairs(counts map[int32]int32) []int32 {
	pairs := make([]int32, 0, 2*len(counts))
	for ms, n := range counts {
		pairs = append(pairs, ms, n)
	}
	return pairs
}

// requestGroup is an endpoint or a kind of failure over a whole window.
type requestGroup struct {
	groupPart
	percentiles []int // 50, 95, 99
	timed       int
	of          int // index of the scope
	parts       []timedPart
}

type timedPart struct {
	groupPart
	at int64 // unix seconds of the bucket's start
	of int   // index of the scope
}

// maxParts is how many parts of groups are held at a time, some 80 bytes each. A test lowers it.
var maxParts = 1 << 18

// requestGroups finds the first n groups of a window in the order of before and, in all, adds every group
// up: all.Count is their requests and total their number. before must not leave two groups equal.
//
// Whatever the number of groups, all of them are counted and memory stays bounded: only the first n are
// kept, and when a window has too many parts to hold, it is gone through again for each range of keys.
type requestGroups struct {
	n       int
	partsOf func(*requestPiece) []groupPart
	before  func(a, b *requestGroup) bool

	top       []requestGroup
	all       groupPart
	total     int
	low, high uint64 // the keys of this round
	held      []timedPart
}

// walkRequests walks the window once for visit and for all the groups, and again for the groups with too
// many parts.
func walkRequests(scopes []trafficScope, from, to time.Time, bucket time.Duration, visit func(at time.Time, pieces []counted[requestPiece]), groups ...*requestGroups) error {
	for _, g := range groups {
		g.high = math.MaxUint64
	}
	for {
		if err := walkTraffic(scopes, from, to, bucket, countRequests, func(at time.Time, pieces []counted[requestPiece]) {
			if visit != nil {
				visit(at, pieces)
			}
			for _, g := range groups {
				g.add(at, pieces)
			}
		}); err != nil {
			return err
		}
		if err := InParallel(len(groups), func(i int) error { groups[i].endRound(); return nil }); err != nil {
			return err
		}
		visit = nil
		groups = slices.DeleteFunc(slices.Clone(groups), func(g *requestGroups) bool { return g.high == math.MaxUint64 })
		if len(groups) == 0 {
			return nil
		}
		for _, g := range groups {
			g.low, g.high = g.high+1, math.MaxUint64
		}
	}
}

func (g *requestGroups) add(at time.Time, pieces []counted[requestPiece]) {
	for i := range pieces {
		for _, part := range g.partsOf(&pieces[i].piece) {
			part.Key = scopedKey(part.Key, pieces[i].of)
			if part.Key < g.low || part.Key > g.high {
				continue
			}
			g.held = append(g.held, timedPart{part, at.Unix(), pieces[i].of})
			if len(g.held) <= maxParts {
				continue
			}
			sortParts(g.held) // the upper half waits for the next round
			g.high = g.held[len(g.held)/2].Key
			end := len(g.held)/2 + 1
			for end < len(g.held) && g.held[end].Key == g.high {
				end++
			}
			clear(g.held[end:])
			g.held = g.held[:end]
		}
	}
}

// endRound adds up the groups of this round's keys.
func (g *requestGroups) endRound() {
	for rest := byKey(g.held); len(rest) > 0; {
		end := 1
		for end < len(rest) && rest[end].Key == rest[0].Key {
			end++
		}
		group := sumParts(rest[:end])
		rest = rest[end:]
		g.total++
		g.all.Count += group.Count
		g.all.Errors += group.Errors
		g.all.Client += group.Client
		g.all.Server += group.Server
		i, _ := slices.BinarySearchFunc(g.top, &group, func(a requestGroup, b *requestGroup) int {
			if g.before(&a, b) {
				return -1
			}
			return 1
		})
		if i < g.n {
			group.parts = slices.Clone(group.parts)
			g.top = slices.Insert(g.top, i, group)
			g.top = g.top[:min(g.n, len(g.top))]
		}
	}
	g.held = g.held[:0]
}

// byKey puts the parts of a group next to each other, in the order they have. There can be hundreds of
// thousands of them, and sorting those takes longer than reading what they come from.
func byKey(parts []timedPart) []timedPart {
	index, next := map[uint64]int{}, []int{}
	group := make([]int32, len(parts))
	for i := range parts {
		g, ok := index[parts[i].Key]
		if !ok {
			g = len(next)
			index[parts[i].Key], next = g, append(next, 0)
		}
		group[i] = int32(g)
		next[g]++
	}
	at := 0
	for g, n := range next {
		next[g], at = at, at+n
	}
	out := make([]timedPart, len(parts))
	for i, g := range group {
		out[next[g]] = parts[i]
		next[g]++
	}
	return out
}

func sortParts(parts []timedPart) {
	slices.SortFunc(parts, func(a, b timedPart) int {
		if a.Key != b.Key { // most are, and there can be hundreds of thousands
			return cmp.Compare(a.Key, b.Key)
		}
		return cmp.Or(cmp.Compare(a.at, b.at), cmp.Compare(a.LastAt, b.LastAt))
	})
}

// sumParts adds up the parts of one group, oldest first.
func sumParts(parts []timedPart) requestGroup {
	group := requestGroup{groupPart: parts[0].groupPart, of: parts[0].of, parts: parts}
	took := make([][]int32, 0, len(parts))
	took = append(took, group.Durations)
	for _, part := range parts[1:] {
		group.Count += part.Count
		group.Errors += part.Errors
		group.Client += part.Client
		group.Server += part.Server
		group.Last, group.LastAt = part.Last, part.LastAt
		took = append(took, part.Durations)
	}
	group.Durations = nil
	group.percentiles, group.timed = percentiles(took, 50, 95, 99)
	return group
}

// withParts replaces the groups' parts with those of another window.
func withParts(groups []requestGroup, scopes []trafficScope, from, to time.Time, bucket time.Duration, partsOf func(*requestPiece) []groupPart) error {
	index := map[uint64]int{}
	for i := range groups {
		index[groups[i].Key], groups[i].parts = i, nil
	}
	return walkTraffic(scopes, from, to, bucket, countRequests, func(at time.Time, pieces []counted[requestPiece]) {
		for i := range pieces {
			for _, part := range partsOf(&pieces[i].piece) {
				part.Key = scopedKey(part.Key, pieces[i].of)
				if g, ok := index[part.Key]; ok {
					groups[g].parts = append(groups[g].parts, timedPart{part, at.Unix(), pieces[i].of})
				}
			}
		}
	})
}

// buckets calls visit with the sum of each bucket the group has parts in, oldest first.
func (g *requestGroup) buckets(visit func(at time.Time, sum requestGroup)) {
	for parts := g.parts; len(parts) > 0; {
		end := 1
		for end < len(parts) && parts[end].at == parts[0].at {
			end++
		}
		visit(time.Unix(parts[0].at, 0).UTC(), sumParts(parts[:end]))
		parts = parts[end:]
	}
}

// roundDuration keeps six significant bits, so a kept slot has few different durations and none is
// more than 1.6% off.
func roundDuration(ms int) int {
	shift := bits.Len(uint(ms)) - 6
	if shift <= 0 {
		return ms
	}
	return ms>>shift<<shift + 1<<(shift-1)
}

// roundedDurations is how many different results roundDuration has for an int32.
const roundedDurations = 27 * 32

// roundedIndex numbers the results of roundDuration in order, roundedAt is its inverse.
func roundedIndex(ms int32) int {
	shift := max(bits.Len32(uint32(ms))-6, 0)
	return shift*32 + int(ms>>shift)
}

func roundedAt(index int) int32 {
	shift := max(index/32-1, 0)
	return int32(roundDuration((index - shift*32) << shift))
}

// percentiles returns the nearest-rank percentiles of the durations together, ps ascending, and how many
// requests were timed. All are 0 without any.
func percentiles(took [][]int32, ps ...int) (out []int, timed int) {
	out = make([]int, len(ps))
	if !slices.ContainsFunc(took, func(durations []int32) bool { return len(durations) > 0 }) {
		return out, 0 // a kind of failure has none, and there can be hundreds of thousands
	}
	type pair struct {
		ms int32
		n  int
	}
	// Two weeks of an endpoint are some 80,000 pairs of a few hundred durations: adding those up is much
	// faster than sorting them all. Rounded durations, which are most, have a place of their own.
	var rounded [roundedDurations]int
	exact := map[int32]int{}
	for _, durations := range took {
		for i := 0; i+1 < len(durations); i += 2 {
			ms, n := durations[i], int(durations[i+1])
			if int(ms) == roundDuration(int(ms)) {
				rounded[roundedIndex(ms)] += n
			} else {
				exact[ms] += n
			}
			timed += n
		}
	}
	pairs := make([]pair, 0, len(exact)+64)
	for i, n := range rounded {
		if n > 0 {
			pairs = append(pairs, pair{roundedAt(i), n})
		}
	}
	if len(exact) > 0 {
		for ms, n := range exact {
			pairs = append(pairs, pair{ms, n})
		}
		slices.SortFunc(pairs, func(a, b pair) int { return cmp.Compare(a.ms, b.ms) })
	}
	seen, i := 0, 0
	for _, p := range pairs {
		seen += p.n
		for i < len(ps) && seen*100 >= ps[i]*timed {
			out[i] = int(p.ms)
			i++
		}
	}
	return out, timed
}

// logPiece is how many logs of each level a stretch of time has.
type logPiece map[models.LogLevel]int

// countLogs is the countFunc of logs.
func countLogs(ctx context.Context, where string, args []any, _ bool) (piece logPiece, count, idSum int64, err error) {
	rows, err := Reader.QueryContext(ctx, `SELECT level, COUNT(*), SUM(id) FROM logs WHERE `+where+` GROUP BY level`, args...)
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close()
	piece = logPiece{}
	for rows.Next() {
		var level models.LogLevel
		var n, ids int64
		if err := rows.Scan(&level, &n, &ids); err != nil {
			return nil, 0, 0, err
		}
		piece[level] = int(n)
		count += n
		idSum += ids
	}
	return piece, count, idSum, rows.Err()
}

func addLogLevel(b *models.LogHistogramBucket, level models.LogLevel, n int) {
	switch level {
	case models.LogLevelError:
		b.Error += n
	case models.LogLevelWarn:
		b.Warn += n
	case models.LogLevelDebug:
		b.Debug += n
	case models.LogLevelTrace:
		b.Trace += n
	default: // info + unknown levels
		b.Info += n
	}
}

// parseStoredTime reads a time as the driver stores it, for expressions that lose the column's type.
func parseStoredTime(s string) (time.Time, error) {
	s, _, _ = strings.Cut(s, " m=")
	return time.Parse("2006-01-02 15:04:05.999999999 -0700 MST", s)
}

// windowParts is how many parts of a window are counted one by one.
const windowParts = 24

// windowPart is a stretch of a list's window and how many of the listed rows it holds.
type windowPart struct {
	from, to   time.Time // zero: open
	toIncluded bool
	rows       int
}

// within adds the part's bounds to where.
func (p windowPart) within(where string, args []any) (string, []any) {
	args = args[:len(args):len(args)]
	if !p.from.IsZero() {
		where += " AND created_at >= ?"
		args = append(args, p.from.UTC())
	}
	if !p.to.IsZero() {
		where += map[bool]string{true: " AND created_at <= ?", false: " AND created_at < ?"}[p.toIncluded]
		args = append(args, p.to.UTC())
	}
	return where, args
}

// pageOf returns the rows of all parts (newest first), the stretch that holds one page of them, and the
// page's offset in it.
func pageOf(parts []windowPart, offset, limit int) (total int, page windowPart, pageOffset int) {
	for _, p := range parts {
		total += p.rows
	}
	first := 0
	for first < len(parts)-1 && offset >= parts[first].rows {
		offset -= parts[first].rows
		first++
	}
	last, found := first, parts[first].rows-offset
	for last < len(parts)-1 && (found < limit || limit <= 0) {
		last++
		found += parts[last].rows
	}
	for last > first && parts[last].rows == 0 {
		last--
	}
	return total, windowPart{from: parts[last].from, to: parts[first].to, toIncluded: parts[first].toIncluded}, offset
}

// splitWindow cuts [from, to] into n parts, newest first. A zero from leaves it whole.
func splitWindow(from, to time.Time, n int) []windowPart {
	end := to
	if end.IsZero() {
		end = time.Now()
	}
	if from.IsZero() || !end.After(from) {
		n = 1
	}
	step := end.Sub(from) / time.Duration(n)
	parts := make([]windowPart, n)
	for i := range parts {
		parts[i] = windowPart{from: end.Add(-time.Duration(i+1) * step), to: end.Add(-time.Duration(i) * step)}
	}
	parts[0].to, parts[0].toIncluded, parts[n-1].from = to, true, from
	return parts
}

// pageWindow counts the scopes' rows in [from, to], in parts side by side, and returns the stretch that
// holds one page of them (newest first) and the page's offset in it: a rare search would otherwise go
// through the whole window again. A zero from is not split.
func pageWindow(scopes []trafficScope, from, to time.Time, offset, limit int) (total int, page windowPart, pageOffset int, err error) {
	parts := splitWindow(from, to, windowParts)
	rows := make([]int, len(parts)*len(scopes))
	if err := InParallel(len(rows), func(i int) error {
		scope := scopes[i%len(scopes)]
		where, args := scope.where()
		where, args = parts[i/len(scopes)].within(where, args)
		return Reader.QueryRowContext(scope.context(), "SELECT COUNT(*) FROM "+scope.source+" WHERE "+where, args...).Scan(&rows[i])
	}); err != nil {
		return 0, page, 0, err
	}
	for i, n := range rows {
		parts[i/len(scopes)].rows += n
	}
	total, page, pageOffset = pageOf(parts, offset, limit)
	return total, page, pageOffset, nil
}

// keptPageWindow is pageWindow for a list whose rows are counted in the pieces of scopes already (rows picks
// their number), so a filter on a busy app does not read a day of its rows. listed are the scopes with the
// filter. Without rows, or in a window without kept slots, it is pageWindow.
func keptPageWindow[P any](scopes, listed []trafficScope, count countFunc[P], rows func(*P) int, from, to time.Time, offset, limit int) (total int, page windowPart, pageOffset int, err error) {
	end := to
	if end.IsZero() {
		end = time.Now()
	}
	if rows == nil || from.IsZero() || end.Sub(from) <= slotMinWindow || slices.ContainsFunc(scopes, func(s trafficScope) bool { return s.narrow != "" || s.serviceID == "" && s.serviceName == "" }) {
		return pageWindow(listed, from, to, offset, limit)
	}
	const length = time.Hour
	var parts []windowPart
	if err := walkTraffic(scopes, from, to, length, count, func(at time.Time, pieces []counted[P]) {
		part := windowPart{from: at, to: at.Add(length)}
		if at.Before(from) {
			part.from = from
		}
		if !to.IsZero() && part.to.After(to) {
			part.to, part.toIncluded = to, true
		}
		for i := range pieces {
			part.rows += rows(&pieces[i].piece)
		}
		parts = append(parts, part)
	}); err != nil || len(parts) == 0 {
		return 0, page, 0, err
	}
	slices.Reverse(parts)
	total, page, pageOffset = pageOf(parts, offset, limit)
	return total, page, pageOffset, nil
}

// compoundTerms is how many SELECTs SQLite takes in one UNION (500), and some to spare.
const compoundTerms = 400

// pageRows is the condition and order of a query for one page of the scopes' rows in the stretch, newest
// first. The rows of several scopes are merged from their indexes, not sorted. Picking the rows apart from
// reading them is also what lets a deadline stop a rare search: a query ends early only before its first row.
func pageRows(scopes []trafficScope, page windowPart, offset, limit int) (string, []any) {
	const newest, slice = " ORDER BY created_at DESC", " LIMIT ? OFFSET ?"
	if limit <= 0 {
		limit = -1 // no limit
	}
	if len(scopes) == 1 && scopes[0].ctx == nil {
		where, args := page.within(scopes[0].where())
		return where + newest + slice, append(args, limit, offset)
	}
	var groups []string
	var args []any
	for group := range slices.Chunk(scopes, compoundTerms) {
		terms := make([]string, len(group))
		for i, scope := range group {
			where, own := page.within(scope.where())
			terms[i] = "SELECT id, created_at FROM " + scope.source + " WHERE " + where
			args = append(args, own...)
		}
		groups = append(groups, "SELECT * FROM ("+strings.Join(terms, " UNION ALL ")+newest+")")
	}
	return "id IN (SELECT id FROM (" + strings.Join(groups, " UNION ALL ") + newest + slice + "))" + newest, append(args, limit, offset)
}
