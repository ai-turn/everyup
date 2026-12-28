package alerter

import (
	"fmt"
	"log"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// ServiceRuleEvaluator evaluates alert rules against incoming endpoint check results.
// Alerts fire on every check that meets the condition; the service check interval acts as the rate limiter.
type ServiceRuleEvaluator struct {
	manager   *Manager
	repo      *database.AlertRuleRepository
	stateRepo *database.AlertRuleStateRepository
	agents    *database.AgentRepository

	mu          sync.Mutex
	wasAlerting map[string]bool    // ruleKey → whether currently alerting (for recovery detection)
	breachCount map[string]int     // ruleKey → consecutive breaching checks
	firings     map[string]*firing // ruleKey → alert sent and not yet recovered (repeat.go)
	held        map[string]bool    // ruleKey → silenced by maintenance and not judged afresh since (silence.go)

	dispatch func(Notification, []string) // test seam; defaults to manager.DispatchToChannels
}

// NewServiceRuleEvaluator creates a new service rule evaluator.
func NewServiceRuleEvaluator(manager *Manager) *ServiceRuleEvaluator {
	evaluator := &ServiceRuleEvaluator{
		manager:     manager,
		repo:        database.NewAlertRuleRepository(),
		stateRepo:   database.NewAlertRuleStateRepository(),
		agents:      database.NewAgentRepository(),
		wasAlerting: make(map[string]bool),
		breachCount: make(map[string]int),
		firings:     make(map[string]*firing),
		held:        make(map[string]bool),
	}
	// Sending must not hold up the checker loop on a slow channel (Telegram, Slack).
	evaluator.dispatch = func(n Notification, channelIDs []string) { go manager.DispatchToChannels(n, channelIDs) }

	evaluator.loadState()
	go evaluator.runRepeats()

	return evaluator
}

// SetDispatch replaces how notifications are sent. Tests outside this package use it to see what
// would go out.
func (e *ServiceRuleEvaluator) SetDispatch(fn func(Notification, []string)) { e.dispatch = fn }

// Evaluate checks all enabled service rules for a service against the given check result.
// This is called by Scheduler after each service check. checkOK is the check's own
// verdict, and check failure rules (http_status) follow it alone: the uptime screen's "down"
// and the alert must agree even when the code would not say so (a TCP port has no status, a
// 301 can fail a monitor that expects 200, a 404 can pass one that expects it).
// certExpiresAt is the certificate the check saw; certificate rules skip checks without one.
// failReason is what the check says went wrong.
// checkedAt decides whether the check fell in maintenance: it can finish after the window ended.
func (e *ServiceRuleEvaluator) Evaluate(checkedAt time.Time, serviceID, serviceName string, statusCode, responseTimeMs int, checkOK bool, certExpiresAt *time.Time, failReason string) {
	rules, err := e.repo.GetEnabledByServiceID(serviceID)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to get rules for service %s: %v", serviceID, err)
		return
	}

	if len(rules) == 0 {
		return
	}
	silent := silencedAt(serviceID, checkedAt)
	for _, rule := range rules {
		if rule.Metric == models.AlertMetricCertDaysLeft {
			// No certificate (plain HTTP, TCP, failed request): nothing to judge, keep the state.
			if certExpiresAt != nil {
				e.evaluateRule(rule, serviceID, serviceName, checkOK, statusCode, CertDaysLeft(*certExpiresAt, time.Now()), silent, "")
			}
			continue
		}
		e.evaluateRule(rule, serviceID, serviceName, checkOK, statusCode, responseTimeMs, silent, failReason)
	}
}

// CertDaysLeft is whole days until expiry, rounded down; negative once expired.
// The detail page shows the same number.
func CertDaysLeft(expiresAt, now time.Time) int {
	return int(math.Floor(expiresAt.Sub(now).Hours() / 24))
}

