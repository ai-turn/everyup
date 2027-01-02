package database

import (
	"math"
	"slices"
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

// UsageSample is one measurement: unix milliseconds and the value. One that stands for hours has the
// average as its value and the highest after it.
type UsageSample []float64

// ContainerUsage is what the Docker Collector measured of one container, oldest first.
type ContainerUsage struct {
	CPU    []UsageSample `json:"cpu"`    // cores
	Memory []UsageSample `json:"memory"` // bytes
	// Summary is over every sample, also those a long window leaves out.
	Summary struct {
		CPU    *UsageSummary `json:"cpu"`
		Memory *UsageSummary `json:"memory"`
	} `json:"summary"`
}

// UsageSummary is the average and the highest of a line, nil without a value.
type UsageSummary struct {
	Avg float64 `json:"avg"`
	Max float64 `json:"max"`
}

type usageTotal struct {
	sum, max float64
	n        int
}

func (t *usageTotal) add(v float64) {
	if t.n == 0 || v > t.max {
		t.max = v
	}
	t.sum += v
	t.n++
}

func (t *usageTotal) merge(more usageTotal) {
	if more.n == 0 {
		return
	}
	if t.n == 0 || more.max > t.max {
		t.max = more.max
	}
	t.sum, t.n = t.sum+more.sum, t.n+more.n
}

func (t usageTotal) summary(decimals int) *UsageSummary {
	if t.n == 0 {
		return nil
	}
	return &UsageSummary{Avg: roundTo(t.sum/float64(t.n), decimals), Max: roundTo(t.max, decimals)}
}

// ContainerUsage returns the samples of one container in the window: of each step those with the lowest and
// the highest CPU and memory. Both lines have the same times.
func (r *OtelMetricRepository) ContainerUsage(agentID, name string, from, to time.Time, step time.Duration) (*ContainerUsage, error) {
	type row struct {
		at          int64
		cpu, memory *float64
	}
	var cpu, memory usageTotal
	rows := []row{}
	next := 0 // the metrics come one after the other, both in time order
	err := usageSamples(agentID, name, from, to, func(_, metric string, sample UsageSample) {
		at, value := int64(sample[0]), sample[1]
		if metric == containerCPU {
			cpu.add(value)
			rows = append(rows, row{at: at, cpu: &value})
			return
		}
		memory.add(value)
		for next < len(rows) && rows[next].at < at {
			next++
		}
		if next < len(rows) && rows[next].at == at {
			rows[next].memory = &value
		} else {
			rows = slices.Insert(rows, next, row{at: at, memory: &value})
		}
	})
	usage := &ContainerUsage{CPU: []UsageSample{}, Memory: []UsageSample{}}
	usage.Summary.CPU, usage.Summary.Memory = cpu.summary(4), memory.summary(0)
	for _, r := range thinRows(rows, step, func(r *row) time.Time { return time.UnixMilli(r.at) },
		func(r *row) *float64 { return r.cpu }, func(r *row) *float64 { return r.memory }) {
		if r.cpu != nil {
			usage.CPU = append(usage.CPU, UsageSample{float64(r.at), *r.cpu})
		}
		if r.memory != nil {
			usage.Memory = append(usage.Memory, UsageSample{float64(r.at), *r.memory})
		}
	}
	return usage, err
}

// ContainerLongUsage is ContainerUsage from the hours that outlive the samples.
func (r *OtelMetricRepository) ContainerLongUsage(agentID, name string, from, to time.Time, step time.Duration) (*ContainerUsage, error) {
	lines, err := usageHours(hoursOfContainer, agentID, name, from, to, step, func(metric string) int { return map[string]int{usageCPU: 4}[metric] })
	if err != nil {
		return nil, err
	}
	samples := func(metric string) []UsageSample {
		out := []UsageSample{}
		for _, step := range lines[usageKind{metric: metric}].steps {
			out = append(out, UsageSample{float64(step.At.UnixMilli()), step.Average, step.Max})
		}
		return out
	}
	usage := &ContainerUsage{CPU: samples(usageCPU), Memory: samples(usageMemory)}
	usage.Summary.CPU, usage.Summary.Memory = lines[usageKind{metric: usageCPU}].summary, lines[usageKind{metric: usageMemory}].summary
	return usage, nil
}

func usageSamples(agentID, name string, from, to time.Time, each func(service, metric string, sample UsageSample)) error {
	// From agent_services: with the name known, the index leads straight to the samples of the window.
	rows, err := Reader.Query(`SELECT s.name, m.metric_name, p.at / 1000000, p.value
		FROM agent_services s
		CROSS JOIN otel_metric_series m ON m.agent_id = s.agent_id AND m.agent_id != '' AND m.service_name = s.name AND m.metric_name IN (?, ?)
		CROSS JOIN otel_metric_points p ON p.series_id = m.id AND p.at >= ? AND p.at <= ?
		WHERE s.agent_id = ? AND (? = '' OR s.name = ?)
		ORDER BY s.name, m.metric_name, p.at`, containerCPU, containerMemory, from.UnixNano(), to.UnixNano(), agentID, name, name)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var service, metric string
		sample := UsageSample{0, 0}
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
	Now           *float64   `json:"now"` // nil without a recent sample, and for a window that is over
	*UsageSummary            // of a window
	Values        []*float64 `json:"values"`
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
	err := usageSamples(agentID, "", from, now, func(service, metric string, sample UsageSample) {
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

// ContainerUsageWindow returns the lines of every container of the agent that has a sample in the window,
// with the average and the highest of all its samples. hourly reads the hours that outlive the samples.
func (r *OtelMetricRepository) ContainerUsageWindow(agentID string, from, to time.Time, step time.Duration, hourly bool) ([]*ContainerUsageLine, error) {
	find, unit := `SELECT m.id, s.name, m.metric_name = ?1 FROM agent_services s
		CROSS JOIN otel_metric_series m ON m.agent_id = s.agent_id AND m.agent_id != '' AND m.service_name = s.name AND m.metric_name IN (?1, ?2)
		WHERE s.agent_id = ?3 ORDER BY 2, 3`, time.Nanosecond
	// One query per series: in the order of the key the steps need no sorting.
	read := `SELECT (at - ?2) / ?4 AS step, COUNT(*), SUM(value), MAX(value) FROM otel_metric_points
		WHERE series_id = ?1 AND at >= ?2 AND at <= ?3 GROUP BY step`
	args := []any{containerCPU, containerMemory, agentID}
	if hourly {
		find, unit = `SELECT h.id, s.name, h.metric = ?1 FROM agent_services s
			CROSS JOIN hour_series h ON h.target_kind = ?4 AND h.target_id = s.agent_id AND h.name = s.name AND h.metric IN (?1, ?2)
			WHERE s.agent_id = ?3 ORDER BY 2, 3`, time.Second
		read = `SELECT (hour - ?2) / ?4 AS step, SUM(samples), SUM(average * samples), MAX(highest) FROM hour_values
			WHERE series_id = ?1 AND hour >= ?2 AND hour <= ?3 GROUP BY step`
		args = []any{usageCPU, usageMemory, agentID, hoursOfContainer}
		from = from.Truncate(time.Hour)
	}
	type series struct {
		id     int64
		name   string
		cpu    bool
		total  usageTotal
		values []*float64
	}
	var found []*series
	rows, err := Reader.Query(find, args...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		s := &series{}
		if err := rows.Scan(&s.id, &s.name, &s.cpu); err != nil {
			rows.Close()
			return nil, err
		}
		found = append(found, s)
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	steps := int(to.Sub(from)/step) + 1
	if err := InParallel(len(found), func(i int) error {
		s := found[i]
		s.values = make([]*float64, steps)
		rows, err := Reader.Query(read, s.id, from.UnixNano()/int64(unit), to.UnixNano()/int64(unit), int64(step/unit))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var at, samples int
			var sum, highest float64
			if err := rows.Scan(&at, &samples, &sum, &highest); err != nil {
				return err
			}
			s.total.merge(usageTotal{sum: sum, max: highest, n: samples})
			s.values[at] = &highest
		}
		return rows.Err()
	}); err != nil {
		return nil, err
	}

	out := []*ContainerUsageLine{}
	for i, s := range found {
		// A container that was made again can have a series for each.
		if i+1 < len(found) && found[i+1].name == s.name && found[i+1].cpu == s.cpu {
			next := found[i+1]
			next.total.merge(s.total)
			for at, value := range s.values {
				if held := next.values[at]; value != nil && (held == nil || *held < *value) {
					next.values[at] = value
				}
			}
			continue
		}
		if s.total.n == 0 {
			continue
		}
		if len(out) == 0 || out[len(out)-1].ServiceName != s.name {
			out = append(out, &ContainerUsageLine{ServiceName: s.name})
		}
		line, decimals := &out[len(out)-1].Memory, 0
		if s.cpu {
			line, decimals = &out[len(out)-1].CPU, 4
		}
		for _, value := range s.values {
			if value != nil {
				*value = roundTo(*value, decimals)
			}
		}
		*line = &UsageLine{UsageSummary: s.total.summary(decimals), Values: s.values}
	}
	if time.Since(to) < time.Minute {
		return out, r.addUsageNow(agentID, to, out)
	}
	return out, nil
}

// addUsageNow fills Now of every line from the samples, also when the line comes from the hours.
func (r *OtelMetricRepository) addUsageNow(agentID string, now time.Time, lines []*ContainerUsageLine) error {
	// SQLite takes value from the row that holds the MAX.
	rows, err := Reader.Query(`SELECT m.service_name, m.metric_name = ?1, p.value, MAX(p.at) FROM otel_metric_series m
		CROSS JOIN otel_metric_points p ON p.series_id = m.id AND p.at >= ?4 AND p.at <= ?5
		WHERE m.agent_id = ?3 AND m.agent_id != '' AND m.metric_name IN (?1, ?2) GROUP BY 1, 2`,
		containerCPU, containerMemory, agentID, now.Add(-usageFresh).UnixNano(), now.UnixNano())
	if err != nil {
		return err
	}
	defer rows.Close()
	latest := map[string][2]*float64{}
	for rows.Next() {
		var name string
		var cpu bool
		var value float64
		var at int64
		if err := rows.Scan(&name, &cpu, &value, &at); err != nil {
			return err
		}
		value = roundTo(value, 4)
		pair := latest[name]
		if cpu {
			pair[0] = &value
		} else {
			pair[1] = &value
		}
		latest[name] = pair
	}
	for _, line := range lines {
		if line.CPU != nil {
			line.CPU.Now = latest[line.ServiceName][0]
		}
		if line.Memory != nil {
			line.Memory.Now = latest[line.ServiceName][1]
		}
	}
	return rows.Err()
}
