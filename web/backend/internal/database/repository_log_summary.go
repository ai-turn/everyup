package database

import (
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"maps"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// variablePart matches what changes between occurrences of the same error:
// UUIDs, 0x-hex, words of hex letters and digits (hashes, ids, IP octets) and
// any remaining run of digits ("5000ms" keeps its unit).
var variablePart = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b0x[0-9a-f]+\b|\b[0-9a-f]*[0-9][0-9a-f]*\b|[0-9]+`)

// LogFingerprint keys a log by its sending service, level and message with the
// variable parts masked, so "user 123 not found" and "user 456 not found" land
// in one LogPattern. Alert dedup keeps hashing the message verbatim
// (alerter.GenerateFingerprint).
// ponytail: regex masking, not clustering — quoted names or words still split a pattern; Drain-style clustering if that shows up.
func LogFingerprint(seed, level, message string) string {
	sum := sha256.Sum256([]byte(seed + ":" + level + ":" + variablePart.ReplaceAllString(message, "<*>")))
	return hex.EncodeToString(sum[:8])
}

// logFingerprintSeed is the service part of LogFingerprint as OTLP ingest
// passes it: the agent and service name for Docker services, else the service id.
func logFingerprintSeed(serviceID, agentID, serviceName string) string {
	if agentID != "" {
		return agentID + ":" + serviceName
	}
	return serviceID
}

// migrateV54 re-keys the stored fingerprints of error/warn logs with
// LogFingerprint, so rows from before the masking group with new ones on the
// logs page. Other levels are never grouped and age out as they are. Every
// migration re-runs at startup, so an app_settings marker keeps this to once.
// Added: 2026-09-27
func migrateV54() error {
	const marker = "log_fingerprint_masked"
	var done int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM app_settings WHERE key = ?`, marker).Scan(&done); err != nil {
		return err
	}
	if done > 0 {
		return nil
	}

	type row struct {
		id                   int64
		seed, level, message string
	}
	for lastID := int64(0); ; {
		// Batches are read, closed, then written — no query may run inside rows.Next().
		rows, err := DB.Query(`
			SELECT id, COALESCE(service_id, ''), COALESCE(agent_id, ''), COALESCE(service_name, ''), level, message
			FROM logs
			WHERE id > ? AND level IN ('error', 'warn') AND fingerprint != ''
			ORDER BY id LIMIT 1000`, lastID)
		if err != nil {
			return err
		}
		var batch []row
		for rows.Next() {
			var r row
			var serviceID, agentID, serviceName string
			if err := rows.Scan(&r.id, &serviceID, &agentID, &serviceName, &r.level, &r.message); err != nil {
				rows.Close()
				return err
			}
			r.seed = logFingerprintSeed(serviceID, agentID, serviceName)
			batch = append(batch, r)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		if len(batch) == 0 {
			break
		}
		if err := Transaction(func(tx *sql.Tx) error {
			for _, r := range batch {
				if _, err := tx.Exec(`UPDATE logs SET fingerprint = ? WHERE id = ?`, LogFingerprint(r.seed, r.level, r.message), r.id); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
		lastID = batch[len(batch)-1].id
	}
	_, err := DB.Exec(`INSERT INTO app_settings (key, value) VALUES (?, '1')`, marker)
	return err
}

// logServiceKey identifies a log service the way ingest scopes it: a Docker
// service by agent + name, anything else (direct connections) by service id.
type logServiceKey struct{ serviceID, agentID, serviceName string }

func newLogServiceKey(serviceID, agentID, serviceName string) logServiceKey {
	if agentID != "" {
		return logServiceKey{agentID: agentID, serviceName: serviceName}
	}
	return logServiceKey{serviceID: serviceID}
}

// Summary rolls up each log service's error/warn activity from `from` up to `to` (zero: until now) for the
// logs page cards: exact counts, per-bucket counts for the sparkline, the
// newest error (else warn), and when logs of any level last arrived. A non-empty
// serverID keeps that server's log services: its apps (direct connections) and
// the containers of its Docker Collector, so a Docker server's overview does not
// read "no logs" while its containers are logging.
func (r *LogRepository) Summary(from, to time.Time, bucketDur time.Duration, serverID string) ([]models.LogServiceSummary, error) {
	from = from.UTC()
	now := time.Now().UTC()
	hourAgo := now.Add(-time.Hour)
	last := to.UTC()
	if to.IsZero() {
		last = now
	}

	type newest struct {
		id int64
		at time.Time
	}
	type service struct {
		summary models.LogServiceSummary
		buckets map[time.Time]*models.LogHistogramBucket
		newest  map[models.LogLevel]newest
	}
	services := map[logServiceKey]*service{}
	get := func(key logServiceKey, serviceName string) *service {
		s := services[key]
		if s == nil {
			s = &service{
				summary: models.LogServiceSummary{ServiceID: key.serviceID, AgentID: key.agentID, ServiceName: serviceName},
				buckets: map[time.Time]*models.LogHistogramBucket{},
				newest:  map[models.LogLevel]newest{},
			}
			services[key] = s
		}
		return s
	}

	logsWhere, receiptsWhere := "", ""
	logsArgs, receiptsArgs := []interface{}{}, []interface{}{}
	if serverID != "" {
		logsWhere = ` AND ((COALESCE(agent_id, '') = '' AND service_id IN (SELECT id FROM observed_services WHERE server_id = ?))
			OR agent_id IN (SELECT id FROM agents WHERE server_id = ?))`
		receiptsWhere = ` AND ((owner_kind = 'direct' AND owner_id IN (SELECT id FROM observed_services WHERE server_id = ?))
			OR (owner_kind = 'agent' AND owner_id IN (SELECT id FROM agents WHERE server_id = ?)))`
		logsArgs = append(logsArgs, serverID, serverID)
		receiptsArgs = append(receiptsArgs, serverID, serverID)
	}

	// Each bucket is one query over idx_logs_problems, side by side.
	type problems struct {
		serviceID, agentID, serviceName string
		level                           models.LogLevel
		count, lastHour                 int
		newest                          newest
	}
	first := from.Truncate(bucketDur)
	found := make([][]problems, int(max(last.Sub(first), 0)/bucketDur)+1)
	if err := InParallel(len(found), func(i int) error {
		start := first.Add(time.Duration(i) * bucketDur)
		args := []interface{}{hourAgo, start, from}
		until := ""
		if i < len(found)-1 { // the last bucket also takes what a sender dated later than now
			until = " AND created_at < ?"
			args = append(args, start.Add(bucketDur))
		} else if !to.IsZero() {
			until = " AND created_at <= ?"
			args = append(args, last)
		}
		// With a single MAX() SQLite takes the bare id from that row.
		rows, err := Reader.Query(`
			SELECT COALESCE(service_id, ''), COALESCE(agent_id, ''), COALESCE(service_name, ''), level,
				COUNT(*), SUM(created_at >= ?), MAX(created_at), id
			FROM logs
			WHERE level IN ('error', 'warn') AND created_at >= ? AND created_at >= ?`+until+logsWhere+`
			GROUP BY 1, 2, 3, 4`, append(args, logsArgs...)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p problems
			var at string
			if err := rows.Scan(&p.serviceID, &p.agentID, &p.serviceName, &p.level, &p.count, &p.lastHour, &at, &p.newest.id); err != nil {
				return err
			}
			if p.newest.at, err = parseStoredTime(at); err != nil {
				return err
			}
			found[i] = append(found[i], p)
		}
		return rows.Err()
	}); err != nil {
		return nil, err
	}
	for i := range found {
		t := first.Add(time.Duration(i) * bucketDur)
		for _, p := range found[i] {
			s := get(newLogServiceKey(p.serviceID, p.agentID, p.serviceName), p.serviceName)
			b := s.buckets[t]
			if b == nil {
				b = &models.LogHistogramBucket{Time: t}
				s.buckets[t] = b
			}
			addLogLevel(b, p.level, p.count)
			if p.level == models.LogLevelError {
				s.summary.Error += p.count
				s.summary.ErrorLastHour += p.lastHour
			} else {
				s.summary.Warn += p.count
			}
			if p.newest.at.After(s.newest[p.level].at) {
				s.newest[p.level] = p.newest
			}
		}
	}

	// Receipts are server receive times per service, kept past log retention, so
	// a service that went quiet still reports when it last sent anything.
	rows, err := DB.Query(`
		SELECT owner_kind, owner_id, service_name, last_received_ms
		FROM signal_receipts
		WHERE signal = 'logs' AND owner_kind IN ('agent', 'direct')`+receiptsWhere, receiptsArgs...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var kind, ownerID, serviceName string
		var lastMs int64
		if err := rows.Scan(&kind, &ownerID, &serviceName, &lastMs); err != nil {
			rows.Close()
			return nil, err
		}
		key := logServiceKey{serviceID: ownerID}
		if kind == "agent" {
			key = logServiceKey{agentID: ownerID, serviceName: serviceName}
		}
		s := get(key, serviceName)
		// A renamed direct connection has one receipt per name; the newest wins.
		if at := time.UnixMilli(lastMs); s.summary.LastReceivedAt == nil || at.After(*s.summary.LastReceivedAt) {
			s.summary.LastReceivedAt = &at
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}

	// Messages are fetched only for the quoted rows — the scan above skips them
	// because a message can run to 10 KB.
	latestID := map[int64]*service{}
	for _, s := range services {
		pick, ok := s.newest[models.LogLevelError]
		if !ok {
			pick, ok = s.newest[models.LogLevelWarn]
		}
		if ok {
			latestID[pick.id] = s
		}
	}
	if len(latestID) > 0 {
		placeholders := make([]string, 0, len(latestID))
		args := make([]interface{}, 0, len(latestID))
		for id := range latestID {
			placeholders = append(placeholders, "?")
			args = append(args, id)
		}
		rows, err = DB.Query(`SELECT id, level, message, created_at FROM logs WHERE id IN (`+strings.Join(placeholders, ",")+`)`, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id int64
			var sample models.LogSample
			if err := rows.Scan(&id, &sample.Level, &sample.Message, &sample.CreatedAt); err != nil {
				rows.Close()
				return nil, err
			}
			latestID[id].summary.Latest = &sample
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}

	out := make([]models.LogServiceSummary, 0, len(services))
	for _, s := range services {
		s.summary.Buckets = make([]models.LogHistogramBucket, 0, len(s.buckets))
		for _, b := range s.buckets {
			s.summary.Buckets = append(s.summary.Buckets, *b)
		}
		sort.Slice(s.summary.Buckets, func(i, j int) bool { return s.summary.Buckets[i].Time.Before(s.summary.Buckets[j].Time) })
		out = append(out, s.summary)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Error != out[j].Error {
			return out[i].Error > out[j].Error
		}
		if out[i].Warn != out[j].Warn {
			return out[i].Warn > out[j].Warn
		}
		return out[i].ServiceName < out[j].ServiceName
	})
	return out, nil
}

// Patterns returns the most frequent error/warn groups from `from` up to `to` (zero: until now) for one
// Docker environment, or for direct connections when agentID is empty, errors
// before warnings. Scoping before the limit keeps one busy source from filling
// every slot. A non-empty serverID narrows further to that server's apps, which
// are direct connections, so agentID is then treated as empty.
func (r *LogRepository) Patterns(from, to time.Time, agentID, serverID string, limit int) ([]models.LogPattern, error) {
	where, args := " AND COALESCE(agent_id, '') = ?", []any{agentID}
	if serverID != "" {
		where, args = where+" AND service_id IN (SELECT id FROM observed_services WHERE server_id = ?)", []any{"", serverID}
	}
	found, err := logPatterns(context.Background(), from, to, where, args, limit)
	return found.Patterns, err
}

// FilteredPatterns returns the most frequent error/warn groups among the logs of the filter, as Patterns does.
func (r *LogRepository) FilteredPatterns(filter models.LogFilter, limit int) (models.LogPatterns, error) {
	ctx, cancel := logTime(filter)
	defer cancel()
	_, listed, err := logScopes(ctx, filter)
	if err != nil || len(listed) == 0 {
		return models.LogPatterns{Patterns: []models.LogPattern{}}, err
	}
	// The signs leave idx_logs_problems as the only index: it has nothing but the errors and warnings.
	var apps, containers []string
	var appArgs, containerArgs []any
	for _, s := range listed {
		if s.serviceID != "" {
			apps, appArgs = append(apps, "?"), append(appArgs, s.serviceID)
		} else {
			containers, containerArgs = append(containers, "(?, ?)"), append(containerArgs, s.agentID, s.serviceName)
		}
	}
	of := []string{}
	if len(apps) > 0 {
		of = append(of, "+service_id IN ("+strings.Join(apps, ", ")+")")
	}
	if len(containers) > 0 {
		of = append(of, "(+agent_id, +service_name) IN (VALUES "+strings.Join(containers, ", ")+")")
	}
	found, err := logPatterns(ctx, filter.From, filter.To, " AND ("+strings.Join(of, " OR ")+")"+listed[0].narrow,
		slices.Concat(appArgs, containerArgs, listed[0].narrowArgs), limit)
	return found, inTime(ctx, err)
}

// logPatterns groups the error/warn logs matching where by fingerprint. Stored fingerprints already mask
// the variable parts.
func logPatterns(ctx context.Context, from, to time.Time, where string, args []any, limit int) (out models.LogPatterns, err error) {
	// A busy server has half a million of them in a week: the window is counted in parts side by side.
	type pattern struct {
		models.LogPattern
		id int64
	}
	parts := splitWindow(from, to, windowParts)
	found := make([][]pattern, len(parts))
	if err := InParallel(len(parts), func(i int) error {
		where, args := parts[i].within(where, args)
		// With a single MAX() aggregate SQLite takes the bare columns from that row,
		// so id and created_at are the newest occurrence's. The bare created_at
		// also keeps its DATETIME type — the driver returns MAX(created_at) as text.
		// The rest is read below: idx_logs_problems has everything asked for here, and what is
		// asked for is carried along while the rows are sorted into groups.
		rows, err := Reader.QueryContext(ctx, `
			SELECT fingerprint, level, COUNT(*), MAX(created_at), created_at, id
			FROM logs
			WHERE level IN ('error', 'warn') AND fingerprint != '' `+where+`
			GROUP BY fingerprint`, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p pattern
			var newest any
			if err := rows.Scan(&p.Fingerprint, &p.Level, &p.Count, &newest, &p.LastSeen, &p.id); err != nil {
				return err
			}
			found[i] = append(found[i], p)
		}
		return rows.Err()
	}); err != nil {
		return out, err
	}
	byFingerprint := map[string]*pattern{}
	for _, part := range found { // newest first
		for i := range part {
			if newer := byFingerprint[part[i].Fingerprint]; newer != nil {
				newer.Count += part[i].Count
			} else {
				byFingerprint[part[i].Fingerprint] = &part[i]
			}
		}
	}
	top := slices.SortedFunc(maps.Values(byFingerprint), func(a, b *pattern) int {
		if a.Level != b.Level {
			return cmp.Compare(a.Level, b.Level) // error before warn
		}
		return cmp.Or(cmp.Compare(b.Count, a.Count), cmp.Compare(a.Fingerprint, b.Fingerprint))
	})
	out.Patterns, out.Total = []models.LogPattern{}, len(top)
	top = top[:min(limit, len(top))]
	for _, p := range top {
		out.Patterns = append(out.Patterns, p.LogPattern)
	}

	// First seen looks past the window, so a pattern that started inside it is
	// new. idx_logs_fingerprint_time makes each lookup a single index probe.
	for i := range out.Patterns {
		p := &out.Patterns[i]
		if err := Reader.QueryRow(`SELECT created_at FROM logs WHERE fingerprint = ? ORDER BY created_at LIMIT 1`,
			p.Fingerprint).Scan(&p.FirstSeen); err != nil {
			return out, err
		}
		if err := Reader.QueryRow(`SELECT message, COALESCE(service_id, ''), COALESCE(agent_id, ''), COALESCE(service_name, '') FROM logs WHERE id = ?`,
			top[i].id).Scan(&p.Message, &p.ServiceID, &p.AgentID, &p.ServiceName); err != nil {
			return out, err
		}
	}
	return out, nil
}
