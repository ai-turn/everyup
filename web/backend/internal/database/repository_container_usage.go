package database

import (
	"math"
	"strings"
	"time"
)

const (
	containerCPU    = "container.cpu.usage"    // cores
	containerMemory = "container.memory.usage" // bytes
)

// DockerCollectorMetrics are the metrics the Docker Collector itself sends for the containers.
var DockerCollectorMetrics = []string{containerCPU, containerMemory, "container.cpu.throttled"}

var dockerCollectorMetricList = "'" + strings.Join(DockerCollectorMetrics, "', '") + "'"

// migrateV95 forgets that an app's metrics arrived where only the Docker Collector's own did: until this
// version container.cpu.throttled counted as the app's.
// Added: 2027-01-01
func migrateV95() error {
	_, err := DB.Exec(`DELETE FROM signal_receipts WHERE owner_kind = 'agent' AND signal = 'metrics'
		AND EXISTS (SELECT 1 FROM otel_metrics WHERE agent_id = owner_id AND service_name = signal_receipts.service_name
			AND metric_name = 'container.cpu.throttled')
		AND NOT EXISTS (SELECT 1 FROM otel_metrics WHERE agent_id = owner_id AND service_name = signal_receipts.service_name
			AND metric_name NOT IN (` + dockerCollectorMetricList + `))`)
	return err
}

// ServicesWithAppMetrics returns the containers whose app has sent a metric since the cutoff.
func (r *OtelMetricRepository) ServicesWithAppMetrics(agentID string, since time.Time) ([]string, error) {
	rows, err := Reader.Query(`SELECT DISTINCT service_name FROM otel_metric_series
		WHERE agent_id = ? AND agent_id != '' AND metric_name NOT IN (`+dockerCollectorMetricList+`)
			AND EXISTS (SELECT 1 FROM otel_metric_points WHERE series_id = id AND at >= ?)`, agentID, since.UnixNano())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	names := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		names = append(names, name)
	}
	return names, rows.Err()
}

// UsageSample is one measurement: unix milliseconds and the value.
type UsageSample [2]float64

// ContainerUsage is what the Docker Collector measured of one container, oldest first.
type ContainerUsage struct {
	CPU    []UsageSample `json:"cpu"`    // cores
	Memory []UsageSample `json:"memory"` // bytes
}

// ContainerUsage returns the samples of one container since the cutoff.
func (r *OtelMetricRepository) ContainerUsage(agentID, name string, since time.Time) (*ContainerUsage, error) {
	usage := &ContainerUsage{CPU: []UsageSample{}, Memory: []UsageSample{}}
	err := usageSamples(agentID, name, since, func(_, metric string, sample UsageSample) {
		if metric == containerCPU {
			usage.CPU = append(usage.CPU, sample)
		} else {
			usage.Memory = append(usage.Memory, sample)
		}
	})
	return usage, err
}

func usageSamples(agentID, name string, since time.Time, each func(service, metric string, sample UsageSample)) error {
	// From agent_services: with the name known, the index leads straight to the samples of the window.
	rows, err := Reader.Query(`SELECT s.name, m.metric_name, p.at / 1000000, p.value
		FROM agent_services s
		CROSS JOIN otel_metric_series m ON m.agent_id = s.agent_id AND m.agent_id != '' AND m.service_name = s.name AND m.metric_name IN (?, ?)
		CROSS JOIN otel_metric_points p ON p.series_id = m.id AND p.at >= ?
		WHERE s.agent_id = ? AND (? = '' OR s.name = ?)
		ORDER BY s.name, m.metric_name, p.at`, containerCPU, containerMemory, since.UnixNano(), agentID, name, name)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var service, metric string
		var sample UsageSample
		if err := rows.Scan(&service, &metric, &sample[0], &sample[1]); err != nil {
			return err
		}
		each(service, metric, sample)
	}
	return rows.Err()
}

const (
	// usageLineStep holds two samples of a Docker Collector of before 2027-01 (one in 2 minutes), so a line has no holes of its own.
	usageLineStep = 5 * time.Minute
	// usageFresh is how long a sample is the value now.
	usageFresh = 10 * time.Minute
)

// UsageLine is a value over time as a list shows it: Values are the highest of each step, nil without a sample.
type UsageLine struct {
	Now    *float64   `json:"now"` // nil without a recent sample
	Values []*float64 `json:"values"`
}

// ContainerUsageLine is one container in the list. A line that never had a sample is absent.
type ContainerUsageLine struct {
	ServiceName string     `json:"serviceName"`
	CPU         *UsageLine `json:"cpu,omitempty"`    // cores
	Memory      *UsageLine `json:"memory,omitempty"` // bytes
}

// ContainerUsageLines returns the lines of every container of the agent that has a sample since from.
func (r *OtelMetricRepository) ContainerUsageLines(agentID string, from, now time.Time) ([]*ContainerUsageLine, error) {
	out := []*ContainerUsageLine{}
	steps := int(now.Sub(from) / usageLineStep)
	err := usageSamples(agentID, "", from, func(service, metric string, sample UsageSample) {
		if len(out) == 0 || out[len(out)-1].ServiceName != service {
			out = append(out, &ContainerUsageLine{ServiceName: service})
		}
		line := &out[len(out)-1].CPU
		value := math.Round(sample[1]*1e4) / 1e4
		if metric == containerMemory {
			line = &out[len(out)-1].Memory
		}
		if *line == nil {
			*line = &UsageLine{Values: make([]*float64, steps)}
		}
		age := now.Sub(time.UnixMilli(int64(sample[0])))
		if age < usageFresh {
			(*line).Now = &value
		}
		step := min(max(steps-1-int(age/usageLineStep), 0), steps-1)
		if held := (*line).Values[step]; held == nil || *held < value {
			(*line).Values[step] = &value
		}
	})
	return out, err
}
