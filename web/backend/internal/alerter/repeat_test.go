package alerter

import (
	"sort"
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
		ID: "r-down", Name: "결제 API 장애", Type: models.AlertRuleTypeService, ServiceID: &serviceID,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1,
		Severity: models.AlertSeverityCritical, IsEnabled: true, RepeatInterval: interval, RepeatMax: max,
		CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	if err := database.NewIncidentRepository().Create(&models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, StartedAt: now}); err != nil {
		t.Fatal(err)
	}
	exec(t, `INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('ch-1', 'Slack #ops', 'slack', '{}', 1)`)
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	return e, &sent
}

// An unacknowledged outage is resent every interval with "반복 알림 n/m, 아직 확인한 사람 없음" under the sentence, up to the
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
	if r.Message != (*sent)[0].Message+"\n반복 알림 2/2, 아직 확인한 사람 없음" || r.Note != "반복 2/2, 최대 횟수 도달" || r.AckID != (*sent)[0].AckID {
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
	if notice.Message != "박지호 님이 장애를 확인 처리했습니다" || notice.AckID == "" || buildWebhookPayload(notice).AckURL != "" || notice.Note != "박지호 님의 확인 처리로 반복 알림 중지 (1회 발송)" || buildWebhookPayload(notice).Status != "acknowledged" {
		t.Fatalf("notice = %q note=%q", notice.Message, notice.Note)
	}
	e.repeatDue(start.Add(30 * time.Minute))
	if len(*sent) != 3 {
		t.Fatal("repeated after acknowledgement")
	}

	_ = database.NewIncidentRepository().Unacknowledge(open.ID, false)
	e.Unacknowledged(open)
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(*sent) != 4 || !strings.HasSuffix((*sent)[3].Message, "\n반복 알림 2회째, 아직 확인한 사람 없음") {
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
	if rec.AckID != n.AckID || !rec.StartedAt.Equal(n.Time) {
		t.Fatalf("recovery of %s: %s since %v, want %v", n.AckID, rec.AckID, rec.StartedAt, n.Time)
	}
	fresh := Notification{RuleID: "r-cpu", HostName: "web-01", Time: time.Now()}
	if !gateBreach(&fresh, "host-1") || fresh.AckID == n.AckID {
		t.Fatalf("breach after recovery: %+v", fresh)
	}
}

// sentRow stands in for the history row the manager writes for a send at the given time.
func sentRow(t *testing.T, at time.Time) int {
	t.Helper()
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
	if last := (*sent)[len(*sent)-1]; !last.Recovered || last.Note != "복구되어 반복 알림 중지 (1/6회 발송)" {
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
	if got := noteOf(t, row); got != "최초, 점검 시작으로 반복 알림 중지" {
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
	if got := noteOf(t, row); got != "최초, 박지호 님의 확인 처리로 반복 알림 중지" {
		t.Fatalf("silent ack note = %q", got)
	}
}

// Whoever acknowledges, and whenever: the channels that got the alert hear it once each, and only repeats
// that were still running say in the history that the acknowledgement stopped them.
func TestAcknowledged_TellsEveryAlertedChannelOnce(t *testing.T) {
	type rig struct {
		e        *ServiceRuleEvaluator
		sent     []Notification
		channels [][]string
	}
	take := func(r *rig) func(Notification, []string) {
		return func(n Notification, ch []string) { r.sent, r.channels = append(r.sent, n), append(r.channels, ch) }
	}
	fail := func(r *rig) { r.e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "") }
	restart := func(t *testing.T, r *rig) {
		eventually(t, "state saved", func() bool { return ruleFiringSince(t, "r-down") != nil })
		r.e = NewServiceRuleEvaluator(NewManager())
		r.e.dispatch = take(r)
	}
	later := func(r *rig, minutes int) { r.e.repeatDue(time.Now().Add(time.Duration(minutes) * time.Minute)) }
	setRepeat := func(t *testing.T, interval int) {
		exec(t, `UPDATE alert_rules SET repeat_interval = ? WHERE id = 'r-down'`, interval)
	}
	window := func(t *testing.T) {
		now := time.Now()
		start, end := now.Add(-time.Minute), now.Add(time.Hour)
		if err := database.NewMaintenanceRepository().Create(&models.MaintenanceWindow{
			ID: "mw-1", Name: "DB 업그레이드", Repeat: models.MaintenanceRepeatOnce, StartsAt: &start, EndsAt: &end, Timezone: "Asia/Seoul",
			MonitorIDs: []string{"mon-1"}, SuppressAlerts: true, CreatedAt: now, UpdatedAt: now,
		}); err != nil {
			t.Fatal(err)
		}
	}
	second := func(t *testing.T, id string, interval int, channels ...string) {
		createRule(t, models.AlertRule{ID: id, Type: models.AlertRuleTypeService, ServiceID: strPtr("mon-1"), Metric: models.AlertMetricHTTPStatus,
			Operator: models.AlertOperatorGTE, Threshold: 500, Severity: models.AlertSeverityWarning, RepeatInterval: interval, RepeatMax: 6, ChannelIDs: channels})
	}
	const stopped = "박지호 님의 확인 처리로 반복 알림 중지"

	for _, tc := range []struct {
		name          string
		interval, max int
		noticeOff     bool
		before        func(*testing.T, *rig)
		want          []string // "channels: note" of each notice, in order
		withdrawn     func(*testing.T, *rig)
		history       string // note on the history row of r-down's last send
	}{
		{name: "right away", want: []string{"ch-1: 확인 알림"}},
		{name: "no repeats, after a minute", before: func(_ *testing.T, r *rig) { later(r, 2) }, want: []string{"ch-1: 확인 알림"}},
		{name: "after a restart", before: restart, want: []string{"ch-1: 확인 알림"}},
		{name: "after a restart, repeating", interval: 600, max: 6, before: restart, want: []string{"ch-1: 확인 알림"}},
		{name: "after a restart, rule deleted", before: func(t *testing.T, r *rig) {
			restart(t, r)
			exec(t, `DELETE FROM alert_rules WHERE id = 'r-down'`)
		}},
		{name: "after a restart, repeat turned on and withdrawn", before: restart, want: []string{"ch-1: 확인 알림"},
			withdrawn: func(t *testing.T, r *rig) {
				setRepeat(t, 600)
			}},
		{name: "repeats running", interval: 600, max: 6, before: func(_ *testing.T, r *rig) { later(r, 11) }, want: []string{"ch-1: " + stopped + " (1/6회 발송)"}},
		{name: "after the last repeat", interval: 600, max: 1, before: func(_ *testing.T, r *rig) { later(r, 11); later(r, 22) }, want: []string{"ch-1: 확인 알림"}},
		{name: "during maintenance", interval: 600, max: 6, before: func(t *testing.T, r *rig) { window(t); later(r, 11) }, want: []string{"ch-1: 확인 알림"}},
		{name: "two rules, one channel", before: func(t *testing.T, r *rig) { second(t, "r-a", 0, "ch-1"); fail(r); later(r, 2) }, want: []string{"ch-1: 확인 알림"}},
		{name: "two rules, one more channel", before: func(t *testing.T, r *rig) { second(t, "r-z", 0, "ch-1", "ch-2"); fail(r) },
			want: []string{"ch-1: 확인 알림", "ch-2: 확인 알림"}},
		{name: "the repeating rule speaks for both", before: func(t *testing.T, r *rig) { second(t, "r-z", 600, "ch-1"); fail(r); later(r, 2) },
			want: []string{"ch-1: " + stopped}},
		{name: "two repeating rules", interval: 600, max: 6, before: func(t *testing.T, r *rig) { second(t, "r-a", 600, "ch-1"); fail(r) },
			want: []string{"ch-1: " + stopped}, history: "최초, " + stopped},
		{name: "notice off, repeats running", interval: 600, max: 6, noticeOff: true, history: "최초, " + stopped},
		{name: "notice off, repeats over", noticeOff: true, before: func(_ *testing.T, r *rig) { later(r, 2) }, history: "최초"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e, _ := setupRepeat(t, tc.interval, tc.max)
			r := &rig{e: e}
			e.dispatch = take(r)
			exec(t, `INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('ch-2', 'Slack #dev', 'slack', '{}', 1)`)
			if err := database.NewAlertRuleRepository().Update("r-down", &models.AlertRuleUpdateRequest{ServiceID: strPtr("mon-1"), ChannelIDs: &[]string{"ch-1"}}); err != nil {
				t.Fatal(err)
			}
			if tc.noticeOff {
				if err := database.SetAckNotify(database.DB, false); err != nil {
					t.Fatal(err)
				}
			}
			fail(r)
			row := sentRow(t, time.Now().Add(time.Second))
			if tc.before != nil {
				tc.before(t, r)
			}
			r.sent, r.channels = nil, nil
			incidents := database.NewIncidentRepository()
			open, _ := incidents.OpenForService("mon-1")
			if _, err := incidents.Acknowledge(open.ID, false, models.Acknowledgement{By: "박지호", At: time.Now(), Source: models.AckSourceScreen}); err != nil {
				t.Fatal(err)
			}
			r.e.Acknowledged(open, "박지호")
			var got []string
			for i, n := range r.sent {
				got = append(got, strings.Join(r.channels[i], ",")+": "+n.Note)
				if n.Message != "박지호 님이 장애를 확인 처리했습니다" || n.ServiceName != "결제 API" || n.ServiceID != "mon-1" || n.AlertType != AlertTypeEndpoint || !n.Acknowledged {
					t.Errorf("notice = %+v", n)
				}
			}
			sort.Strings(got)
			if strings.Join(got, "\n") != strings.Join(tc.want, "\n") {
				t.Errorf("notices = %q, want %q", got, tc.want)
			}
			if tc.history != "" {
				if note := noteOf(t, row); note != tc.history {
					t.Errorf("history note = %q, want %q", note, tc.history)
				}
			}
			if tc.withdrawn != nil {
				tc.withdrawn(t, r)
				if err := incidents.Unacknowledge(open.ID, false); err != nil {
					t.Fatal(err)
				}
				r.e.Unacknowledged(open)
				r.sent = nil
				later(r, 11)
				if len(r.sent) != 0 {
					t.Errorf("a restored alert was repeated without its message: %+v", r.sent)
				}
			}
		})
	}
}

// Withdrawing an acknowledgement made during maintenance lets the repeats go on after the window.
func TestUnacknowledged_ResumesAfterMaintenance(t *testing.T) {
	open, end := maintenanceFixture(t)
	createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400,
		RepeatInterval: 600, RepeatMax: 6})
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	incidents := database.NewIncidentRepository()
	if err := incidents.Create(&models.Incident{ServiceID: "mon-a", Type: models.IncidentTypeDown, StartedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	fail := func() { e.Evaluate(time.Now(), "mon-a", "a", 503, 1, false, nil, "") }
	fail()
	open()
	e.repeatDue(time.Now().Add(11 * time.Minute))
	outage, _ := incidents.OpenForService("mon-a")
	if _, err := incidents.Acknowledge(outage.ID, false, models.Acknowledgement{By: "김민준", At: time.Now(), Source: models.AckSourceScreen}); err != nil {
		t.Fatal(err)
	}
	e.Acknowledged(outage, "김민준")
	end()
	fail()
	if err := incidents.Unacknowledge(outage.ID, false); err != nil {
		t.Fatal(err)
	}
	e.Unacknowledged(outage)
	sent = nil
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(sent) != 1 || sent[0].Note != "반복 1/6" {
		t.Fatalf("after withdrawing: %+v, want the repeats to go on", sent)
	}
}

// Every send stores what it was, so the outage record need not guess it from the severity.
func TestNotificationKind(t *testing.T) {
	first := Notification{Severity: "info"}
	repeat := first
	repeat.Repeat = true
	for want, n := range map[string]Notification{
		KindAlert: first, KindRepeat: repeat, KindRecovery: {Severity: "info", Recovered: true}, KindNotice: ackNotice(first, "박지호", "", time.Now()),
	} {
		if got := n.kind(); got != want {
			t.Errorf("%+v = %s, want %s", n, got, want)
		}
	}
}
