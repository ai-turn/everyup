package agent

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
)

var t0 = time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)

func stats(service string, second int, cpuSeconds float64, memory uint64) discovery.ContainerStats {
	return discovery.ContainerStats{ServiceName: service, ReadAt: t0.Add(time.Duration(second) * time.Second), CPU: uint64(cpuSeconds * 1e9), Memory: memory}
}

func TestUsageAddsUpReplicas(t *testing.T) {
	var s usageSampler
	got := s.sample(map[string]discovery.ContainerStats{"a": stats("api", 0, 100, 10), "b": stats("api", 0, 5, 20), "c": stats("db", 0, 1, 7)})
	if len(got.cpu) != 0 || got.memory["api"] != 30 || got.memory["db"] != 7 {
		t.Fatalf("first sample has memory but no interval, got %+v", got)
	}
	got = s.sample(map[string]discovery.ContainerStats{"a": stats("api", 120, 280, 10), "b": stats("api", 120, 65, 20), "c": stats("db", 120, 1, 7)})
	if got.cpu["api"] != 2 || got.cpu["db"] != 0 || len(got.cpu) != 2 {
		t.Fatalf("got %v, want api=1.5+0.5 db=0", got.cpu)
	}
}

func TestUsageSkipsWhatItCannotJudge(t *testing.T) {
	s := usageSampler{prev: map[string]discovery.ContainerStats{
		"restarted": stats("web", 0, 50, 1), "kept": stats("api", 0, 10, 1), "failed-before": {ServiceName: "db"}, "fails": stats("job", 0, 1, 1),
	}}
	got := s.sample(map[string]discovery.ContainerStats{
		"restarted":     stats("web", 120, 3, 1),
		"kept":          stats("api", 120, 20, 1),
		"new":           stats("api", 120, 1, 1), // half of the service would read as a drop
		"failed-before": stats("db", 120, 500, 1),
		"fails":         {ServiceName: "job"},
	})
	if len(got.cpu) != 0 {
		t.Fatalf("cpu = %v, want none", got.cpu)
	}
	if _, ok := got.memory["job"]; ok || got.memory["api"] != 2 {
		t.Fatalf("memory = %v", got.memory)
	}
}

func TestUsageIsDueEvery30Seconds(t *testing.T) {
	for tick, want := range map[time.Duration]int{10 * time.Second: 40, 30 * time.Second: 40, 2 * time.Minute: 10} {
		var s usageSampler
		sent := 0
		for at := time.Duration(0); at < 20*time.Minute; at += tick {
			jitter := time.Duration(int(at/tick)%3-1) * 100 * time.Millisecond
			if s.due(t0.Add(at+jitter), tick) {
				sent++
			}
		}
		if sent != want {
			t.Errorf("tick %v: %d samples in 20 minutes, want %d", tick, sent, want)
		}
	}
}

func throttling(service string, second int, periods, throttled uint64) discovery.ContainerStats {
	c := stats(service, second, float64(second), 1)
	c.Periods, c.ThrottledPeriods = periods, throttled
	return c
}

func TestThrottledRatioPerInterval(t *testing.T) {
	var s usageSampler
	if got := s.sample(map[string]discovery.ContainerStats{"c1": throttling("api", 0, 100, 10)}).throttled; len(got) != 0 {
		t.Fatalf("first sample has no interval, got %v", got)
	}
	got := s.sample(map[string]discovery.ContainerStats{
		"c1": throttling("api", 30, 300, 60),  // 50/200 = 25%
		"c2": throttling("worker", 30, 50, 5), // new replica, no baseline
		"c3": throttling("unlimited", 30, 0, 0),
	}).throttled
	if len(got) != 1 || got["api"] != 25 {
		t.Fatalf("got %v, want api=25", got)
	}
	got = s.sample(map[string]discovery.ContainerStats{
		"c1": throttling("api", 60, 300, 60),    // idle: 0 periods ran
		"c2": throttling("worker", 60, 150, 85), // 80/100 = 80%
		"c3": throttling("unlimited", 60, 0, 0),
		"c4": throttling("api", 60, 10, 0), // recreated, no baseline
	}).throttled
	if len(got) != 2 || got["api"] != 0 || got["worker"] != 80 {
		t.Fatalf("got %v, want api=0 worker=80", got)
	}
}

// Replicas report the worst one; an average would hide a throttled replica.
func TestThrottledTakesMaxAcrossReplicas(t *testing.T) {
	s := usageSampler{prev: map[string]discovery.ContainerStats{"a": throttling("api", 0, 0, 0), "b": throttling("api", 0, 0, 0)}}
	got := s.sample(map[string]discovery.ContainerStats{"a": throttling("api", 30, 100, 5), "b": throttling("api", 30, 100, 70)}).throttled
	if got["api"] != 70 {
		t.Fatalf("api = %v, want 70", got["api"])
	}
}
