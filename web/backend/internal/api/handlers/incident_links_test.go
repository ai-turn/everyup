package handlers_test

import (
	"encoding/json"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// A rule breach carries its rule's severity and its server, and the overview timeline lists it
// with a link to its incident page.
func TestIncidentBreach_SeverityServerAndTimeline(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	if err := database.NewServerRepository().Create(&models.Server{ID: "srv-db", Name: "db-primary-01"}); err != nil {
		t.Fatal(err)
	}
	if err := database.NewInfrastructureResourceRepository().Create(&models.InfrastructureResource{
		ID: "host-db", Name: "db-primary-01", ServerID: "srv-db", Adapter: "otel", IsActive: true,
	}, "hash"); err != nil {
		t.Fatal(err)
	}
	rule := &models.AlertRule{ID: "r-mem", Name: "메모리 80% 초과", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricMemory,
		Operator: models.AlertOperatorGT, Threshold: 80, Duration: 1, Severity: models.AlertSeverityWarning, IsEnabled: true, Cooldown: 300}
	if err := database.NewAlertRuleRepository().Create(rule); err != nil {
		t.Fatal(err)
	}
	b, err := database.NewIncidentRepository().OpenBreach("r-mem", "host-db", "db-primary-01", "메모리 84.6%", time.Now().Add(-10*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	id := "b-" + strconv.FormatInt(b.ID, 10)

	_, res := ts.doRequest(t, "GET", "/api/v1/incidents/"+id, nil, authHeader(admin)...)
	var v struct{ Severity, ServerID, ServerName string }
	_ = json.Unmarshal(res.Data, &v)
	if v.Severity != "warning" || v.ServerID != "srv-db" || v.ServerName != "db-primary-01" {
		t.Fatalf("breach view = %+v", v)
	}

	_, res = ts.doRequest(t, "GET", "/api/v1/incidents/timeline", nil, authHeader(admin)...)
	var rows []models.TimelineIncident
	_ = json.Unmarshal(res.Data, &rows)
	if len(rows) != 1 || rows[0].Source != models.IncidentSourceRule || rows[0].TargetPath != "/incidents/"+id ||
		rows[0].Severity != "warning" || rows[0].Rule != rule.Name || !rows[0].Active || rows[0].TargetName != "db-primary-01" {
		t.Fatalf("timeline = %+v", rows)
	}
}
