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

// trafficKey is a trafficScope without a narrowing, and whether its slots or its hours are meant.
type trafficKey struct {
	source, serviceID, agentID, serviceName string
	length                                  time.Duration
}

// trafficChecks remembers, per app and finished slot or hour, how many rows there are and the sum of their
// ids, as they were when it was last compared with its rows. Only this process writes to the database, and
// every write and delete of a request, log or span reports its time to changed or forget. After a start
// nothing is remembered, so everything kept is compared once more.
type trafficChecks struct {
	mu      sync.Mutex
	sums    map[trafficKey]map[int32]rowSum // by the slot's or hour's number since 1970
	pending map[trafficCheck]struct{}
	last    uint64
}

type rowSum struct{ rows, idSum int64 }

// trafficCheck is a comparison under way. A change of its rows meanwhile makes it void.
type trafficCheck struct {
	key    trafficKey
	number int32
	id     uint64
}

var checkedTraffic trafficChecks

func (k trafficKey) number(t time.Time) int32 { return int32(t.Unix() / int64(k.length/time.Second)) }

func (s trafficScope) key(length time.Duration) trafficKey {
	return trafficKey{s.source, s.serviceID, s.agentID, s.serviceName, length}
}

func (h *trafficChecks) reset() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.sums, h.pending = map[trafficKey]map[int32]rowSum{}, map[trafficCheck]struct{}{}
}

func (h *trafficChecks) get(key trafficKey, start time.Time) (sum rowSum, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	sum, ok = h.sums[key][key.number(start)]
	return sum, ok
}

// begin must be called before the rows are read, done after they were found to be what is kept.
func (h *trafficChecks) begin(key trafficKey, start time.Time) trafficCheck {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.last++
	check := trafficCheck{key, key.number(start), h.last}
	h.pending[check] = struct{}{}
	return check
}

func (h *trafficChecks) done(check trafficCheck, rows, idSum int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, valid := h.pending[check]; !valid {
		return
	}
	if h.sums[check.key] == nil {
		h.sums[check.key] = map[int32]rowSum{}
	}
	h.sums[check.key][check.number] = rowSum{rows, idSum}
}

func (h *trafficChecks) end(check trafficCheck) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.pending, check)
}

// changed must be called after a row was written or deleted, when the transaction has ended. The row counts
// for its app, or for its container and for all containers of the Docker Collector together.
func (h *trafficChecks) changed(source, serviceID, agentID, serviceName string, at time.Time) {
	for _, length := range []time.Duration{slotLength, time.Hour} {
		if time.Since(at.Truncate(length).Add(length)) < slotSettle {
			return // it is kept only later, and an hour later than its slots
		}
		h.mu.Lock()
		for _, key := range []trafficKey{{source, serviceID, "", "", length}, {source, "", agentID, serviceName, length}, {source, "", agentID, "", length}} {
			number := key.number(at)
			delete(h.sums[key], number)
			for check := range h.pending {
				if check.key == key && check.number == number {
					delete(h.pending, check)
				}
			}
		}
		h.mu.Unlock()
	}
}

// forget is changed for everything of a source that matches.
func (h *trafficChecks) forget(source string, match func(key trafficKey, start time.Time) bool) {
	matches := func(key trafficKey, number int32) bool {
		return key.source == source && match(key, time.Unix(int64(number)*int64(key.length/time.Second), 0))
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for key, sums := range h.sums {
		for number := range sums {
			if matches(key, number) {
				delete(sums, number)
			}
		}
		if len(sums) == 0 {
			delete(h.sums, key)
		}
	}
	for check := range h.pending {
		if matches(check.key, check.number) {
			delete(h.pending, check)
		}
	}
}
