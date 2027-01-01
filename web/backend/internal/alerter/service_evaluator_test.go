package alerter

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// A TCP check has no HTTP status. The default check failure rule must follow the check result: quiet while the port answers, firing
// when the connection fails, and one recovery when it answers again.
func TestServiceRuleEvaluator_TCPUsesCheckResult(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })

	serviceID := "tcp-db"
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "r-down", Name: "db down", Type: models.AlertRuleTypeService, ServiceID: &serviceID,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1,
		Severity: models.AlertSeverityCritical, IsEnabled: true,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatalf("rule: %v", err)
	}

	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }

	// TCP results carry no status code; only the check outcome differs.
	e.Evaluate(time.Now(), serviceID, "db", 0, 12, true, nil, "")
	if len(sent) != 0 {
		t.Fatalf("healthy TCP check alerted: %+v", sent)
	}
	e.Evaluate(time.Now(), serviceID, "db", 0, 50, false, nil, "")
	if len(sent) != 1 || sent[0].Severity != "critical" {
		t.Fatalf("want one critical alert for the failed connection, got %+v", sent)
	}
	e.Evaluate(time.Now(), serviceID, "db", 0, 9, true, nil, "")
	if len(sent) != 2 || sent[1].Severity != "info" {
		t.Fatalf("want a recovery after the port answers again, got %+v", sent)
	}
	// No HTTP status was seen, so the messages must not name the normalized 999 or 200.
	if sent[0].Message != "체크에 실패했습니다" || sent[1].Message != "정상으로 돌아왔습니다" {
		t.Fatalf("messages: %q / %q", sent[0].Message, sent[1].Message)
	}
}

// A monitor's recovery leads to the outage it ended and counts from its start. The outage may open after
// the rule alerted, and one that was over before the alert is another one.
func TestRecoveryNamesItsOutage(t *testing.T) {
	maintenanceFixture(t)
	monitor := "mon-a"
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "r-down", Name: "down", Type: models.AlertRuleTypeService, ServiceID: &monitor,
		Metric: models.AlertMetricHTTPStatus, Duration: 1, Severity: models.AlertSeverityCritical, IsEnabled: true,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatal(err)
	}
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	check := func(ok bool) {
		e.Evaluate(time.Now(), monitor, monitor, 0, 1, ok, nil, "")
		// Checks are seconds apart. Here two can fall in one tick of a coarse clock (Windows), and the
		// second alert then starts at the very moment the outage ended.
		for at := time.Now().Round(0); !time.Now().Round(0).After(at); {
			time.Sleep(time.Millisecond)
		}
	}
	incidents := database.NewIncidentRepository()

	check(false)
	started := time.Now().Add(time.Second)
	if _, err := incidents.Open(&models.Incident{ServiceID: monitor, Type: models.IncidentTypeDown, StartedAt: started}); err != nil {
		t.Fatal(err)
	}
	if err := incidents.Resolve(monitor); err != nil { // the recorder closes it before the rules are judged
		t.Fatal(err)
	}
	check(true)
	if n := sent[1]; n.AckID == "" || !n.StartedAt.Equal(started) {
		t.Fatalf("recovery: outage %q since %v, want since %v", n.AckID, n.StartedAt, started)
	}

	check(false)
	check(true)
	if n := sent[3]; n.AckID != "" || !n.StartedAt.Equal(sent[2].Time) {
		t.Fatalf("recovery without an outage: %q since %v, want %v", n.AckID, n.StartedAt, sent[2].Time)
	}
}

// {value} in a check failure rule's own message is the status code, or why the check failed when there
// was none. The notification keeps the number either way.
func TestCheckFailureMessageValue(t *testing.T) {
	rule := models.AlertRule{Metric: models.AlertMetricHTTPStatus, Message: "{service_name}: {value}"}
	for _, tc := range []struct {
		value  float64
		status int
		reason string
		want   string
	}{
		{503, 503, "HTTP 503", "web: 503"},
		{200, 200, `응답 바디에 "ok" 키워드가 없습니다`, "web: 200"},
		{999, 0, "시간 초과: 5000ms 안에 응답이 없습니다", "web: 시간 초과: 5000ms 안에 응답이 없습니다"},
		{999, 0, "", "web: 체크에 실패했습니다"},
	} {
		if got := buildEndpointAlertMessage(rule, "web", tc.value, tc.status, tc.reason); got != tc.want {
			t.Errorf("status %d, reason %q: got %q, want %q", tc.status, tc.reason, got, tc.want)
		}
	}
}

func newDownRuleEvaluator(t *testing.T, serviceID string, consecutive int) (*ServiceRuleEvaluator, *[]Notification) {
	t.Helper()
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "r-" + serviceID, Name: serviceID + " down", Type: models.AlertRuleTypeService, ServiceID: &serviceID,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: consecutive,
		Severity: models.AlertSeverityCritical, IsEnabled: true,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatalf("rule: %v", err)
	}
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	return e, &sent
}