// evaluateRule evaluates a single rule against the service check result.
// Mirrors the RuleEvaluator pattern: mutate state under lock, release before goroutine launch.
// reason is what the check or the Collector said about the failure.
func (e *ServiceRuleEvaluator) evaluateRule(
	rule models.AlertRule,
	serviceID, serviceName string,
	checkOK bool,
	statusCode, responseTimeMs int,
	silent bool,
	reason string,
) {
	if !rule.Metric.IsUptime() && rule.Metric != models.AlertMetricContainerDown {
		return // OTLP metric rules share the service type; ingest judges them
	}
	value := extractServiceMetricValue(rule.Metric, checkOK, statusCode, responseTimeMs)
	var breached bool
	switch rule.Metric {
	case models.AlertMetricHTTPStatus: // "체크 실패": the stored operator and threshold are not used
		breached = !checkOK
	case models.AlertMetricContainerDown:
		breached = value > 0
	default:
		breached = CompareValue(value, rule.Operator, rule.Threshold)
	}
	ruleKey := e.ruleKey(rule.ID, serviceID)
	// Duration is the rule's consecutive check count ("N회 연속").
	need := rule.Duration
	if need < 1 {
		need = 1
	}

	if silent {
		e.mu.Lock()
		e.held[ruleKey] = true
		e.breachCount[ruleKey] = 0 // the consecutive count starts over after the window
		e.mu.Unlock()
		return
	}

	// ── critical section: read/write in-memory state ───────────────────────
	e.mu.Lock()

	log.Printf("[ServiceEvaluator] Rule %s: metric=%s value=%.0f breached=%v (service: %s)",
		rule.Name, rule.Metric, value, breached, serviceName)

	var toDispatch *Notification

	if breached {
		// Alert once when the breach has lasted the consecutive count, then stay quiet
		// until recovery. Paging on every check of a down monitor was noise.
		e.breachCount[ruleKey]++
	}
	resent := e.wasAlerting[ruleKey] // held: alerted before a maintenance window and still (or again) down after it
	if breached && (!resent || e.held[ruleKey]) && e.breachCount[ruleKey] >= need {
		e.wasAlerting[ruleKey] = true
		delete(e.held, ruleKey)

		n := Notification{
			RuleID:      rule.ID,
			AlertType:   AlertTypeEndpoint,
			ServiceID:   serviceID,
			ServiceName: serviceName,
			Metric:      string(rule.Metric),
			Value:       value,
			Threshold:   rule.Threshold,
			Severity:    string(rule.Severity),
			StatusCode:  statusCode,
			Message:     buildEndpointAlertMessage(rule, serviceName, value, statusCode, reason),
			Criterion:   criterion(rule),
			Time:        time.Now(),
		}
		toDispatch = &n
	} else if !breached {
		e.breachCount[ruleKey] = 0
		delete(e.held, ruleKey)
		recoveredFiring := e.firings[ruleKey]
		delete(e.firings, ruleKey)
		if e.wasAlerting[ruleKey] {
			e.wasAlerting[ruleKey] = false

			n := Notification{
				RuleID:      rule.ID,
				AlertType:   AlertTypeEndpoint,
				ServiceID:   serviceID,
				ServiceName: serviceName,
				Metric:      string(rule.Metric),
				Value:       value,
				Threshold:   rule.Threshold,
				Severity:    "info",
				Recovered:   true,
				StatusCode:  statusCode,
				Message:     uptimeRecoverySentence(rule.Metric, value, statusCode, reason),
				Criterion:   criterion(rule),
				Time:        time.Now(),
			}
			// A rule still repeating says in the history that the recovery stopped it.
			if f := recoveredFiring; f != nil && f.repeat && f.stopped == "" {
				n.Note = stopNote("복구되어 반복 알림 중지", f)
			}
			if f := recoveredFiring; f != nil && rule.Metric != models.AlertMetricCertDaysLeft {
				if n.StartedAt = f.n.StartedAt; n.StartedAt.IsZero() {
					n.StartedAt = f.since
				}
			}
			toDispatch = &n
		}
	}

	e.mu.Unlock() // ── release before any I/O or goroutine launch ──────────

	// ── post-lock actions ──────────────────────────────────────────────────
	if toDispatch != nil {
		if toDispatch.Recovered {
			log.Printf("[ServiceEvaluator] RECOVERED: %s=%.0f recovered (service: %s, rule: %s)",
				rule.Metric, value, serviceName, rule.Name)
		} else {
			log.Printf("[ServiceEvaluator] ALERT %s: %s=%.0f (service: %s, rule: %s)",
				rule.Severity, rule.Metric, value, serviceName, rule.Name)
		}
		if !toDispatch.Recovered {
			acked := e.linkOutage(toDispatch)
			if rule.RepeatInterval > 0 {
				toDispatch.Note = NoteFirst
			}
			if resent && acked {
				// Someone is already on the outage that maintenance or a restart interrupted. A restored firing
				// has no message to repeat; it gets one here in case the acknowledgement is withdrawn.
				e.mu.Lock()
				f := e.firings[ruleKey]
				e.mu.Unlock()
				if f != nil && f.restored() {
					e.track(ruleKey, *toDispatch, rule.ChannelIDs, rule.RepeatMax, rule.RepeatInterval > 0, true)
				}
				return
			}
			e.track(ruleKey, *toDispatch, rule.ChannelIDs, rule.RepeatMax, rule.RepeatInterval > 0, acked)
		}
		if toDispatch.Recovered && rule.Metric == models.AlertMetricHTTPStatus {
			linkRecovery(toDispatch)
		}
		e.dispatch(*toDispatch, rule.ChannelIDs)
	}

	e.saveState(rule.ID, serviceID) // not in the background: a slow save must not overwrite a newer one
}

