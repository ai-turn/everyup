package handlers_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The outage timeline folds each send's per-channel rows into one line, tells first alerts,
// repeats, the acknowledgement notice and the recovery alert apart, and adds the start, the
// acknowledgement and the recovery, oldest first.
func TestIncidentTimeline(t *testing.T) {
	ts := setupTestServer(t)
	_, viewer := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	start := time.Now().Add(-30 * time.Minute)
	if err := database.NewServiceRepository().Create(&models.Service{
		ID: "mon-1", Name: "결제 API", Type: models.ServiceTypeHTTP, IsActive: true, Interval: 60, Timeout: 30,
		CreatedAt: start, UpdatedAt: start,
	}); err != nil {
		t.Fatal(err)
	}
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{ID: "r-down", Name: "결제 API 장애", Type: models.AlertRuleTypeService,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1, Severity: models.AlertSeverityCritical,
		IsEnabled: true, RepeatInterval: 600, RepeatMax: 6, CreatedAt: start, UpdatedAt: start}); err != nil {
		t.Fatal(err)
	}
	for _, ch := range []string{"slack", "telegram"} {
		if _, err := database.DB.Exec(`INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES (?, ?, ?, '{}', 1)`, ch, ch+" 운영방", ch); err != nil {
			t.Fatal(err)
		}
	}
	incident := &models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, Message: "HTTP 503", StartedAt: start}
	repo := database.NewIncidentRepository()
	if err := repo.Create(incident); err != nil {
		t.Fatal(err)
	}
	send := func(ch, status, severity, note string, at time.Time, kind ...string) {
		rule, svc := "r-down", "mon-1"
		if err := database.NewNotificationHistoryRepository().Create(&models.NotificationHistory{RuleID: &rule, ServiceID: &svc, ChannelID: ch, ChannelName: ch + " 운영방",
			ChannelType: ch, AlertType: "endpoint", Severity: severity, Message: "m", Status: status, Note: note, Kind: strings.Join(kind, ""), CreatedAt: at}); err != nil {
			t.Fatal(err)
		}
	}
	send("slack", "sent", "critical", "최초", start.Add(time.Second))
	send("telegram", "sent", "critical", "최초", start.Add(2*time.Second))
	send("slack", "failed", "critical", "반복 1/6", start.Add(10*time.Minute))
	ackAt := start.Add(12 * time.Minute)
	if _, err := repo.Acknowledge(incident.ID, false, models.Acknowledgement{By: "박지호", At: ackAt, Source: models.AckSourceLink}); err != nil {
		t.Fatal(err)
	}
	send("slack", "sent", "info", "박지호 님의 확인 처리로 반복 알림 중지 (1/6회 발송)", ackAt.Add(time.Second))
	resp, res := ts.doRequest(t, "GET", "/api/v1/incidents/"+strconv.FormatInt(incident.ID, 10)+"/timeline", nil, authHeader(viewer)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("timeline = %d %+v", resp.StatusCode, res.Error)
	}
	var events []struct {
		Kind     string   `json:"kind"`
		Rule     string   `json:"rule"`
		Channels []string `json:"channels"`
		Failed   []string `json:"failed"`
		Note     string   `json:"note"`
		Message  string   `json:"message"`
		Ack      *models.Acknowledgement
	}
	if err := json.Unmarshal(res.Data, &events); err != nil {
		t.Fatal(err)
	}
	kinds := ""
	for _, e := range events {
		kinds += e.Kind + " "
	}
	if kinds != "start alert repeat ack notice " {
		t.Fatalf("kinds = %q\n%s", kinds, res.Data)
	}
	if events[0].Message != "HTTP 503" || len(events[1].Channels) != 2 || events[1].Rule != "결제 API 장애" ||
		len(events[2].Failed) != 1 || events[3].Ack.By != "박지호" {
		t.Fatalf("events = %s", res.Data)
	}

	// After recovery the recovery alert and the recovery itself close the record.
	if err := repo.Resolve("mon-1"); err != nil {
		t.Fatal(err)
	}
	send("slack", "sent", "info", "", time.Now().Add(time.Second), alerter.KindAlert) // an info rule's first alert, not a recovery
	send("slack", "sent", "info", "", time.Now().Add(2*time.Second), alerter.KindRecovery)
	_, res = ts.doRequest(t, "GET", "/api/v1/incidents/"+strconv.FormatInt(incident.ID, 10)+"/timeline", nil, authHeader(viewer)...)
	_ = json.Unmarshal(res.Data, &events)
	if n := len(events); n != 8 || events[n-3].Kind != "recovered" || events[n-2].Kind != "alert" || events[n-1].Kind != "recovery" {
		t.Fatalf("after recovery = %s", res.Data)
	}
}

// A resource rule breach has a record too: its alerts carry the rule and the host, not a service.
func TestIncidentTimeline_Breach(t *testing.T) {
	ts := setupTestServer(t)
	_, viewer := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	start := time.Now().Add(-20 * time.Minute)
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{ID: "r-mem", Name: "메모리 80% 초과", Type: models.AlertRuleTypeResource,
		Metric: models.AlertMetricMemory, Operator: models.AlertOperatorGT, Threshold: 80, Duration: 1, Severity: models.AlertSeverityWarning,
		IsEnabled: true, Cooldown: 300, CreatedAt: start, UpdatedAt: start}); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('slack', 'slack 운영방', 'slack', '{}', 1)`); err != nil {
		t.Fatal(err)
	}
	b, err := database.NewIncidentRepository().OpenBreach("r-mem", "host-1", "db-01", "메모리 85%", start)
	if err != nil {
		t.Fatal(err)
	}
	// host-2 breaks the same rule a minute later: its alert is not part of host-1's record.
	rule := "r-mem"
	for i, host := range []string{"host-1", "host-2"} {
		if err := database.NewNotificationHistoryRepository().Create(&models.NotificationHistory{RuleID: &rule, HostID: &host, ChannelID: "slack", ChannelName: "slack 운영방",
			ChannelType: "slack", AlertType: "resource", Severity: "warning", Message: "m", Status: "sent", Note: "최초", CreatedAt: start.Add(time.Second + time.Duration(i)*time.Minute)}); err != nil {
			t.Fatal(err)
		}
	}
	resp, res := ts.doRequest(t, "GET", "/api/v1/incidents/b-"+strconv.FormatInt(b.ID, 10)+"/timeline", nil, authHeader(viewer)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("breach timeline = %d %+v", resp.StatusCode, res.Error)
	}
	var events []struct {
		Kind string `json:"kind"`
		Rule string `json:"rule"`
	}
	_ = json.Unmarshal(res.Data, &events)
	if len(events) != 2 || events[0].Kind != "start" || events[1].Kind != "alert" || events[1].Rule != "메모리 80% 초과" {
		t.Fatalf("breach timeline = %s", res.Data)
	}
}
