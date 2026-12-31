package agent

import (
	"context"
	"log"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/webclient"
)

// Names and units of OpenTelemetry's container metrics; throttled has no convention. It is the share of CFS
// periods a container spent stopped at its CPU limit. CPU usage never shows this: it records time spent
// running, not time spent waiting for the next period — yet it stretches tail latency.
const (
	cpuUsageMetric     = "container.cpu.usage"
	memoryUsageMetric  = "container.memory.usage"
	cpuThrottledMetric = "container.cpu.throttled"
)

// containerUsageInterval is as short as the alert on a CPU limit needs. 30 containers add about 6 MB a day to
// Web's database, and reading their counters costs the Collector about 4 CPU seconds an hour.
const containerUsageInterval = 30 * time.Second

// usageSampler turns Docker's cumulative counters into values of the time since the previous sample.
type usageSampler struct {
	prev map[string]discovery.ContainerStats
	at   time.Time
}

// due reports whether it is time for the next sample. Ticks come a little early or late, so the nearest one counts.
func (s *usageSampler) due(now time.Time, tick time.Duration) bool {
	if now.Sub(s.at) < containerUsageInterval-tick/2 {
		return false
	}
	s.at = now
	return true
}

type containerUsage struct {
	cpu       map[string]float64 // cores
	memory    map[string]float64 // bytes
	throttled map[string]float64 // %
}

// sample returns the usage per service. Replicas add up in CPU and memory: the question is which service
// uses up the server. A service with a replica that cannot be judged is left out, as the rest would read as
// a drop. Throttling reports the worst replica: an average would hide the one that is being throttled.
func (s *usageSampler) sample(cur map[string]discovery.ContainerStats) containerUsage {
	out := containerUsage{cpu: map[string]float64{}, memory: map[string]float64{}, throttled: map[string]float64{}}
	noCPU, noMemory := map[string]bool{}, map[string]bool{}
	for id, c := range cur {
		if c.Memory == 0 {
			noMemory[c.ServiceName] = true // not read, or the host does not account memory
		}
		out.memory[c.ServiceName] += float64(c.Memory)

		p, ok := s.prev[id]
		elapsed := c.ReadAt.Sub(p.ReadAt)
		if !ok || p.ReadAt.IsZero() || elapsed <= 0 || c.CPU < p.CPU || c.Periods < p.Periods || c.ThrottledPeriods < p.ThrottledPeriods {
			noCPU[c.ServiceName] = true // first sight or counters restarted — no interval to judge
			continue
		}
		out.cpu[c.ServiceName] += float64(c.CPU-p.CPU) / float64(elapsed)
		if c.Periods == 0 {
			continue // no CPU limit: CFS never throttles it
		}
		ratio := 0.0
		if periods := c.Periods - p.Periods; periods > 0 {
			ratio = float64(c.ThrottledPeriods-p.ThrottledPeriods) * 100 / float64(periods)
		}
		if prev, seen := out.throttled[c.ServiceName]; !seen || ratio > prev {
			out.throttled[c.ServiceName] = ratio
		}
	}
	for service := range noCPU {
		delete(out.cpu, service)
	}
	for service := range noMemory {
		delete(out.memory, service)
	}
	s.prev = cur
	return out
}

func (a *Agent) flushContainerUsage(ctx context.Context) {
	if a.docker == nil || a.web == nil || !a.web.Enabled() || !a.usage.due(time.Now(), a.cfg.WebSyncInterval) {
		return
	}
	stats, err := a.docker.ContainerStatsMap(ctx)
	if err != nil {
		log.Printf("container usage collection failed: %v", err)
		return
	}
	usage := a.usage.sample(stats)
	if err := a.web.SendOTLPGauges(ctx, time.Now(),
		webclient.Gauge{Name: cpuUsageMetric, Unit: "{cpu}", Values: usage.cpu},
		webclient.Gauge{Name: memoryUsageMetric, Unit: "By", Values: usage.memory},
		webclient.Gauge{Name: cpuThrottledMetric, Unit: "%", Values: usage.throttled},
	); err != nil {
		log.Printf("EveryUp Web container usage sync failed: %v", err)
	}
}
