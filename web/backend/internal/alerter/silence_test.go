package alerter

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
	"github.com/google/uuid"
)

// maintenanceFixture is two servers with one target of every kind on each ("-a" on srv-a, "-b" on srv-b),
// and a window that can be opened on srv-a. end is 지금 끝내기: a one-time window (the default) then is stored
// exactly like one that ended on time; a weekly one also leaves the window its next runs come from.
func maintenanceFixture(t *testing.T, repeat ...string) (open, end func()) {
	t.Helper()
	if err := database.Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	now := time.Now()
	for _, s := range []string{"a", "b"} {
		if err := database.NewServerRepository().Create(&models.Server{ID: "srv-" + s, Name: "srv-" + s}); err != nil {
			t.Fatal(err)
		}
		if err := database.NewAgentRepository().UpsertAgent(models.Agent{ID: "agent-" + s, Name: "agent-" + s, LastSeenAt: now}); err != nil {
			t.Fatal(err)
		}
		exec(t, `UPDATE agents SET server_id = ? WHERE id = ?`, "srv-"+s, "agent-"+s)
		exec(t, `INSERT INTO services (id, name, type, server_id) VALUES (?, ?, 'http', ?)`, "mon-"+s, "mon-"+s, "srv-"+s)
		exec(t, `INSERT INTO observed_services (id, name, server_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, "app-"+s, "app-"+s, "srv-"+s, now, now)
		exec(t, `INSERT INTO hosts (id, name, type, ip, collector_type, server_id) VALUES (?, ?, 'remote', '', 'otel-collector', ?)`, "host-"+s, "host-"+s, "srv-"+s)
	}
	repo := database.NewMaintenanceRepository()
	var id string
	return func() {
			start, stop := time.Now().Add(-time.Minute), time.Now().Add(time.Hour)
			id = uuid.NewString()
			w := models.MaintenanceWindow{ID: id, Name: "w", ServerIDs: []string{"srv-a"}, Repeat: models.MaintenanceRepeatOnce,
				StartsAt: &start, EndsAt: &stop, Timezone: "UTC", SuppressAlerts: true, CreatedAt: start, UpdatedAt: start}
			if len(repeat) > 0 && repeat[0] == models.MaintenanceRepeatWeekly {
				w.Repeat, w.StartsAt, w.EndsAt, w.Weekdays = repeat[0], nil, nil, []int{0, 1, 2, 3, 4, 5, 6}
				w.StartTime, w.EndTime = start.UTC().Format("15:04"), stop.UTC().Format("15:04")
			}
			if err := repo.Create(&w); err != nil {
				t.Fatal(err)
			}
		}, func() {
			w, err := repo.Get(id)
			if err != nil || w == nil {
				t.Fatal(w, err)
			}
			ended, next, ok := w.End(time.Now(), uuid.NewString())
			if !ok {
				t.Fatal("no run to end")
			}
			if err := repo.Replace(&ended, next); err != nil {
				t.Fatal(err)
			}
		}
}

// A window on a server silences every kind of target on it, whatever ID the alert carries, and nothing on
// another server. A window on one monitor silences that monitor only.
func TestSilencedAt_CoversEveryTargetOfTheServer(t *testing.T) {
	open, end := maintenanceFixture(t)
	targets := func(s string) []string {
		return []string{"mon-" + s, "app-" + s, "host-" + s, "agent-" + s, "agent-" + s + "/compose:web", "agent-" + s + ":web/api"}
	}
	open()
	for _, id := range targets("a") {
		if !silencedAt(id, time.Now()) {
			t.Errorf("%s is not silenced by its server's window", id)
		}
	}
	for _, id := range append(targets("b"), "", "unknown") {
		if silencedAt(id, time.Now()) {
			t.Errorf("%s is silenced by another server's window", id)
		}
	}
	end()

	start, stop := time.Now().Add(-time.Minute), time.Now().Add(time.Hour)
	if err := database.NewMaintenanceRepository().Create(&models.MaintenanceWindow{ID: "m", Name: "m", MonitorIDs: []string{"mon-a"},
		Repeat: models.MaintenanceRepeatOnce, StartsAt: &start, EndsAt: &stop, Timezone: "UTC", SuppressAlerts: true, CreatedAt: start, UpdatedAt: start}); err != nil {
		t.Fatal(err)
	}
	for _, id := range targets("a") {
		if got, want := silencedAt(id, time.Now()), id == "mon-a"; got != want {
			t.Errorf("monitor window: silenced(%s) = %v, want %v", id, got, want)
		}
	}
}

// Event alerts (log, API status, metric value) stay silent on the server in maintenance only, and an
// event silenced in the window does not start the cooldown that would hide it afterwards.
func TestManager_EventAlertsDuringMaintenance(t *testing.T) {
	open, end := maintenanceFixture(t)
	hook := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	t.Cleanup(hook.Close)
	netguard.AllowPrivate = true
	t.Cleanup(func() { netguard.AllowPrivate = false })
	exec(t, `INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('ch', 'hook', 'webhook', ?, 1)`, `{"url":"`+hook.URL+`"}`)
	createRule(t, models.AlertRule{ID: "all", Type: models.AlertRuleTypeLog, Metric: models.AlertMetricLogLevel, Operator: models.AlertOperatorGTE})
	m := NewManager()
	rule := models.AlertRule{ID: "all", Operator: models.AlertOperatorGTE, Severity: models.AlertSeverityWarning}
	fire := map[string]func(string){
		"log rule":   func(s string) { m.DispatchLogAlertForRule(rule, "app-"+s, "", s, "error", "boom", nil) },
		"api status": func(s string) { m.DispatchApiRequestAlertForRule(rule, "", "agent-"+s, s, "GET", "/", 500, 1) },
		"metric":     func(s string) { m.DispatchOtelMetricAlertForRule(rule, "app-"+s, "", s, "queue", "{}", 9) },
	}
	sent := func(s string) (n int) {
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM notification_history WHERE service_name = ?`, s).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for name, f := range fire {
		exec(t, `DELETE FROM notification_history`)
		open()
		f("a")
		f("b")
		eventually(t, name+": the other server's alert", func() bool { return sent("b") == 1 })
		time.Sleep(20 * time.Millisecond)
		if n := sent("a"); n != 0 {
			t.Errorf("%s: %d alerts during maintenance", name, n)
		}
		end()
		f("a")
		eventually(t, name+": the same problem right after the window", func() bool { return sent("a") == 1 })
	}
}

// Rules that recover, one state machine per kind. Each case drives the kind's evaluator with a failing
// (true) or passing (false) sample for server a, and once for server b under the same rule.
func TestRules_ThroughMaintenance(t *testing.T) {
	type rig struct {
		judge    func(s string, bad bool)
		sent     *[]Notification
		breaches bool // the kind records its outages in alert_breaches
	}
	kinds := map[string]func(t *testing.T) rig{
		"uptime": func(t *testing.T) rig {
			createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400})
			var sent []Notification
			e := NewServiceRuleEvaluator(NewManager())
			e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
			return rig{judge: func(s string, bad bool) {
				e.Evaluate(time.Now(), "mon-"+s, s, map[bool]int{true: 503, false: 200}[bad], 1, !bad, nil, "")
			}, sent: &sent}
		},
		"container": func(t *testing.T) rig {
			createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400})
			var sent []Notification
			e := NewServiceRuleEvaluator(NewManager())
			e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
			return rig{judge: func(s string, bad bool) { e.EvaluateAgent("agent-"+s, "compose:web", s, !bad, 0, 0, "") }, sent: &sent}
		},
		"resource": func(t *testing.T) rig {
			createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricCPU, Operator: models.AlertOperatorGT, Threshold: 90, Cooldown: 86400})
			exec(t, `UPDATE alert_rules SET duration = 0`) // one report decides, like the other kinds
			sent := make(chan Notification, 10)
			var got []Notification
			e := NewRuleEvaluator(NewManager(), 60)
			e.dispatch = func(n Notification, _ []string) { sent <- n }
			return rig{judge: func(s string, bad bool) {
				e.EvaluateAgent("host-"+s, s, &models.SystemMetric{CPUUsage: map[bool]float64{true: 99, false: 5}[bad]})
				select {
				case n := <-sent:
					got = append(got, n)
				case <-time.After(30 * time.Millisecond):
				}
			}, sent: &got, breaches: true}
		},
		"request": func(t *testing.T) rig {
			for _, s := range []string{"a", "b"} {
				createRule(t, models.AlertRule{ID: "r-" + s, Type: models.AlertRuleTypeRequest, ServiceID: strPtr("app-" + s), Metric: models.AlertMetricErrorRate,
					Operator: models.AlertOperatorGT, Threshold: 5, Cooldown: 86400})
			}
			var sent []Notification
			e := NewRequestRuleEvaluator(NewManager())
			e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
			seq := 0
			return rig{judge: func(s string, bad bool) {
				exec(t, `DELETE FROM api_requests`)
				var rows []models.ApiRequest
				for i := 0; i < minWindowRequests; i++ {
					seq++
					rows = append(rows, models.ApiRequest{ServiceID: "app-" + s, ServiceName: s, RequestID: strconv.Itoa(seq), Method: "GET", Path: "/", PathTemplate: "/",
						StatusCode: map[bool]int{true: 500, false: 200}[bad], IsError: bad, CreatedAt: time.Now().UTC()})
				}
				if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
					t.Fatal(err)
				}
				e.EvaluateAll(time.Now())
			}, sent: &sent, breaches: true}
		},
	}
	openBreaches := func() (n int) {
		database.DB.QueryRow(`SELECT COUNT(*) FROM alert_breaches WHERE resolved_at IS NULL`).Scan(&n)
		return n
	}

	for name, build := range kinds {
		run := func(scenario string, f func(t *testing.T, r rig, open, end func(), want func(what string, recovered ...bool))) {
			for _, repeat := range []string{models.MaintenanceRepeatOnce, models.MaintenanceRepeatWeekly} {
				t.Run(name+"/"+scenario+"/"+repeat, func(t *testing.T) {
					open, end := maintenanceFixture(t, repeat)
					r := build(t)
					f(t, r, open, end, func(what string, recovered ...bool) {
						t.Helper()
						if len(*r.sent) != len(recovered) {
							t.Fatalf("%s: %d sends, want %d: %+v", what, len(*r.sent), len(recovered), *r.sent)
						}
						for i, n := range *r.sent {
							if n.Recovered != recovered[i] {
								t.Fatalf("%s: send %d recovered = %v", what, i, n.Recovered)
							}
						}
					})
				})
			}
		}
		const down, up = false, true

		run("other servers still alert", func(t *testing.T, r rig, open, _ func(), want func(string, ...bool)) {
			open()
			r.judge("a", true)
			want("server in maintenance")
			r.judge("b", true)
			want("other server", down)
			r.judge("b", false)
			want("other server", down, up)
		})
		run("starts and recovers inside", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			open()
			r.judge("a", true)
			if n := openBreaches(); r.breaches && n != 1 {
				t.Fatalf("outage record during maintenance = %d, want 1", n)
			}
			r.judge("a", false)
			if n := openBreaches(); n != 0 {
				t.Fatalf("outage record still open after its recovery: %d", n)
			}
			end()
			r.judge("a", false)
			want("nobody was told, nobody hears of a recovery")
		})
		run("starts inside and lasts", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			open()
			r.judge("a", true)
			r.judge("a", true)
			want("inside")
			end()
			r.judge("a", true)
			want("after the window", down)
			r.judge("a", true)
			want("alerts once", down)
			r.judge("a", false)
			want("recovery", down, up)
			if n := openBreaches(); n != 0 {
				t.Fatalf("outage record still open: %d", n)
			}
		})
		run("starts inside, gone at the end", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			open()
			r.judge("a", true)
			end()
			r.judge("a", false)
			want("silent")
			if n := openBreaches(); n != 0 {
				t.Fatalf("outage record still open: %d", n)
			}
		})
		run("alerted before and lasts", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			r.judge("a", true)
			want("before", down)
			open()
			r.judge("a", true)
			want("inside", down)
			end()
			r.judge("a", true)
			want("still there after the window", down, down)
			r.judge("a", true)
			want("once", down, down)
			r.judge("a", false)
			want("recovery", down, down, up)
		})
		run("alerted before, recovers inside", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			r.judge("a", true)
			open()
			r.judge("a", false)
			want("inside", down)
			if n := openBreaches(); n != 0 {
				t.Fatalf("outage record still open: %d", n)
			}
			end()
			r.judge("a", false)
			want("recovery waits for the end", down, up)
		})
		run("alerted before, recovers inside, fails again after", func(t *testing.T, r rig, open, end func(), want func(string, ...bool)) {
			r.judge("a", true)
			open()
			r.judge("a", false)
			end()
			r.judge("a", true)
			want("the new outage", down, down)
		})
	}
}

