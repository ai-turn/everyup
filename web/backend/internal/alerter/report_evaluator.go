package alerter

import (
	"context"
	"log"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// reportCheckInterval is how often servers are checked for silence.
const reportCheckInterval = 15 * time.Second

// ReportEvaluator judges no_report rules: a server that has reported before and then stays silent
// for rule.Duration minutes alerts once, and once more when it reports again.
//
// Silence is counted by this process's own clock from the moment it saw the last report change. Time
// the Web was not running therefore never counts, and a Collector whose clock is off is not taken
// for a silent one. Only Run's goroutine touches the state, so there is no lock.
type ReportEvaluator struct {
	rules    *database.AlertRuleRepository
	states   *database.AlertRuleStateRepository
	dispatch func(Notification, []string)

	lastCheck time.Time
	seen      map[string]reportSeen   // reporter ID → its last report
	alerting  map[reportKey]time.Time // when the alert went out; persisted, so a restart does not alert again
	held      map[reportKey]time.Time // last check inside a maintenance window, until judged afresh (silence.go)
}

type reportKey struct{ rule, target string }

type reportSeen struct {
	last    time.Time // last_seen_at as stored
	since   time.Time // silence counts from here: the last report, or when watching started
	arrived time.Time // when a new report was noticed; zero until one arrives
}

// NewReportEvaluator creates an evaluator that sends through manager.
func NewReportEvaluator(manager *Manager) *ReportEvaluator {
	e := &ReportEvaluator{
		rules:  database.NewAlertRuleRepository(),
		states: database.NewAlertRuleStateRepository(),
		// A slow channel must not hold up the check of the other servers.
		dispatch: func(n Notification, channelIDs []string) { go manager.DispatchToChannels(n, channelIDs) },
		seen:     make(map[string]reportSeen),
		alerting: make(map[reportKey]time.Time),
		held:     make(map[reportKey]time.Time),
	}
	states, err := e.states.GetAll()
	if err != nil {
		log.Printf("[ReportEvaluator] Failed to load persisted state: %v", err)
	}
	for _, s := range states {
		if !s.IsAlerting || s.LastAlertedAt == nil {
			continue
		}
		if rule, err := e.rules.GetByID(s.RuleID); err == nil && rule != nil && rule.Metric == models.AlertMetricNoReport {
			e.alerting[reportKey{s.RuleID, s.HostID}] = *s.LastAlertedAt
		}
	}
	return e
}

// Run checks until ctx is cancelled.
func (e *ReportEvaluator) Run(ctx context.Context) {
	ticker := time.NewTicker(reportCheckInterval)
	defer ticker.Stop()
	e.EvaluateAll(time.Now())
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			e.EvaluateAll(now)
		}
	}
}

// EvaluateAll judges every enabled no_report rule against every server at now.
func (e *ReportEvaluator) EvaluateAll(now time.Time) {
	now = now.Round(0) // wall clock: the monotonic one may stand still while the machine sleeps
	rules, err := e.rules.GetEnabledByMetric(models.AlertMetricNoReport)
	if err != nil {
		log.Printf("[ReportEvaluator] Failed to load rules: %v", err)
		return
	}
	reporters, err := database.GetReporters()
	if err != nil {
		log.Printf("[ReportEvaluator] Failed to load servers: %v", err)
		return
	}

	// Nobody could report while this process was asleep: count from now, as after a start.
	asleep := now.Sub(e.lastCheck) > maxReportGap
	e.lastCheck = now
	seen := make(map[string]reportSeen, len(reporters))
	for _, r := range reporters {
		s, known := e.seen[r.ID]
		switch {
		case !known:
			s = reportSeen{last: r.LastSeen, since: now}
		case !r.LastSeen.Equal(s.last):
			s = reportSeen{last: r.LastSeen, since: now, arrived: now}
		case asleep:
			s.since = now
		}
		seen[r.ID] = s
	}
	e.seen = seen

	judged := make(map[reportKey]bool)
	for _, rule := range rules {
		for _, r := range reporters {
			if rule.AgentID != nil && *rule.AgentID != r.ID {
				continue
			}
			judged[reportKey{rule.ID, r.ID}] = true
			e.evaluate(rule, r, now)
		}
	}
	// The server was deleted or disconnected, or the rule turned off, deleted or moved: nothing will
	// report the recovery, so close the outage without a message.
	for key := range e.alerting {
		if !judged[key] {
			delete(e.alerting, key)
			recordSilentBreach(key.rule, key.target, "", "", false, now)
			saveAlerting(e.states, key, time.Time{})
		}
	}
	for key := range e.held {
		if !judged[key] {
			delete(e.held, key)
			recordSilentBreach(key.rule, key.target, "", "", false, now)
		}
	}
}

