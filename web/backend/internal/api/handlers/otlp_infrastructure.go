package handlers

import (
	"encoding/json"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/collector"
	"github.com/aiturn/everyup/internal/models"
	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
)

type filesystemUsage struct {
	mount    string
	device   string
	percent  *float64
	used     float64
	reserved float64 // set aside for root; df leaves it out of the percentage
	total    float64
}

// system.network.io is a running byte total, so a rate needs the previous batch's total of the same interface.
type networkCounter struct {
	received, transmitted float64
	at                    time.Time
}

// ponytail: in-memory, so the first batch after a restart records 0 MB/s; persist the
// counters if that gap ever matters.
var (
	networkCountersMu sync.Mutex
	networkCounters   = map[string]map[string]networkCounter{} // host, interface
	networkLinks      = map[string]collector.InterfaceLinks{}
	packetCounters    = map[packetCounterKey]models.OtelMetric{}
)

func projectInfrastructureMetric(req *collectormetricspb.ExportMetricsServiceRequest, resourceID string) (*models.SystemMetric, int) {
	// CreatedAt is the newest data point's time, so a delayed or retried batch lands where it
	// was measured. Receipt time is only the fallback for points sent without a timestamp.
	metric := &models.SystemMetric{HostID: resourceID}
	cpuIdle := make([]float64, 0)
	cpuBusyByCore := make(map[string]float64)
	memStates := make(map[string]float64)
	filesystems := make(map[string]*filesystemUsage)
	var cpuDirect, memPercent *float64
	network := map[string]networkCounter{}
	links := networkTopology(req, resourceID)
	recognized := 0

	for _, resourceMetrics := range req.ResourceMetrics {
		for _, scopeMetrics := range resourceMetrics.ScopeMetrics {
			for _, otelMetric := range scopeMetrics.Metrics {
				rows, ok := flattenMetric(otelMetric)
				if !ok {
					continue
				}
				for _, row := range rows {
					attrs := map[string]interface{}{}
					_ = json.Unmarshal(row.Attributes, &attrs)
					state := strings.ToLower(firstMetricAttribute(attrs, "state", "type"))
					switch row.MetricName {
					case "system.cpu.utilization", "system.cpu.logical.utilization":
						recognized++
						value := ratioPercent(row.Value)
						if state == "idle" {
							cpuIdle = append(cpuIdle, value)
						} else if state == "" {
							cpuDirect = &value
						} else {
							core := firstMetricAttribute(attrs, "cpu.logical_number", "cpu")
							cpuBusyByCore[core] += value
						}
					case "system.cpu.usage":
						recognized++
						value := ratioPercent(row.Value)
						cpuDirect = &value
					case "system.memory.utilization":
						recognized++
						value := ratioPercent(row.Value)
						if state == "used" || state == "" {
							memPercent = &value
						} else if state == "free" && memPercent == nil {
							used := 100 - value
							memPercent = &used
						}
					case "system.memory.usage":
						recognized++
						memStates[state] += row.Value
					case "system.cpu.load_average.1m":
						recognized++
						metric.LoadAverage = &row.Value
					case "system.paging.usage":
						recognized++
						if state == "used" {
							if metric.SwapUsed == nil {
								metric.SwapUsed = new(float64)
							}
							*metric.SwapUsed += row.Value
						}
					case "system.network.errors", "system.network.dropped":
						recognized++
						// Always differenced, so an interface that starts to count has a baseline.
						if delta, ok := packetDelta(resourceID, row); ok && links.Counts(firstMetricAttribute(attrs, "network.interface.name", "device")) {
							target := &metric.NetErrors
							if row.MetricName == "system.network.dropped" {
								target = &metric.NetDrops
							}
							if *target == nil {
								*target = new(float64)
							}
							**target += delta
						}
					case "system.filesystem.utilization", "system.filesystem.usage":
						recognized++
						mount := firstMetricAttribute(attrs, "mountpoint", "system.filesystem.mountpoint")
						key := mount
						if key == "" {
							key = firstMetricAttribute(attrs, "device")
						}
						usage := filesystems[key]
						if usage == nil {
							usage = &filesystemUsage{mount: mount, device: firstMetricAttribute(attrs, "device")}
							filesystems[key] = usage
						}
						if row.MetricName == "system.filesystem.utilization" {
							if state == "used" || state == "" {
								value := ratioPercent(row.Value)
								usage.percent = &value
							}
							break
						}
						usage.total += row.Value
						switch state {
						case "used":
							usage.used += row.Value
						case "reserved":
							usage.reserved += row.Value
						}
					case "system.network.io":
						recognized++
						name := firstMetricAttribute(attrs, "network.interface.name", "device")
						counter := network[name]
						switch firstMetricAttribute(attrs, "direction") {
						case "receive":
							counter.received += row.Value
						case "transmit":
							counter.transmitted += row.Value
						}
						if row.CreatedAt.After(counter.at) {
							counter.at = row.CreatedAt
						}
						network[name] = counter
					}
					if row.CreatedAt.Unix() > 0 && row.CreatedAt.After(metric.CreatedAt) {
						metric.CreatedAt = row.CreatedAt
					}
				}
			}
		}
	}

	if metric.CreatedAt.IsZero() {
		metric.CreatedAt = time.Now()
	}

	switch {
	case len(cpuIdle) > 0:
		metric.CPUUsage = clampPercent(100 - average(cpuIdle))
	case cpuDirect != nil:
		metric.CPUUsage = clampPercent(*cpuDirect)
	case len(cpuBusyByCore) > 0:
		values := make([]float64, 0, len(cpuBusyByCore))
		for _, value := range cpuBusyByCore {
			values = append(values, value)
		}
		metric.CPUUsage = clampPercent(average(values))
	}

	if len(memStates) > 0 {
		var total float64
		for _, value := range memStates {
			total += value
		}
		used := memStates["used"]
		if used == 0 {
			used = total - memStates["free"]
		}
		metric.MemTotal = bytesToGiB(total)
		metric.MemUsed = bytesToGiB(used)
		if total > 0 {
			metric.MemUsage = clampPercent(used / total * 100)
		}
	} else if memPercent != nil {
		metric.MemUsage = clampPercent(*memPercent)
	}

	var selectedDisk string
	var hasDisk bool
	for key, usage := range filesystems {
		if usage.total <= 0 && usage.percent == nil {
			continue
		}
		var percent float64
		if usable := usage.total - usage.reserved; usable > 0 {
			percent = usage.used / usable * 100
		}
		if usage.percent != nil {
			percent = math.Max(percent, *usage.percent)
		}
		percent = clampPercent(percent)
		if !hasDisk || percent > metric.DiskUsage || (percent == metric.DiskUsage && key < selectedDisk) {
			selectedDisk, hasDisk = key, true
			metric.DiskUsage = percent
			metric.DiskTotal = bytesToGiB(usage.total)
			metric.DiskUsed = bytesToGiB(usage.used)
			metric.DiskMount = usage.mount
		}
	}
	metric.Disks = mountedDisks(filesystems)
	if len(network) > 0 {
		metric.NetIn, metric.NetOut = networkRate(resourceID, network, links)
	}
	return metric, recognized
}

