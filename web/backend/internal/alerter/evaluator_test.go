package alerter

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// memoryRig is a "memory over 85% for 3 minutes" rule and a way to report a value at an offset from the start.
func memoryRig(t *testing.T, collectInterval int) (report func(at time.Duration, mem float64), sent func() []Notification, e *RuleEvaluator) {
	t.Helper()
	maintenanceFixture(t)
	createRule(t, models.AlertRule{ID: "mem", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricMemory,
		Operator: models.AlertOperatorGT, Threshold: 85, Cooldown: 3600})
	exec(t, `UPDATE alert_rules SET duration = 3`)
	ch := make(chan Notification, 10)
	e = NewRuleEvaluator(NewManager(), collectInterval)
	e.dispatch = func(n Notification, _ []string) { ch <- n }
	start := time.Now().Add(-time.Hour)
	return func(at time.Duration, mem float64) {
			e.EvaluateAgent("agent-a", "agent-a", &models.SystemMetric{MemUsage: mem, CreatedAt: start.Add(at)})
		}, func() (got []Notification) {
			for {
				select {
				case n := <-ch:
					got = append(got, n)
				case <-time.After(30 * time.Millisecond):
					return got
				}
			}
		}, e
}

// The rule's minutes are real minutes whatever the report interval and the Web's own collection interval.
func TestResourceRule_DurationIsElapsedTime(t *testing.T) {
	for _, every := range []time.Duration{5 * time.Second, 30 * time.Second, time.Minute} {
		for _, own := range []int{5, 60} {
			report, sent, _ := memoryRig(t, own)
			for at := time.Duration(0); at < 3*time.Minute; at += every {
				report(at, 95)
			}
			if got := sent(); len(got) != 0 {
				t.Fatalf("every %s: alerted before 3 minutes: %+v", every, got)
			}
			report(3*time.Minute, 95)
			got := sent()
			if len(got) != 1 {
				t.Fatalf("every %s: %d alerts at 3 minutes, want 1", every, len(got))
			}
			// The server's name, not the Collector's ID.
			if got[0].HostName != "srv-a" || got[0].Message != "메모리 사용률이 95.0%입니다" || got[0].Criterion == "" {
				t.Errorf("alert names %q: %s", got[0].HostName, got[0].Message)
			}
		}
	}
}

func TestResourceRule_NormalReportStartsOver(t *testing.T) {
	report, sent, _ := memoryRig(t, 5)
	report(0, 95)
	report(100*time.Second, 95)
	report(130*time.Second, 50)
	report(160*time.Second, 95)
	report(280*time.Second, 95)
	if got := sent(); len(got) != 0 {
		t.Fatalf("alerted 2 minutes after a normal report: %+v", got)
	}
	report(340*time.Second, 95)
	if got := sent(); len(got) != 1 {
		t.Fatalf("%d alerts 3 minutes after the breach came back, want 1", len(got))
	}
	// A recovery inside the cooldown starts the time over too.
	report(370*time.Second, 50)
	report(400*time.Second, 95)
	if d := sent(); len(d) != 1 || !d[0].Recovered {
		t.Fatalf("want one recovery, got %+v", d)
	}
}

func TestResourceRule_SilenceDoesNotCount(t *testing.T) {
	report, sent, _ := memoryRig(t, 5)
	report(0, 95)
	report(time.Minute, 95)
	report(20*time.Minute, 95) // 19 silent minutes
	report(21*time.Minute, 95)
	if got := sent(); len(got) != 0 {
		t.Fatalf("silent time counted as a breach: %+v", got)
	}
	report(22*time.Minute, 95)
	if got := sent(); len(got) != 1 {
		t.Fatalf("%d alerts after 3 reported minutes, want 1", len(got))
	}
}

// The Web may collect its own host every 5 minutes: that schedule is not a silence.
func TestResourceRule_SlowLocalCollection(t *testing.T) {
	_, sent, e := memoryRig(t, 300)
	start := time.Now().Add(-time.Hour)
	for i := 0; i < 2; i++ {
		e.Evaluate("local", "web", &models.SystemMetric{MemUsage: 95, CreatedAt: start.Add(time.Duration(i) * 5 * time.Minute)})
	}
	if got := sent(); len(got) != 1 || plainTitle(got[0]) != "[심각] EveryUp 서버" {
		t.Fatalf("want one alert about the Web's own host, got %+v", got)
	}
}

// A restart keeps the time counted so far; the time the Web was away is not counted.
func TestResourceRule_DurationSurvivesRestart(t *testing.T) {
	report, _, _ := memoryRig(t, 5)
	report(0, 95)
	eventually(t, "first state saved", func() bool {
		states, _ := database.NewAlertRuleStateRepository().GetAll()
		return len(states) == 1
	})
	report(100*time.Second, 95)
	eventually(t, "state saved", func() bool {
		states, _ := database.NewAlertRuleStateRepository().GetAll()
		return len(states) == 1 && states[0].BreachCount == 100
	})
	ch := make(chan Notification, 1)
	e := NewRuleEvaluator(NewManager(), 5)
	e.dispatch = func(n Notification, _ []string) { ch <- n }
	at := time.Now()
	e.EvaluateAgent("agent-a", "", &models.SystemMetric{MemUsage: 95, CreatedAt: at})
	e.EvaluateAgent("agent-a", "", &models.SystemMetric{MemUsage: 95, CreatedAt: at.Add(80 * time.Second)})
	select {
	case <-ch:
	case <-time.After(time.Second):
		t.Fatal("no alert after 100 + 80 seconds")
	}
}

// A request rule on a whole Docker server names the server, as the screens do, not the rule.
func TestRequestRule_NamesTheServer(t *testing.T) {
	maintenanceFixture(t)
	_, name, err := NewRequestRuleEvaluator(NewManager()).scope(models.AlertRule{Name: "rule", AgentID: strPtr("agent-a")})
	if err != nil || name != "srv-a" {
		t.Fatalf("target = %q, %v", name, err)
	}
}
