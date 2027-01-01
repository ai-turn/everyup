package dbstatus

import "time"

// Trend is what the screens show of one time. A missing value was not measured, or cannot be told: the
// first sample, and the first after the database restarted, have nothing to compare their counters with.
type Trend struct {
	At                    time.Time `json:"at"`
	QueriesPerSecond      *float64  `json:"queriesPerSecond,omitempty"`
	ResponseMs            *float64  `json:"responseMs,omitempty"`
	Connections           *float64  `json:"connections,omitempty"`
	ActiveConnections     *float64  `json:"activeConnections,omitempty"` // that run something
	WaitingClients        *float64  `json:"waitingClients,omitempty"`
	MaxConnections        *float64  `json:"maxConnections,omitempty"`
	CacheHitPercent       *float64  `json:"cacheHitPercent,omitempty"`
	DiskReadPerSecond     *float64  `json:"diskReadBytesPerSecond,omitempty"`
	SizeBytes             *float64  `json:"sizeBytes,omitempty"`
	Keys                  *float64  `json:"keys,omitempty"`
	ExpiredPerSecond      *float64  `json:"expiredKeysPerSecond,omitempty"`
	EvictedKeys           *float64  `json:"evictedKeys,omitempty"` // since the point before
	Deadlocks             *float64  `json:"deadlocks,omitempty"`   // since the point before
	Replicas              *float64  `json:"replicas,omitempty"`
	ReplicationLagSeconds *float64  `json:"replicationLagSeconds,omitempty"`
	ReplicationStopped    bool      `json:"replicationStopped,omitempty"`
	MemoryBytes           *float64  `json:"memoryBytes,omitempty"`
	MemoryLimitBytes      *float64  `json:"memoryLimitBytes,omitempty"`
	UptimeSeconds         *float64  `json:"uptimeSeconds,omitempty"`
	BlockedSessions       *float64  `json:"blockedSessions,omitempty"`
	LongestTransactionSec *float64  `json:"longestTransactionSeconds,omitempty"`
	Max                   *TrendMax `json:"max,omitempty"` // only where the values are averages of an hour or more
}

// TrendMax has the highest of what a point is the average of.
type TrendMax struct {
	QueriesPerSecond *float64 `json:"queriesPerSecond,omitempty"`
	ResponseMs       *float64 `json:"responseMs,omitempty"`
	Connections      *float64 `json:"connections,omitempty"`
	SizeBytes        *float64 `json:"sizeBytes,omitempty"`
}

// longestGap is how old the sample before may be: over a longer time the average says nothing.
const longestGap = 10 * time.Minute