// mountedDisks lists each disk once: a device mounted in several places goes by its shortest path.
func mountedDisks(filesystems map[string]*filesystemUsage) []models.DiskUsage {
	byDevice := map[string]models.DiskUsage{}
	for key, usage := range filesystems {
		size := usage.total - usage.reserved
		if size <= 0 {
			continue
		}
		device := usage.device
		if device == "" {
			device = key
		}
		seen, ok := byDevice[device]
		if !ok || len(key) < len(seen.Mount) || (len(key) == len(seen.Mount) && key < seen.Mount) {
			byDevice[device] = models.DiskUsage{Mount: key, Used: usage.used, Size: size}
		}
	}
	disks := make([]models.DiskUsage, 0, len(byDevice))
	for _, disk := range byDevice {
		disks = append(disks, disk)
	}
	return disks
}

type packetCounterKey struct{ host, metric, attributes string }

// OTLP cumulative counters are differenced per interface and direction. Baselines
// without an earlier sample have no interval count to contribute.
func packetDelta(host string, row models.OtelMetric) (float64, bool) {
	key := packetCounterKey{host, row.MetricName, string(row.Attributes)}
	networkCountersMu.Lock()
	defer networkCountersMu.Unlock()
	previous, exists := packetCounters[key]
	if exists && !row.CreatedAt.After(previous.CreatedAt) {
		return 0, false
	}
	packetCounters[key] = row
	if row.Temporality == int(metricspb.AggregationTemporality_AGGREGATION_TEMPORALITY_DELTA) {
		return row.Value, true
	}
	if !exists || row.StartTimeUnixNano != previous.StartTimeUnixNano || row.Value < previous.Value {
		return 0, false
	}
	return row.Value - previous.Value, true
}

