package alerter

import (
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/dbstatus"
	"github.com/aiturn/everyup/internal/models"
)

// dbFixture is maintenanceFixture with a database on each server and only the db_attention rule on.
type dbFixture struct {
	t         *testing.T
	e         *DBEvaluator
	a, b      *models.DBStatus
	sent      []Notification
	now       time.Time
	open, end func()
	reads     int
}

var (
	blocked   = models.DBAttention{Reason: models.DBBlockedQueries, Value: 186, Limit: 30, Count: 2, Blocker: "batch"}
	crowded   = models.DBAttention{Reason: models.DBTooManyConnections, Value: 96, Limit: 100}
	silentDB  = models.DBAttention{Reason: models.DBCollectorSilent}
	cutOff    = models.DBAttention{Reason: models.DBUnreachable}
	blockedIs = "막힌 쿼리 2개, 3분째(막고 있는 사용자: batch)"
	wellAgain = "DB가 정상으로 돌아왔습니다"
)

func newDBFixture(t *testing.T) *dbFixture {
	f := &dbFixture{t: t, now: time.Now().Round(0)}
	f.open, f.end = maintenanceFixture(t)
	repo := database.NewDBInstanceRepository()
	var list [2]models.DBStatus
	for i, s := range []string{"a", "b"} {
		d := models.DBInstance{ID: "db-" + s, ServerID: "srv-" + s, Kind: dbstatus.MySQL, Name: "orders-" + s, CreatedAt: f.now, UpdatedAt: f.now}
		if err := repo.Create(&d); err != nil {
			t.Fatal(err)
		}
		list[i] = models.DBStatus{DBInstance: d, Status: models.DBCollecting, Now: &dbstatus.Trend{}}
	}
	f.a, f.b = &list[0], &list[1]
	exec(t, `UPDATE alert_rules SET is_enabled = (id = 'preset-db-attention')`)
	f.start()
	return f
}

func (f *dbFixture) start() {
	f.t.Helper()
	closeUntracked(f.t, f.now)
	f.e = NewDBEvaluator(NewManager())
	f.e.dispatch = func(n Notification, _ []string) { f.sent = append(f.sent, n) }
	f.e.statuses = func() ([]models.DBStatus, error) { f.reads++; return []models.DBStatus{*f.a, *f.b}, nil }
	f.e.EvaluateAll(f.now)
}

func (f *dbFixture) set(status string, reasons ...models.DBAttention) {
	f.a.Status, f.a.Attention = status, reasons
}

func (f *dbFixture) pass(d time.Duration) {
	for end := f.now.Add(d); f.now.Before(end); {
		f.now = f.now.Add(dbCheckInterval)
		f.e.EvaluateAll(f.now)
	}
}

