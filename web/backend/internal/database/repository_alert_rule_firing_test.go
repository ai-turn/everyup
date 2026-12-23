package database_test

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The rules list says which rules fire now (an open breach or an alert not yet recovered) and when each last alerted.
func TestAlertRuleList_FiringSinceAndLastTriggered(t *testing.T) {
	openTestDB(t)
	repo := database.NewAlertRuleRepository()
	mon := "mon-1"
	for _, r := range []models.AlertRule{
		{ID: "mem", Name: "mem", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricMemory, Severity: models.AlertSeverityWarning, IsEnabled: true, Cooldown: 60},
		{ID: "down", Name: "down", Type: models.AlertRuleTypeService, ServiceID: &mon, Metric: models.AlertMetricHTTPStatus, Severity: models.AlertSeverityCritical, IsEnabled: true},
		{ID: "off", Name: "off", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricCPU, Severity: models.AlertSeverityWarning, IsEnabled: false, Cooldown: 60},
	} {
		r.Operator, r.Threshold, r.Duration = models.AlertOperatorGT, 1, 1
		if err := repo.Create(&r); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Now().Add(-10 * time.Minute).UTC().Truncate(time.Second)
	incidents := database.NewIncidentRepository()
	if _, err := incidents.OpenBreach("mem", "host-1", "db-1", "memory 85%", start); err != nil {
		t.Fatal(err)
	}
	if _, err := incidents.OpenBreach("off", "host-1", "db-1", "cpu 95%", start); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`INSERT INTO services (id, name, type) VALUES (?, 'Checkout', 'http')`, mon); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`INSERT INTO alert_rule_state (rule_id, host_id, is_alerting, last_alerted_at) VALUES ('down', ?, 1, ?), ('off', 'x', 1, ?)`, mon, start.Add(time.Minute), start); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('c', 'c', 'slack', '{}', 1)`); err != nil {
		t.Fatal(err)
	}
	ruleID := "mem"
	sent := time.Now().Add(-5 * time.Minute)
	if err := database.NewNotificationHistoryRepository().Create(&models.NotificationHistory{RuleID: &ruleID, ChannelID: "c", ChannelName: "c", ChannelType: "slack",
		AlertType: "resource", Message: "m", Status: "sent", CreatedAt: sent, IncidentID: "b-1"}); err != nil {
		t.Fatal(err)
	}

	rules, err := repo.GetAll()
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]models.AlertRule{}
	for _, r := range rules {
		byID[r.ID] = r
	}
	if f := byID["mem"].FiringSince; f == nil || !f.Equal(start) {
		t.Errorf("mem firingSince = %v, want %v", f, start)
	}
	if f := byID["down"].FiringSince; f == nil || !f.Equal(start.Add(time.Minute)) {
		t.Errorf("down firingSince = %v, want %v", f, start.Add(time.Minute))
	}
	if byID["off"].FiringSince != nil {
		t.Error("a disabled rule does not fire")
	}
	if l := byID["mem"].LastTriggeredAt; l == nil || l.Sub(sent).Abs() > time.Second {
		t.Errorf("mem lastTriggeredAt = %v, want %v", l, sent)
	}
	rows, err := database.NewNotificationHistoryRepository().GetAll(nil)
	if err != nil || len(rows) != 1 || rows[0].IncidentID != "b-1" {
		t.Errorf("history incidentId = %+v, %v", rows, err)
	}
}
