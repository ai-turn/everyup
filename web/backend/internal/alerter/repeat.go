package alerter

import (
	"log"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Repeat alerts for uptime (service) rules. A rule alerts once when its breach starts and stays
// quiet until recovery; with repeat on, the alert goes out again every RepeatInterval until someone
// acknowledges the outage, it recovers, RepeatMax is reached, the rule is turned off, or a
// maintenance window that silences alerts starts.
//
// ponytail: firings live in memory like the evaluator's own state; after a restart the next
// breaching check alerts afresh, so nothing is lost but the repeat count.

// Why a firing stopped repeating. "" while it still repeats.
const (
	stopAcked       = "acked"
	stopMax         = "max"
	stopOff         = "off"
	stopMaintenance = "maintenance"
)

// firing is one rule alerting on one target, from its first alert until recovery.
type firing struct {
	n        Notification // the first alert; repeats resend it with a prefix
	channels []string
	sent     time.Time // last send
	repeats  int
	max      int
	stopped  string
}

// track records a first alert. acked says the outage was acknowledged before the rule alerted.
func (e *ServiceRuleEvaluator) track(ruleKey string, n Notification, channels []string, max int, acked bool) {
	f := &firing{n: n, channels: channels, sent: n.Time, max: max}
	if acked {
		f.stopped = stopAcked
	}
	e.mu.Lock()
	e.firings[ruleKey] = f
	e.mu.Unlock()
}

// runRepeats checks for due repeats once a minute until the manager shuts down.
func (e *ServiceRuleEvaluator) runRepeats() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-e.manager.ctx.Done():
			return
		case now := <-ticker.C:
			e.repeatDue(now)
		}
	}
}

// repeatDue sends every repeat that is due at now. Each check reads the rule, the outage and the
// maintenance windows fresh, so a change takes effect on the next minute.
func (e *ServiceRuleEvaluator) repeatDue(now time.Time) {
	e.mu.Lock()
	due := make([]*firing, 0, len(e.firings))
	for _, f := range e.firings {
		if f.stopped == "" {
			due = append(due, f)
		}
	}
	e.mu.Unlock()

	incidents := database.NewIncidentRepository()
	for _, f := range due {
		rule, err := e.repo.GetByID(f.n.RuleID)
		if err != nil {
			continue // try again next minute
		}
		stop := ""
		switch {
		case rule == nil || !rule.IsEnabled || rule.RepeatInterval <= 0:
			stop = stopOff
		case now.Sub(f.sent) < time.Duration(rule.RepeatInterval)*time.Second:
			continue
		case rule.RepeatMax > 0 && f.repeats >= rule.RepeatMax:
			stop = stopMax
		case e.inSilentMaintenance(f.n.ServiceID, now):
			stop = stopMaintenance
		}
		// An uptime rule can alert before the outage opens (its own count is lower than the
		// failure threshold); pick the outage up once it exists.
		ackID := f.n.AckID
		if stop == "" && !strings.Contains(f.n.ServiceID, "/") {
			if open, err := incidents.OpenForService(f.n.ServiceID); err == nil && open != nil {
				ackID = AckLinkID(open)
				if open.Ack != nil {
					stop = stopAcked
				}
			}
		}

		e.mu.Lock()
		if f.stopped != "" { // acknowledged or recovered meanwhile
			e.mu.Unlock()
			continue
		}
		if stop != "" {
			f.stopped = stop
			e.mu.Unlock()
			continue
		}
		f.repeats++
		f.max = rule.RepeatMax
		f.sent = now
		f.n.AckID = ackID
		n := f.n
		e.mu.Unlock()

		note := repeatNote(f.repeats, rule.RepeatMax)
		prefix := note
		if n.AckID != "" {
			prefix += ", 확인 안 됨"
		}
		n.Message = prefix + "\n" + n.Message
		n.Note = note
		n.Time = now
		log.Printf("[ServiceEvaluator] repeat %s for %s (rule %s)", note, n.ServiceName, rule.Name)
		e.dispatch(n, rule.ChannelIDs)
	}
}

// inSilentMaintenance reports whether an uptime monitor is inside a maintenance window that
// silences alerts. Docker services ("agent/key") have no maintenance windows.
func (e *ServiceRuleEvaluator) inSilentMaintenance(serviceID string, now time.Time) bool {
	if strings.Contains(serviceID, "/") {
		return false
	}
	svc, err := database.NewServiceRepository().GetByID(serviceID)
	if err != nil || svc == nil {
		return false
	}
	m, err := database.NewMaintenanceRepository().ActiveFor(svc.ID, svc.ServerID, now)
	return err == nil && m != nil && m.SuppressAlerts
}

// RepeatStateFor reports the repeats of the rules alerting on serviceID that repeat, or nil.
// With several such rules the one that sent the most is shown.
func (e *ServiceRuleEvaluator) RepeatStateFor(serviceID string) *models.RepeatState {
	e.mu.Lock()
	var best *firing
	for _, f := range e.firings {
		if f.n.ServiceID == serviceID && (best == nil || f.repeats > best.repeats) {
			best = f
		}
	}
	if best == nil {
		e.mu.Unlock()
		return nil
	}
	out := &models.RepeatState{Sent: best.repeats, Stopped: best.stopped}
	ruleID := best.n.RuleID
	e.mu.Unlock()
	rule, err := e.repo.GetByID(ruleID)
	if err != nil || rule == nil || rule.RepeatInterval <= 0 {
		return nil
	}
	out.IntervalSec, out.Max = rule.RepeatInterval, rule.RepeatMax
	return out
}
