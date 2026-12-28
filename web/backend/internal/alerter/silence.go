package alerter

import (
	"log"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
)

// silencedAt is the one judgement of 점검 시간 for alerts: it reports whether a maintenance window that
// silences alerts covers the target at the given time. A window on a server covers everything that
// belongs to it; a window on an uptime monitor covers that monitor only.
//
// Every alert about a target asks it before it changes any alert state, so nothing is used up by an
// alert that was never sent:
//   - alerts on single events (log, API status, metric value) through Manager.admit, before the dedup.
//   - rules that recover (uptime, container, resource, API request window) at the start of each
//     evaluation. While silenced, what people were last told stays as it was. Afterwards the rule judges
//     only what happens from then on: a problem that is still there alerts, even if it was alerted before
//     the window; one that is gone sends its recovery only if its alert had gone out.
//
// Sends without a target (startup notice) and sends a person makes (channel test, 확인 알림) do not ask.
// A database error never drops an alert.
//
// targetID is a monitor, app, infrastructure resource or Docker Collector ID, or a container of a
// Collector as the alerts name it: "collector/key" (checks) or "collector:name" (logs).
func silencedAt(targetID string, at time.Time) bool {
	serverID, _ := serverOf(targetID)
	m, err := database.NewMaintenanceRepository().ActiveFor(targetID, serverID, at)
	if err != nil {
		log.Printf("[Maintenance] windows for %s: %v", targetID, err)
		return false
	}
	return m != nil && m.SuppressAlerts
}

func serverOf(targetID string) (id, name string) {
	repo := database.NewIncidentRepository()
	id, name = repo.ServerOf(targetID)
	if i := strings.IndexAny(targetID, "/:"); id == "" && i > 0 {
		id, name = repo.ServerOf(targetID[:i])
	}
	return id, name
}

// admit decides whether an alert on a single event goes out. The maintenance check comes first: a
// silenced event must not start the cooldown that would hide the same problem after the window.
func (m *Manager) admit(targetID, fingerprint string) bool {
	return !silencedAt(targetID, time.Now()) && m.dedup.ShouldAlert(fingerprint)
}

// recordSilentBreach keeps the outage record of a resource or request rule while its alerts are
// silenced: the breach opens and closes as usual, only the sends are missing.
func recordSilentBreach(ruleID, targetID, targetName, message string, open bool, now time.Time) {
	repo := database.NewIncidentRepository()
	var err error
	if open {
		_, err = repo.OpenBreach(ruleID, targetID, targetName, message, now)
	} else {
		_, err = repo.ResolveBreach(ruleID, targetID, now)
	}
	if err != nil {
		log.Printf("[Maintenance] record breach %s/%s: %v", ruleID, targetID, err)
	}
}
