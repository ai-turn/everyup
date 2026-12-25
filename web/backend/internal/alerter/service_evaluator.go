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
// verdict, and HTTP status rules follow it: the uptime screen's "down" and the alert
// must agree even when the code alone would not say so (a TCP port has no status, a
// 301 can fail a monitor that expects 200, a 404 can pass one that expects it).
// The rule sees 999 for a failed check and 200 for a passing one; the notification
// keeps the real code.
// certExpiresAt is the certificate the check saw; certificate rules skip checks without one.
// checkedAt decides whether the check fell in maintenance: it can finish after the window ended.
func (e *ServiceRuleEvaluator) Evaluate(checkedAt time.Time, serviceID, serviceName string, statusCode, responseTimeMs int, checkOK bool, certExpiresAt *time.Time) {
	rules, err := e.repo.GetEnabledByServiceID(serviceID)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to get rules for service %s: %v", serviceID, err)
		return
	}

	if len(rules) == 0 {
		return
	}
	ruleStatus := 200
	if !checkOK {
		ruleStatus = 999
	}
	silent := silencedAt(serviceID, checkedAt)
	for _, rule := range rules {
		if rule.Metric == models.AlertMetricCertDaysLeft {
			// No certificate (plain HTTP, TCP, failed request): nothing to judge, keep the state.
			if certExpiresAt != nil {
				e.evaluateRule(rule, serviceID, serviceName, statusCode, ruleStatus, CertDaysLeft(*certExpiresAt, time.Now()), silent, "")
			}
			continue
		}
		e.evaluateRule(rule, serviceID, serviceName, statusCode, ruleStatus, responseTimeMs, silent, "")
	}
}

// CertDaysLeft is whole days until expiry, rounded down; negative once expired.
// The detail page shows the same number.
func CertDaysLeft(expiresAt, now time.Time) int {
	return int(math.Floor(expiresAt.Sub(now).Hours() / 24))
}

// evaluateRule evaluates a single rule against the service check result.
// Mirrors the RuleEvaluator pattern: mutate state under lock, release before goroutine launch.
// downReason is what the Collector said about a container that is down (container_down only).
func (e *ServiceRuleEvaluator) evaluateRule(
	rule models.AlertRule,
	serviceID, serviceName string,
	statusCode, ruleStatus, responseTimeMs int,
	silent bool,
	downReason string,
) {
	if !rule.Metric.IsUptime() && rule.Metric != models.AlertMetricContainerDown {
		return // OTLP metric rules share the service type; ingest judges them
	}
	value := extractServiceMetricValue(rule.Metric, ruleStatus, responseTimeMs)
	breached := CompareValue(value, rule.Operator, rule.Threshold)
	if rule.Metric == models.AlertMetricContainerDown {
		breached = value > 0
	}
	ruleKey := e.ruleKey(rule.ID, serviceID)
	// Report the real status code, not the normalized value the rule compared.
	reported := value
	if rule.Metric == models.AlertMetricHTTPStatus && statusCode != 0 {
		reported = float64(statusCode)
	}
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

	log.Printf("[ServiceEvaluator] Rule %s: metric=%s value=%.0f %s %.0f breached=%v (service: %s)",
		rule.Name, rule.Metric, value, rule.Operator, rule.Threshold, breached, serviceName)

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
			Value:       reported,
			Threshold:   rule.Threshold,
			Severity:    string(rule.Severity),
			StatusCode:  statusCode,
			Message:     buildEndpointAlertMessage(rule, serviceName, reported, statusCode, downReason),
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
				Value:       reported,
				Threshold:   rule.Threshold,
				Severity:    "info",
				Recovered:   true,
				StatusCode:  statusCode,
				Message:     buildEndpointRecoveryMessage(rule, serviceName, reported, statusCode),
				Time:        time.Now(),
			}
			// A rule still repeating says in the history that the recovery stopped it.
			if f := recoveredFiring; f != nil && f.repeat && f.stopped == "" {
				n.Note = stopNote("복구로 중지", f)
			}
			toDispatch = &n
		}
	}

	e.mu.Unlock() // ── release before any I/O or goroutine launch ──────────

	// ── post-lock actions ──────────────────────────────────────────────────
	if toDispatch != nil {
		if toDispatch.Severity == "info" {
			log.Printf("[ServiceEvaluator] RECOVERED: %s=%.0f recovered (service: %s, rule: %s)",
				rule.Metric, value, serviceName, rule.Name)
		} else {
			log.Printf("[ServiceEvaluator] ALERT %s: %s=%.0f > %.0f (service: %s, rule: %s)",
				rule.Severity, rule.Metric, value, rule.Threshold, serviceName, rule.Name)
		}
		if !toDispatch.Recovered {
			acked := e.linkOutage(toDispatch)
			if resent && acked {
				return // someone is already on the outage the maintenance interrupted
			}
			if rule.RepeatInterval > 0 {
				toDispatch.Note = NoteFirst
			}
			e.track(ruleKey, *toDispatch, rule.ChannelIDs, rule.RepeatMax, rule.RepeatInterval > 0, acked)
		}
		e.dispatch(*toDispatch, rule.ChannelIDs)
	}

	go e.saveState(rule.ID, serviceID)
}

