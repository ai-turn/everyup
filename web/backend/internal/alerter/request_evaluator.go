package alerter

import (
	"context"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// minWindowRequests keeps a rule quiet until the window holds enough requests
// to judge: 1 failure out of 2 is 50% but tells nothing.
// ponytail: fixed floor; make it a rule field if low-traffic services need it.
const minWindowRequests = 20

// RequestRuleEvaluator judges windowed API request rules — error rate and
// latency percentiles over the last rule.Duration minutes — once a minute.
// These are symptoms users feel, unlike per-request or resource rules.
type RequestRuleEvaluator struct {
	rules    *database.AlertRuleRepository
	states   *database.AlertRuleStateRepository
	requests *database.ApiRequestRepository
	agents   *database.AgentRepository
	apps     *database.ObservedServiceRepository
	dispatch func(Notification, []string)

	mu sync.Mutex
	// ruleID → last alert time while breached; persisted, so a restart keeps the cooldown and the recovery.
	alerting map[string]time.Time
	held     map[string]requestHold // ruleID → last maintenance that silenced the rule (silence.go)
}

type requestHold struct {
	at      time.Time // last evaluation inside the window
	pending bool      // not judged afresh since
}

// requestTarget stands for the target of a request rule's breach and saved state: the rule judges one window.
const requestTarget = "-"

// NewRequestRuleEvaluator creates an evaluator that sends through manager.
func NewRequestRuleEvaluator(manager *Manager) *RequestRuleEvaluator {
	e := &RequestRuleEvaluator{
		rules:    database.NewAlertRuleRepository(),
		states:   database.NewAlertRuleStateRepository(),
		requests: database.NewApiRequestRepository(),
		agents:   database.NewAgentRepository(),
		apps:     database.NewObservedServiceRepository(),
		dispatch: manager.DispatchToChannels,
		alerting: make(map[string]time.Time),
		held:     make(map[string]requestHold),
	}
	e.loadState()
	return e
}

func (e *RequestRuleEvaluator) loadState() {
	states, err := e.states.GetAll()
	if err != nil {
		log.Printf("[RequestEvaluator] Failed to load persisted state: %v", err)
		return
	}
	for _, s := range states {
		if s.HostID != requestTarget || !s.IsAlerting || s.LastAlertedAt == nil {
			continue
		}
		rule, err := e.rules.GetByID(s.RuleID)
		if err != nil || rule == nil || rule.Type != models.AlertRuleTypeRequest {
			continue
		}
		// While the Web runs, a container that is gone may only be in the middle of a deploy, so its outage
		// waits. A start is where one that stays away ends.
		if filter, _, err := e.scope(*rule); err == nil && filter == nil {
			recordSilentBreach(rule.ID, requestTarget, "", "", false, time.Now())
			e.save(rule.ID, time.Time{})
			continue
		}
		e.alerting[s.RuleID] = *s.LastAlertedAt
	}
}

// save stores the rule's last alert, or with a zero time that it is not alerting.
func (e *RequestRuleEvaluator) save(ruleID string, alertedAt time.Time) {
	state := &models.AlertRuleState{RuleID: ruleID, HostID: requestTarget, IsAlerting: !alertedAt.IsZero()}
	if state.IsAlerting {
		state.LastAlertedAt = &alertedAt
	}
	// A deleted rule has no state row to update (foreign key), so an error for one is expected.
	if err := e.states.SaveState(state); err != nil {
		log.Printf("[RequestEvaluator] Failed to save state for %s: %v", ruleID, err)
	}
}

// Run evaluates every minute until ctx is cancelled.
func (e *RequestRuleEvaluator) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			e.EvaluateAll(now)
		}
	}
}

// EvaluateAll checks every enabled request rule against the window ending at now.
func (e *RequestRuleEvaluator) EvaluateAll(now time.Time) {
	rules, err := e.rules.GetEnabledRequestRules()
	if err != nil {
		log.Printf("[RequestEvaluator] Failed to load rules: %v", err)
		return
	}
	judged := make(map[string]bool)
	for _, rule := range rules {
		if rule.AgentID != nil {
			if active, err := database.ResourceTargetActive(*rule.AgentID); err == nil && !active {
				continue
			}
		}
		judged[rule.ID] = true
		if err := e.evaluate(rule, now); err != nil {
			log.Printf("[RequestEvaluator] Rule %s: %v", rule.Name, err)
		}
	}
	e.closeOrphans(judged, now)
}

// closeOrphans closes the open outage, without a message, of a rule that was turned off or deleted, or
// whose server was deleted or disconnected: nothing will report the recovery.
func (e *RequestRuleEvaluator) closeOrphans(judged map[string]bool, now time.Time) {
	e.mu.Lock()
	var gone []string
	for id := range e.alerting {
		if !judged[id] {
			gone = append(gone, id)
		}
	}
	for id, hold := range e.held {
		if _, alerting := e.alerting[id]; !judged[id] && !alerting && hold.pending {
			gone = append(gone, id)
		}
	}
	for _, id := range gone {
		delete(e.alerting, id)
		delete(e.held, id)
	}
	e.mu.Unlock()
	for _, id := range gone {
		recordSilentBreach(id, requestTarget, "", "", false, now)
		e.save(id, time.Time{})
	}
}