// Someone is on an outage they acknowledged before the window: it does not alert again after it.
func TestAcknowledgedOutageStaysQuietAfterMaintenance(t *testing.T) {
	open, end := maintenanceFixture(t)
	createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400})
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	incidents := database.NewIncidentRepository()
	if err := incidents.Create(&models.Incident{ServiceID: "mon-a", Type: models.IncidentTypeDown, StartedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	fail := func() { e.Evaluate(time.Now(), "mon-a", "a", 503, 1, false, nil, "") }
	fail()
	outage, _ := incidents.OpenForService("mon-a")
	if _, err := incidents.Acknowledge(outage.ID, false, models.Acknowledgement{By: "김민준", At: time.Now(), Source: models.AckSourceScreen}); err != nil {
		t.Fatal(err)
	}
	open()
	fail()
	end()
	fail()
	if len(sent) != 1 {
		t.Fatalf("acknowledged outage alerted again: %+v", sent)
	}
}

// A repeat that came due inside the window ends the repeats; the outage alerts again after it and its
// repeats start over, even when the monitor's interval is longer than the window.
func TestRepeatsStartOverAfterMaintenance(t *testing.T) {
	open, end := maintenanceFixture(t)
	createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeService, Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400,
		RepeatInterval: 600, RepeatMax: 6})
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	e.Evaluate(time.Now(), "mon-a", "a", 503, 1, false, nil, "")
	first := e.firings["r:mon-a"].since
	open()
	e.repeatDue(time.Now().Add(11 * time.Minute))
	end()
	e.Evaluate(time.Now(), "mon-a", "a", 503, 1, false, nil, "")
	if len(sent) != 2 || sent[1].Note != NoteFirst {
		t.Fatalf("after the window: %+v", sent)
	}
	if !e.firings["r:mon-a"].since.Equal(first) {
		t.Fatal("the rules list forgot when the outage was first alerted")
	}
	e.repeatDue(time.Now().Add(11 * time.Minute))
	if len(sent) != 3 || sent[2].Note != "반복 1/6" {
		t.Fatalf("repeat after the window: %+v", sent)
	}
}

