package databases

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/webclient"
	"github.com/go-sql-driver/mysql"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"github.com/sijms/go-ora/v2/network"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/pmetric"
)

type fakeDocker struct {
	containers map[string]discovery.DatabaseContainer
	own        []discovery.Endpoint
	refuse     error
	calls      []string
}

func (f *fakeDocker) ContainersByKey(_ context.Context, keys map[string]bool) (map[string]discovery.DatabaseContainer, error) {
	out := map[string]discovery.DatabaseContainer{}
	for key, c := range f.containers {
		if keys[key] {
			out[key] = c
		}
	}
	return out, nil
}

func (f *fakeDocker) Self(context.Context) (discovery.Self, error) {
	return discovery.Self{ID: "collector", Networks: slices.Clone(f.own)}, nil
}

func (f *fakeDocker) JoinNetwork(_ context.Context, _ string, n discovery.Endpoint) error {
	f.calls = append(f.calls, "join "+n.NetworkID)
	if f.refuse != nil {
		return f.refuse
	}
	n.Joined, n.Prefix = true, netip.MustParsePrefix("127.0.0.0/24")
	f.own = append(f.own, n)
	return nil
}

func (f *fakeDocker) LeaveNetwork(_ context.Context, _, id string) error {
	f.calls = append(f.calls, "leave "+id)
	f.own = slices.DeleteFunc(f.own, func(e discovery.Endpoint) bool { return e.NetworkID == id })
	return nil
}

func (f *fakeDocker) WatchContainers(ctx context.Context, _ func(), _ func(discovery.ContainerEvent), _ ...string) error {
	<-ctx.Done()
	return ctx.Err()
}

func (f *fakeDocker) did(t *testing.T, want ...string) {
	t.Helper()
	if !slices.Equal(f.calls, want) {
		t.Errorf("networks: %v, want %v", f.calls, want)
	}
	f.calls = nil
}

type fakeWeb struct{ err error }

func (f fakeWeb) SendDatabase(context.Context, string, string, []byte) error { return f.err }

// container is one in a network of its own. Nothing listens at its address, so it stays unreachable.
func container(id, network string) discovery.DatabaseContainer {
	return discovery.DatabaseContainer{ID: id, Name: id, Running: true, Networks: []discovery.Endpoint{{NetworkID: network, NetworkName: network, IP: "127.0.0.1"}}}
}

func testManager(t *testing.T, webURL string, docker *fakeDocker, list ...Database) *Manager {
	t.Helper()
	m := NewManager(docker, fakeWeb{}, webURL, t.TempDir())
	for _, d := range list {
		m.list[d.ID] = newReading(d)
	}
	if err := m.save(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, r := range m.list {
			r.stop()
		}
	})
	return m
}

