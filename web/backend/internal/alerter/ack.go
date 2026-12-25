package alerter

import (
	"fmt"
	"log"
	"sort"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Notes stored in notification_history.note.
const (
	NoteFirst        = "최초" // first alert of a rule that repeats
	NoteAcknowledged = "확인 알림"
)

// repeatNote is "반복 2/6", or "반복 2" when the rule repeats until recovery.
func repeatNote(seq, max int) string {
	if max > 0 {
		return fmt.Sprintf("반복 %d/%d", seq, max)
	}
	return fmt.Sprintf("반복 %d", seq)
}

// AckLinkID is the ID an alert message links to: "12" for an uptime outage, "b-5" for a rule breach.
func AckLinkID(a *database.Acked) string {
	if a.Breach {
		return "b-" + strconv.FormatInt(a.ID, 10)
	}
	return strconv.FormatInt(a.ID, 10)
}

// ParseAckLinkID reverses AckLinkID.
func ParseAckLinkID(s string) (id int64, breach bool, ok bool) {
	if len(s) > 2 && s[:2] == "b-" {
		breach, s = true, s[2:]
	}
	id, err := strconv.ParseInt(s, 10, 64)
	return id, breach, err == nil && id > 0
}

// SubjectParticle is the Korean subject particle for name: "김민준" → "이", "박지호" → "가".
// A Latin name is judged by its last letter as Korean speakers read it ("admin" → "이",
// "ci-deploy" → "가"); anything else falls back to "이".
func SubjectParticle(name string) string {
	r, _ := utf8.DecodeLastRuneInString(name)
	switch {
	case r >= 0xAC00 && r <= 0xD7A3: // precomposed Hangul syllable: (r-0xAC00)%28 is the final consonant
		if (r-0xAC00)%28 == 0 {
			return "가"
		}
		return "이"
	case r >= '0' && r <= '9':
		// 영 일 이 삼 사 오 육 칠 팔 구: 2, 4, 5, 9 end in a vowel.
		if r == '2' || r == '4' || r == '5' || r == '9' {
			return "가"
		}
		return "이"
	}
	switch r | 0x20 { // ASCII lower case
	case 'a', 'e', 'i', 'o', 'u', 'y', 'w':
		return "가"
	}
	return "이"
}

// gateBreach ties a resource or request rule alert to its breach so it can be acknowledged. A
// firing alert opens (or reuses) the breach and gets its 확인하기 link; it returns false when the
// breach is already acknowledged, which silences the cooldown re-alerts until recovery. A recovery
// closes the breach. A database error never drops an alert.
func gateBreach(n *Notification, targetID string) bool {
	repo := database.NewIncidentRepository()
	if n.Recovered {
		if err := repo.ResolveBreach(n.RuleID, targetID, n.Time); err != nil {
			log.Printf("[Ack] resolve breach %s/%s: %v", n.RuleID, targetID, err)
		}
		return true
	}
	name := n.ServiceName
	if n.HostName != "" {
		name = n.HostName
	}
	b, err := repo.OpenBreach(n.RuleID, targetID, name, n.Message, n.Time)
	if err != nil || b == nil {
		log.Printf("[Ack] open breach %s/%s: %v", n.RuleID, targetID, err)
		return true
	}
	if b.Ack != nil {
		log.Printf("[Ack] %s on %s acknowledged by %s; re-alert skipped", n.RuleID, name, b.Ack.By)
		return false
	}
	n.AckID = AckLinkID(b)
	return true
}

// ackNotice is the one-time "<name>이 확인했습니다" message sent to the channels that got the alert.
func ackNotice(base Notification, actor, note string, at time.Time) Notification {
	n := base
	n.Message = fmt.Sprintf("%s%s 확인했습니다", actor, SubjectParticle(actor))
	n.Criterion = ""
	n.Severity = string(models.AlertSeverityInfo)
	n.Note = note
	n.Acknowledged = true
	n.AckID = ""
	n.Time = at
	return n
}

// Acknowledged runs after someone acknowledges an outage or breach: repeats of that outage stop,
// and, unless the global setting is off, the channels that got the alert hear who took it, whether or not it
// was still repeating.
func (e *ServiceRuleEvaluator) Acknowledged(a *database.Acked, actor string) {
	notify := database.AckNotifyEnabled()
	now := time.Now()
	if a.Breach {
		rule, err := e.repo.GetByID(a.RuleID)
		if err != nil || rule == nil || !notify {
			return
		}
		alertType := AlertTypeResource
		if rule.Type == models.AlertRuleTypeRequest {
			alertType = AlertTypeApiRequest
		}
		base := Notification{RuleID: rule.ID, AlertType: alertType, App: RuleApp(rule), ServiceName: a.TargetName}
		for _, id := range []*string{rule.ServiceID, rule.AgentID} { // the breach of a request rule has no target ID
			if id != nil && *id != "" {
				base.ServerKey = *id
				break
			}
		}
		if alertType == AlertTypeResource {
			base = Notification{RuleID: rule.ID, AlertType: alertType, HostID: a.TargetID, HostName: a.TargetName}
		}
		e.dispatch(ackNotice(base, actor, NoteAcknowledged, now), rule.ChannelIDs)
		return
	}

	// Only rules that still watch this monitor: a deleted or disabled rule keeps its last firing, which may
	// be from an earlier outage.
	watching, err := e.repo.GetEnabledByServiceID(a.TargetID)
	if err != nil {
		log.Printf("[Ack] rules of %s: %v", a.TargetName, err)
		return // the next repeat finds the acknowledgement and stops on its own
	}
	rules := make(map[string]models.AlertRule, len(watching))
	for _, r := range watching {
		rules[r.ID] = r
	}

	var out []ackNote
	e.mu.Lock()
	for _, f := range e.firings {
		if f.n.ServiceID != a.TargetID || f.stopped == stopAcked {
			continue
		}
		o := ackNote{f: *f, note: NoteAcknowledged, repeating: f.repeat && f.stopped == ""}
		if o.repeating {
			o.note = stopNote(actor+" 확인으로 중지", f)
		}
		// Repeats that are off or used up stay so when the acknowledgement is withdrawn. A restored firing is
		// off: it has no message to repeat.
		if f.stopped == "" || f.stopped == stopMaintenance {
			f.stopped = stopAcked
		}
		rule, ok := rules[f.n.RuleID]
		if !ok {
			continue
		}
		if f.restored() {
			o.f.n.AlertType, o.f.n.ServiceName, o.f.channels = AlertTypeEndpoint, a.TargetName, rule.ChannelIDs
		}
		out = append(out, o)
	}
	e.mu.Unlock()

	// Each channel hears it once, from a rule whose repeats it stopped if there is one.
	sort.Slice(out, func(i, j int) bool {
		if out[i].repeating != out[j].repeating {
			return out[i].repeating
		}
		return out[i].f.n.RuleID < out[j].f.n.RuleID
	})
	told := make(map[string]bool)
	for _, o := range out {
		var channels []string
		if notify {
			for _, id := range channelsOf(o.f.channels) {
				if !told[id] {
					told[id] = true
					channels = append(channels, id)
				}
			}
		}
		if len(channels) > 0 {
			e.dispatch(ackNotice(o.f.n, actor, o.note, now), channels)
		} else if o.repeating {
			noteLastSend(&o.f, o.note) // no notice of its own to carry the reason
		}
	}
}

// ackNote is what an acknowledgement says about one firing. f is a copy, read without the lock.
type ackNote struct {
	f         firing
	note      string
	repeating bool
}

// channelsOf spells out a rule's channels: none chosen means every enabled one.
func channelsOf(ids []string) []string {
	if len(ids) > 0 {
		return ids
	}
	all, err := database.NewNotificationRepository().GetEnabled()
	if err != nil {
		log.Printf("[Ack] channels: %v", err)
	}
	for _, ch := range all {
		ids = append(ids, ch.ID)
	}
	return ids
}

// Unacknowledged resumes the repeats an acknowledgement stopped, counting the interval from now.
func (e *ServiceRuleEvaluator) Unacknowledged(a *database.Acked) {
	if a.Breach {
		return // the next cooldown re-alert goes out again on its own
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, f := range e.firings {
		if f.n.ServiceID == a.TargetID && f.stopped == stopAcked {
			f.stopped = ""
			f.sent = time.Now()
		}
	}
}