func (e *RequestRuleEvaluator) evaluate(rule models.AlertRule, now time.Time) error {
	filter, target, err := e.scope(rule)
	if err != nil || filter == nil {
		return err
	}
	window := time.Duration(max(rule.Duration, 1)) * time.Minute
	// UTC: OTLP rows are stored in UTC and SQLite compares times as text.
	from := now.Add(-window)
	targetID := filter.ServiceID
	if targetID == "" {
		targetID = filter.AgentID
	}
	silent := silencedAt(targetID, now)
	e.mu.Lock()
	if silent {
		e.held[rule.ID] = requestHold{at: now, pending: true}
	}
	hold := e.held[rule.ID]
	e.mu.Unlock()
	if !silent {
		// Requests that failed during maintenance must not alert once it is over.
		serverID, _ := serverOf(targetID)
		end, err := database.NewMaintenanceRepository().LastSilentEnd(targetID, serverID, from, now)
		if err != nil {
			return err
		}
		for _, t := range []time.Time{hold.at, end} {
			if t.After(from) {
				from = t
			}
		}
	}
	filter.From = from.UTC()
	stats, err := e.requests.WindowStats(filter)
	if err != nil {
		return err
	}
	value, ok := requestRuleValue(rule.Metric, stats)
	if !ok {
		return nil // too few requests to judge — keep the current state
	}
	breached := CompareValue(value, rule.Operator, rule.Threshold)
	if silent {
		recordSilentBreach(rule.ID, requestTarget, target, requestRuleMessage(rule, target, value, window), breached, now)
		return nil
	}

	e.mu.Lock()
	e.held[rule.ID] = requestHold{at: hold.at}
	last, wasAlerting := e.alerting[rule.ID]
	var n *Notification
	switch {
	case breached && (!wasAlerting || hold.pending || now.Sub(last) >= time.Duration(rule.Cooldown)*time.Second):
		e.alerting[rule.ID] = now
		n = &Notification{
			Severity: string(rule.Severity),
			Message:  requestRuleMessage(rule, target, value, window),
		}
	case !breached && wasAlerting:
		delete(e.alerting, rule.ID)
		n = &Notification{
			Severity:  "info",
			Recovered: true,
			Message:   requestSentence(rule.Metric, value, window, true),
		}
	}
	e.mu.Unlock()

	if n != nil {
		n.RuleID = rule.ID
		n.AlertType = AlertTypeApiRequest
		n.App = RuleApp(&rule)
		n.ServiceID = filter.ServiceID
		n.ServiceName = target
		n.ServerKey = targetID
		n.Criterion = criterion(rule)
		n.Metric = string(rule.Metric)
		n.Value = value
		n.Threshold = rule.Threshold
		n.Time = now
		if n.Recovered {
			e.save(rule.ID, time.Time{})
		} else {
			e.save(rule.ID, now)
		}
		if gateBreach(n, requestTarget) {
			e.dispatch(*n, rule.ChannelIDs)
		}
	} else if hold.pending && !breached {
		// A breach recorded during maintenance and gone after it: nobody was told, so just close it.
		recordSilentBreach(rule.ID, requestTarget, target, "", false, now)
	}
	return nil
}

// scope turns a rule's target into a request filter and a display name.
// A nil filter means the rule has no resolvable target (e.g. deleted service).
func (e *RequestRuleEvaluator) scope(rule models.AlertRule) (*models.ApiRequestFilter, string, error) {
	switch {
	case rule.ServiceID != nil && *rule.ServiceID != "":
		name := rule.Name
		if app, err := e.apps.GetByID(*rule.ServiceID); err == nil && app != nil {
			name = app.Name
		}
		return &models.ApiRequestFilter{ServiceID: *rule.ServiceID}, name, nil
	case rule.AgentID != nil && *rule.AgentID != "" && rule.ServiceKey != nil && *rule.ServiceKey != "":
		svc, err := e.agents.GetServiceByKey(*rule.AgentID, *rule.ServiceKey)
		if err != nil || svc == nil {
			return nil, "", err
		}
		return &models.ApiRequestFilter{AgentID: *rule.AgentID, ServiceName: svc.Name}, svc.Name, nil
	case rule.AgentID != nil && *rule.AgentID != "":
		_, name := database.NewIncidentRepository().ServerOf(*rule.AgentID)
		if name == "" {
			name = rule.Name
		}
		return &models.ApiRequestFilter{AgentID: *rule.AgentID}, name, nil
	}
	return nil, "", nil // unscoped — rejected at create time
}

// requestRuleValue reads the rule's measure from a window; ok is false when
// the window is too thin to judge.
func requestRuleValue(metric models.AlertMetric, s models.ApiRequestStatBucket) (float64, bool) {
	switch metric {
	case models.AlertMetricErrorRate:
		if s.Count < minWindowRequests {
			return 0, false
		}
		return float64(s.ErrorCount) * 100 / float64(s.Count), true
	case models.AlertMetricLatencyP95:
		return float64(s.P95), s.Timed >= minWindowRequests
	case models.AlertMetricLatencyP99:
		return float64(s.P99), s.Timed >= minWindowRequests
	}
	return 0, false
}

func requestRuleMessage(rule models.AlertRule, target string, value float64, window time.Duration) string {
	if rule.Message != "" {
		return strings.NewReplacer(
			"{service_name}", target,
			"{value}", formatRequestValue(rule.Metric, value),
			"{threshold}", formatRequestValue(rule.Metric, rule.Threshold),
			"{duration}", fmt.Sprintf("%d", rule.Duration),
		).Replace(rule.Message)
	}
	return requestSentence(rule.Metric, value, window, false)
}