func (m *Manager) step(t *testing.T) {
	t.Helper()
	if err := m.reconcile(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func (m *Manager) problem(id string) string {
	for _, p := range m.Problems() {
		if p.ID == id {
			return p.Problem
		}
	}
	return "not connected"
}

func TestNetworksFollowTheDatabases(t *testing.T) {
	docker := &fakeDocker{containers: map[string]discovery.DatabaseContainer{"shop:db": container("one", "shop"), "shop:cache": container("two", "shop")},
		own: []discovery.Endpoint{{NetworkID: "everyup-monitoring"}}}
	m := testManager(t, "http://127.0.0.1:1", docker,
		Database{ID: "a", Kind: redisKind, Container: "shop:db"}, Database{ID: "b", Kind: redisKind, Container: "shop:cache"})
	m.step(t)
	docker.did(t, "join shop")
	m.step(t)
	docker.did(t)

	// The signal comes before the end: out of the network by then, but only when nothing else in it is read.
	m.stopping["one"] = time.Now()
	m.step(t)
	docker.did(t)
	if got := m.problem("a"); got != ProblemStopped {
		t.Errorf("problem %q", got)
	}
	m.stopping["two"] = time.Now()
	m.step(t)
	docker.did(t, "leave shop")

	// Made anew, with another network.
	docker.containers["shop:db"] = container("three", "shop2")
	m.step(t)
	docker.did(t, "join shop2")
	if got := m.problem("a"); got == ProblemStopped {
		t.Errorf("problem %q after it came back", got)
	}

	// The Collector made anew is in no network of the kind, and one that the user gave it is never left.
	docker.own = []discovery.Endpoint{{NetworkID: "shop2"}}
	m.step(t)
	docker.did(t)

	m.Keep([]string{})
	if got := len(m.Problems()); got != 0 {
		t.Errorf("%d databases after Web deleted them", got)
	}
	if data, _ := os.ReadFile(m.path); string(data) != "[]" {
		t.Errorf("file: %s", data)
	}
	m.step(t)
	docker.did(t)
}

func TestNetworkProblems(t *testing.T) {
	d := Database{ID: "a", Kind: redisKind, Container: "shop:db"}
	docker := &fakeDocker{containers: map[string]discovery.DatabaseContainer{"shop:db": container("one", "shop")}, refuse: &discovery.DeniedError{Status: 403}}
	m := testManager(t, "http://127.0.0.1:1", docker, d)
	m.step(t)
	if got := m.problem("a"); got != ProblemDenied {
		t.Errorf("socket proxy: %q", got)
	}
	docker.refuse = errors.New("no free address")
	m.step(t)
	if got := m.problem("a"); got != ProblemNetwork {
		t.Errorf("Docker refused: %q", got)
	}
	docker.containers["shop:db"] = discovery.DatabaseContainer{ID: "one", Running: true, HostNetwork: true}
	m.step(t)
	if got := m.problem("a"); got != ProblemNetwork {
		t.Errorf("host network: %q", got)
	}

	// A container in the database's network has the name of Web: the API key must not go there.
	docker = &fakeDocker{containers: map[string]discovery.DatabaseContainer{"shop:db": container("one", "shop")}}
	m = testManager(t, "http://localhost:1", docker, d)
	m.step(t)
	docker.did(t, "join shop", "leave shop")
	m.step(t)
	docker.did(t) // not again and again
	if got := m.problem("a"); got != ProblemNetwork {
		t.Errorf("hidden Web: %q", got)
	}
}

func TestPasswordFile(t *testing.T) {
	docker := &fakeDocker{}
	m := testManager(t, "http://127.0.0.1:1", docker, Database{ID: "a", Kind: mysqlKind, Container: "shop:db", User: "everyup_a", Password: "secret"})
	info, err := os.Stat(m.path)
	if err != nil || runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v, %v", info.Mode(), err)
	}
	if files, _ := filepath.Glob(filepath.Join(filepath.Dir(m.path), "*")); len(files) != 1 {
		t.Errorf("left behind: %v", files)
	}
	again := NewManager(docker, fakeWeb{}, "", filepath.Dir(m.path))
	if err := again.load(); err != nil || again.list["a"].Password != "secret" {
		t.Errorf("loaded %+v, %v", again.list, err)
	}
}

func TestConnect(t *testing.T) {
	docker := &fakeDocker{containers: map[string]discovery.DatabaseContainer{"shop:db": container("one", "shop")}}
	m := testManager(t, "http://127.0.0.1:1", docker, Database{ID: "a", Kind: redisKind, Container: "other:db"})
	connect := func(kind, key, want string) {
		t.Helper()
		if got := m.obey(t.Context(), order{"connect", Database{ID: "new", Kind: kind, Container: key}}); got.Code != 1 || !strings.Contains(got.Text, want) {
			t.Errorf("%s %s: %+v, want %q", kind, key, got, want)
		}
	}
	connect("db2", "shop:db", "cannot read this kind")
	connect("mysql", "other:db", "connected to EveryUp already, as a")
	connect("mysql", "shop:gone", "is not running")
	m.web = fakeWeb{&webclient.StatusError{Code: http.StatusForbidden}}
	connect("mysql", "shop:db", "added to another server")
	m.web = fakeWeb{}
	docker.did(t)
	if listener, err := net.Listen("tcp", "127.0.0.1:3306"); err == nil { // free: nothing answers
		listener.Close()
		connect("mysql", "shop:db", "Nothing answers at port 3306")
		docker.did(t, "join shop")
		// What was entered for a try is left again.
		m.step(t)
		docker.did(t, "leave shop")
	}
	if len(m.list) != 1 || len(m.trying) != 0 {
		t.Errorf("after the failures: %v %v", m.list, m.trying)
	}
}

func TestProblemOf(t *testing.T) {
	for want, list := range map[string][]error{
		ProblemPassword: {&mysql.MySQLError{Number: 1045}, &pq.Error{Code: "28P01"}, redisError("WRONGPASS invalid username-password pair or user is disabled."), redisError("NOAUTH Authentication required."),
			errors.New("login error: Login failed for user 'everyup'."), &network.OracleError{ErrCode: 1017}, httpError(401), mongo.CommandError{Code: 13, Message: "Command serverStatus requires authentication"},
			errors.New("connection() error occurred during connection handshake: auth error: unable to authenticate using mechanism: (AuthenticationFailed) Authentication failed.")},
		ProblemPermission: {&mysql.MySQLError{Number: 1130}, &pq.Error{Code: "42501"}, &pq.Error{Code: "28000", Message: `no pg_hba.conf entry for host "10.0.0.1"`}, redisError("NOPERM this user has no permissions"),
			&network.OracleError{ErrCode: 942}, httpError(403), mongo.CommandError{Code: 13, Message: "not authorized on admin to execute command"}},
		ProblemUnreachable: {&net.OpError{Op: "dial", Err: errors.New("connection refused")}, &pq.Error{Code: "57P03"}, redisError("LOADING Redis is loading the dataset in memory"), context.DeadlineExceeded,
			&network.OracleError{ErrCode: 1033}, httpError(503)},
		ProblemOther: {&mysql.MySQLError{Number: 1064}},
	} {
		for _, err := range list {
			if got := problemOf(err); got != want {
				t.Errorf("%v: %s, want %s", err, got, want)
			}
		}
	}
}

type redisError string

func (e redisError) Error() string { return string(e) }
func (redisError) RedisError()     {}

var _ redis.Error = redisError("")

// The settings are the receivers' own names, which a new version may change.
func TestReceiversTakeTheSettings(t *testing.T) {
	for kind := range labels {
		stop, err := startReceiver(t.Context(), kind, receiverSettings(Database{User: "everyup", Password: "secret", Service: "SHOP"}, facts{kind: kind, stats: true}, "127.0.0.1", 1),
			output{func(pmetric.Metrics) {}, func(plog.Logs) {}}, func(string) {})
		if err != nil {
			t.Errorf("%s: %v", kind, err)
			continue
		}
		stop()
	}
}

// Plans and comments have the values of a query in them, whatever the database replaced in the query itself.
func TestValuesStayOnTheServer(t *testing.T) {
	logs := plog.NewLogs()
	record := logs.ResourceLogs().AppendEmpty().ScopeLogs().AppendEmpty().LogRecords().AppendEmpty()
	record.Attributes().PutStr("db.query.text", "SELECT * FROM t_user WHERE email = ?")
	for _, name := range []string{"mysql.query_plan", "postgresql.query_plan", "sqlserver.query_plan", "oracledb.query_plan", "mongodb.explain_plan.text"} {
		record.Attributes().PutStr(name, "FILTER(email = 'planted@example.com')")
	}
	record.Attributes().PutEmptySlice("mongodb.operation.comment").AppendEmpty().SetStr("planted@example.com")
	clean(logs, "run", "everyup")
	sent, err := (&plog.JSONMarshaler{}).MarshalLogs(logs)
	if err != nil || strings.Contains(string(sent), "planted") || !strings.Contains(string(sent), "t_user") {
		t.Errorf("%v: %s", err, sent)
	}
}

// Elasticsearch speaks HTTPS with a certificate of its own, or HTTP.
func TestElasticsearchAnswers(t *testing.T) {
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if user, password, _ := r.BasicAuth(); user != "everyup" || password != "secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"version": {"number": "9.2.3"}}`))
	})
	for encrypted, server := range map[bool]*httptest.Server{false: httptest.NewServer(handler), true: httptest.NewTLSServer(handler)} {
		defer server.Close()
		address := server.Listener.Addr().String()
		version, over, err := askElastic(Database{User: "everyup", Password: "secret"}, address)(t.Context())
		if version != "9.2.3" || over != encrypted || err != nil {
			t.Errorf("encrypted %t: %q %t %v", encrypted, version, over, err)
		}
		if _, _, err := askElastic(Database{}, address)(t.Context()); err == nil || problemOf(err) != ProblemPassword {
			t.Errorf("encrypted %t without an account: %v", encrypted, err)
		}
	}
}
