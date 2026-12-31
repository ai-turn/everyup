package database

import (
	"sync"
	"time"
)

// migrateV97 adds the kept hours and drops two span indexes that no query reads.
// Added: 2027-01-01
func migrateV97() error {
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS traffic_hours (
			source       TEXT NOT NULL, -- as in traffic_slots
			service_id   TEXT NOT NULL,
			agent_id     TEXT NOT NULL,
			service_name TEXT NOT NULL,
			slot         INTEGER NOT NULL, -- unix seconds of the hour's start
			row_count    INTEGER NOT NULL,
			id_sum       INTEGER NOT NULL,
			data         BLOB NOT NULL,
			PRIMARY KEY (source, service_id, agent_id, service_name, slot)
		)`,
		`DROP INDEX IF EXISTS idx_spans_service_time`,
		`DROP INDEX IF EXISTS idx_spans_kind_time`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}

// trafficKey is a trafficScope without a narrowing.
type trafficKey struct{ source, serviceID, agentID, serviceName string }

// hourChecks remembers, per app and finished hour, how many rows there are and the sum of their ids, as
// they were when the hour was last compared with its rows. Only this process writes to the database, and
// every write and delete of a request, log or span reports its hour to changed or forget. After a start
// nothing is remembered, so every kept hour is compared once more.
type hourChecks struct {
	mu      sync.Mutex
	sums    map[trafficKey]map[int32]int64 // by the hour's number since 1970
	pending map[hourCheck]struct{}
	last    uint64
}

// hourCheck is a comparison under way. A change of the hour's rows meanwhile makes it void.
type hourCheck struct {
	key  trafficKey
	hour int32
	id   uint64
}

var checkedHours hourChecks

func rowSum(rows, idSum int64) int64 { return idSum<<20 + rows }

func hourNumber(t time.Time) int32 { return int32(t.Unix() / 3600) }

func (s trafficScope) key() trafficKey {
	return trafficKey{s.source, s.serviceID, s.agentID, s.serviceName}
}

func (h *hourChecks) reset() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.sums, h.pending = map[trafficKey]map[int32]int64{}, map[hourCheck]struct{}{}
}

func (h *hourChecks) get(scope trafficScope, start time.Time) (sum int64, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	sum, ok = h.sums[scope.key()][hourNumber(start)]
	return sum, ok
}

// begin must be called before the rows are read, done after they were found to be what is kept.
func (h *hourChecks) begin(scope trafficScope, start time.Time) hourCheck {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.last++
	check := hourCheck{scope.key(), hourNumber(start), h.last}
	h.pending[check] = struct{}{}
	return check
}

func (h *hourChecks) done(check hourCheck, rows, idSum int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, valid := h.pending[check]; !valid {
		return
	}
	if h.sums[check.key] == nil {
		h.sums[check.key] = map[int32]int64{}
	}
	h.sums[check.key][check.hour] = rowSum(rows, idSum)
}

func (h *hourChecks) end(check hourCheck) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.pending, check)
}

// changed must be called after a row was written or deleted, when the transaction has ended. The row counts
// for its app, or for its container and for all containers of the Docker Collector together.
func (h *hourChecks) changed(source, serviceID, agentID, serviceName string, at time.Time) {
	if time.Since(at.Truncate(time.Hour).Add(time.Hour)) < slotSettle {
		return // an hour is kept only later
	}
	hour := hourNumber(at)
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, key := range []trafficKey{{source, serviceID, "", ""}, {source, "", agentID, serviceName}, {source, "", agentID, ""}} {
		delete(h.sums[key], hour)
		for check := range h.pending {
			if check.key == key && check.hour == hour {
				delete(h.pending, check)
			}
		}
	}
}

// forget is changed for all hours of a source that match.
func (h *hourChecks) forget(source string, match func(key trafficKey, start time.Time) bool) {
	matches := func(key trafficKey, hour int32) bool {
		return key.source == source && match(key, time.Unix(int64(hour)*3600, 0))
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for key, hours := range h.sums {
		for hour := range hours {
			if matches(key, hour) {
				delete(hours, hour)
			}
		}
		if len(hours) == 0 {
			delete(h.sums, key)
		}
	}
	for check := range h.pending {
		if matches(check.key, check.hour) {
			delete(h.pending, check)
		}
	}
}
