package handlers

import (
	"testing"
	"time"

	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"

	"github.com/aiturn/everyup/internal/models"
)

func projectedPoint(name string, value float64, at time.Time, attributes ...string) *metricspb.Metric {
	var attrs []*commonpb.KeyValue
	for i := 0; i < len(attributes); i += 2 {
		attrs = append(attrs, &commonpb.KeyValue{Key: attributes[i],
			Value: &commonpb.AnyValue{Value: &commonpb.AnyValue_StringValue{StringValue: attributes[i+1]}}})
	}
	return &metricspb.Metric{Name: name, Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{{
		Attributes: attrs, TimeUnixNano: uint64(at.UnixNano()), Value: &metricspb.NumberDataPoint_AsDouble{AsDouble: value},
	}}}}}
}

func projected(host string, metrics ...*metricspb.Metric) *models.SystemMetric {
	metric, _ := projectInfrastructureMetric(&collectormetricspb.ExportMetricsServiceRequest{
		ResourceMetrics: []*metricspb.ResourceMetrics{{ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: metrics}}}},
	}, host)
	return metric
}

// The hostmetrics receiver reports root's reserved blocks as a state of their own. df shows
// this disk as 40%: 38 used of the 95 GiB an ordinary user can fill.
func TestInfrastructureProjectionMatchesDf(t *testing.T) {
	disk := func(state string, gib float64) *metricspb.Metric {
		return projectedPoint("system.filesystem.usage", gib*1024*1024*1024, time.Now(), "state", state, "mountpoint", "/")
	}
	metric := projected("df-host", disk("used", 38), disk("free", 57), disk("reserved", 5))
	if metric.DiskUsage != 40 || metric.DiskTotal != 100 || metric.DiskUsed != 38 {
		t.Fatalf("disk = %v%% %v/%v GiB, want 40%% 38/100", metric.DiskUsage, metric.DiskUsed, metric.DiskTotal)
	}
}

// A disk mounted in two places is one disk, and the space set aside for root is not part of it.
func TestInfrastructureProjectionListsEachDiskOnce(t *testing.T) {
	disk := func(device, mount, state string, gib float64) *metricspb.Metric {
		return projectedPoint("system.filesystem.usage", gib*(1<<30), time.Now(), "device", device, "mountpoint", mount, "state", state)
	}
	var points []*metricspb.Metric
	for _, m := range [][2]string{{"/dev/sda1", "/var/lib/docker/bind"}, {"/dev/sda1", "/"}, {"/dev/sdb1", "/data"}} {
		points = append(points, disk(m[0], m[1], "used", 38), disk(m[0], m[1], "free", 57), disk(m[0], m[1], "reserved", 5))
	}
	got := map[string]models.DiskUsage{}
	for _, d := range projected("two-disks", points...).Disks {
		got[d.Mount] = d
	}
	if len(got) != 2 || got["/"].Percent() != 40 || got["/data"].Percent() != 40 {
		t.Fatalf("disks = %+v, want / and /data at 40%%", got)
	}
}

func TestInfrastructureProjectionLeavesOutLoopbackByEitherName(t *testing.T) {
	const mib = 1024 * 1024
	start := time.Now().Add(-time.Minute)
	for _, attribute := range []string{"device", "network.interface.name"} {
		var metric *models.SystemMetric
		for i := 0; i < 2; i++ {
			at := start.Add(time.Duration(i) * time.Second)
			metric = projected("lo-host-"+attribute,
				projectedPoint("system.network.io", float64(i)*mib, at, attribute, "eth0", "direction", "receive"),
				projectedPoint("system.network.io", float64(i)*10*mib, at, attribute, "lo", "direction", "receive"))
		}
		if metric.NetIn == nil || *metric.NetIn != 1 {
			t.Fatalf("%s: NetIn = %v MB/s, want 1", attribute, metric.NetIn)
		}
	}
}

// Each host moves 1 MiB/s for real; the interfaces are what /sys/class/net shows for that setup.
func TestInfrastructureProjectionCountsTrafficOnce(t *testing.T) {
	const mib = 1024 * 1024
	for _, tc := range []struct {
		name, root string
		traffic    map[string]float64 // MiB/s an interface reports
		links      []string
	}{
		{"bond of two adapters with a VLAN", "", map[string]float64{"lo": 9, "eth0": 0.5, "eth1": 0.5, "bond0": 1, "bond0.10": 1},
			[]string{"eth0/device", "eth0/master", "eth1/device", "eth1/master", "bond0/lower_eth0", "bond0/lower_eth1", "bond0.10/lower_bond0"}},
		{"virtual machine bridge", "", map[string]float64{"eth0": 1, "br0": 1, "vnet0": 1},
			[]string{"eth0/device", "eth0/master", "br0/bridge", "br0/lower_eth0", "vnet0/master", "vnet0/tun_flags"}},
		{"Docker, read from a container", "/hostfs", map[string]float64{"eth0": 1, "docker0": 1, "veth1": 1, "tun0": 1},
			[]string{"eth0/device", "docker0/bridge", "veth1/master", "tun0/tun_flags"}},
		{"Azure accelerated networking", "", map[string]float64{"eth0": 1, "enP1s1": 1},
			[]string{"eth0/device", "eth0/lower_enP1s1", "enP1s1/device", "enP1s1/master", "enP1s1/master/device"}},
		{"two networks", "", map[string]float64{"eth0": 0.25, "eth1": 0.75}, []string{"eth0/device", "eth1/device"}},
		{"system container without hardware", "", map[string]float64{"eth0": 1, "docker0": 1, "veth1": 1}, []string{"docker0/bridge", "veth1/master"}},
		{"configuration that sends no links", "", map[string]float64{"lo": 9, "eth0": 1}, nil},
	} {
		start := time.Now().Add(-time.Minute)
		var metric *models.SystemMetric
		for i := 0; i < 2; i++ {
			at := start.Add(time.Duration(i) * time.Second)
			var points []*metricspb.Metric
			for name, rate := range tc.traffic {
				points = append(points, projectedPoint("system.network.io", float64(i)*rate*mib, at, "network.interface.name", name, "direction", "receive"))
			}
			metric = projected(tc.name, points...)
			// The links come in a batch of their own, which is not a measurement.
			req := &collectormetricspb.ExportMetricsServiceRequest{}
			for _, link := range tc.links {
				req.ResourceMetrics = append(req.ResourceMetrics, &metricspb.ResourceMetrics{
					Resource:     &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "file.path", Value: stringValue(tc.root + "/sys/class/net/" + link)}}},
					ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: []*metricspb.Metric{projectedPoint("file.mtime", 1, at)}}},
				})
			}
			if _, recognized := projectInfrastructureMetric(req, tc.name); recognized != 0 {
				t.Fatalf("%s: the links were stored as a measurement", tc.name)
			}
		}
		if metric.NetIn == nil || *metric.NetIn != 1 {
			t.Errorf("%s: NetIn = %v MB/s, want 1", tc.name, metric.NetIn)
		}
	}
}
