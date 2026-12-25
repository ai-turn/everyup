package alerter

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func ruleFiringSince(t *testing.T, id string) *time.Time {
	t.Helper()
	rules, err := database.NewAlertRuleRepository().GetAll()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rules {
		if r.ID == id {
			return r.FiringSince
		}
	}
	t.Fatalf("rule %s not listed", id)
	return nil
}

// eventually waits for the state that evaluators save in the background.
func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(2 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out: %s", what)
}

func createRule(t *testing.T, r models.AlertRule) {
	t.Helper()
	r.Name, r.Severity, r.IsEnabled, r.Duration = r.ID, models.AlertSeverityCritical, true, 1
	r.CreatedAt, r.UpdatedAt = time.Now(), time.Now()
	if err := database.NewAlertRuleRepository().Create(&r); err != nil {
		t.Fatal(err)
	}
}

func exec(t *testing.T, query string, args ...interface{}) {
	t.Helper()
	if _, err := database.DB.Exec(query, args...); err != nil {
		t.Fatal(err)
	}
}

// The rules list must call an uptime rule firing from its alert until its recovery, for every
// uptime metric. It once looked only at status_change, which no monitor rule uses.
func TestFiringSince_UptimeRules(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 2)
	exec(t, `INSERT INTO services (id, name, type) VALUES ('web', 'web', 'http'), ('other', 'other', 'http')`)
	createRule(t, models.AlertRule{ID: "slow", Type: models.AlertRuleTypeService, ServiceID: strPtr("web"),
		Metric: models.AlertMetricResponseTime, Operator: models.AlertOperatorGT, Threshold: 100})
	createRule(t, models.AlertRule{ID: "cert", Type: models.AlertRuleTypeService,
		Metric: models.AlertMetricCertDaysLeft, Operator: models.AlertOperatorLTE, Threshold: 14})
	expires := time.Now().Add(72 * time.Hour)

	e.Evaluate(time.Now(), "web", "web", 503, 400, false, &expires, "")
	eventually(t, "slow and cert fire", func() bool { return ruleFiringSince(t, "slow") != nil && ruleFiringSince(t, "cert") != nil })
	if ruleFiringSince(t, "r-web") != nil {
		t.Error("the down rule fires before its two consecutive failures")
	}
	e.Evaluate(time.Now(), "web", "web", 503, 400, false, &expires, "")
	eventually(t, "down fires", func() bool { return ruleFiringSince(t, "r-web") != nil })
	first := *ruleFiringSince(t, "r-web")

	// More failures and repeats of the same outage keep the start and send nothing new.
	alerts := len(*sent)
	e.Evaluate(time.Now(), "web", "web", 503, 400, false, &expires, "")
	time.Sleep(50 * time.Millisecond)
	if got := ruleFiringSince(t, "r-web"); got == nil || !got.Equal(first) || len(*sent) != alerts {
		t.Errorf("firingSince = %v, want %v; sent %d, want %d", got, first, len(*sent), alerts)
	}

	// A paused monitor is not judged, and a rule moved to another monitor starts over.
	exec(t, `UPDATE services SET is_active = 0 WHERE id = 'web'`)
	if ruleFiringSince(t, "r-web") != nil {
		t.Error("fires on a paused monitor")
	}
	exec(t, `UPDATE services SET is_active = 1 WHERE id = 'web'`)
	exec(t, `UPDATE alert_rules SET service_id = 'other' WHERE id = 'r-web'`)
	if ruleFiringSince(t, "r-web") != nil {
		t.Error("fires on the monitor it no longer targets")
	}
	exec(t, `UPDATE alert_rules SET service_id = 'web' WHERE id = 'r-web'`)

	renewed := time.Now().Add(90 * 24 * time.Hour)
	e.Evaluate(time.Now(), "web", "web", 200, 20, true, &renewed, "")
	eventually(t, "all recover", func() bool {
		return ruleFiringSince(t, "r-web") == nil && ruleFiringSince(t, "slow") == nil && ruleFiringSince(t, "cert") == nil
	})
	if len(*sent) != alerts+3 {
		t.Errorf("sent %d, want one recovery per rule", len(*sent)-alerts)
	}
}

