package alerter

import (
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// disk_forecast rules: how long until a disk is full at the rate it has grown lately, for each disk
// on its own.
const (
	forecastWindow = 6 * time.Hour // how far back the usage must not have been as high as now
	forecastRecent = 3 * time.Hour // the rate is taken from this, in three parts that must all have grown
	// With less history there is no verdict: after one hour, a burst that is about to end looks like growth.
	forecastMinimum = 90 * time.Minute
	forecastMaxGap  = 30 * time.Minute

	forecastMinPercent     = 60.0 // a disk with less usage never alerts
	forecastRecoverPercent = 57.0 // and one below this has recovered whatever its rate
	forecastFullPercent    = 95.0 // from here on a disk that stopped growing may just be full: no recovery
	forecastRecoverSlack   = 1.5  // an alert ends when this many times the rule's hours are left
	defaultForecastHours   = 24.0
)

// DiskForecast is where one disk is heading.
type DiskForecast struct {
	Mount        string  `json:"mount"`
	Percent      float64 `json:"percent"`
	BytesPerHour float64 `json:"bytesPerHour"`
	HoursLeft    float64 `json:"hoursLeft"` // at BytesPerHour; +Inf when the disk does not grow

	known     bool    // enough history for a rate
	sustained bool    // grew in every part of the recent hours, and is at its highest now
	slowHours float64 // hours left at the rate since the highest usage of the hours before
	restHours float64 // hours left at the rate of the whole window, for the recovery
}

// forecastDisk reads the usage history of one disk, oldest first; the last sample is now.
func forecastDisk(samples []models.DiskUsage) DiskForecast {
	now := samples[len(samples)-1]
	f := DiskForecast{Mount: now.Mount, Percent: now.Percent(), HoursLeft: math.Inf(1), slowHours: math.Inf(1), restHours: math.Inf(1)}
	// A disk that was resized is another disk: only what came after counts.
	first := len(samples) - 1
	for first > 0 && math.Abs(samples[first-1].Size-now.Size) <= now.Size/100 && now.At.Sub(samples[first-1].At) <= forecastWindow {
		first--
	}
	samples = samples[first:]
	// Nobody knows how the usage moved while nothing was reported, so the rate starts after that.
	run := len(samples) - 1
	for run > 0 && samples[run].At.Sub(samples[run-1].At) <= forecastMaxGap {
		run--
	}
	recent := samples[run:]
	span := min(now.At.Sub(recent[0].At), forecastRecent)
	if f.known = span >= forecastMinimum; !f.known {
		return f
	}
	hoursLeft := func(since models.DiskUsage) float64 {
		if rate := (now.Used - since.Used) / now.At.Sub(since.At).Hours(); rate > 0 {
			return max(0, now.Size-now.Used) / rate
		}
		return math.Inf(1)
	}
	from := usageAt(recent, now.At.Add(-span))
	grown := now.Used - from.Used
	f.HoursLeft = hoursLeft(from)
	f.BytesPerHour = max(0, grown/span.Hours())
	f.restHours = min(f.HoursLeft, hoursLeft(samples[0]))

	// A burst that ended, and a log that is written and deleted in turn, also raise the average.
	f.sustained = grown > 0
	before := from
	for part := time.Duration(1); part <= 3; part++ {
		after := usageAt(recent, from.At.Add(span*part/3))
		f.sustained = f.sustained && after.Used-before.Used >= grown/3/4
		before = after
	}
	peak := from
	for _, s := range samples[:len(samples)-1] {
		if s.At.After(from.At) {
			f.sustained = f.sustained && s.Used <= now.Used
		} else if s.Used >= peak.Used {
			peak = s
		}
	}
	f.slowHours = max(f.HoursLeft, hoursLeft(peak))
	return f
}

// usageAt is the usage at a time between the first and the last sample, on the line between its neighbors.
func usageAt(samples []models.DiskUsage, at time.Time) models.DiskUsage {
	for i := 1; i < len(samples); i++ {
		a, b := samples[i-1], samples[i]
		if at.After(b.At) {
			continue
		}
		b.Used = a.Used + (b.Used-a.Used)*float64(at.Sub(a.At))/float64(b.At.Sub(a.At))
		b.At = at
		return b
	}
	return samples[len(samples)-1]
}

// fills reports whether the disk is about to be full, by the rule's hours.
func (f DiskForecast) fills(op models.AlertOperator, hours float64) bool {
	return f.sustained && f.Percent >= forecastMinPercent && CompareValue(f.slowHours, op, hours)
}

// recovered reports whether an alert about the disk is over. Between fills and recovered nothing changes:
// that keeps a disk near the limit from alerting and recovering in turn.
func (f DiskForecast) recovered(hours float64) bool {
	switch {
	case f.Percent < forecastRecoverPercent:
		return true
	case f.Percent >= forecastFullPercent || !f.known:
		return false
	}
	return f.restHours > hours*forecastRecoverSlack
}

// forecastDisks is the forecast of every disk of a host. current is the newest report, which may not
// be in the kept history yet; without one (a screen) the history's last sample is now.
func forecastDisks(hostID string, now time.Time, current []models.DiskUsage) ([]DiskForecast, error) {
	history, err := database.NewSystemMetricRepository().DiskHistory(hostID, now.Add(-forecastWindow-database.DiskSampleInterval), now)
	if err != nil {
		return nil, err
	}
	var out []DiskForecast
	if current == nil {
		var newest time.Time
		for _, samples := range history {
			if at := samples[len(samples)-1].At; at.After(newest) {
				newest = at
			}
		}
		if now.Sub(newest) > forecastMaxGap { // the server stopped reporting: nobody knows how it goes on
			return nil, nil
		}
		for _, samples := range history {
			if last := samples[len(samples)-1]; !last.At.Before(newest) { // not a disk that was unmounted
				out = append(out, forecastDisk(samples))
			}
		}
		return out, nil
	}
	for _, disk := range current {
		disk.At = now
		samples := history[disk.Mount]
		for len(samples) > 0 && !samples[len(samples)-1].At.Before(now) {
			samples = samples[:len(samples)-1]
		}
		out = append(out, forecastDisk(append(samples, disk)))
	}
	return out, nil
}

// SoonFullDisks are the disks the screens warn about, the first to be full first: those within the hours of
// the host's rules (24 without one), and those with an open alert that still grow.
func SoonFullDisks(hostID string, now time.Time) ([]DiskForecast, error) {
	disks, err := forecastDisks(hostID, now, nil)
	if err != nil || len(disks) == 0 {
		return nil, err
	}
	alerted, err := database.NewIncidentRepository().OpenDiskBreaches(hostID)
	if err != nil {
		return nil, err
	}
	rules, err := database.NewAlertRuleRepository().GetEnabledByAgentID(hostID)
	if err != nil {
		return nil, err
	}
	hours := defaultForecastHours
	for _, rule := range rules {
		if rule.Metric == models.AlertMetricDiskForecast {
			hours = max(hours, rule.Threshold)
		}
	}
	var out []DiskForecast
	for _, f := range disks {
		if f.fills(models.AlertOperatorLTE, hours) || alerted[f.Mount] && !math.IsInf(f.HoursLeft, 1) {
			out = append(out, f)
		}
	}
	return out, nil
}

// evaluateForecasts judges the host's disk_forecast rules once per DiskSampleInterval: the usage of a disk
// says nothing new more often.
func (e *RuleEvaluator) evaluateForecasts(rules []models.AlertRule, hostID, hostName string, metric *models.SystemMetric, silent bool) {
	at := metric.CreatedAt
	if at.IsZero() {
		at = time.Now()
	}
	slot := at.Unix() / int64(database.DiskSampleInterval/time.Second)
	e.mu.Lock()
	judged := e.forecastSlot[hostID] == slot
	if len(rules) > 0 && len(metric.Disks) > 0 {
		e.forecastSlot[hostID] = slot
	}
	e.mu.Unlock()
	if judged || len(rules) == 0 || len(metric.Disks) == 0 {
		return
	}
	disks, err := forecastDisks(hostID, at, metric.Disks)
	if err != nil {
		log.Printf("[Evaluator] Failed to read disk usage of %s: %v", hostID, err)
		return
	}
	for _, rule := range rules {
		for _, f := range disks {
			e.evaluateForecast(rule, hostID, hostName, f, silent)
		}
	}
}

// evaluateForecast alerts once per disk, until it recovers: the time left is not a value that comes and goes.
func (e *RuleEvaluator) evaluateForecast(rule models.AlertRule, hostID, hostName string, f DiskForecast, silent bool) {
	target := database.DiskTarget(hostID, f.Mount)
	key := e.ruleKey(rule.ID, target)
	fills, recovered := f.fills(rule.Operator, rule.Threshold), f.recovered(rule.Threshold)
	n := forecastNotification(rule, hostID, hostName, f, false)
	now := n.Time

	e.mu.Lock()
	alerting, held := e.wasAlerting[key], e.held[key]
	_, recorded := e.silentBreaches[key]
	if silent {
		if fills || alerting {
			e.held[key] = true
		}
		if fills {
			e.silentBreaches[key] = breachTimer{last: now}
		} else if recovered {
			delete(e.silentBreaches, key)
		}
		e.mu.Unlock()
		if fills || recovered && (alerting || recorded) {
			recordSilentBreach(rule.ID, target, hostName, n.record(), fills, now)
		}
		return
	}
	send := false
	switch {
	case fills:
		send = !alerting || held
		e.wasAlerting[key] = true
		if send {
			e.lastAlerted[key] = now
		}
	case recovered:
		send = alerting
		delete(e.wasAlerting, key)
	}
	if fills || recovered {
		delete(e.held, key)
		delete(e.silentBreaches, key)
	}
	e.mu.Unlock()

	if send {
		if recovered {
			n = forecastNotification(rule, hostID, hostName, f, true)
		}
		log.Printf("[Evaluator] disk_forecast %s: %.1f%% used, %.1f hours left, recovered %t (host: %s, rule: %s)",
			f.Mount, f.Percent, f.HoursLeft, recovered, hostName, rule.Name)
		if gateBreach(&n, target) {
			go e.dispatch(n, rule.ChannelIDs)
		}
		e.SaveState(rule.ID, target)
	} else if recovered && (held || recorded) {
		// Recorded during maintenance and gone after it: nobody was told, so just close it.
		recordSilentBreach(rule.ID, target, hostName, "", false, now)
	}
}

func forecastNotification(rule models.AlertRule, hostID, hostName string, f DiskForecast, recovered bool) Notification {
	n := Notification{
		RuleID:    rule.ID,
		AlertType: AlertTypeResource,
		HostID:    hostID,
		HostName:  hostName,
		Metric:    string(rule.Metric),
		Value:     f.HoursLeft,
		Threshold: rule.Threshold,
		Severity:  string(rule.Severity),
		Recovered: recovered,
		Criterion: criterion(rule),
		Metadata:  map[string]interface{}{"mount": f.Mount, "usagePercent": f.Percent, "bytesPerHour": f.BytesPerHour},
		Time:      time.Now(),
	}
	if recovered {
		n.Severity = string(models.AlertSeverityInfo)
	}
	n.Headline, n.Message = forecastWording(f, recovered)
	if rule.Message != "" && !recovered {
		n.Message = strings.NewReplacer(
			"{host_name}", hostName,
			"{disk}", f.Mount,
			"{value}", fmt.Sprintf("%.1f", f.HoursLeft),
			"{threshold}", fmt.Sprintf("%g", rule.Threshold),
		).Replace(rule.Message)
	}
	return n
}