func (f *dbFixture) want(what string, messages ...string) {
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

func TestDBAttention_OneAlertWhateverTheReasons(t *testing.T) {
	f := newDBFixture(t)
	f.set(models.DBCollecting, blocked)
	f.pass(90 * time.Second)
	f.set(models.DBCollecting)
	f.pass(time.Minute)
	f.want("a block that is soon over")

	f.set(models.DBCollecting, blocked, crowded)
	f.pass(2 * time.Minute)
	f.want("not yet 2 minutes")
	f.pass(dbCheckInterval)
	both := blockedIs + " · 접속 수 96개(한도 100개)"
	f.want("2 minutes", both)
	if n := f.sent[0]; n.AckID == "" || n.ServiceID != "db-a" || n.ServiceName != "orders-a" || n.Severity != "warning" {
		t.Errorf("alert = %+v", n)
	}
	if ruleFiringSince(t, "preset-db-attention") == nil {
		t.Error("the rules list does not show the rule firing")
	}
	f.set(models.DBCollecting, crowded)
	f.pass(time.Hour)
	f.set(models.DBStopped, cutOff)
	f.pass(time.Hour)
	f.want("other reasons", both)

	f.set(models.DBCollecting)
	f.pass(dbCheckInterval)
	f.want("the values have only just come back", both)
	f.pass(dbSettled)
	f.want("nothing wrong", both, wellAgain)
	if n := f.sent[1]; !n.Recovered || n.AckID != f.sent[0].AckID || n.StartedAt.IsZero() || openBreaches(t) != 0 || ruleFiringSince(t, "preset-db-attention") != nil {
		t.Errorf("recovery %+v, open breaches %d", n, openBreaches(t))
	}
}

// Nothing is known while the collector is silent, nor right after a start of the Web.
func TestDBAttention_SilenceIsNoRecovery(t *testing.T) {
	f := newDBFixture(t)
	f.set(models.DBStopped, silentDB)
	f.pass(time.Hour)
	f.want("silent collector")

	f.set(models.DBCollecting, blocked)
	f.pass(3 * time.Minute)
	f.want("blocked", blockedIs)
	f.set(models.DBStopped, silentDB)
	f.pass(time.Hour)
	f.set(models.DBCollecting) // the values arrive before the block
	f.pass(time.Minute)
	f.set(models.DBCollecting, blocked)
	f.pass(time.Minute)
	f.want("still blocked after the silence", blockedIs)

	f.set(models.DBCollecting)
	f.start()
	f.pass(time.Minute)
	f.set(models.DBCollecting, blocked)
	f.pass(10 * time.Minute)
	f.want("still blocked after a restart", blockedIs)
	if openBreaches(t) != 1 {
		t.Errorf("open breaches %d", openBreaches(t))
	}
	f.set(models.DBCollecting)
	f.pass(dbCheckInterval)
	f.want("over", blockedIs, wellAgain)
}

func TestDBAttention_TargetsAndRemoval(t *testing.T) {
	f := newDBFixture(t)
	for _, c := range []struct {
		name, set string
		alerts    int
	}{{"one server", `agent_id = 'srv-b'`, 0}, {"one database", `agent_id = NULL, service_id = 'db-a'`, 1}} {
		exec(t, `UPDATE alert_rules SET `+c.set+` WHERE id = 'preset-db-attention'`)
		f.set(models.DBCollecting, blocked)
		f.pass(3 * time.Minute)
		if len(f.sent) != c.alerts {
			t.Fatalf("%s: sent %+v", c.name, f.sent)
		}
	}
	// Its rule goes with it, and with the rule the outage.
	if err := database.NewDBInstanceRepository().Delete(t.Context(), "db-a"); err != nil {
		t.Fatal(err)
	}
	if rule, err := database.NewAlertRuleRepository().GetByID("preset-db-attention"); err != nil || rule != nil {
		t.Errorf("rule %v, %v", rule, err)
	}
	reads := f.reads
	f.pass(time.Hour)
	if f.reads != reads || len(f.e.alerting) != 0 || openBreaches(t) != 0 {
		t.Errorf("%d reads without a rule, alerting %v, open breaches %d", f.reads-reads, f.e.alerting, openBreaches(t))
	}
	f.want("removed", blockedIs)
}

func TestDBAttention_Maintenance(t *testing.T) {
	f := newDBFixture(t)
	f.open()
	f.set(models.DBCollecting, blocked)
	f.pass(10 * time.Minute)
	f.want("inside the window")
	if openBreaches(t) != 1 {
		t.Errorf("the outage is not recorded: %d", openBreaches(t))
	}
	f.end()
	f.pass(time.Minute)
	f.want("the time starts over")
	f.pass(2 * time.Minute)
	f.want("still there after the window", blockedIs)

	f.open()
	f.set(models.DBCollecting)
	f.pass(10 * time.Minute)
	f.end()
	f.pass(time.Minute)
	f.want("over during the window", blockedIs, wellAgain)
}

func TestDBAttention_RepeatsUntilAcknowledged(t *testing.T) {
	f := newDBFixture(t)
	exec(t, `UPDATE alert_rules SET repeat_interval = 600, repeat_max = 3`)
	f.set(models.DBCollecting, blocked)
	f.pass(3 * time.Minute)
	f.set(models.DBCollecting, crowded)
	f.pass(10 * time.Minute)
	crowdedIs := "접속 수 96개(한도 100개)"
	f.want("first repeat", blockedIs, crowdedIs+"\n반복 알림 1/3, 아직 확인한 사람 없음")
	if f.sent[0].Note != NoteFirst || f.sent[1].Note != "반복 1/3" || f.sent[1].kind() != KindRepeat {
		t.Errorf("notes %q, %q", f.sent[0].Note, f.sent[1].Note)
	}
	id, _, _ := ParseAckLinkID(f.sent[0].AckID)
	repo := database.NewIncidentRepository()
	if _, err := repo.Acknowledge(id, true, models.Acknowledgement{By: "admin", At: f.now, Source: models.AckSourceScreen}); err != nil {
		t.Fatal(err)
	}
	f.pass(time.Hour)
	if len(f.sent) != 2 {
		t.Fatalf("repeated after the acknowledgement: %+v", f.sent[2:])
	}
	if err := repo.Unacknowledge(id, true); err != nil {
		t.Fatal(err)
	}
	f.pass(time.Hour)
	if len(f.sent) != 4 || f.sent[3].Note != "반복 3/3, 최대 횟수 도달" {
		t.Fatalf("after withdrawing: %+v", f.sent[2:])
	}
	f.set(models.DBCollecting)
	f.pass(time.Minute)
	if n := f.sent[len(f.sent)-1]; n.Message != wellAgain {
		t.Errorf("recovery %+v", n)
	}
}

func TestDBAttention_MessageAndLink(t *testing.T) {
	newDBFixture(t)
	t.Setenv("EVERYUP_PUBLIC_URL", "https://up.example")
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { t.Setenv("EVERYUP_PUBLIC_URL", ""); config.Load("") })
	start := time.Date(2027, 1, 1, 3, 4, 5, 0, time.UTC)
	n := withServer(Notification{AlertType: AlertTypeResource, Metric: "db_attention", ServiceID: "db-a", ServiceName: "orders-a", Severity: "warning", AckID: "b-5", Message: blockedIs, Time: start})
	if got := plainTitle(n); got != "[경고] srv-a / orders-a" {
		t.Errorf("title %q", got)
	}
	link := "https://up.example/servers/srv-a/databases?db=db-a&at=2027-01-01T03%3A04%3A05Z"
	if got := targetLink(n); got != link {
		t.Errorf("link %q", got)
	}
	n.Recovered, n.StartedAt, n.Time = true, start, start.Add(48*time.Hour)
	if got := targetLink(n); got != link {
		t.Errorf("link of the recovery %q", got)
	}
	rule := models.AlertRule{Message: "{host_name} {db_name} {duration}: {reason}", Duration: 2}
	if got := dbMessage(rule, models.DBStatus{DBInstance: models.DBInstance{ID: "db-a", Name: "orders-a"}}, []models.DBAttention{{Reason: models.DBReplicationLag, Value: 125}, {Reason: models.DBReplicationStopped}}); got != "srv-a orders-a 2: 복제 지연 2분 · 복제가 중단됨" {
		t.Errorf("message %q", got)
	}
	if strings.Contains(dbSentence([]models.DBAttention{{Reason: models.DBBlockedQueries, Count: 1, Value: 40}}), "사용자") {
		t.Error("names a user that is not known")
	}
}