// A Docker liveness check has no HTTP status: a running container reports 0. It must not read as
// down, a stopped one must, and a rule for one monitor must leave containers alone.
func TestEvaluateAgent_ContainerWithoutHTTPStatus(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 1) // scoped to monitor "web"
	createRule(t, models.AlertRule{ID: "all-down", Type: models.AlertRuleTypeService,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400})
	if err := database.NewAgentRepository().CreateAgent(models.Agent{ID: "agent", Name: "agent"}, "hash", "enc"); err != nil {
		t.Fatal(err)
	}
	if err := database.NewAgentRepository().UpsertServices("agent", time.Now(), []models.AgentService{{AgentID: "agent", Key: "worker", Name: "worker", CheckType: "docker"}}); err != nil {
		t.Fatal(err)
	}

	e.EvaluateAgent("agent", "worker", "worker", true, 0, 0, "")
	if len(*sent) != 0 {
		t.Fatalf("a running container alerted: %+v", *sent)
	}
	e.EvaluateAgent("agent", "worker", "worker", false, 0, 0, "")
	if len(*sent) != 1 || (*sent)[0].RuleID != "all-down" {
		t.Fatalf("want one alert from the rule for every target, got %+v", *sent)
	}
	eventually(t, "container rule fires", func() bool { return ruleFiringSince(t, "all-down") != nil })
	if ruleFiringSince(t, "r-web") != nil {
		t.Error("the monitor rule fires for a container")
	}
	e.EvaluateAgent("agent", "worker", "worker", true, 0, 0, "")
	if len(*sent) != 2 || !(*sent)[1].Recovered {
		t.Fatalf("want a recovery, got %+v", *sent)
	}
	eventually(t, "container rule recovers", func() bool { return ruleFiringSince(t, "all-down") == nil })
}

// OTLP metric rules share the service type but are judged at ingest; an uptime check must not
// read them as the value 0.
func TestEvaluate_SkipsMetricRules(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 1)
	createRule(t, models.AlertRule{ID: "queue-low", Type: models.AlertRuleTypeService,
		Metric: models.AlertMetricOtelMetric, MetricName: "queue.depth", Operator: models.AlertOperatorLT, Threshold: 10})
	e.Evaluate(time.Now(), "web", "web", 200, 20, true, nil, "")
	e.EvaluateAgent("agent", "worker", "worker", true, 200, 0, "")
	if len(*sent) != 0 {
		t.Fatalf("an uptime check fired a metric rule: %+v", *sent)
	}
}

// At startup every open breach is closed, while the resource evaluator stays quiet for the rest of
// its cooldown. The rule is still firing meanwhile.
func TestFiringSince_ResourceRuleAfterRestart(t *testing.T) {
	newDownRuleEvaluator(t, "web", 1)
	createRule(t, models.AlertRule{ID: "mem", Type: models.AlertRuleTypeResource,
		Metric: models.AlertMetricMemory, Operator: models.AlertOperatorGT, Threshold: 80, Cooldown: 3600})
	exec(t, `UPDATE alert_rules SET duration = 0 WHERE id = 'mem'`) // one report decides
	exec(t, `INSERT INTO hosts (id, name) VALUES ('db', 'db')`)
	high, low := &models.SystemMetric{MemUsage: 90}, &models.SystemMetric{MemUsage: 10}

	NewRuleEvaluator(NewManager(), 60).EvaluateAgent("db", "db", high)
	eventually(t, "state saved", func() bool {
		states, _ := database.NewAlertRuleStateRepository().GetAll()
		return len(states) == 1 && states[0].IsAlerting
	})
	if err := database.NewIncidentRepository().ResolveUntrackedBreaches(time.Now()); err != nil {
		t.Fatal(err)
	}
	restarted := NewRuleEvaluator(NewManager(), 60)
	restarted.EvaluateAgent("db", "db", high)
	if ruleFiringSince(t, "mem") == nil {
		t.Error("quiet after a restart though memory is still over the threshold")
	}
	restarted.EvaluateAgent("db", "db", low)
	eventually(t, "recovers", func() bool { return ruleFiringSince(t, "mem") == nil })
}

// A Web restart during an outage must not page again, and the recovery still comes, also when the
// target recovered while the Web was away.
func TestUptimeRule_AlertSurvivesRestart(t *testing.T) {
	e, sent := newDownRuleEvaluator(t, "web", 2)
	exec(t, `INSERT INTO services (id, name, type) VALUES ('web', 'web', 'http')`)
	check := func(ok bool, times int) {
		for range times {
			code := 503
			if ok {
				code = 200
			}
			e.Evaluate(time.Now(), "web", "web", code, 40, ok, nil, "")
		}
	}
	saved := func(alerting bool) {
		t.Helper()
		if (ruleFiringSince(t, "r-web") != nil) != alerting { // saved by the check itself, not some time after it
			t.Fatalf("saved state: alerting = %v, want %v", !alerting, alerting)
		}
	}
	restart := func() {
		e = NewServiceRuleEvaluator(NewManager())
		e.dispatch = func(n Notification, _ []string) { *sent = append(*sent, n) }
	}

	check(false, 2)
	saved(true)
	restart()
	check(false, 3)
	if len(*sent) != 1 {
		t.Fatalf("restarted while down: %d alerts, want 1", len(*sent))
	}
	restart()
	check(true, 2)
	if len(*sent) != 2 || !(*sent)[1].Recovered {
		t.Fatalf("recovered after the restart: %+v, want one recovery", *sent)
	}
	saved(false)
	restart()
	check(true, 1)
	check(false, 2)
	if len(*sent) != 3 || (*sent)[2].Recovered {
		t.Fatalf("next outage: %+v, want one new alert", *sent)
	}
}