// linkOutage gives an uptime monitor's alert the 확인하기 link of its open outage and reports
// whether that outage is already acknowledged. Docker services ("agent/key") have no outages.
func (e *ServiceRuleEvaluator) linkOutage(n *Notification) (acked bool) {
	if strings.Contains(n.ServiceID, "/") {
		return false
	}
	open, err := database.NewIncidentRepository().OpenForService(n.ServiceID)
	if err != nil || open == nil {
		return false
	}
	n.AckID = AckLinkID(open)
	return open.Ack != nil
}

// EvaluateAgent checks enabled service rules for an agent service after a sync.
// Uses GetEnabledByAgentService which matches on agent_id + service_key.
// A Docker liveness check has no HTTP status, so 0 follows healthy: a running container passes.
func (e *ServiceRuleEvaluator) EvaluateAgent(agentID, serviceKey, serviceName string, healthy bool, statusCode, responseTimeMs int) {
	rules, err := e.repo.GetEnabledByAgentService(agentID, serviceKey)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to get rules for agent service %s/%s: %v", agentID, serviceKey, err)
		return
	}
	if len(rules) == 0 {
		return
	}
	silent := silencedAt(agentID+"/"+serviceKey, time.Now())
	ruleStatus := statusCode
	if statusCode == 0 && healthy {
		ruleStatus = 200
	}
	for _, rule := range rules {
		switch rule.Metric {
		case models.AlertMetricCertDaysLeft:
			// container checks report no certificate
		case models.AlertMetricContainerDown:
			down, reason := 0, ""
			if !healthy {
				var alerts bool
				if reason, alerts = e.containerOutage(rule, rules, agentID, serviceKey); !alerts {
					continue // keep the state: a container that is down has not recovered
				}
				down = 1
			}
			e.evaluateRule(rule, agentID+"/"+serviceKey, serviceName, statusCode, ruleStatus, down, silent, reason)
		default:
			e.evaluateRule(rule, agentID+"/"+serviceKey, serviceName, statusCode, ruleStatus, responseTimeMs, silent, "")
		}
	}
}

// containerOutage decides whether a container that is down concerns a container_down rule, and
// returns what the Collector said about it. These do not:
//   - one that has been down since it was first seen, or went down before the rule existed
//   - one that ended normally ("Exited (0)"): a migration or batch container that did its job. The
//     Collector does not report the restart policy, so a server stopped with code 0 looks the same.
//   - for a rule on all containers, one whose failure an HTTP status rule already reports
func (e *ServiceRuleEvaluator) containerOutage(rule models.AlertRule, rules []models.AlertRule, agentID, key string) (reason string, alerts bool) {
	since, reason, wasUp, err := e.agents.OutageAfterHealthy(agentID, key)
	if err != nil {
		log.Printf("[ServiceEvaluator] Failed to read the outage of %s/%s: %v", agentID, key, err)
		return "", false
	}
	if !wasUp || since.Before(rule.CreatedAt) || strings.HasPrefix(reason, "Exited (0)") {
		return "", false
	}
	if rule.AgentID == nil {
		for _, r := range rules {
			if r.Metric == models.AlertMetricHTTPStatus && (r.Operator == models.AlertOperatorGTE || r.Operator == models.AlertOperatorGT) {
				return "", false
			}
		}
	}
	return reason, true
}

// loadState restores which containers a container_down rule has already alerted on. That rule is on
// from the start and judges every container, so without it each restart would alert again for every
// container left stopped. Everything else stays in memory and alerts afresh after a restart; so does
// a rule that repeats, because its repeats start over.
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
		if err != nil || rule == nil || rule.Metric != models.AlertMetricContainerDown || rule.RepeatInterval > 0 {
			continue
		}
		key, at := e.ruleKey(s.RuleID, s.HostID), *s.LastAlertedAt
		e.wasAlerting[key] = true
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

// extractServiceMetricValue extracts the relevant metric value from check result fields.
// statusCode=0 means there was no HTTP response; it maps to 999 so that any status-code
// threshold rule (>= 400, >= 500, etc.) triggers.
func extractServiceMetricValue(metric models.AlertMetric, statusCode, responseTimeMs int) float64 {
	switch metric {
	case models.AlertMetricHTTPStatus:
		if statusCode == 0 {
			return 999
		}
		return float64(statusCode)
	case models.AlertMetricResponseTime, models.AlertMetricCertDaysLeft, models.AlertMetricContainerDown:
		// Certificate rules pass days left in the response-time slot (see Evaluate), container rules
		// 1 for down and 0 for up (see EvaluateAgent).
		return float64(responseTimeMs)
	default:
		return 0
	}
}

