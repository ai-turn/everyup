package alerter

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// A CPU, memory or disk outage that nothing will report the recovery of closes without a message.
func TestResourceRule_OrphanedOutageCloses(t *testing.T) {
	rules := database.NewAlertRuleRepository()
	for name, orphan := range map[string]func(t *testing.T){
		"rule turned off": func(t *testing.T) {
			if err := rules.SetEnabled("mem", false); err != nil {
				t.Fatal(err)
			}
		},
		"rule deleted": func(t *testing.T) {
			if err := rules.Delete("mem"); err != nil {
				t.Fatal(err)
			}
		},
		"rule moved":            func(t *testing.T) { exec(t, `UPDATE alert_rules SET agent_id = 'agent-b' WHERE id = 'mem'`) },
		"server deleted":        func(t *testing.T) { exec(t, `DELETE FROM agents WHERE id = 'agent-a'`) },
		"server disconnected":   func(t *testing.T) { exec(t, `UPDATE agents SET status = 'revoked' WHERE id = 'agent-a'`) },
		"rule made a no_report": func(t *testing.T) { exec(t, `UPDATE alert_rules SET metric = 'no_report' WHERE id = 'mem'`) },
	} {
		t.Run(name, func(t *testing.T) {
			report, sent, e := memoryRig(t, 5)
			for at := time.Duration(0); at <= 3*time.Minute; at += 30 * time.Second {
				report(at, 95)
			}
			if got := sent(); len(got) != 1 || openBreaches(t) != 1 {
				t.Fatalf("alerts = %+v, open = %d, want 1 and 1", got, openBreaches(t))
			}
			e.closeOrphans(time.Now())
			if openBreaches(t) != 1 {
				t.Fatal("closed an outage the rule still judges")
			}
			orphan(t)
			e.closeOrphans(time.Now())
			if got := sent(); len(got) != 0 || openBreaches(t) != 0 {
				t.Fatalf("after: sent %+v, open = %d, want none", got, openBreaches(t))
			}
			if len(e.wasAlerting) != 0 {
				t.Errorf("still alerting: %v", e.wasAlerting)
			}
		})
	}
}

// The evaluators share the state table: this one must not clear what a no_report rule saved.
func TestResourceRule_LeavesOtherEvaluatorsState(t *testing.T) {
	maintenanceFixture(t)
	now := time.Now()
	if err := database.NewAlertRuleStateRepository().SaveState(&models.AlertRuleState{RuleID: "preset-no-report", HostID: "agent-a", IsAlerting: true, LastAlertedAt: &now}); err != nil {
		t.Fatal(err)
	}
	exec(t, `UPDATE alert_rules SET is_enabled = 0 WHERE id = 'preset-no-report'`)
	NewRuleEvaluator(NewManager(), 5).closeOrphans(now)
	states, err := database.NewAlertRuleStateRepository().GetAll()
	if err != nil || len(states) != 1 || !states[0].IsAlerting {
		t.Fatalf("states = %+v, %v", states, err)
	}
}

func TestRequestRule_OrphanedOutageCloses(t *testing.T) {
	for name, orphan := range map[string]string{
		"rule turned off":     `UPDATE alert_rules SET is_enabled = 0 WHERE id = 'req'`,
		"rule deleted":        `DELETE FROM alert_rules WHERE id = 'req'`,
		"server disconnected": `UPDATE agents SET status = 'revoked' WHERE id = 'agent-a'`,
	} {
		t.Run(name, func(t *testing.T) {
			maintenanceFixture(t)
			createRule(t, models.AlertRule{ID: "req", Type: models.AlertRuleTypeRequest, AgentID: strPtr("agent-a"), Metric: models.AlertMetricErrorRate,
				Operator: models.AlertOperatorGT, Threshold: 5, Cooldown: 600})
			now := time.Now()
			e := NewRequestRuleEvaluator(NewManager())
			var sent []Notification
			e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
			if _, err := database.NewIncidentRepository().OpenBreach("req", "-", "srv-a", "m", now); err != nil {
				t.Fatal(err)
			}
			e.alerting["req"] = now
			e.EvaluateAll(now)
			if openBreaches(t) != 1 {
				t.Fatal("closed an outage the rule still judges")
			}
			exec(t, orphan)
			e.EvaluateAll(now)
			if len(sent) != 0 || openBreaches(t) != 0 || len(e.alerting) != 0 {
				t.Fatalf("sent %+v, open %d, alerting %v, want none", sent, openBreaches(t), e.alerting)
			}
		})
	}
}
