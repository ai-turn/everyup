package alerter

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// reportFixture is maintenanceFixture with only the no_report rule every install starts with.
type reportFixture struct {
	t    *testing.T
	e    *ReportEvaluator
	sent []Notification
	now  time.Time
	open func()
	end  func()
}

func newReportFixture(t *testing.T) *reportFixture {
	f := &reportFixture{t: t, now: time.Now().Round(0)}
	f.open, f.end = maintenanceFixture(t)
	f.start()
	return f
}

// start is a Web start: the evaluator's memory is gone and main has closed the breaches nobody was told about.
func (f *reportFixture) start() {
	f.t.Helper()
	if err := database.NewIncidentRepository().ResolveUntrackedBreaches(f.now); err != nil {
		f.t.Fatal(err)
	}
	f.e = NewReportEvaluator(NewManager())
	f.e.dispatch = func(n Notification, _ []string) { f.sent = append(f.sent, n) }
	f.e.EvaluateAll(f.now)
}

// report stores a report of agent-a, as a Docker Collector's sync does.
func (f *reportFixture) report() {
	f.t.Helper()
	exec(f.t, `UPDATE agents SET version = 'v1', last_seen_at = ? WHERE id = 'agent-a'`, f.now)
	f.e.EvaluateAll(f.now)
}

// pass lets d go by, checked every 15 seconds.
func (f *reportFixture) pass(d time.Duration) {
	for end := f.now.Add(d); f.now.Before(end); {
		f.now = f.now.Add(reportCheckInterval)
		f.e.EvaluateAll(f.now)
	}
}

func (f *reportFixture) want(what string, messages ...string) {
	f.t.Helper()
	if len(f.sent) != len(messages) {
		f.t.Fatalf("%s: sent %d, want %d: %+v", what, len(f.sent), len(messages), f.sent)
	}
	for i, m := range messages {
		if f.sent[i].Message != m {
			f.t.Fatalf("%s: message %d = %q, want %q", what, i, f.sent[i].Message, m)
		}
	}
}

