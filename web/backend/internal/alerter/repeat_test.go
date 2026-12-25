package alerter

import (
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func setupRepeat(t *testing.T, interval, max int) (*ServiceRuleEvaluator, *[]Notification) {
	t.Helper()
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	now := time.Now()
	if err := database.NewServiceRepository().Create(&models.Service{
		ID: "mon-1", Name: "결제 API", Type: models.ServiceTypeHTTP, IsActive: true, Interval: 60, Timeout: 30,
		CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	serviceID := "mon-1"
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "r-down", Name: "결제 API 다운", Type: models.AlertRuleTypeService, ServiceID: &serviceID,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1,
		Severity: models.AlertSeverityCritical, IsEnabled: true, RepeatInterval: interval, RepeatMax: max,
		CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	if err := database.NewIncidentRepository().Create(&models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, StartedAt: now}); err != nil {
		t.Fatal(err)
	}
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	return e, &sent
}

// An unacknowledged outage is resent every interval with "반복 n/m, 확인 안 됨" in front, up to the
// maximum; the first alert links to the outage and the history notes say which send it was.
func TestRepeat_UntilMax(t *testing.T) {
	e, sent := setupRepeat(t, 600, 2)
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	if len(*sent) != 1 || (*sent)[0].AckID == "" || (*sent)[0].Note != NoteFirst {
		t.Fatalf("first alert = %+v", *sent)
	}
	start := time.Now()
	e.repeatDue(start.Add(5 * time.Minute)) // not due yet
	e.repeatDue(start.Add(11 * time.Minute))
	e.repeatDue(start.Add(22 * time.Minute))
	e.repeatDue(start.Add(33 * time.Minute)) // max reached
	if len(*sent) != 3 {
		t.Fatalf("sends = %d, want first + 2 repeats", len(*sent))
	}
	r := (*sent)[2]
	if !strings.HasPrefix(r.Message, "반복 2/2, 확인 안 됨\n") || r.Note != "반복 2/2, 최대 횟수 도달" || r.AckID != (*sent)[0].AckID {
		t.Fatalf("repeat = %q note=%q", r.Message, r.Note)
	}
	if st := e.RepeatStateFor("mon-1"); st == nil || st.Sent != 2 || st.Stopped != stopMax || st.IntervalSec != 600 {
		t.Fatalf("state = %+v", st)
	}
	// Recovery forgets the firing.
	e.Evaluate(time.Now(), "mon-1", "결제 API", 200, 10, true, nil, "")
	if e.RepeatStateFor("mon-1") != nil {
		t.Fatal("firing kept after recovery")
	}
}

// Acknowledging stops the repeats and tells the same channels who took it, once; withdrawing it
// resumes them.
func TestRepeat_StopsOnAck(t *testing.T) {
	e, sent := setupRepeat(t, 600, 0)
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	start := time.Now()
	e.repeatDue(start.Add(11 * time.Minute))
	open, _ := database.NewIncidentRepository().OpenForService("mon-1")
	if _, err := database.NewIncidentRepository().Acknowledge(open.ID, false, models.Acknowledgement{By: "박지호", At: start, Source: models.AckSourceScreen}); err != nil {
		t.Fatal(err)
	}
	e.Acknowledged(open, "박지호")
	if len(*sent) != 3 {
		t.Fatalf("sends = %d, want first + repeat + notice", len(*sent))
	}
	notice := (*sent)[2]
	if notice.Message != "박지호가 확인했습니다" || notice.AckID != "" || notice.Note != "박지호 확인으로 중지 (반복 1 뒤)" || buildWebhookPayload(notice).Status != "acknowledged" {
		t.Fatalf("notice = %q note=%q", notice.Message, notice.Note)
	}
	e.repeatDue(start.Add(30 * time.Minute))
	if len(*sent) != 3 {
		t.Fatal("repeated after acknowledgement")
	}

	_ = database.NewIncidentRepository().Unacknowledge(open.ID, false)
	e.Unacknowledged(open)
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(*sent) != 4 || !strings.HasPrefix((*sent)[3].Message, "반복 2, 확인 안 됨") {
		t.Fatalf("after unack: %d sends, last %q", len(*sent), (*sent)[len(*sent)-1].Message)
	}
}

// The global setting turns the acknowledgement notice off; repeats still stop.
func TestRepeat_AckNoticeOff(t *testing.T) {
	e, sent := setupRepeat(t, 600, 6)
	if err := database.SetAckNotify(database.DB, false); err != nil {
		t.Fatal(err)
	}
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	open, _ := database.NewIncidentRepository().OpenForService("mon-1")
	e.Acknowledged(open, "김민준")
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(*sent) != 1 {
		t.Fatalf("sends = %d, want only the first alert", len(*sent))
	}
}

// Turning the rule's repeat off, or a maintenance window that silences alerts, stops the repeats.
func TestRepeat_StopsWhenOffOrMaintenance(t *testing.T) {
	e, sent := setupRepeat(t, 600, 6)
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	off := 0
	if err := database.NewAlertRuleRepository().Update("r-down", &models.AlertRuleUpdateRequest{ServiceID: strPtr("mon-1"), RepeatInterval: &off}); err != nil {
		t.Fatal(err)
	}
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(*sent) != 1 || e.RepeatStateFor("mon-1") != nil {
		t.Fatalf("repeat off: %d sends", len(*sent))
	}

	e2, sent2 := setupRepeat(t, 600, 6)
	e2.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	now := time.Now()
	start, end := now.Add(-time.Minute), now.Add(time.Hour)
	if err := database.NewMaintenanceRepository().Create(&models.MaintenanceWindow{
		ID: "mw-1", Name: "DB 업그레이드", Repeat: models.MaintenanceRepeatOnce, StartsAt: &start, EndsAt: &end, Timezone: "Asia/Seoul",
		MonitorIDs: []string{"mon-1"}, SuppressAlerts: true, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	e2.repeatDue(now.Add(11 * time.Minute))
	if len(*sent2) != 1 {
		t.Fatalf("repeated during maintenance: %d sends", len(*sent2))
	}
}

func strPtr(s string) *string { return &s }

func TestSubjectParticle(t *testing.T) {
	for name, want := range map[string]string{
		"김민준": "이", "박지호": "가", "admin": "이", "토큰 ci-deploy": "가", "Mike": "가", "ops2": "가", "web1": "이", "": "이",
	} {
		if got := SubjectParticle(name); got != want {
			t.Errorf("SubjectParticle(%q) = %q, want %q", name, got, want)
		}
	}
}

// An acknowledged resource breach stays quiet on its cooldown re-alerts and reopens fresh after
// recovery.
func TestGateBreach(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{ID: "r-cpu", Name: "cpu", Type: models.AlertRuleTypeResource,
		Metric: models.AlertMetricCPU, Operator: models.AlertOperatorGT, Threshold: 90, Severity: models.AlertSeverityWarning, IsEnabled: true, Cooldown: 300}); err != nil {
		t.Fatal(err)
	}
	n := Notification{RuleID: "r-cpu", HostName: "web-01", Time: time.Now()}
	if !gateBreach(&n, "host-1") || !strings.HasPrefix(n.AckID, "b-") {
		t.Fatalf("first alert gated or unlinked: %+v", n)
	}
	id, breach, _ := ParseAckLinkID(n.AckID)
	repo := database.NewIncidentRepository()
	if _, err := repo.Acknowledge(id, breach, models.Acknowledgement{By: "김민준", At: time.Now(), Source: models.AckSourceScreen}); err != nil {
		t.Fatal(err)
	}
	again := Notification{RuleID: "r-cpu", HostName: "web-01", Time: time.Now()}
	if gateBreach(&again, "host-1") {
		t.Fatal("cooldown re-alert of an acknowledged breach was sent")
	}
	rec := Notification{RuleID: "r-cpu", Recovered: true, Time: time.Now()}
	gateBreach(&rec, "host-1")
	fresh := Notification{RuleID: "r-cpu", HostName: "web-01", Time: time.Now()}
	if !gateBreach(&fresh, "host-1") || fresh.AckID == n.AckID {
		t.Fatalf("breach after recovery: %+v", fresh)
	}
}

// sentRow stands in for the history row the manager writes for a send at the given time.
func sentRow(t *testing.T, at time.Time) int {
	t.Helper()
	if _, err := database.DB.Exec(`INSERT OR IGNORE INTO notification_channels (id, name, type, config, is_enabled) VALUES ('ch-1', 'Slack #ops', 'slack', '{}', 1)`); err != nil {
		t.Fatal(err)
	}
	rule, svc := "r-down", "mon-1"
	h := &models.NotificationHistory{RuleID: &rule, ServiceID: &svc, ChannelID: "ch-1", ChannelName: "Slack #ops", ChannelType: "slack",
		AlertType: AlertTypeEndpoint, Message: "down", Status: "sent", Note: NoteFirst, CreatedAt: at}
	if err := database.NewNotificationHistoryRepository().Create(h); err != nil {
		t.Fatal(err)
	}
	return h.ID
}

func noteOf(t *testing.T, id int) string {
	t.Helper()
	h, err := database.NewNotificationHistoryRepository().GetByID(id)
	if err != nil || h == nil {
		t.Fatalf("history %d: %v", id, err)
	}
	return h.Note
}

// Each way a repeating alert stops leaves its reason in the delivery history: the recovery and
// the acknowledgement notice carry it, and a stop that sends nothing (maintenance, an
// acknowledgement with the notice off) is appended to the last send.
func TestRepeat_StopReasonsInHistory(t *testing.T) {
	e, sent := setupRepeat(t, 600, 6)
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	e.repeatDue(time.Now().Add(11 * time.Minute))
	e.Evaluate(time.Now(), "mon-1", "결제 API", 200, 10, true, nil, "")
	if last := (*sent)[len(*sent)-1]; !last.Recovered || last.Note != "복구로 중지 (반복 1/6 뒤)" {
		t.Fatalf("recovery note = %q", last.Note)
	}

	e, _ = setupRepeat(t, 600, 6)
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	row := sentRow(t, time.Now().Add(time.Second))
	now := time.Now()
	start, end := now.Add(-time.Minute), now.Add(time.Hour)
	if err := database.NewMaintenanceRepository().Create(&models.MaintenanceWindow{
		ID: "mw-1", Name: "DB 업그레이드", Repeat: models.MaintenanceRepeatOnce, StartsAt: &start, EndsAt: &end, Timezone: "Asia/Seoul",
		MonitorIDs: []string{"mon-1"}, SuppressAlerts: true, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	e.repeatDue(now.Add(11 * time.Minute))
	if got := noteOf(t, row); got != "최초, 점검으로 중지" {
		t.Fatalf("maintenance note = %q", got)
	}

	e, _ = setupRepeat(t, 600, 6)
	if err := database.SetAckNotify(database.DB, false); err != nil {
		t.Fatal(err)
	}
	e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
	row = sentRow(t, time.Now().Add(time.Second))
	open, _ := database.NewIncidentRepository().OpenForService("mon-1")
	e.Acknowledged(open, "박지호")
	if got := noteOf(t, row); got != "최초, 박지호 확인으로 중지" {
		t.Fatalf("silent ack note = %q", got)
	}
}