// Trends turns samples in time order into what is shown. Deadlocks and evicted keys count from the first sample on, so
// that points can be left out before CountEvents makes the differences.
func Trends(samples []Sample) []Trend {
	samples = Join(samples)
	out := make([]Trend, 0, len(samples))
	type reading struct {
		at    time.Time
		value float64
	}
	var last [ValueCount]*reading
	var uptime *float64
	var deadlocks, evicted *float64
	count := func(total **float64, n float64) {
		if *total != nil {
			n += **total
		}
		*total = &n
	}
	for i := range samples {
		s := &samples[i]
		if up := s.V[Uptime]; up != nil {
			if uptime != nil && *up < *uptime { // restarted: the counters began again at 0
				last = [ValueCount]*reading{}
			}
			uptime = up
		}
		var rose [ValueCount]*float64
		var seconds float64
		for _, c := range []Value{Queries, ExecMs, CacheHits, CacheMisses, DiskRead, Expired, Evicted, Deadlocks} {
			v := s.V[c]
			if v == nil {
				continue
			}
			if before := last[c]; before != nil && *v >= before.value && s.At.Sub(before.at) <= longestGap && s.At.After(before.at) {
				rise := *v - before.value
				rose[c], seconds = &rise, s.At.Sub(before.at).Seconds()
			}
			last[c] = &reading{s.At, *v}
		}
		t := Trend{At: s.At, QueriesPerSecond: s.V[QueryRate], ResponseMs: s.V[ResponseMs], Connections: s.V[Connections],
			MaxConnections: s.V[MaxConnections], CacheHitPercent: s.V[CacheHitPercent], SizeBytes: s.V[SizeBytes], Keys: s.V[Keys],
			ReplicationLagSeconds: s.V[ReplicationLag], MemoryBytes: s.V[MemoryBytes], UptimeSeconds: s.V[Uptime],
			ActiveConnections: s.V[ActiveConnections], WaitingClients: s.V[WaitingClients], Replicas: s.V[Replicas],
			BlockedSessions: s.V[Blocked], LongestTransactionSec: s.V[LongestTransaction]}
		if n := rose[Queries]; n != nil {
			rate := *n / seconds
			t.QueriesPerSecond = &rate
			if ms := rose[ExecMs]; ms != nil && *n > 0 && *ms+*s.V[ExecMs] > 0 { // 0 since the start: the times are not kept
				average := *ms / *n
				t.ResponseMs = &average
			}
		}
		if hits, misses := rose[CacheHits], rose[CacheMisses]; hits != nil && misses != nil && *hits+*misses > 0 {
			percent := 100 * *hits / (*hits + *misses)
			t.CacheHitPercent = &percent
		}
		for c, to := range map[Value]**float64{DiskRead: &t.DiskReadPerSecond, Expired: &t.ExpiredPerSecond} {
			if n := rose[c]; n != nil {
				rate := *n / seconds
				*to = &rate
			}
		}
		if limit := s.V[MemoryLimit]; limit != nil && *limit > 0 {
			t.MemoryLimitBytes = limit
		}
		if running := s.V[ReplicationRunning]; running != nil {
			t.ReplicationStopped = *running == 0
		}
		if n := rose[Deadlocks]; n != nil {
			count(&deadlocks, *n)
		} else if rate := s.V[DeadlockRate]; rate != nil && i > 0 {
			count(&deadlocks, *rate*min(s.At.Sub(samples[i-1].At), longestGap).Seconds())
		}
		if n := rose[Evicted]; n != nil {
			count(&evicted, *n)
		}
		t.Deadlocks, t.EvictedKeys = deadlocks, evicted
		out = append(out, t)
	}
	return out
}

// events are the fields that count what happened.
func (t *Trend) events() [2]**float64 { return [2]**float64{&t.Deadlocks, &t.EvictedKeys} }

// Since leaves out the points before from, and what they counted.
func Since(points []Trend, from time.Time) []Trend {
	first := 0
	for first < len(points) && points[first].At.Before(from) {
		first++
	}
	if first > 0 {
		before := points[first-1]
		for i := first; i < len(points); i++ {
			for f, total := range points[i].events() {
				if start := *before.events()[f]; start != nil && *total != nil {
					n := **total - *start
					*total = &n
				}
			}
		}
	}
	return points[first:]
}

// CountEvents makes each point's deadlocks and evicted keys those since the point before.
func CountEvents(points []Trend) {
	var before [2]float64
	for i := range points {
		for f, total := range points[i].events() {
			if *total != nil {
				n := **total - before[f]
				*total, before[f] = &n, **total
			}
		}
	}
}

// Latest is the newest of every value, for the list.
func Latest(points []Trend) *Trend {
	if len(points) == 0 {
		return nil
	}
	now := points[len(points)-1]
	now.Deadlocks, now.EvictedKeys = nil, nil
	for i := len(points) - 2; i >= 0; i-- {
		p := &points[i]
		for _, f := range [][2]**float64{{&now.QueriesPerSecond, &p.QueriesPerSecond}, {&now.ResponseMs, &p.ResponseMs}, {&now.Connections, &p.Connections},
			{&now.MaxConnections, &p.MaxConnections}, {&now.CacheHitPercent, &p.CacheHitPercent}, {&now.SizeBytes, &p.SizeBytes}, {&now.Keys, &p.Keys},
			{&now.ReplicationLagSeconds, &p.ReplicationLagSeconds}, {&now.MemoryBytes, &p.MemoryBytes}, {&now.MemoryLimitBytes, &p.MemoryLimitBytes},
			{&now.UptimeSeconds, &p.UptimeSeconds}, {&now.BlockedSessions, &p.BlockedSessions}, {&now.LongestTransactionSec, &p.LongestTransactionSec},
			{&now.ActiveConnections, &p.ActiveConnections}, {&now.WaitingClients, &p.WaitingClients}, {&now.Replicas, &p.Replicas},
			{&now.DiskReadPerSecond, &p.DiskReadPerSecond}, {&now.ExpiredPerSecond, &p.ExpiredPerSecond}} {
			if *f[0] == nil {
				*f[0] = *f[1]
			}
		}
	}
	return &now
}
