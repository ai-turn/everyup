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

// maxReportGap is the longest silence between two reports that still counts toward a rule's duration.
// Past it nobody knows what the value was. The screens call a server stale after the same 2 minutes.
const maxReportGap = 2 * time.Minute

// breachTimer adds up how long a value has stayed over the threshold, by the times of the reports.
type breachTimer struct {
	lasted time.Duration
	last   time.Time // previous breaching report
}

// next takes in a report. A normal one starts the time over; a silence longer than maxGap adds nothing.
func (t breachTimer) next(breached bool, at time.Time, maxGap time.Duration) breachTimer {
	if !breached {
		return breachTimer{}
	}
	if gap := at.Sub(t.last); !t.last.IsZero() && gap > 0 && gap <= maxGap {
		t.lasted += gap
	}
	t.last = at
	return t
}

// RuleEvaluator evaluates alert rules against incoming metrics.
type RuleEvaluator struct {
	manager     *Manager
	repo        *database.AlertRuleRepository
	stateRepo   *database.AlertRuleStateRepository
	localMaxGap time.Duration // maxReportGap for the Web's own host, which may be set to collect less often than that
	unmeasured  string        // the Web's own host when its collection is off (EVERYUP_SYSTEM_ENABLED)

	mu             sync.Mutex
	breaches       map[string]breachTimer // ruleKey → how long the breach has lasted
	lastAlerted    map[string]time.Time   // ruleKey → last alert time (for cooldown)
	wasAlerting    map[string]bool        // ruleKey → whether an alert was fired (for recovery)
	held           map[string]bool        // ruleKey → silenced by maintenance and not judged afresh since (silence.go)
	silentBreaches map[string]breachTimer // ruleKey → how long it has lasted inside the window, for the breach record
	forecastSlot   map[string]int64       // host → the interval its disks were last judged in (disk_forecast.go)

	dispatch func(Notification, []string) // test seam; defaults to manager.DispatchToChannels
}

// NewRuleEvaluator creates a new evaluator. collectInterval is the Web's own collection interval in seconds.
func NewRuleEvaluator(manager *Manager, collectInterval int) *RuleEvaluator {
	evaluator := &RuleEvaluator{
		manager:        manager,
		repo:           database.NewAlertRuleRepository(),
		stateRepo:      database.NewAlertRuleStateRepository(),
		localMaxGap:    max(maxReportGap, 2*time.Duration(collectInterval)*time.Second),
		breaches:       make(map[string]breachTimer),
		lastAlerted:    make(map[string]time.Time),
		wasAlerting:    make(map[string]bool),
		held:           make(map[string]bool),
		silentBreaches: make(map[string]breachTimer),
		forecastSlot:   make(map[string]int64),
		dispatch:       manager.DispatchToChannels,
	}

	// Load persisted state
	evaluator.LoadState()

	return evaluator
}

// SetUnmeasured names the host the Web no longer measures: an outage of it that is still open closes.
// Call before Run.
func (e *RuleEvaluator) SetUnmeasured(hostID string) { e.unmeasured = hostID }

// Run closes the outages nothing will report the recovery of, until ctx is cancelled.
func (e *RuleEvaluator) Run(ctx context.Context) {
	ticker := time.NewTicker(reportCheckInterval)
	defer ticker.Stop()
	e.closeOrphans(time.Now())
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			e.closeOrphans(now)
		}
	}
}