func (e *ReportEvaluator) evaluate(rule models.AlertRule, r database.Reporter, now time.Time) {
	key := reportKey{rule.ID, r.ID}
	s := e.seen[r.ID]
	limit := time.Duration(rule.Duration) * time.Minute
	silence := now.Sub(s.since)

	if silencedAt(r.ID, now) {
		e.held[key] = now
		recordSilentBreach(rule.ID, r.ID, r.Server, noReportMessage(rule, r, silence), silence >= limit, now)
		return
	}
	hold, held := e.held[key]
	if hold.After(s.since) {
		silence = now.Sub(hold) // the rule's time starts over after a maintenance window
	}
	alertedAt, alerting := e.alerting[key]

	n := Notification{
		RuleID:    rule.ID,
		AlertType: AlertTypeResource,
		HostID:    r.ID,
		HostName:  r.Server,
		Metric:    string(rule.Metric),
		Value:     float64(int(silence.Minutes())),
		Threshold: float64(rule.Duration),
		Severity:  string(rule.Severity),
		Message:   noReportMessage(rule, r, silence),
		Time:      now,
	}
	switch {
	case alerting && s.arrived.After(alertedAt):
		delete(e.alerting, key)
		delete(e.held, key)
		n.Severity, n.Recovered = string(models.AlertSeverityInfo), true
		n.Message = noReportSentence(0, r.Source, true)
		saveAlerting(e.states, key, time.Time{})
	case silence >= limit && (!alerting || held):
		e.alerting[key] = now
		delete(e.held, key)
		saveAlerting(e.states, key, now)
	case silence >= limit:
		// Already alerted. Up to v1.8.0 a restart closed the record: open it again without sending.
		recordSilentBreach(rule.ID, r.ID, r.Server, n.Message, true, now)
		return
	case held && s.since.After(hold):
		// Reporting again before anybody was told: just close what the window recorded.
		delete(e.held, key)
		recordSilentBreach(rule.ID, r.ID, r.Server, "", false, now)
		return
	default:
		return
	}
	log.Printf("[ReportEvaluator] %s: %s (rule: %s, recovered: %v)", r.Server, n.Message, rule.Name, n.Recovered)
	if gateBreach(&n, r.ID) {
		e.dispatch(n, rule.ChannelIDs)
	}
}

// saveAlerting stores whether the rule is alerting on the target; the rules list shows it as firing.
func saveAlerting(states *database.AlertRuleStateRepository, key reportKey, alertedAt time.Time) {
	state := &models.AlertRuleState{RuleID: key.rule, HostID: key.target, IsAlerting: !alertedAt.IsZero()}
	if state.IsAlerting {
		state.LastAlertedAt = &alertedAt
	}
	// A deleted rule has no state row to update (foreign key), so an error for one is expected.
	if err := states.SaveState(state); err != nil {
		log.Printf("[Evaluator] Failed to save state for %s/%s: %v", key.rule, key.target, err)
	}
}

func noReportMessage(rule models.AlertRule, r database.Reporter, silence time.Duration) string {
	minutes := int(silence.Minutes())
	if rule.Message != "" {
		return resourceAlertMessage(rule, float64(minutes), r.Server)
	}
	return noReportSentence(minutes, r.Source, false)
}
