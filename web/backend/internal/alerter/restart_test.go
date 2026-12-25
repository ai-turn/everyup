package alerter

import (
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// restartRig drives one kind of rule on srv-a across Web restarts. Time is simulated from now on.
type restartRig struct {
	start func()         // a new evaluator, as after a Web start
	judge func(bad bool) // enough reports or requests for a verdict, a few minutes later
}

type restartCase struct {
	now  time.Time
	sent []Notification
}

func (c *restartCase) take(n Notification, _ []string) { c.sent = append(c.sent, n) }

// main's startup order: records nothing follows are closed, then the evaluators read what they had told.
func closeUntracked(t *testing.T, now time.Time) {
	t.Helper()
	if err := database.NewIncidentRepository().ResolveUntrackedBreaches(now); err != nil {
		t.Fatal(err)
	}
}

func resourceRestartRig(t *testing.T, c *restartCase) restartRig {
	createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricMemory, Operator: models.AlertOperatorGT, Threshold: 85, Cooldown: 3600})
	exec(t, `UPDATE alert_rules SET duration = 0 WHERE id = 'r'`)
	var e *RuleEvaluator
	ch := make(chan Notification, 10)
	return restartRig{
		start: func() {
			e = NewRuleEvaluator(NewManager(), 5)
			e.dispatch = func(n Notification, _ []string) { ch <- n }
		},
		judge: func(bad bool) {
			mem := 10.0
			if bad {
				mem = 95
			}
			e.EvaluateAgent("agent-a", "", &models.SystemMetric{MemUsage: mem})
			e.SaveState("r", "agent-a") // the evaluator saves in the background
			for done := false; !done; {
				select {
				case n := <-ch:
					c.take(n, nil)
				case <-time.After(30 * time.Millisecond):
					done = true
				}
			}
		},
	}
}

func reportRestartRig(t *testing.T, c *restartCase) restartRig {
	exec(t, `UPDATE alert_rules SET id = 'r', is_enabled = 1 WHERE id = 'preset-no-report'`)
	exec(t, `UPDATE agents SET version = 'v1', last_seen_at = ? WHERE id = 'agent-a'`, c.now)
	var e *ReportEvaluator
	return restartRig{
		start: func() {
			e = NewReportEvaluator(NewManager())
			e.dispatch = c.take
			e.EvaluateAll(c.now)
		},
		judge: func(bad bool) {
			for range 24 {
				c.now = c.now.Add(reportCheckInterval)
				if !bad {
					exec(t, `UPDATE agents SET last_seen_at = ? WHERE id = 'agent-a'`, c.now)
				}
				e.EvaluateAll(c.now)
			}
		},
	}
}

func requestRestartRig(metric models.AlertMetric) func(*testing.T, *restartCase) restartRig {
	return func(t *testing.T, c *restartCase) restartRig {
		createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeRequest, ServiceID: strPtr("app-a"), Metric: metric, Operator: models.AlertOperatorGT, Threshold: 50, Cooldown: 3600})
		var e *RequestRuleEvaluator
		seq := 0
		return restartRig{
			start: func() {
				e = NewRequestRuleEvaluator(NewManager())
				e.dispatch = c.take
			},
			judge: func(bad bool) {
				c.now = c.now.Add(5 * time.Minute)
				var rows []models.ApiRequest
				for range 30 {
					seq++
					r := models.ApiRequest{ServiceID: "app-a", ServiceName: "a", RequestID: strconv.Itoa(seq), Method: "GET", Path: "/", PathTemplate: "/", StatusCode: 200, DurationMs: 10, CreatedAt: c.now.Add(-10 * time.Second).UTC()}
					if bad {
						r.StatusCode, r.IsError, r.DurationMs = 500, true, 900
					}
					rows = append(rows, r)
				}
				if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
					t.Fatal(err)
				}
				e.EvaluateAll(c.now)
			},
		}
	}
}

func breachRow(t *testing.T) (rows int, open int, acked bool) {
	t.Helper()
	if err := database.DB.QueryRow(`SELECT COUNT(*), COALESCE(SUM(resolved_at IS NULL), 0), COALESCE(MAX(acknowledged_at IS NOT NULL), 0) FROM alert_breaches WHERE rule_id = 'r'`).Scan(&rows, &open, &acked); err != nil {
		t.Fatal(err)
	}
	return
}