// Requests that failed during maintenance are still inside the rule's window when it ends. They must not
// alert; failures after the window must.
func TestRequestRuleIgnoresRequestsFromMaintenance(t *testing.T) {
	for _, how := range []string{"on time", models.MaintenanceRepeatOnce, models.MaintenanceRepeatWeekly} {
		t.Run(how, func(t *testing.T) { requestRuleAfterMaintenance(t, how) })
	}
}

func requestRuleAfterMaintenance(t *testing.T, how string) {
	maintenanceFixture(t)
	createRule(t, models.AlertRule{ID: "r", Type: models.AlertRuleTypeRequest, ServiceID: strPtr("app-a"), Metric: models.AlertMetricErrorRate,
		Operator: models.AlertOperatorGT, Threshold: 5, Cooldown: 600})
	exec(t, `UPDATE alert_rules SET duration = 10`)
	now := time.Now()
	start, stop := now.Add(-30*time.Minute), now.Add(-2*time.Minute)
	w := models.MaintenanceWindow{ID: "w", Name: "w", ServerIDs: []string{"srv-a"}, Repeat: models.MaintenanceRepeatOnce,
		StartsAt: &start, EndsAt: &stop, Timezone: "UTC", SuppressAlerts: true, CreatedAt: start, UpdatedAt: start}
	var next *models.MaintenanceWindow
	if how != "on time" { // planned for another hour, ended by hand at the same moment
		planned := now.Add(time.Hour)
		w.EndsAt = &planned
		if how == models.MaintenanceRepeatWeekly {
			w.Repeat, w.StartsAt, w.EndsAt, w.Weekdays = how, nil, nil, []int{0, 1, 2, 3, 4, 5, 6}
			w.StartTime, w.EndTime = start.UTC().Format("15:04"), planned.UTC().Format("15:04")
		}
		w, next, _ = w.End(stop, "next")
	}
	repo := database.NewMaintenanceRepository()
	if err := repo.Create(&w); err != nil {
		t.Fatal(err)
	}
	if next != nil {
		if err := repo.Create(next); err != nil {
			t.Fatal(err)
		}
	}
	seq := 0
	add := func(at time.Time, status int) {
		var rows []models.ApiRequest
		for i := 0; i < 30; i++ {
			seq++
			rows = append(rows, models.ApiRequest{ServiceID: "app-a", ServiceName: "a", RequestID: strconv.Itoa(seq), Method: "GET", Path: "/", PathTemplate: "/",
				StatusCode: status, IsError: status >= 500, CreatedAt: at.UTC()})
		}
		if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
			t.Fatal(err)
		}
	}
	var sent []Notification
	e := NewRequestRuleEvaluator(NewManager())
	e.dispatch = func(n Notification, _ []string) { sent = append(sent, n) }
	add(now.Add(-5*time.Minute), 500)
	add(now.Add(-time.Minute), 200)
	e.EvaluateAll(now)
	if len(sent) != 0 {
		t.Fatalf("alerted for requests that failed in maintenance: %+v", sent)
	}
	add(now.Add(-30*time.Second), 500)
	e.EvaluateAll(now)
	if len(sent) != 1 {
		t.Fatalf("failures after the window: %d sends", len(sent))
	}
}
