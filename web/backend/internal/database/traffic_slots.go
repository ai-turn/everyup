package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"log"
	"math/bits"
	"sort"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// A busy app stores more than a million requests a day, and reading them all takes seconds. So the
// finished ten-minute slots of busy apps are counted once and kept in traffic_slots. The rows stay the
// truth: a kept slot counts only while the number of its rows and the sum of their ids still match,
// which notices late arrivals, retention, deletes and rows written by an older version.
const (
	slotLength = 10 * time.Minute
	// slotMinRows is where keeping a slot pays off: a smaller one is counted from its rows every time.
	slotMinRows = 500
	// slotMinWindow keeps short windows exact: up to this long, only the rows are read.
	slotMinWindow = time.Hour
	// slotSettle is how long after its end a slot still fills up: a request is stored after it ended.
	slotSettle = time.Minute
	// maxBucket bounds the bucket width a caller may ask for.
	maxBucket = 7 * 24 * time.Hour
)

// migrateV92 adds the kept slots and the log indexes the screens need: a direct app's logs by time, and
// the errors and warnings of all apps without reading the messages. Both cover a small part of the
// rows, so they are built in seconds. They replace two indexes over every row.
// Added: 2026-12-28
func migrateV92() error {
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS traffic_slots (
			source       TEXT NOT NULL, -- the table counted: api_requests or logs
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
}

func (s trafficScope) where() (string, []any) {
	where, args := "1=1", []any{}
	if s.serviceID != "" {
		where += " AND service_id = ?"
		if s.source == "logs" {
			where += " AND service_id != ''" // idx_logs_service_time covers only these
		}
		args = append(args, s.serviceID)
	}
	if s.agentID != "" {
		where += " AND agent_id = ?"
		args = append(args, s.agentID)
	}
	if s.serviceName != "" {
		where += " AND service_name = ?"
		args = append(args, s.serviceName)
	}
	return where + s.narrow, append(args, s.narrowArgs...)
}

// countFunc counts the rows matching where into a piece. coarse asks for the form that is kept.
type countFunc[P any] func(where string, args []any, coarse bool) (piece P, rows, idSum int64, err error)

// bucketLength turns a caller's bucketMins into a usable width.
func bucketLength(mins, fallback int) time.Duration {
	if mins <= 0 {
		mins = fallback
	}
	return time.Duration(min(mins, int(maxBucket/time.Minute))) * time.Minute
}

// walkTraffic counts the scope's rows in [from, to] and calls visit for every bucket that has any,
// oldest first, with the pieces the bucket is made of. A zero from or to leaves that end open.
func walkTraffic[P any](scope trafficScope, from, to time.Time, bucket time.Duration, count countFunc[P], visit func(at time.Time, pieces []P)) error {
	where, args := scope.where()
	from, to, err := occupied(scope.source, where, args, from, to)
	if err != nil || from.IsZero() {
		return err
	}
	type part struct {
		bucket, from, to time.Time
		slot, last       bool
		piece            P
		rows             int64
	}
	kept := scope.narrow == "" && to.Sub(from) > slotMinWindow && bucket%slotLength == 0
	var parts []part
	for start := from; !start.After(to); {
		at := start.Truncate(bucket)
		end := at.Add(bucket)
		if kept {
			end = start.Truncate(slotLength).Add(slotLength)
		}
		parts = append(parts, part{bucket: at, from: start, to: end, last: end.After(to), slot: kept && end.Sub(start) == slotLength && !end.After(to)})
		start = end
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
			if p.slot {
				p.piece, p.rows, err = countSlot(scope, p.from, count)
				return err
			}
			within, bounds := " AND created_at >= ? AND created_at < ?", []any{p.from, p.to}
			if p.last {
				within, bounds = " AND created_at >= ? AND created_at <= ?", []any{p.from, to}
			}
			p.piece, p.rows, _, err = count(where+within, append(args[:len(args):len(args)], bounds...), false)
			return err
		}); err != nil {
			return err
		}
		for i := 0; i < n; {
			at, pieces := now[i].bucket, []P(nil)
			for ; i < n && now[i].bucket.Equal(at); i++ {
				if now[i].rows > 0 {
					pieces = append(pieces, now[i].piece)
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
func occupied(table, where string, args []any, from, to time.Time) (first, last time.Time, err error) {
	if !from.IsZero() {
		where += " AND created_at >= ?"
		args = append(args[:len(args):len(args)], from.UTC())
	}
	if !to.IsZero() {
		where += " AND created_at <= ?"
		args = append(args[:len(args):len(args)], to.UTC())
	}
	query := "SELECT created_at FROM " + table + " WHERE " + where + " ORDER BY created_at "
	if err := Reader.QueryRow(query+"LIMIT 1", args...).Scan(&first); err != nil {
		if err == sql.ErrNoRows {
			err = nil
		}
		return time.Time{}, time.Time{}, err
	}
	if err := Reader.QueryRow(query+"DESC LIMIT 1", args...).Scan(&last); err != nil {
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

// countSlot returns the counts of the slot at start, kept or counted now. A finished slot with enough
// rows is kept for the next time.
func countSlot[P any](scope trafficScope, start time.Time, count countFunc[P]) (piece P, rows int64, err error) {
	end := start.Add(slotLength)
	where, args := scope.where()
	where += " AND created_at >= ? AND created_at < ?"
	args = append(args, start, end)
	var idSum int64
	if err := Reader.QueryRow("SELECT COUNT(*), COALESCE(SUM(id), 0) FROM "+scope.source+" WHERE "+where, args...).Scan(&rows, &idSum); err != nil || rows == 0 {
		return piece, 0, err
	}
	if rows < slotMinRows || time.Since(end) < slotSettle {
		piece, rows, _, err = count(where, args, false)
		return piece, rows, err
	}
	var keptRows, keptSum int64
	var data []byte
	err = Reader.QueryRow(`SELECT row_count, id_sum, data FROM traffic_slots
		WHERE source = ? AND service_id = ? AND agent_id = ? AND service_name = ? AND slot = ?`,
		scope.source, scope.serviceID, scope.agentID, scope.serviceName, start.Unix()).Scan(&keptRows, &keptSum, &data)
	if err != nil && err != sql.ErrNoRows {
		return piece, 0, err
	}
	if err == nil && keptRows == rows && keptSum == idSum && json.Unmarshal(data, &piece) == nil {
		return piece, rows, nil
	}
	if piece, rows, idSum, err = count(where, args, true); err != nil {
		return piece, 0, err
	}
	if data, err = json.Marshal(piece); err != nil {
		return piece, 0, err
	}
	if _, err := DB.Exec(`INSERT OR REPLACE INTO traffic_slots VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		scope.source, scope.serviceID, scope.agentID, scope.serviceName, start.Unix(), rows, idSum, data); err != nil {
		log.Printf("Failed to keep counted %s: %v", scope.source, err) // the counts themselves are right
	}
	return piece, rows, nil
}

// How far back KeepTrafficSlots counts after a start: a day of the longest range, and for requests the
// same day last week, which the trends chart draws behind it. Later runs only revisit the last hours,
// for what arrived late.
const (
	requestSlotsBack = 8 * 24 * time.Hour
	logSlotsBack     = 24 * time.Hour
	recentSlotsBack  = 2 * time.Hour
)

// KeepTrafficSlots counts finished slots before a screen asks for them, until ctx ends. It rests as long
// as it worked, so that an upgrade with days of rows to count leaves half of one processor free.
func KeepTrafficSlots(ctx context.Context) {
	requestsBack, logsBack := requestSlotsBack, logSlotsBack
	for {
		now := time.Now().UTC()
		if err := keepSlots(ctx, now, requestsBack, logsBack); err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("Failed to count traffic ahead: %v", err)
		} else {
			requestsBack, logsBack = recentSlotsBack, recentSlotsBack
		}
		next := now.Truncate(slotLength).Add(slotLength + slotSettle + time.Second)
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Until(next)):
		}
	}
}

func keepSlots(ctx context.Context, now time.Time, requestsBack, logsBack time.Duration) error {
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
	last := now.Add(-slotSettle).Truncate(slotLength).Add(-slotLength)
	for start := last; now.Sub(start) < max(requestsBack, logsBack); start = start.Add(-slotLength) {
		for _, app := range apps {
			if err := ctx.Err(); err != nil {
				return err
			}
			began := time.Now()
			if now.Sub(start) < requestsBack {
				app.source = "api_requests"
				if _, _, err := countSlot(app, start, countRequests); err != nil {
					return err
				}
			}
			if now.Sub(start) < logsBack && (app.serviceID != "" || app.serviceName != "") {
				app.source = "logs"
				if _, _, err := countSlot(app, start, countLogs); err != nil {
					return err
				}
			}
			select {
			case <-ctx.Done():
			case <-time.After(time.Since(began)):
			}
		}
	}
	return nil
}

// deleteSlotsBefore deletes the kept slots of rows that are past their retention.
func deleteSlotsBefore(source string, cutoff time.Time) error {
	_, err := DB.Exec(`DELETE FROM traffic_slots WHERE source = ? AND slot < ?`, source, cutoff.Unix())
	return err
}

// requestPiece is the requests of a stretch of time, by endpoint, and its failures by kind.
type requestPiece struct {
	Endpoints []endpointPiece `json:"e"`
	Errors    []errorPiece    `json:"x,omitempty"`
}

type endpointPiece struct {
	Method    string `json:"m"`
	Path      string `json:"p"`
	Count     int    `json:"n"`
	Errors    int    `json:"f,omitempty"`
	Classes   [4]int `json:"c"`           // 2xx to 5xx
	Durations []int  `json:"d,omitempty"` // a duration in ms, then how many requests took it; and so on
}

type errorPiece struct {
	Method  string    `json:"m"`
	Path    string    `json:"p"`
	Status  int       `json:"s"`
	Message string    `json:"t,omitempty"`
	Count   int       `json:"n"`
	First   time.Time `json:"a"`
	Last    time.Time `json:"z"`
}

// countRequests is the countFunc of api_requests.
func countRequests(where string, args []any, coarse bool) (piece requestPiece, count, idSum int64, err error) {
	rows, err := Reader.Query(`SELECT id, method, COALESCE(NULLIF(path_template,''), path), status_code, is_error, duration_ms,
		CASE WHEN is_error = 1 OR status_code >= 400 THEN COALESCE(error, '') END,
		CASE WHEN is_error = 1 OR status_code >= 400 THEN created_at END
		FROM api_requests WHERE `+where+` ORDER BY created_at`, args...)
	if err != nil {
		return piece, 0, 0, err
	}
	defer rows.Close()
	type endpointKey struct{ method, path string }
	type errorKey struct {
		endpointKey
		status  int
		message string
	}
	endpoints, failures, took := map[endpointKey]int{}, map[errorKey]int{}, []durationCounts{}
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
			piece.Endpoints = append(piece.Endpoints, endpointPiece{Method: key.method, Path: key.path})
			took = append(took, durationCounts{})
		}
		e := &piece.Endpoints[i]
		e.Count++
		if isError {
			e.Errors++
		}
		if class := status/100 - 2; class >= 0 && class < len(e.Classes) {
			e.Classes[class]++
		}
		if duration > 0 {
			if coarse {
				duration = roundDuration(duration)
			}
			took[i][duration]++
		}
		if !at.Valid {
			continue
		}
		created, err := parseStoredTime(at.String)
		if err != nil {
			return piece, 0, 0, err
		}
		failure := errorKey{key, status, message.String}
		i, ok = failures[failure]
		if !ok {
			i = len(piece.Errors)
			failures[failure] = i
			piece.Errors = append(piece.Errors, errorPiece{Method: key.method, Path: key.path, Status: status, Message: message.String, First: created})
		}
		piece.Errors[i].Count++
		piece.Errors[i].Last = created
	}
	for i, durations := range took {
		for ms, n := range durations {
			piece.Endpoints[i].Durations = append(piece.Endpoints[i].Durations, ms, n)
		}
	}
	return piece, count, idSum, rows.Err()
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

// durationCounts is how many requests took each duration (ms).
type durationCounts map[int]int

func (d durationCounts) add(pairs []int) {
	for i := 0; i+1 < len(pairs); i += 2 {
		d[pairs[i]] += pairs[i+1]
	}
}

func (d durationCounts) total() (n int) {
	for _, count := range d {
		n += count
	}
	return n
}

// percentiles returns the nearest-rank percentiles, ps ascending. All are 0 without requests.
func (d durationCounts) percentiles(ps ...int) []int {
	out := make([]int, len(ps))
	total := d.total()
	if total == 0 {
		return out
	}
	values := make([]int, 0, len(d))
	for ms := range d {
		values = append(values, ms)
	}
	sort.Ints(values)
	seen, i := 0, 0
	for _, ms := range values {
		seen += d[ms]
		for i < len(ps) && seen*100 >= ps[i]*total {
			out[i] = ms
			i++
		}
	}
	return out
}

// logPiece is how many logs of each level a stretch of time has.
type logPiece map[models.LogLevel]int

// countLogs is the countFunc of logs.
func countLogs(where string, args []any, _ bool) (piece logPiece, count, idSum int64, err error) {
	rows, err := Reader.Query(`SELECT level, COUNT(*), SUM(id) FROM logs WHERE `+where+` GROUP BY level`, args...)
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

// windowParts is how many parts pageWindow counts one by one.
const windowParts = 24

// pageWindow counts the rows matching where in [from, to], in parts side by side, and narrows the query
// for one page (newest first) to the parts that hold it: a rare search would otherwise go through the
// whole window again. A zero from is not split.
func pageWindow(table, where string, args []any, from, to time.Time, offset, limit int) (total int, pageWhere string, pageArgs []any, pageOffset int, err error) {
	type part struct {
		where string
		args  []any
		rows  int
	}
	within := func(from, to time.Time, toIncluded bool) part {
		p := part{where: where, args: args[:len(args):len(args)]}
		if !from.IsZero() {
			p.where += " AND created_at >= ?"
			p.args = append(p.args, from.UTC())
		}
		if !to.IsZero() {
			p.where += map[bool]string{true: " AND created_at <= ?", false: " AND created_at < ?"}[toIncluded]
			p.args = append(p.args, to.UTC())
		}
		return p
	}
	end := to
	if end.IsZero() {
		end = time.Now()
	}
	n := windowParts
	if from.IsZero() || !end.After(from) {
		n = 1
	}
	step := end.Sub(from) / time.Duration(n)
	edges := make([]time.Time, n+1) // newest first
	parts := make([]part, n)
	edges[0], edges[n] = to, from
	for i := 1; i < n; i++ {
		edges[i] = end.Add(-time.Duration(i) * step)
	}
	for i := range parts {
		parts[i] = within(edges[i+1], edges[i], i == 0)
	}
	if err := InParallel(n, func(i int) error {
		return Reader.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE "+parts[i].where, parts[i].args...).Scan(&parts[i].rows)
	}); err != nil {
		return 0, "", nil, 0, err
	}
	for _, p := range parts {
		total += p.rows
	}
	first := 0
	for first < n-1 && offset >= parts[first].rows {
		offset -= parts[first].rows
		first++
	}
	last, found := first, parts[first].rows-offset
	for last < n-1 && (found < limit || limit <= 0) {
		last++
		found += parts[last].rows
	}
	for last > first && parts[last].rows == 0 {
		last--
	}
	page := within(edges[last+1], edges[first], first == 0)
	return total, page.where, page.args, offset, nil
}