// A monitor that stays down must not page on every check: the rule fires once
// after the consecutive count and once more when the monitor recovers.
func TestServiceRuleEvaluator_AlertsOnStateChangeAfterConsecutiveFailures(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 3)

	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	if len(*sent) != 0 {
		t.Fatalf("alerted before 3 consecutive failures: %+v", *sent)
	}
	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	if len(*sent) != 1 || (*sent)[0].Severity != "critical" {
		t.Fatalf("want exactly one alert while down, got %+v", *sent)
	}
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, nil, "")
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, nil, "")
	if len(*sent) != 2 || (*sent)[1].Severity != "info" {
		t.Fatalf("want one recovery, got %+v", *sent)
	}

	// A single blip below the count neither alerts nor recovers.
	e.Evaluate(time.Now(), "web", "web", 503, 40, false, nil, "")
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, nil, "")
	if len(*sent) != 2 {
		t.Fatalf("blip below the consecutive count sent %+v", (*sent)[2:])
	}
}

// The uptime check decides "down" (e.g. 301 when 200 is expected). The status
// rule follows that verdict instead of the raw code, so the two never disagree.
func TestServiceRuleEvaluator_FollowsCheckVerdictForUnexpectedStatus(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "api", 1)

	e.Evaluate(time.Now(), "api", "api", 301, 20, false, nil, "")
	if len(*sent) != 1 || (*sent)[0].StatusCode != 301 {
		t.Fatalf("failed check with 301 should alert and report the real code, got %+v", *sent)
	}
	e.Evaluate(time.Now(), "api", "api", 404, 20, true, nil, "") // a monitor that expects 404 is up
	if len(*sent) != 2 || (*sent)[1].Severity != "info" {
		t.Fatalf("passing check should recover even with a 4xx code, got %+v", *sent)
	}
}

// "체크 실패" ignores the stored operator and threshold: a rule that would only match 5xx, or even a
// passing 200, fires on a failed check and on nothing else, for monitors and containers alike.
func TestServiceRuleEvaluator_CheckFailureIgnoresThreshold(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 9)
	createRule(t, models.AlertRule{ID: "5xx", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 500})
	createRule(t, models.AlertRule{ID: "eq200", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorEQ, Threshold: 200})
	if err := database.NewAgentRepository().CreateAgent(models.Agent{ID: "agent", Name: "agent"}, "hash", "enc"); err != nil {
		t.Fatal(err)
	}
	if err := database.NewAgentRepository().UpsertServices("agent", time.Now(), []models.AgentService{{AgentID: "agent", Key: "api", Name: "api", CheckType: "http"}}); err != nil {
		t.Fatal(err)
	}
	for name, check := range map[string]func(ok bool, code int){
		"monitor":   func(ok bool, code int) { e.Evaluate(time.Now(), "web", "web", code, 10, ok, nil, "") },
		"container": func(ok bool, code int) { e.EvaluateAgent("agent", "api", "api", ok, code, 10, "") },
	} {
		*sent = nil
		check(true, 200)
		if len(*sent) != 0 {
			t.Fatalf("%s: a passing check alerted: %+v", name, *sent)
		}
		check(false, 404)
		if len(*sent) != 2 || (*sent)[0].Recovered || (*sent)[1].Recovered || (*sent)[0].Message != "HTTP 404 응답을 받았습니다" {
			t.Fatalf("%s: want both rules to alert, got %+v", name, *sent)
		}
		check(true, 200)
		if len(*sent) != 4 || !(*sent)[3].Recovered {
			t.Fatalf("%s: want both rules to recover, got %+v", name, *sent)
		}
	}
}

// A global certificate rule fires once when days left drop to the threshold, ignores checks
// that saw no certificate, and recovers after renewal.
func TestServiceRuleEvaluator_CertDaysLeft(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID: "r-cert", Name: "cert", Type: models.AlertRuleTypeService,
		Metric: models.AlertMetricCertDaysLeft, Operator: models.AlertOperatorLTE, Threshold: 14, Duration: 1,
		Severity: models.AlertSeverityWarning, IsEnabled: true, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatalf("rule: %v", err)
	}
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	in := func(days float64) *time.Time {
		t := time.Now().Add(time.Duration(days * 24 * float64(time.Hour)))
		return &t
	}

	e.Evaluate(time.Now(), "web", "web", 200, 30, true, in(40.5), "")
	e.Evaluate(time.Now(), "web", "web", 0, 30, false, nil, "")
	if len(sent) != 0 {
		t.Fatalf("alerted with 40 days left or without a certificate: %+v", sent)
	}
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, in(13.5), "")
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, in(13.4), "")
	if len(sent) != 1 || sent[0].Value != 13 || sent[0].Metric != "cert_days_left" {
		t.Fatalf("want one alert at 13 days, got %+v", sent)
	}
	e.Evaluate(time.Now(), "web", "web", 200, 30, true, in(89.5), "")
	if len(sent) != 2 || sent[1].Severity != "info" {
		t.Fatalf("want a recovery after renewal, got %+v", sent)
	}
}

func TestCertDaysLeft(t *testing.T) {
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		in   time.Duration
		want int
	}{{14*24*time.Hour + time.Minute, 14}, {14*24*time.Hour - time.Minute, 13}, {time.Hour, 0}, {-time.Hour, -1}} {
		if got := CertDaysLeft(now.Add(c.in), now); got != c.want {
			t.Errorf("CertDaysLeft(+%v) = %d, want %d", c.in, got, c.want)
		}
	}
}