// closeOrphans closes the open outage, without a message, of a rule that was turned off, deleted or
// moved, or of a server that was deleted, disconnected or is not measured,
// or of a disk that was unmounted. ReportEvaluator does the same for its rules.
func (e *RuleEvaluator) closeOrphans(now time.Time) {
	// Collect the keys before reading the rules: a rule added in between is then not taken for a missing one.
	e.mu.Lock()
	var keys []string
	for key, on := range e.wasAlerting {
		if on {
			keys = append(keys, key)
		}
	}
	for key := range e.held {
		if !e.wasAlerting[key] {
			keys = append(keys, key)
		}
	}
	e.mu.Unlock()

	for _, key := range keys {
		ruleID, target, _ := strings.Cut(key, ":")
		hostID, mount, disk := database.SplitDiskTarget(target)
		rule, err := e.repo.GetByID(ruleID)
		if err != nil {
			log.Printf("[Evaluator] Failed to read rule %s: %v", ruleID, err)
			continue
		}
		active, err := database.ResourceTargetActive(hostID)
		if err != nil {
			log.Printf("[Evaluator] Failed to read host %s: %v", hostID, err)
			continue
		}
		if disk && active {
			gone, err := database.DiskGone(hostID, mount)
			if err != nil {
				log.Printf("[Evaluator] Failed to read disk %s of %s: %v", mount, hostID, err)
				continue
			}
			active = !gone
		}
		if active && hostID != e.unmeasured && rule != nil && rule.IsEnabled && judgesUsage(*rule) && disk == (rule.Metric == models.AlertMetricDiskForecast) && (rule.AgentID == nil || *rule.AgentID == hostID) {
			continue
		}
		e.mu.Lock()
		delete(e.breaches, key)
		delete(e.lastAlerted, key)
		delete(e.wasAlerting, key)
		delete(e.held, key)
		delete(e.silentBreaches, key)
		e.mu.Unlock()
		recordSilentBreach(ruleID, target, "", "", false, now)
		if rule != nil { // a deleted rule took its state row along
			e.SaveState(ruleID, target)
		}
	}
}

// judgesUsage tells this evaluator's rules (CPU, memory, disk and its forecast) from those of the others, which share
// the state table.
func judgesUsage(rule models.AlertRule) bool {
	return rule.Type == models.AlertRuleTypeResource && rule.Metric != models.AlertMetricNoReport && rule.Metric != models.AlertMetricDBAttention
}

// Evaluate checks all enabled rules for a host against the given metric snapshot.
// This is called by CollectorManager after each metric collection.
func (e *RuleEvaluator) Evaluate(hostID, hostName string, metric *models.SystemMetric) {
	if metric == nil {
		return
	}

	rules, err := e.repo.GetEnabledByHostID(hostID)
	if err != nil {
		log.Printf("[Evaluator] Failed to get rules for host %s: %v", hostID, err)
		return
	}

	e.evaluateRules(rules, hostID, hostName, metric, e.localMaxGap)
}

func (e *RuleEvaluator) evaluateRules(rules []models.AlertRule, hostID, hostName string, metric *models.SystemMetric, maxGap time.Duration) {
	if len(rules) == 0 {
		return
	}
	// The alert names the server as the screens do; the caller may only know an internal ID.
	if hostID == webHostID {
		hostName = webHostName
	} else if _, name := database.NewIncidentRepository().ServerOf(hostID); name != "" {
		hostName = name
	}
	silent := silencedAt(hostID, time.Now())
	var forecasts []models.AlertRule
	for _, rule := range rules {
		if rule.Metric == models.AlertMetricDiskForecast {
			forecasts = append(forecasts, rule)
			continue
		}
		e.evaluateRule(rule, hostID, hostName, metric, silent, maxGap)
	}
	e.evaluateForecasts(forecasts, hostID, hostName, metric, silent)
}

