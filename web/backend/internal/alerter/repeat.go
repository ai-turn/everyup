package alerter

import (
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Repeat alerts for uptime (service) rules. A rule alerts once when its breach starts and stays
// quiet until recovery; with repeat on, the alert goes out again every RepeatInterval until someone
// acknowledges the outage, it recovers, RepeatMax is reached, the rule is turned off, or a
// maintenance window that silences alerts starts. After the window an outage that is still there alerts
// again (silence.go), which starts its repeats over.
//
// ponytail: the repeat count lives in memory only; after a restart the next breaching check of a rule
// that repeats alerts afresh, so nothing else is lost.

// Why a firing stopped repeating. "" while it still repeats.
const (
	stopAcked       = "acked"
	stopMax         = "max"
	stopOff         = "off"
	stopMaintenance = "maintenance"
)

// firing is one rule alerting on one target, from its first alert until recovery.
type firing struct {
	n        Notification // the first alert; repeats resend it with a second line
	channels []string
	sent     time.Time // last send
	since    time.Time // first alert of the outage, kept when it is sent again after maintenance
	repeats  int
	max      int
	repeat   bool // the rule repeats; only then do stops leave a reason in the history
	stopped  string
}

// restored says the firing was read at startup (loadState): only which rule and target, no message to repeat.
func (f *firing) restored() bool { return f.n.Message == "" }

// stopNote is the history remark for a stop: "복구되어 반복 알림 중지", then "(2/6회 발송)" after repeats.
func stopNote(reason string, f *firing) string {
	if f.repeats == 0 {
		return reason
	}
	if f.max > 0 {
		return fmt.Sprintf("%s (%d/%d회 발송)", reason, f.repeats, f.max)
	}
	return fmt.Sprintf("%s (%d회 발송)", reason, f.repeats)
}

// noteLastSend appends a stop reason to the rows of the firing's last send.
func noteLastSend(f *firing, note string) {
	if err := database.NewNotificationHistoryRepository().AppendNote(f.n.RuleID, f.n.ServiceID, f.sent, note); err != nil {
		log.Printf("[ServiceEvaluator] note %q on history: %v", note, err)
	}
}

// track records a first alert. acked says the outage was acknowledged before the rule alerted.
func (e *ServiceRuleEvaluator) track(ruleKey string, n Notification, channels []string, max int, repeat, acked bool) {
	f := &firing{n: n, channels: channels, sent: n.Time, since: n.Time, max: max, repeat: repeat}
	if acked {
		f.stopped = stopAcked
	}
	e.mu.Lock()
	if prev := e.firings[ruleKey]; prev != nil {
		f.since = prev.since
	}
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
		case silencedAt(f.n.ServiceID, now):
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
			f.repeat = stop != stopOff
			if stop == stopMaintenance {
				// Still down after the window: the next check alerts again and the repeats start over,
				// even when no check fell inside the window.
				e.held[e.ruleKey(f.n.RuleID, f.n.ServiceID)] = true
			}
			e.mu.Unlock()
			if stop == stopMaintenance && f.repeat {
				noteLastSend(f, stopNote("점검 시작으로 반복 알림 중지", f))
			}
			continue
		}
		f.repeats++
		f.max = rule.RepeatMax
		f.repeat = true
		f.sent = now
		f.n.AckID = ackID
		n := f.n
		e.mu.Unlock()

		n.asRepeat(f.repeats, rule.RepeatMax, now)
		log.Printf("[ServiceEvaluator] repeat %s for %s (rule %s)", n.Note, n.ServiceName, rule.Name)
		e.dispatch(n, rule.ChannelIDs)
	}
}

// asRepeat turns an alert into its count-th repeat.
func (n *Notification) asRepeat(count, max int, now time.Time) {
	note := repeatNote(count, max)
	line := fmt.Sprintf("반복 알림 %d회째", count)
	if max > 0 {
		line = fmt.Sprintf("반복 알림 %d/%d", count, max)
	}
	if max > 0 && count >= max {
		note += ", 최대 횟수 도달" // the last one
	}
	if n.AckID != "" {
		line += ", 아직 확인한 사람 없음"
	}
	n.Message += "\n" + line
	n.Note, n.Repeat, n.Time = note, true, now
}

// RepeatStateFor reports the repeats of the rules alerting on serviceID that repeat, or nil.
// With several such rules the one that sent the most is shown.
func (e *ServiceRuleEvaluator) RepeatStateFor(serviceID string) *models.RepeatState {
	e.mu.Lock()
	var best *firing
	for _, f := range e.firings {
		if f.n.ServiceID == serviceID && !f.restored() && (best == nil || f.repeats > best.repeats) {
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
