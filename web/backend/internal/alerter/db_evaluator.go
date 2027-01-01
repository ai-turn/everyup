package alerter

import (
	"context"
	"log"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

const (
	// dbCheckInterval is how often databases are judged: their collectors measure as often.
	dbCheckInterval = 30 * time.Second
	// dbSettled is how long the values of a database must have been coming before nothing wrong means that
	// it recovered. Blocks arrive apart from the other values and count for 90 seconds after they were last
	// seen, so right after a pause a block that is still there is missing.
	dbSettled = 2 * time.Minute
)

// DBEvaluator judges db_attention rules: a database that has needed attention for rule.Duration minutes
// alerts once, whatever the reasons, and once more when none is left. What needs attention is decided in
// one place for the screens and the alerts (DBInstanceRepository.Statuses).
//
// While nothing arrives from the collector, a database is neither well nor unwell: nothing is sent, and an
// alert that went out stays open. The no_report rule tells about the collector.
//
// Only Run's goroutine touches the state, so there is no lock.
type DBEvaluator struct {
	rules    *database.AlertRuleRepository
	states   *database.AlertRuleStateRepository
	statuses func() ([]models.DBStatus, error)
	dispatch func(Notification, []string)

	lastCheck time.Time
	known     map[string]time.Time    // database → since when its values have been coming
	unwell    map[string]time.Time    // database → since when it has needed attention
	alerting  map[reportKey]*firing   // persisted without the repeats, which count from 0 after a restart
	held      map[reportKey]time.Time // last check inside a maintenance window, until judged afresh (silence.go)
}

// NewDBEvaluator creates an evaluator that sends through manager.
func NewDBEvaluator(manager *Manager) *DBEvaluator {
	e := &DBEvaluator{
		rules:    database.NewAlertRuleRepository(),
		states:   database.NewAlertRuleStateRepository(),
		statuses: func() ([]models.DBStatus, error) { return database.NewDBInstanceRepository().Statuses("") },
		dispatch: func(n Notification, channelIDs []string) { go manager.DispatchToChannels(n, channelIDs) },
		known:    map[string]time.Time{},
		unwell:   map[string]time.Time{},
		alerting: map[reportKey]*firing{},
		held:     map[reportKey]time.Time{},
	}
	states, err := e.states.GetAll()
	if err != nil {
		log.Printf("[DBEvaluator] Failed to load persisted state: %v", err)
	}
	for _, s := range states {
		if !s.IsAlerting || s.LastAlertedAt == nil {
			continue
		}
		if rule, err := e.rules.GetByID(s.RuleID); err == nil && rule != nil && rule.Metric == models.AlertMetricDBAttention {
			e.alerting[reportKey{s.RuleID, s.HostID}] = &firing{sent: *s.LastAlertedAt}
		}
	}
	return e
}

// Run checks until ctx is cancelled.
func (e *DBEvaluator) Run(ctx context.Context) {
	ticker := time.NewTicker(dbCheckInterval)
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

// EvaluateAll judges every enabled db_attention rule against every database at now. Without such a rule it
// reads no database.
func (e *DBEvaluator) EvaluateAll(now time.Time) {
	now = now.Round(0) // wall clock: the monotonic one may stand still while the machine sleeps
	rules, err := e.rules.GetEnabledByMetric(models.AlertMetricDBAttention)
	if err != nil {
		log.Printf("[DBEvaluator] Failed to load rules: %v", err)
		return
	}
	if now.Sub(e.lastCheck) > maxReportGap || len(rules) == 0 { // the machine slept, or nobody was looking
		clear(e.known)
		clear(e.unwell)
	}
	e.lastCheck = now
	var list []models.DBStatus
	if len(rules) > 0 {
		if list, err = e.statuses(); err != nil {
			log.Printf("[DBEvaluator] Failed to read the databases: %v", err)
			return
		}
	}

	judged := map[reportKey]bool{}
	for _, db := range list {
		reasons := slices.DeleteFunc(slices.Clone(db.Attention), func(a models.DBAttention) bool { return a.Reason == models.DBCollectorSilent })
		since(e.known, db.ID, db.Status == models.DBCollecting && db.Now != nil, now)
		since(e.unwell, db.ID, len(reasons) > 0, now)
		for _, rule := range rules {
			if of(rule.AgentID, db.ServerID) && of(rule.ServiceID, db.ID) {
				judged[reportKey{rule.ID, db.ID}] = true
				e.evaluate(rule, db, reasons, now)
			}
		}
	}
	// The database was removed, or the rule turned off, deleted or moved: close the outage without a message.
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

// since keeps when something began to be so without a break.
func since(began map[string]time.Time, id string, so bool, now time.Time) {
	if !so {
		delete(began, id)
	} else if _, ok := began[id]; !ok {
		began[id] = now
	}
}

// of reports whether a rule's target is id, or any.
func of(target *string, id string) bool { return target == nil || *target == "" || *target == id }

func (e *DBEvaluator) evaluate(rule models.AlertRule, db models.DBStatus, reasons []models.DBAttention, now time.Time) {
	key := reportKey{rule.ID, db.ID}
	f := e.alerting[key]
	hold, held := e.held[key]
	if len(reasons) == 0 && f == nil && !held {
		return
	}
	limit := time.Duration(rule.Duration) * time.Minute
	began, unwell := e.unwell[db.ID]
	known, coming := e.known[db.ID]
	well := !unwell && coming && now.Sub(known) >= dbSettled

	if silencedAt(db.ID, now) {
		e.held[key] = now
		if lasting := unwell && now.Sub(began) >= limit; lasting || well {
			recordSilentBreach(rule.ID, db.ID, db.Name, dbMessage(rule, db, reasons), lasting, now)
		}
		return
	}
	if hold.After(began) {
		began = hold // the rule's time starts over after a maintenance window
	}
	lasting := unwell && now.Sub(began) >= limit

	n := Notification{
		RuleID:      rule.ID,
		AlertType:   AlertTypeResource,
		ServiceID:   db.ID,
		ServiceName: db.Name,
		Metric:      string(rule.Metric),
		Value:       float64(len(reasons)),
		Threshold:   rule.Threshold,
		Severity:    string(rule.Severity),
		Time:        now,
	}
	switch {
	case well && f != nil:
		n.Severity, n.Recovered = string(models.AlertSeverityInfo), true
		n.Message = "DB가 정상으로 돌아왔습니다"
		if f.repeats > 0 {
			n.Note = stopNote("복구되어 반복 알림 중지", f)
		}
		delete(e.alerting, key)
		delete(e.held, key)
		saveAlerting(e.states, key, time.Time{})
	case well && held:
		// Well again before anybody was told: just close what the window recorded.
		delete(e.held, key)
		recordSilentBreach(rule.ID, db.ID, db.Name, "", false, now)
		return
	case lasting && (f == nil || held):
		n.Message = dbMessage(rule, db, reasons)
		if rule.RepeatInterval > 0 {
			n.Note = NoteFirst
		}
		e.alerting[key] = &firing{sent: now}
		delete(e.held, key)
		saveAlerting(e.states, key, now)
	case unwell && f != nil && !held && rule.RepeatInterval > 0 && (rule.RepeatMax == 0 || f.repeats < rule.RepeatMax) &&
		now.Sub(f.sent) >= time.Duration(rule.RepeatInterval)*time.Second:
		// As the uptime rules repeat (repeat.go), with what is wrong by now.
		n.Message = dbMessage(rule, db, reasons)
		if !gateBreach(&n, db.ID) {
			return // acknowledged; the repeats go on when that is withdrawn
		}
		f.repeats, f.max, f.sent = f.repeats+1, rule.RepeatMax, now
		n.asRepeat(f.repeats, f.max, now)
		e.dispatch(n, rule.ChannelIDs)
		return
	default:
		return
	}
	log.Printf("[DBEvaluator] %s: %s (rule: %s, recovered: %v)", db.Name, n.Message, rule.Name, n.Recovered)
	if gateBreach(&n, db.ID) {
		e.dispatch(n, rule.ChannelIDs)
	}
}

func dbMessage(rule models.AlertRule, db models.DBStatus, reasons []models.DBAttention) string {
	if rule.Message == "" {
		return dbSentence(reasons)
	}
	_, server := serverOf(db.ID)
	return strings.NewReplacer("{db_name}", db.Name, "{host_name}", server, "{reason}", dbSentence(reasons), "{duration}", strconv.Itoa(rule.Duration)).Replace(rule.Message)
}