func openBreaches(t *testing.T) (n int) {
	t.Helper()
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM alert_breaches WHERE resolved_at IS NULL`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

const (
	silentA = "5분째 데이터가 수신되지 않습니다(Docker Collector)"
	backA   = "데이터 수신이 재개됐습니다(Docker Collector)"
)

func TestNoReport_AlertsOnceAndRecovers(t *testing.T) {
	f := newReportFixture(t)
	f.pass(20 * time.Minute)
	f.want("servers that never reported")

	f.report()
	f.pass(5*time.Minute - reportCheckInterval)
	f.want("silent for less than 5 minutes")
	f.pass(reportCheckInterval)
	f.want("silent for 5 minutes", silentA)
	if n := f.sent[0]; n.AckID == "" || n.HostID != "agent-a" || n.AlertType != AlertTypeResource || n.Severity != "critical" {
		t.Errorf("alert = %+v, want a critical infrastructure alert that can be acknowledged", n)
	}
	if ruleFiringSince(t, "preset-no-report") == nil {
		t.Error("the rules list does not show the rule firing")
	}
	f.pass(time.Hour)
	f.want("still silent", silentA)

	f.report()
	f.want("reported again", silentA, backA)
	if !f.sent[1].Recovered || f.sent[1].AckID != f.sent[0].AckID || f.sent[1].StartedAt.IsZero() || openBreaches(t) != 0 || ruleFiringSince(t, "preset-no-report") != nil {
		t.Errorf("recovery %+v, open breaches %d", f.sent[1], openBreaches(t))
	}
	f.pass(5 * time.Minute)
	f.want("silent once more", silentA, backA, silentA)
}

// A report every minute, from a Collector whose clock is an hour behind.
func TestNoReport_IgnoresTheCollectorClock(t *testing.T) {
	f := newReportFixture(t)
	for i := 0; i < 20; i++ {
		exec(t, `UPDATE agents SET version = 'v1', last_seen_at = ? WHERE id = 'agent-a'`, f.now.Add(-time.Hour))
		f.pass(time.Minute)
	}
	f.want("clock an hour behind")
}

func TestNoReport_OTelCollector(t *testing.T) {
	f := newReportFixture(t)
	exec(t, `UPDATE hosts SET last_seen_at = ? WHERE id = 'host-b'`, f.now)
	f.pass(6 * time.Minute)
	f.want("OpenTelemetry Collector silent", "5분째 데이터가 수신되지 않습니다(OpenTelemetry Collector)")
	exec(t, `UPDATE hosts SET is_active = 0 WHERE id = 'host-b'`)
	f.pass(time.Minute)
	if len(f.sent) != 1 || openBreaches(t) != 0 {
		t.Errorf("a disconnected server must close quietly: sent %d, open breaches %d", len(f.sent), openBreaches(t))
	}
}

// Every last report is old after the Web was off. Counting from it would alert for all servers at once.
func TestNoReport_TimeTheWebWasOffDoesNotCount(t *testing.T) {
	f := newReportFixture(t)
	f.report()
	f.now = f.now.Add(8 * time.Hour)
	f.start()
	f.pass(5*time.Minute - reportCheckInterval)
	f.want("right after a restart")
	f.pass(reportCheckInterval)
	f.want("silent for 5 minutes after the restart", silentA)

	// The next restart must not tell people again, but the outage stays open and recovers as usual.
	f.now = f.now.Add(time.Hour)
	f.start()
	f.pass(10 * time.Minute)
	f.want("restarted during the outage", silentA)
	if openBreaches(t) != 1 {
		t.Errorf("open breaches = %d, want the outage to be open again", openBreaches(t))
	}
	f.report()
	f.want("recovered after the restart", silentA, backA)

	// A suspended machine is the same as a stopped Web.
	f.now = f.now.Add(8 * time.Hour)
	f.e.EvaluateAll(f.now)
	f.want("woke up", silentA, backA)
}

func TestNoReport_RuleChanges(t *testing.T) {
	f := newReportFixture(t)
	exec(t, `UPDATE alert_rules SET duration = 10 WHERE id = 'preset-no-report'`)
	f.report()
	f.pass(9 * time.Minute)
	f.want("10 minute rule")
	f.pass(time.Minute)
	f.want("10 minute rule", "10분째 데이터가 수신되지 않습니다(Docker Collector)")

	exec(t, `UPDATE alert_rules SET duration = 60 WHERE id = 'preset-no-report'`)
	f.pass(time.Minute)
	f.want("a longer duration is not a recovery", f.sent[0].Message)

	exec(t, `UPDATE alert_rules SET is_enabled = 0 WHERE id = 'preset-no-report'`)
	f.pass(time.Minute)
	if len(f.sent) != 1 || openBreaches(t) != 0 {
		t.Errorf("a rule turned off must close quietly: sent %d, open breaches %d", len(f.sent), openBreaches(t))
	}

	exec(t, `UPDATE alert_rules SET is_enabled = 1, duration = 5, agent_id = 'agent-b' WHERE id = 'preset-no-report'`)
	f.pass(10 * time.Minute)
	if len(f.sent) != 1 {
		t.Errorf("a rule for another server alerted: %+v", f.sent[1:])
	}
}

func TestNoReport_Maintenance(t *testing.T) {
	f := newReportFixture(t)
	f.report()
	f.open()
	f.pass(20 * time.Minute)
	f.want("silent during maintenance")
	if openBreaches(t) != 1 {
		t.Errorf("open breaches = %d, want the outage recorded", openBreaches(t))
	}
	f.end()
	f.pass(5*time.Minute - reportCheckInterval)
	f.want("just after maintenance")
	f.pass(reportCheckInterval)
	f.want("still silent 5 minutes after maintenance", silentA)

	// Alerted before a window and recovered in it: the recovery follows the window.
	f.open()
	f.pass(time.Minute)
	f.report()
	f.want("recovered during maintenance", silentA)
	f.end()
	f.pass(reportCheckInterval)
	f.want("after maintenance", silentA, backA)
	if openBreaches(t) != 0 {
		t.Errorf("open breaches = %d", openBreaches(t))
	}
}

// Threshold rules get these servers' measurements and must leave the no_report rule alone.
func TestNoReport_IsNotAThresholdRule(t *testing.T) {
	newReportFixture(t)
	repo := database.NewAlertRuleRepository()
	byAgent, _ := repo.GetEnabledByAgentID("agent-a")
	byHost, _ := repo.GetEnabledByHostID("host-a")
	if len(byAgent)+len(byHost) != 0 {
		t.Errorf("resource evaluator got %v %v", byAgent, byHost)
	}
}

// containerFixture syncs one container of agent-a and judges it, as the Collector sync handler does.
type containerFixture struct {
	t    *testing.T
	e    *ServiceRuleEvaluator
	sent []Notification
	at   time.Time
}

func newContainerFixture(t *testing.T) *containerFixture {
	maintenanceFixture(t)
	f := &containerFixture{t: t, at: time.Now().Add(time.Second)}
	f.start()
	return f
}

func (f *containerFixture) start() {
	f.e = NewServiceRuleEvaluator(NewManager())
	f.e.dispatch = func(n Notification, _ []string) { f.sent = append(f.sent, n) }
}

// sync reports name n times; status "" is a running container.
func (f *containerFixture) sync(name, status string, n int) {
	f.t.Helper()
	for i := 0; i < n; i++ {
		f.at = f.at.Add(30 * time.Second)
		svc := models.AgentService{Key: "c:" + name, Name: name, CheckType: "docker", Healthy: status == "", Seen: true, LastError: status}
		if err := database.NewAgentRepository().UpsertServices("agent-a", f.at, []models.AgentService{svc}); err != nil {
			f.t.Fatal(err)
		}
		f.e.EvaluateAgent("agent-a", svc.Key, name, svc.Healthy, 0, 0, "")
	}
}

func (f *containerFixture) want(what string, messages ...string) {
	f.t.Helper()
	(&reportFixture{t: f.t, sent: f.sent}).want(what, messages...)
}

const (
	webDown = "컨테이너가 멈췄습니다: Exited (137) 1 minute ago"
	webUp   = "컨테이너가 정상으로 돌아왔습니다"
)

func TestContainerDown_AlertsOnceAndRecovers(t *testing.T) {
	f := newContainerFixture(t)
	f.sync("web", "", 2)
	f.sync("web", "Exited (137) 1 minute ago", 2)
	f.want("down for two checks")
	f.sync("web", "Exited (137) 1 minute ago", 20)
	f.want("down", webDown)
	eventually(t, "the rules list shows it firing", func() bool { return ruleFiringSince(t, "preset-container-down") != nil })

	// A restart must not page again for every container left stopped, and the recovery still comes.
	f.start()
	f.sync("web", "Exited (137) 1 minute ago", 5)
	f.want("restarted while down", webDown)
	f.sync("web", "", 1)
	f.want("up", webDown, webUp)

	// The recovery counts from when the container went down, not from the alert.
	f.sync("web", "Exited (137) 1 minute ago", 1)
	down := f.at
	f.sync("web", "Exited (137) 1 minute ago", 5)
	f.sync("web", "", 1)
	if n := f.sent[len(f.sent)-1]; !n.Recovered || !n.StartedAt.Equal(down) {
		t.Errorf("recovery %+v, want it to start at %v", n, down)
	}
}

func TestContainerDown_LeavesOutWhatIsNotAnOutage(t *testing.T) {
	f := newContainerFixture(t)
	f.sync("old", "Exited (137) 3 days ago", 5)
	f.want("already stopped when first seen")
	f.sync("old", "", 1)
	f.sync("old", "Exited (1) 1 second ago", 3)
	f.want("started since, then stopped", "컨테이너가 멈췄습니다: Exited (1) 1 second ago")

	f.sent = nil
	f.sync("migrate", "", 1)
	f.sync("migrate", "Exited (0) 5 seconds ago", 5)
	f.want("a one-off container that finished")
	f.sync("migrate", "", 1)
	f.sync("migrate", "Exited (1) 5 seconds ago", 3)
	f.want("a one-off container that failed", "컨테이너가 멈췄습니다: Exited (1) 5 seconds ago")

	// An upgrade adds the rule to a Web that already knows stopped containers.
	f.sent = nil
	f.sync("api", "", 1)
	f.sync("api", "Exited (137) 1 minute ago", 1)
	exec(t, `UPDATE alert_rules SET created_at = ? WHERE id = 'preset-container-down'`, f.at.Add(time.Second))
	f.sync("api", "Exited (137) 1 minute ago", 5)
	f.want("stopped before the rule existed")
}

// restarts reports name running with these restart counts, one sync each. count < 0 is a sync whose
// inspect failed: no start time and no count.
func (f *containerFixture) restarts(name string, counts ...int) {
	f.t.Helper()
	for _, count := range counts {
		f.at = f.at.Add(30 * time.Second)
		svc := models.AgentService{Key: "c:" + name, Name: name, CheckType: "docker", Healthy: true, Seen: true}
		if count >= 0 {
			svc.RestartCount, svc.StartedAt = count, f.at
		}
		synced := []models.AgentService{svc}
		if err := database.NewAgentRepository().UpsertServices("agent-a", f.at, synced); err != nil {
			f.t.Fatal(err)
		}
		f.e.EvaluateAgent("agent-a", svc.Key, name, synced[0].Healthy, 0, 0, synced[0].LastError)
	}
}

// A container that crashes under a restart policy is up at every check.
func TestContainerDown_RestartLoop(t *testing.T) {
	const loop, up = "컨테이너가 재시작을 반복합니다(15분 동안 5번)", "컨테이너가 정상으로 돌아왔습니다"
	same := func(count, n int) (out []int) {
		for ; n > 0; n-- {
			out = append(out, count)
		}
		return out
	}

	f := newContainerFixture(t)
	f.restarts("web", 7, 7, 8, 8, 9)
	f.want("two rises, and seven restarts from before it was watched")
	f.restarts("web", 9, 10, 11, 12)
	f.want("restarts for the third sync, seen down by three checks", loop)
	eventually(t, "the rules list shows it firing", func() bool { return ruleFiringSince(t, "preset-container-down") != nil })

	f.start() // a Web restart neither repeats the alert nor calls it recovered
	f.restarts("web", 13, -1, 13, 13)
	f.want("after a Web restart", loop)
	f.restarts("web", same(13, 24)...)
	f.want("still three rises within 15 minutes", loop)
	f.restarts("web", 13)
	f.want("quiet since", loop, up)

	// Fixed by hand: the new container, or docker restart, starts from zero.
	f.sent = nil
	f.restarts("web", 14, 15, 16, 17, 18)
	f.want("again", "컨테이너가 재시작을 반복합니다(15분 동안 5번)")
	f.restarts("web", 0)
	f.want("recreated", loop, up)
}

func TestContainerDown_LeavesOutOrdinaryRestarts(t *testing.T) {
	f := newContainerFixture(t)
	f.restarts("web", 0, 0, 0, 0, 0, 0, 0)
	f.want("deployed or restarted by hand each time")
	f.restarts("web", 6, 7, 7, 7, 7, 7)
	f.want("waited for its database, then ran")
	f.restarts("web", 0, -1, 7, -1, 14, -1, 21, 21, 21, 21)
	f.want("counts next to a failed inspect")
	f.at = f.at.Add(time.Hour)
	f.restarts("web", 40)
	f.at = f.at.Add(time.Hour)
	f.restarts("web", 80, 81, 82, 82, 82, 82)
	f.want("restarts while nobody watched")

	// Retried until its database answered, then finished: the alert ends with it.
	f.restarts("migrate", 0, 1, 2, 3, 4, 5)
	f.want("migration keeps failing", "컨테이너가 재시작을 반복합니다(15분 동안 5번)")
	f.sync("migrate", "Exited (0) 5 seconds ago", 1)
	f.want("migration finished", "컨테이너가 재시작을 반복합니다(15분 동안 5번)", "컨테이너가 정상 종료됐습니다(종료 코드 0)")

	f.sent = nil
	f.sync("sick", "", 1)
	f.sync("sick", "Up 8 minutes (unhealthy)", 3)
	f.sync("sick", "Exited (0) 5 seconds ago", 3)
	f.want("failing its health check, then docker stop", "컨테이너 healthcheck에 실패했습니다: Up 8 minutes (unhealthy)", "컨테이너가 정상 종료됐습니다(종료 코드 0)")
}

// One outage, one alert: the rule leaves monitors to their own rules, and containers that a check
// failure rule already covers to that rule.
func TestContainerDown_DoesNotRepeatOtherRules(t *testing.T) {
	f := newContainerFixture(t)
	for i := 0; i < 5; i++ {
		f.e.Evaluate(time.Now(), "mon-a", "mon-a", 503, 10, false, nil, "")
	}
	f.want("monitor down")

	createRule(t, models.AlertRule{ID: "all", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus,
		Operator: models.AlertOperatorGTE, Threshold: 400})
	f.sync("web", "", 1)
	f.sync("web", "Exited (137) 1 minute ago", 5)
	if len(f.sent) != 1 || f.sent[0].RuleID != "all" {
		t.Fatalf("sent %+v, want only the check failure rule's alert", f.sent)
	}
}
