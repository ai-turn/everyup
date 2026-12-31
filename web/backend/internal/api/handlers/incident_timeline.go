package handlers

import (
	"sort"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// timelineEvent is one line of the monitor page's "이번 장애의 기록". The client words it.
type timelineEvent struct {
	At       time.Time               `json:"at"`
	Kind     string                  `json:"kind"` // start | alert | repeat | recovery | notice | ack | recovered
	Message  string                  `json:"message,omitempty"`
	Rule     string                  `json:"rule,omitempty"`
	Channels []string                `json:"channels,omitempty"`
	Failed   []string                `json:"failed,omitempty"` // channels whose send failed
	Note     string                  `json:"note,omitempty"`
	Ack      *models.Acknowledgement `json:"ack,omitempty"`
}

// sendGap is how far apart the rows of one send can be: each channel writes its own row.
const sendGap = 10 * time.Second

// deliveryKind tells a first alert, a repeat, the recovery alert and the acknowledgement notice
// apart. Rows before v90 have no kind and are guessed: recoveries and notices are sent as info, and so
// is every alert of an info rule, so the note of a first alert or a repeat is read first. A notice's
// note names the acknowledgement.
func deliveryKind(d database.Delivery) string {
	switch {
	case d.Kind != "":
		return d.Kind
	case strings.HasPrefix(d.Note, "반복"):
		return "repeat"
	case strings.HasPrefix(d.Note, alerter.NoteFirst):
		return "alert"
	case d.Severity == string(models.AlertSeverityInfo) && strings.Contains(d.Note, "확인"):
		return "notice"
	case d.Severity == string(models.AlertSeverityInfo):
		return "recovery"
	}
	return "alert"
}

// groupDeliveries folds the per-channel rows of one send into one event.
func groupDeliveries(rows []database.Delivery) []timelineEvent {
	var out []timelineEvent
	for _, d := range rows {
		last, kind := len(out)-1, deliveryKind(d)
		if last < 0 || out[last].Kind != kind || out[last].Rule != d.RuleName || out[last].Note != d.Note || d.CreatedAt.Sub(out[last].At) > sendGap {
			out = append(out, timelineEvent{At: d.CreatedAt, Kind: kind, Rule: d.RuleName, Note: d.Note})
			last++
		}
		if d.Status == "failed" {
			out[last].Failed = append(out[last].Failed, d.ChannelName)
		} else {
			out[last].Channels = append(out[last].Channels, d.ChannelName)
		}
	}
	return out
}

// Timeline is the record of one outage or rule breach (GET /incidents/:id/timeline): start, the
// alerts and repeats sent about it, the acknowledgement and the recovery, oldest first. Built from
// incidents/alert_breaches and notification_history.
func (h *IncidentHandler) Timeline(c *fiber.Ctx) error {
	a, err := h.load(c)
	if a == nil {
		return err
	}
	to := time.Now().Add(time.Minute)
	if a.ResolvedAt != nil {
		to = a.ResolvedAt.Add(2 * time.Minute) // the recovery alert follows the resolving check
	}
	var rows []database.Delivery
	history := database.NewNotificationHistoryRepository()
	if a.Breach {
		// A breach opens with the alert that reported it; its deliveries carry the rule.
		rows, err = history.ForBreach(a.RuleID, a.TargetID, alerter.AckLinkID(a), a.StartedAt.Add(-time.Minute), to, 200)
	} else {
		// A rule can alert before the outage opens: it counts its own failures, the outage opens at
		// the failure threshold. Reach back that many intervals, like GetIsolatedFailures.
		from := a.StartedAt.Add(-time.Minute)
		if svc, err := h.serviceRepo.GetByID(a.TargetID); err == nil && svc != nil {
			from = a.StartedAt.Add(-time.Duration(checker.FailureThreshold(svc))*time.Duration(svc.Interval)*time.Second - time.Minute)
		}
		// ponytail: 200 rows is ~a day of 10-minute repeats over several channels; page it if outages run longer.
		rows, err = history.ForTarget(a.TargetID, from, to, 200)
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}

	events := append([]timelineEvent{{At: a.StartedAt, Kind: "start", Message: a.Message}}, groupDeliveries(rows)...)
	if a.Ack != nil {
		events = append(events, timelineEvent{At: a.Ack.At, Kind: "ack", Ack: a.Ack})
	}
	if a.ResolvedAt != nil {
		events = append(events, timelineEvent{At: *a.ResolvedAt, Kind: "recovered"})
	}
	// By time: an alert sent before the outage opened (see from) comes before the start.
	sort.SliceStable(events, func(i, j int) bool { return events[i].At.Before(events[j].At) })
	return c.JSON(fiber.Map{"success": true, "data": events})
}