// evaluateRule evaluates a single rule against the metric.
// Pattern: all shared-state mutations happen under the lock, then the lock is released
// before launching goroutines — minimising lock-hold time and avoiding confusing
// "goroutine launched while defer'd unlock is pending" patterns.
func (e *RuleEvaluator) evaluateRule(rule models.AlertRule, hostID, hostName string, metric *models.SystemMetric, silent bool, maxGap time.Duration) {
	value := extractMetricValue(rule.Metric, metric)
	breached := CompareValue(value, rule.Operator, rule.Threshold)
	ruleKey := e.ruleKey(rule.ID, hostID)
	required := time.Duration(rule.Duration) * time.Minute
	// The report's own time: a batch that arrives late still counts for when it was measured.
	at := metric.CreatedAt
	if at.IsZero() {
		at = time.Now()
	}

	if silent {
		e.mu.Lock()
		e.held[ruleKey] = true
		delete(e.breaches, ruleKey) // the rule's duration starts over after the window
		e.silentBreaches[ruleKey] = e.silentBreaches[ruleKey].next(breached, at, maxGap)
		lasted := e.silentBreaches[ruleKey].lasted >= required
		e.mu.Unlock()
		if lasted || !breached {
			recordSilentBreach(rule.ID, hostID, hostName, resourceAlertMessage(rule, value, hostName), breached, time.Now())
		}
		return
	}

	// ── critical section: read/write in-memory state ───────────────────────
	e.mu.Lock()

	var toDispatch *Notification // non-nil when we need to send an alert/recovery
	held := e.held[ruleKey]
	delete(e.silentBreaches, ruleKey)
	e.breaches[ruleKey] = e.breaches[ruleKey].next(breached, at, maxGap)

	if breached {
		if e.breaches[ruleKey].lasted >= required {
			// Still in cooldown? Skip alert but keep state dirty for SaveState below.
			if last, ok := e.lastAlerted[ruleKey]; ok && !held {
				if time.Since(last) < time.Duration(rule.Cooldown)*time.Second {
					e.mu.Unlock()
					return // Still in cooldown — no dispatch, no state save needed
				}
			}

			e.lastAlerted[ruleKey] = time.Now()
			e.wasAlerting[ruleKey] = true
			delete(e.held, ruleKey)

			n := Notification{
				RuleID:    rule.ID,
				AlertType: AlertTypeResource,
				HostID:    hostID,
				HostName:  hostName,
				Metric:    string(rule.Metric),
				Value:     value,
				Threshold: rule.Threshold,
				Severity:  string(rule.Severity),
				Message:   resourceAlertMessage(rule, value, hostName),
				Criterion: criterion(rule),
				Time:      time.Now(),
			}
			toDispatch = &n
		}
	} else {
		delete(e.held, ruleKey)
		if e.wasAlerting[ruleKey] {
			e.wasAlerting[ruleKey] = false

			n := Notification{
				RuleID:    rule.ID,
				AlertType: AlertTypeResource,
				HostID:    hostID,
				HostName:  hostName,
				Metric:    string(rule.Metric),
				Value:     value,
				Threshold: rule.Threshold,
				Severity:  "info",
				Recovered: true,
				Message:   usageSentence(rule.Metric, value, true),
				Criterion: criterion(rule),
				Time:      time.Now(),
			}
			toDispatch = &n
		}
	}

	e.mu.Unlock() // ── release before any I/O or goroutine launch ──────────

	// ── post-lock actions (no shared state accessed below) ─────────────────
	if toDispatch != nil {
		if toDispatch.Severity == "info" {
			log.Printf("[Evaluator] RECOVERED: %s %.1f%% < %.1f%% (host: %s, rule: %s)",
				rule.Metric, value, rule.Threshold, hostName, rule.Name)
		} else {
			log.Printf("[Evaluator] ALERT %s: %s %.1f%% > %.1f%% (host: %s, rule: %s)",
				rule.Severity, rule.Metric, value, rule.Threshold, hostName, rule.Name)
		}
		if gateBreach(toDispatch, hostID) {
			go e.dispatch(*toDispatch, rule.ChannelIDs)
		}
	} else if held && !breached {
		// A breach recorded during maintenance and gone after it: nobody was told, so just close it.
		recordSilentBreach(rule.ID, hostID, hostName, "", false, time.Now())
	}

	e.SaveState(rule.ID, hostID) // not in the background: a slow save must not overwrite a newer one
}

