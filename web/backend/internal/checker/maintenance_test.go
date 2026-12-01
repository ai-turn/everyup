package checker

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// During a window that silences alerts the rules do not see the checks: a failure in maintenance is
// never alerted, so no "recovered" follows it, and it opens no incident. Checks are tagged so uptime
// leaves them out. An outage alerted before the window still gets its recovery after it.
func TestRecordDuringMaintenance(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	now := time.Now()
	if err := database.NewServerRepository().Create(&models.Server{ID: "srv", Name: "web-01"}); err != nil {
		t.Fatal(err)
	}
	svc := &models.Service{ID: "api", Name: "결제 API", ServerID: "srv", Type: models.ServiceTypeHTTP, IsActive: true, URL: "https://api.example.com", Interval: 60, Timeout: 5000}
	if err := database.NewServiceRepository().Create(svc); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE services SET server_id = 'srv' WHERE id = 'api'`); err != nil {
		t.Fatal(err)
	}
	serviceID := svc.ID
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "down", Name: "down", Type: models.AlertRuleTypeService, ServiceID: &serviceID,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1,
		Severity: models.AlertSeverityCritical, IsEnabled: true, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	var sent []alerter.Notification
	eval := alerter.NewServiceRuleEvaluator(alerter.NewManager())
	eval.SetDispatch(func(n alerter.Notification, _ []string) { sent = append(sent, n) })
	s := NewScheduler()
	s.SetServiceEvaluator(eval)

	maintenance := database.NewMaintenanceRepository()
	start, end := now.Add(-time.Hour), now.Add(time.Hour)
	window := &models.MaintenanceWindow{ID: "w1", Name: "DB 엔진 업그레이드", ServerIDs: []string{"srv"}, MonitorIDs: []string{},
		Repeat: models.MaintenanceRepeatOnce, StartsAt: &start, EndsAt: &end, Timezone: "Asia/Seoul",
		SuppressAlerts: true, ShowOnStatusPage: true, CreatedAt: now, UpdatedAt: now}
	open := func() {
		if err := maintenance.Create(window); err != nil {
			t.Fatal(err)
		}
	}
	closeWindow := func() {
		if err := maintenance.Delete("w1"); err != nil {
			t.Fatal(err)
		}
	}
	check := func(ok bool) {
		r := &CheckResult{Status: models.CheckStatusFailure, StatusCode: 503, CheckedAt: time.Now()}
		if ok {
			r.Status, r.StatusCode = models.CheckStatusSuccess, 200
		}
		s.record(svc, r)
	}

	open()
	for i := 0; i < 4; i++ {
		check(false)
	}
	if len(sent) != 0 {
		t.Fatalf("alerted during maintenance: %+v", sent)
	}
	if active, _ := database.NewIncidentRepository().GetActive(); len(active) != 0 {
		t.Fatalf("incident opened during maintenance: %+v", active)
	}
	var tagged int
	database.DB.QueryRow(`SELECT COUNT(*) FROM metrics WHERE service_id = 'api' AND maintenance_id = 'w1'`).Scan(&tagged)
	if tagged != 4 {
		t.Fatalf("tagged checks = %d, want 4", tagged)
	}
	closeWindow()
	check(true)
	if len(sent) != 0 {
		t.Fatalf("recovery sent for an outage never alerted: %+v", sent)
	}

	// Alerted before the window, recovered during it: the recovery waits for the window to end.
	check(false)
	if len(sent) != 1 || sent[0].Recovered {
		t.Fatalf("want one down alert outside maintenance, got %+v", sent)
	}
	open()
	check(true)
	if len(sent) != 1 {
		t.Fatalf("recovery sent during maintenance: %+v", sent)
	}
	closeWindow()
	check(true)
	if len(sent) != 2 || !sent[1].Recovered {
		t.Fatalf("want the recovery after the window, got %+v", sent)
	}

	// A window that keeps alerts on still keeps the checks out of uptime.
	window.SuppressAlerts = false
	open()
	check(false)
	if len(sent) != 3 {
		t.Fatalf("a window with alerts on should alert, got %+v", sent)
	}
}