// networkTopology reads the interface links in this batch, or returns the last ones the host sent:
// metrics of two receivers arrive in separate batches. The Collector's file_stats receiver sends them
// with every scrape, so an interface added later is judged too. A server whose configuration does not
// send them adds up every interface but loopback.
func networkTopology(req *collectormetricspb.ExportMetricsServiceRequest, host string) collector.InterfaceLinks {
	links := collector.InterfaceLinks{}
	for _, resourceMetrics := range req.ResourceMetrics {
		path, _ := attrsToMap(resourceMetrics.GetResource().GetAttributes())["file.path"].(string)
		links.Add(path)
	}
	networkCountersMu.Lock()
	defer networkCountersMu.Unlock()
	if len(links) > 0 {
		networkLinks[host] = links
	}
	return networkLinks[host]
}

// networkRate turns two consecutive byte totals of each interface into MB/s. A first batch or a counter
// reset (a server restart) has nothing to subtract from; with no interface to compare, the rate is
// unknown and not 0.
func networkRate(resourceID string, current map[string]networkCounter, links collector.InterfaceLinks) (*float64, *float64) {
	networkCountersMu.Lock()
	previous := networkCounters[resourceID]
	networkCounters[resourceID] = current
	networkCountersMu.Unlock()

	var in, out float64
	known := false
	for name, now := range current {
		before, ok := previous[name]
		seconds := now.at.Sub(before.at).Seconds()
		if !ok || !links.Counts(name) || seconds <= 0 || now.received < before.received || now.transmitted < before.transmitted {
			continue
		}
		known = true
		in += (now.received - before.received) / seconds
		out += (now.transmitted - before.transmitted) / seconds
	}
	if !known {
		return nil, nil
	}
	in, out = toMiB(in), toMiB(out)
	return &in, &out
}

func toMiB(bytes float64) float64 {
	return math.Round(bytes/(1024*1024)*1000) / 1000
}

func fillMissingInfrastructureValues(metric, previous *models.SystemMetric) {
	if metric.CPUUsage == 0 {
		metric.CPUUsage = previous.CPUUsage
	}
	if metric.MemTotal == 0 {
		metric.MemTotal, metric.MemUsed = previous.MemTotal, previous.MemUsed
		if metric.MemUsage == 0 {
			metric.MemUsage = previous.MemUsage
		}
	}
	if metric.DiskTotal == 0 {
		metric.DiskTotal, metric.DiskUsed = previous.DiskTotal, previous.DiskUsed
		if metric.DiskUsage == 0 {
			metric.DiskUsage = previous.DiskUsage
			metric.DiskMount = previous.DiskMount
		}
	}
}

func firstMetricAttribute(attrs map[string]interface{}, keys ...string) string {
	for _, key := range keys {
		if value, ok := attrs[key].(string); ok && value != "" {
			return value
		}
	}
	return ""
}

func ratioPercent(value float64) float64 {
	if math.Abs(value) <= 1 {
		return value * 100
	}
	return value
}

func clampPercent(value float64) float64 {
	return math.Max(0, math.Min(100, value))
}

func average(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	var total float64
	for _, value := range values {
		total += value
	}
	return total / float64(len(values))
}

// Two decimals — the gauges print this value as is.
func bytesToGiB(value float64) float64 {
	return math.Round(value/(1024*1024*1024)*100) / 100
}