// linkOutage gives an uptime monitor's alert the 확인 처리 link of its open outage and reports
// whether that outage is already acknowledged. Docker services ("agent/key") have no outages, only
// the time they went down.
func (e *ServiceRuleEvaluator) linkOutage(n *Notification) (acked bool) {
	if agentID, key, ok := strings.Cut(n.ServiceID, "/"); ok {
		if since, _, wasUp, err := e.agents.OutageAfterHealthy(agentID, key); err == nil && wasUp {
			n.StartedAt = since
		}
		return false
	}
	open, err := database.NewIncidentRepository().OpenForService(n.ServiceID)
	if err != nil || open == nil {
		return false
	}
	n.AckID = AckLinkID(open)
	return open.Ack != nil
}

// linkRecovery gives a monitor's recovery the outage that has just ended. A rule that counts fewer
// failures than the outage threshold can alert and recover without one; the last outage is then older
// than the alert.
func linkRecovery(n *Notification) {
	last, err := database.NewIncidentRepository().LastForService(n.ServiceID)
	if err != nil || last == nil || last.ResolvedAt != nil && last.ResolvedAt.Before(n.StartedAt) {
		return
	}
	n.AckID, n.StartedAt = AckLinkID(last), last.StartedAt
}

// EvaluateAgent checks enabled service rules for an agent service after a sync.
// Uses GetEnabledByAgentService which matches on agent_id + service_key.
// healthy is the Collector's verdict: its HTTP check, or whether the container runs.
func (e *ServiceRuleEvaluator) EvaluateAgent(agentID, serviceKey, serviceName string, healthy bool, statusCode, responseTimeMs int, lastError string) {
	rules, err := e.repo.GetEnabledByAgentService(agentID, serviceKey)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to get rules for agent service %s/%s: %v", agentID, serviceKey, err)
		return
	}
	if len(rules) == 0 {
		return
	}
	silent := silencedAt(agentID+"/"+serviceKey, time.Now())
	for _, rule := range rules {
		switch rule.Metric {
		case models.AlertMetricCertDaysLeft:
			// container checks report no certificate
		case models.AlertMetricContainerDown:
			down, reason := 0, ""
			if !healthy {
				var alerts bool
				reason, alerts = e.containerOutage(rule, rules, agentID, serviceKey)
				if !alerts && !models.ExitedNormally(reason) {
					continue // keep the state: a container that is down has not recovered
				}
				if alerts {
					down = 1
				}
			}
			e.evaluateRule(rule, agentID+"/"+serviceKey, serviceName, healthy, statusCode, down, silent, reason)
		default:
			e.evaluateRule(rule, agentID+"/"+serviceKey, serviceName, healthy, statusCode, responseTimeMs, silent, lastError)
		}
	}
}

// containerOutage decides whether a container that is down concerns a container_down rule, and
// returns what the Collector said about it. These do not:
//   - one that has been down since it was first seen, or went down before the rule existed
//   - one that ended normally ("Exited (0)"): a migration or batch container that did its job. The
//     Collector does not report the restart policy, so a server stopped with code 0 looks the same.
//   - for a rule on all containers, one whose failure a check failure rule already reports
func (e *ServiceRuleEvaluator) containerOutage(rule models.AlertRule, rules []models.AlertRule, agentID, key string) (reason string, alerts bool) {
	since, reason, wasUp, err := e.agents.OutageAfterHealthy(agentID, key)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to read the outage of %s/%s: %v", agentID, key, err)
		return "", false
	}
	if !wasUp || since.Before(rule.CreatedAt) || models.ExitedNormally(reason) {
		return reason, false
	}
	if rule.AgentID == nil {
		for _, r := range rules {
			if r.Metric == models.AlertMetricHTTPStatus {
				return "", false
			}
		}
	}
	return reason, true
}