// A Web restart during an outage goes unnoticed: one alert, one record that keeps its acknowledgement,
// and one recovery, also when the target recovered while the Web was away.
func TestBreachRules_SurviveRestart(t *testing.T) {
	for name, rig := range map[string]func(*testing.T, *restartCase) restartRig{
		"memory":     resourceRestartRig,
		"no report":  reportRestartRig,
		"error rate": requestRestartRig(models.AlertMetricErrorRate),
		"p95":        requestRestartRig(models.AlertMetricLatencyP95),
		"p99":        requestRestartRig(models.AlertMetricLatencyP99),
	} {
		run := func(what string, test func(t *testing.T, c *restartCase, r restartRig, restart func())) {
			t.Run(name+"/"+what, func(t *testing.T) {
				maintenanceFixture(t)
				c := &restartCase{now: time.Now().Round(0)}
				r := rig(t, c)
				r.start()
				r.judge(true)
				if rows, open, _ := breachRow(t); len(c.sent) != 1 || rows != 1 || open != 1 {
					t.Fatalf("before the restart: %d alerts, %d records, %d open, want one of each", len(c.sent), rows, open)
				}
				test(t, c, r, func() {
					closeUntracked(t, c.now)
					if _, open, _ := breachRow(t); open != 1 {
						t.Fatal("the restart closed an outage that people were told about")
					}
					r.start()
				})
			})
		}
		recovered := func(t *testing.T, c *restartCase) {
			t.Helper()
			if rows, open, _ := breachRow(t); len(c.sent) != 2 || !c.sent[1].Recovered || rows != 1 || open != 0 {
				t.Fatalf("recovery: sent %+v, %d records, %d open, want one recovery that closes the one record", c.sent, rows, open)
			}
		}
		run("recovers meanwhile", func(t *testing.T, c *restartCase, r restartRig, restart func()) {
			restart()
			r.judge(false)
			recovered(t, c)
		})
		run("goes on", func(t *testing.T, c *restartCase, r restartRig, restart func()) {
			restart()
			r.judge(true)
			if rows, open, _ := breachRow(t); len(c.sent) != 1 || rows != 1 || open != 1 {
				t.Fatalf("after the restart: %d alerts, %d records, %d open, want nothing new", len(c.sent), rows, open)
			}
			r.judge(false)
			recovered(t, c)
		})
		run("goes on, acknowledged", func(t *testing.T, c *restartCase, r restartRig, restart func()) {
			exec(t, `UPDATE alert_breaches SET acknowledged_at = ?, acknowledged_by = '김민준', ack_source = 'screen'`, time.Now())
			exec(t, `UPDATE alert_rules SET cooldown = 0 WHERE id = 'r'`) // every judgement would alert again
			restart()
			r.judge(true)
			if rows, _, acked := breachRow(t); len(c.sent) != 1 || rows != 1 || !acked {
				t.Fatalf("acknowledged outage: %d alerts, %d records, acknowledged %v", len(c.sent), rows, acked)
			}
		})
	}
}

// A rule that repeats alerts afresh after a restart and counts its repeats from the start, but the
// recovery comes, and an acknowledged outage stays quiet until someone withdraws it.
func TestRepeatingRule_SurvivesRestart(t *testing.T) {
	setup := func(t *testing.T) (e *ServiceRuleEvaluator, sent *[]Notification) {
		first, sent := setupRepeat(t, 600, 6)
		first.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
		eventually(t, "state saved", func() bool { return ruleFiringSince(t, "r-down") != nil })
		e = NewServiceRuleEvaluator(NewManager())
		e.dispatch = func(n Notification, _ []string) { *sent = append(*sent, n) }
		return e, sent
	}
	t.Run("recovers meanwhile", func(t *testing.T) {
		e, sent := setup(t)
		e.Evaluate(time.Now(), "mon-1", "결제 API", 200, 10, true, nil, "")
		if len(*sent) != 2 || !(*sent)[1].Recovered {
			t.Fatalf("sent %+v, want a recovery", *sent)
		}
	})
	t.Run("goes on", func(t *testing.T) {
		e, sent := setup(t)
		if st := e.RepeatStateFor("mon-1"); st != nil {
			t.Errorf("repeat state before the first check = %+v, want none", st)
		}
		e.repeatDue(time.Now().Add(11 * time.Minute)) // before the first check: nothing to repeat yet
		e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
		e.repeatDue(time.Now().Add(11 * time.Minute))
		if len(*sent) != 3 || (*sent)[1].Note != NoteFirst || (*sent)[2].Note != "반복 1/6" {
			t.Fatalf("sent %+v, want the alert again and its first repeat", *sent)
		}
	})
	t.Run("goes on, acknowledged", func(t *testing.T) {
		e, sent := setup(t)
		incidents := database.NewIncidentRepository()
		open, _ := incidents.OpenForService("mon-1")
		if _, err := incidents.Acknowledge(open.ID, false, models.Acknowledgement{By: "김민준", At: time.Now(), Source: models.AckSourceScreen}); err != nil {
			t.Fatal(err)
		}
		e.Evaluate(time.Now(), "mon-1", "결제 API", 503, 10, false, nil, "")
		e.repeatDue(time.Now().Add(11 * time.Minute))
		if len(*sent) != 1 {
			t.Fatalf("acknowledged outage alerted again: %+v", *sent)
		}
		if err := incidents.Unacknowledge(open.ID, false); err != nil {
			t.Fatal(err)
		}
		e.Unacknowledged(open)
		e.repeatDue(time.Now().Add(11 * time.Minute))
		if len(*sent) != 2 || (*sent)[1].Note != "반복 1/6" || (*sent)[1].ServiceName == "" {
			t.Fatalf("withdrawn: %+v, want the repeats to go on", *sent)
		}
	})
}