func resourceAlertMessage(rule models.AlertRule, value float64, hostName string) string {
	if rule.Message == "" {
		return usageSentence(rule.Metric, value, false)
	}
	return strings.NewReplacer(
		"{host_name}", hostName,
		"{value}", fmt.Sprintf("%.1f", value),
		"{threshold}", fmt.Sprintf("%.1f", rule.Threshold),
		"{metric}", strings.ToUpper(string(rule.Metric)),
		"{duration}", fmt.Sprintf("%d", rule.Duration),
	).Replace(rule.Message)
}

// EvaluateAgent checks all enabled resource rules for an agent after a metric sync.
// Uses GetEnabledByAgentID which matches on agent_id instead of the legacy host_id column.
func (e *RuleEvaluator) EvaluateAgent(agentID, agentName string, metric *models.SystemMetric) {
	if metric == nil {
		return
	}
	rules, err := e.repo.GetEnabledByAgentID(agentID)
	if err != nil {
		log.Printf("[Evaluator] Failed to get rules for agent %s: %v", agentID, err)
		return
	}
	e.evaluateRules(rules, agentID, agentName, metric, maxReportGap)
}

// LoadState loads persisted state from database on startup
func (e *RuleEvaluator) LoadState() {
	states, err := e.stateRepo.GetAll()
	if err != nil {
		log.Printf("[Evaluator] Failed to load persisted state: %v", err)
		return
	}

	rules, err := e.repo.GetAll()
	if err != nil {
		log.Printf("[Evaluator] Failed to load rules: %v", err)
		return
	}
	own := make(map[string]bool)
	for _, rule := range rules {
		own[rule.ID] = judgesUsage(rule)
	}

	e.mu.Lock()
	defer e.mu.Unlock()

	for _, state := range states {
		if !own[state.RuleID] {
			continue
		}
		key := e.ruleKey(state.RuleID, state.HostID)
		e.breaches[key] = breachTimer{lasted: time.Duration(state.BreachCount) * time.Second}
		if state.LastAlertedAt != nil {
			e.lastAlerted[key] = *state.LastAlertedAt
		}
		e.wasAlerting[key] = state.IsAlerting
	}

	log.Printf("[Evaluator] Loaded %d persisted alert states", len(states))
}

// SaveState persists current state to database.
// It takes a snapshot of the in-memory maps under the mutex before doing any I/O,
// avoiding a data race when called as a goroutine from evaluateRule.
func (e *RuleEvaluator) SaveState(ruleID, hostID string) {
	key := e.ruleKey(ruleID, hostID)

	e.mu.Lock()
	state := &models.AlertRuleState{
		RuleID:      ruleID,
		HostID:      hostID,
		BreachCount: int(e.breaches[key].lasted.Seconds()),
		IsAlerting:  e.wasAlerting[key],
	}
	if t, ok := e.lastAlerted[key]; ok {
		t2 := t
		state.LastAlertedAt = &t2
	}
	e.mu.Unlock()

	if err := e.stateRepo.SaveState(state); err != nil {
		log.Printf("[Evaluator] Failed to save state for %s: %v", key, err)
	}
}

// ruleKey generates a composite key for rules that may apply to multiple hosts.
func (e *RuleEvaluator) ruleKey(ruleID, hostID string) string {
	return ruleID + ":" + hostID
}

// extractMetricValue gets the relevant metric value from a SystemMetric.
func extractMetricValue(metric models.AlertMetric, m *models.SystemMetric) float64 {
	switch metric {
	case models.AlertMetricCPU:
		return m.CPUUsage
	case models.AlertMetricMemory:
		return m.MemUsage
	case models.AlertMetricDisk:
		return m.DiskUsage
	default:
		return 0
	}
}

// CompareValue evaluates: value <operator> threshold
func CompareValue(value float64, operator models.AlertOperator, threshold float64) bool {
	switch operator {
	case models.AlertOperatorGT:
		return value > threshold
	case models.AlertOperatorGTE:
		return value >= threshold
	case models.AlertOperatorLT:
		return value < threshold
	case models.AlertOperatorLTE:
		return value <= threshold
	case models.AlertOperatorEQ:
		return value == threshold
	default:
		return value > threshold
	}
}