// loadState restores which targets the rules have already alerted on. Without it a restart during an
// outage would alert again, and a target that recovered around the restart would send no recovery.
// A rule that repeats is held as after a maintenance window (silence.go): an outage that goes on alerts
// afresh and its repeats start over, unless someone acknowledged it.
func (e *ServiceRuleEvaluator) loadState() {
	states, err := e.stateRepo.GetAll()
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to load persisted state: %v", err)
		return
	}
	for _, s := range states {
		if !s.IsAlerting || s.LastAlertedAt == nil {
			continue
		}
		rule, err := e.repo.GetByID(s.RuleID)
		if err != nil || rule == nil ||
			(!rule.Metric.IsUptime() && rule.Metric != models.AlertMetricContainerDown) { // the table also holds the resource rules (evaluator.go)
			continue
		}
		key, at := e.ruleKey(s.RuleID, s.HostID), *s.LastAlertedAt
		e.wasAlerting[key] = true
		if rule.RepeatInterval > 0 {
			e.held[key] = true
		}
		e.firings[key] = &firing{n: Notification{RuleID: s.RuleID, ServiceID: s.HostID}, sent: at, since: at, stopped: stopOff}
	}
}

// saveState persists current alerting state to database. The rules list reads it to show the rule
// as firing since its first alert (loadFiringSinceAll).
// ServiceID is stored in the HostID field for reuse of existing schema.
func (e *ServiceRuleEvaluator) saveState(ruleID, serviceID string) {
	key := e.ruleKey(ruleID, serviceID)

	e.mu.Lock()
	state := &models.AlertRuleState{
		RuleID:     ruleID,
		HostID:     serviceID, // serviceID stored in host_id column
		IsAlerting: e.wasAlerting[key],
	}
	if f := e.firings[key]; f != nil {
		first := f.since
		state.LastAlertedAt = &first
	}
	e.mu.Unlock()

	if err := e.stateRepo.SaveState(state); err != nil {
		log.Printf("[ServiceEvaluator] Failed to save state for %s: %v", key, err)
	}
}

// ruleKey generates a composite key.
func (e *ServiceRuleEvaluator) ruleKey(ruleID, serviceID string) string {
	return ruleID + ":" + serviceID
}

// extractServiceMetricValue is the check's number that the notification carries, and for every metric but
// http_status the one the rule compares. A check without an HTTP status reports 200 or 999.
func extractServiceMetricValue(metric models.AlertMetric, checkOK bool, statusCode, responseTimeMs int) float64 {
	switch metric {
	case models.AlertMetricHTTPStatus:
		switch {
		case statusCode != 0:
			return float64(statusCode)
		case checkOK:
			return 200
		}
		return 999
	case models.AlertMetricResponseTime, models.AlertMetricCertDaysLeft, models.AlertMetricContainerDown:
		// Certificate rules pass days left in the response-time slot (see Evaluate), container rules
		// 1 for down and 0 for up (see EvaluateAgent).
		return float64(responseTimeMs)
	default:
		return 0
	}
}

// buildEndpointAlertMessage is the rule's own message with its variables filled in ({service_name},
// {value}, {threshold}, {metric}), or the default sentence.
func buildEndpointAlertMessage(rule models.AlertRule, serviceName string, value float64, statusCode int, reason string) string {
	if rule.Message == "" {
		return uptimeSentence(rule.Metric, value, statusCode, reason)
	}
	shown := fmt.Sprintf("%.0f", value)
	if rule.Metric == models.AlertMetricHTTPStatus && statusCode == 0 {
		shown = uptimeSentence(rule.Metric, value, statusCode, reason) // no code was seen: value is the stand-in 999
	}
	return strings.NewReplacer(
		"{service_name}", serviceName,
		"{value}", shown,
		"{threshold}", fmt.Sprintf("%.0f", rule.Threshold),
		"{metric}", string(rule.Metric),
	).Replace(rule.Message)
}