// Records that no evaluator will follow do not stay open.
func TestRestart_ClosesWhatNothingFollows(t *testing.T) {
	saved := func(t *testing.T, ruleID, target string) {
		now := time.Now()
		if err := database.NewAlertRuleStateRepository().SaveState(&models.AlertRuleState{RuleID: ruleID, HostID: target, IsAlerting: true, LastAlertedAt: &now}); err != nil {
			t.Fatal(err)
		}
	}
	breach := func(t *testing.T, ruleID, target string) {
		if _, err := database.NewIncidentRepository().OpenBreach(ruleID, target, "x", "m", time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	memory := models.AlertRule{ID: "r", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricMemory, Operator: models.AlertOperatorGT, Threshold: 85}
	t.Run("nobody was told", func(t *testing.T) { // recorded during maintenance, or by v1.8.0's request rules
		maintenanceFixture(t)
		createRule(t, memory)
		breach(t, "r", "agent-a")
		closeUntracked(t, time.Now())
		if openBreaches(t) != 0 {
			t.Fatal("still open")
		}
	})
	t.Run("the rule is of another kind now", func(t *testing.T) {
		maintenanceFixture(t)
		createRule(t, memory)
		breach(t, "r", "agent-a")
		saved(t, "r", "agent-a")
		exec(t, `UPDATE alert_rules SET type = 'log', metric = 'log_level' WHERE id = 'r'`)
		closeUntracked(t, time.Now())
		if openBreaches(t) != 0 {
			t.Fatal("still open")
		}
	})
	for name, orphan := range map[string]string{
		"server disconnected": `UPDATE agents SET status = 'revoked' WHERE id = 'agent-a'`,
		"rule turned off":     `UPDATE alert_rules SET is_enabled = 0`,
	} {
		t.Run(name, func(t *testing.T) {
			maintenanceFixture(t)
			createRule(t, memory)
			createRule(t, models.AlertRule{ID: "req", Type: models.AlertRuleTypeRequest, AgentID: strPtr("agent-a"), Metric: models.AlertMetricErrorRate, Operator: models.AlertOperatorGT, Threshold: 5})
			for rule, target := range map[string]string{"r": "agent-a", "req": "-", "preset-no-report": "agent-a"} {
				breach(t, rule, target)
				saved(t, rule, target)
			}
			exec(t, orphan)
			closeUntracked(t, time.Now())
			NewRuleEvaluator(NewManager(), 5).closeOrphans(time.Now())
			NewRequestRuleEvaluator(NewManager()).EvaluateAll(time.Now())
			NewReportEvaluator(NewManager()).EvaluateAll(time.Now())
			if openBreaches(t) != 0 {
				t.Fatalf("%d still open", openBreaches(t))
			}
			states, _ := database.NewAlertRuleStateRepository().GetAll()
			for _, s := range states {
				if s.IsAlerting {
					t.Errorf("%s would be taken for alerting after the next restart", s.RuleID)
				}
			}
		})
	}
	t.Run("the container of a request rule is gone", func(t *testing.T) {
		maintenanceFixture(t)
		createRule(t, models.AlertRule{ID: "req", Type: models.AlertRuleTypeRequest, AgentID: strPtr("agent-a"), ServiceKey: strPtr("removed"), Metric: models.AlertMetricErrorRate, Operator: models.AlertOperatorGT, Threshold: 5})
		breach(t, "req", "-")
		saved(t, "req", "-")
		closeUntracked(t, time.Now())
		NewRequestRuleEvaluator(NewManager()).EvaluateAll(time.Now())
		if openBreaches(t) != 0 {
			t.Fatal("still open")
		}
	})
	t.Run("the Web stopped measuring its own host", func(t *testing.T) {
		maintenanceFixture(t)
		createRule(t, memory)
		exec(t, `INSERT INTO hosts (id, name) VALUES ('local', 'local')`)
		breach(t, "r", "local")
		saved(t, "r", "local")
		closeUntracked(t, time.Now())
		e := NewRuleEvaluator(NewManager(), 5)
		e.closeOrphans(time.Now())
		if openBreaches(t) != 1 {
			t.Fatal("closed while the host is still measured")
		}
		e.SetUnmeasured("local")
		e.closeOrphans(time.Now())
		if openBreaches(t) != 0 {
			t.Fatal("still open")
		}
	})
}