// buildEndpointAlertMessage creates a human-readable alert message.
// If rule.Message is set, it is used as a template with variable substitution.
// Supported variables: {service_name}, {value}, {threshold}, {metric}
// statusCode 0 means the check got no HTTP response (TCP, a missed heartbeat, a timeout): the value
// is then the normalized 999, which is not a status to show.
func buildEndpointAlertMessage(rule models.AlertRule, serviceName string, value float64, statusCode int, downReason string) string {
	if rule.Message != "" {
		return strings.NewReplacer(
			"{service_name}", serviceName,
			"{value}", fmt.Sprintf("%.0f", value),
			"{threshold}", fmt.Sprintf("%.0f", rule.Threshold),
			"{metric}", string(rule.Metric),
		).Replace(rule.Message)
	}
	switch rule.Metric {
	case models.AlertMetricContainerDown:
		if downReason == "" {
			return fmt.Sprintf("Container %s is down", serviceName)
		}
		return fmt.Sprintf("Container %s is down: %s", serviceName, downReason)
	case models.AlertMetricHTTPStatus:
		if statusCode == 0 {
			return fmt.Sprintf("%s is down: the check failed without an HTTP response", serviceName)
		}
		return fmt.Sprintf("HTTP %d response on %s (threshold: %s %.0f)",
			int(value), serviceName, operatorLabel(rule.Operator), rule.Threshold)
	case models.AlertMetricResponseTime:
		return fmt.Sprintf("Response time %.0fms on %s exceeds threshold %s %.0fms",
			value, serviceName, operatorLabel(rule.Operator), rule.Threshold)
	case models.AlertMetricCertDaysLeft:
		if value < 0 {
			return fmt.Sprintf("TLS certificate for %s has expired", serviceName)
		}
		return fmt.Sprintf("TLS certificate for %s expires in %.0f days (threshold %s %.0f days)",
			serviceName, value, operatorLabel(rule.Operator), rule.Threshold)
	default:
		return fmt.Sprintf("Endpoint alert on %s: %.0f %s %.0f",
			serviceName, value, operatorLabel(rule.Operator), rule.Threshold)
	}
}

// buildEndpointRecoveryMessage creates a human-readable recovery message.
func buildEndpointRecoveryMessage(rule models.AlertRule, serviceName string, value float64, statusCode int) string {
	switch rule.Metric {
	case models.AlertMetricContainerDown:
		return fmt.Sprintf("Container %s is up again", serviceName)
	case models.AlertMetricHTTPStatus:
		if statusCode == 0 {
			return fmt.Sprintf("%s is up again", serviceName)
		}
		return fmt.Sprintf("HTTP response recovered to %d on %s", int(value), serviceName)
	case models.AlertMetricResponseTime:
		return fmt.Sprintf("Response time recovered to %.0fms on %s", value, serviceName)
	case models.AlertMetricCertDaysLeft:
		return fmt.Sprintf("TLS certificate for %s renewed: %.0f days left", serviceName, value)
	default:
		return fmt.Sprintf("Endpoint metric recovered on %s: %.0f", serviceName, value)
	}
}

// endpointMetricDisplay is the metric name, value and threshold every channel shows for an
// uptime rule alert.
func endpointMetricDisplay(n Notification) (label, value, threshold string) {
	switch n.Metric {
	case string(models.AlertMetricResponseTime):
		return "Response Time", fmt.Sprintf("%.0fms", n.Value), fmt.Sprintf("%.0fms", n.Threshold)
	case string(models.AlertMetricCertDaysLeft):
		return "Certificate Days Left", fmt.Sprintf("%.0f days", n.Value), fmt.Sprintf("%.0f days", n.Threshold)
	case string(models.AlertMetricContainerDown):
		if n.Recovered {
			return "Container", "up", "up"
		}
		return "Container", "down", "up"
	default:
		return "HTTP Status", fmt.Sprintf("%.0f", n.Value), fmt.Sprintf("%.0f", n.Threshold)
	}
}

// resourceMetricDisplay is the same for an infrastructure rule alert.
func resourceMetricDisplay(n Notification) (label, value, threshold string) {
	if n.Metric == string(models.AlertMetricNoReport) {
		return "No Report", fmt.Sprintf("%.0f min", n.Value), fmt.Sprintf("%.0f min", n.Threshold)
	}
	return strings.ToUpper(n.Metric), fmt.Sprintf("%.1f%%", n.Value), fmt.Sprintf("%.1f%%", n.Threshold)
}

// operatorLabel returns a human-readable operator string.
func operatorLabel(op models.AlertOperator) string {
	switch op {
	case models.AlertOperatorGT:
		return ">"
	case models.AlertOperatorGTE:
		return ">="
	case models.AlertOperatorLT:
		return "<"
	case models.AlertOperatorLTE:
		return "<="
	case models.AlertOperatorEQ:
		return "="
	default:
		return ">"
	}
}
