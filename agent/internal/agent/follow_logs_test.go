package agent

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aiturn/everyup/agent/internal/config"
	"github.com/aiturn/everyup/agent/internal/state"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	"google.golang.org/protobuf/proto"
)

// fakeDocker runs one container and answers the way Docker does: a followed log ends when the
// container stops, and a removed container has no log.
type fakeDocker struct {
	mu        sync.Mutex
	created   time.Time
	lines     []string
	damagedAt int // a read that starts before this line stops there without an error
	stopped   chan struct{}
	removed   bool
	start     chan struct{}
}

func (d *fakeDocker) write(count int) {
	d.mu.Lock()
	defer d.mu.Unlock()
	for range count {
		stamp := d.created.Add(time.Duration(len(d.lines)+1) * time.Millisecond)
		d.lines = append(d.lines, fmt.Sprintf("%s line-%d\n", stamp.UTC().Format(time.RFC3339Nano), len(d.lines)))
	}
}

func (d *fakeDocker) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	flush := w.(http.Flusher).Flush
	d.mu.Lock()
	lines, created, removed := d.lines, d.created, d.removed
	d.mu.Unlock()
	switch {
	case r.URL.Path == "/events":
		flush()
		select {
		case <-d.start:
			fmt.Fprintln(w, `{"status":"start"}`)
			flush()
		case <-r.Context().Done():
		}
		<-r.Context().Done()
	case strings.HasSuffix(r.URL.Path, "/json"):
		if created.IsZero() || removed {
			fmt.Fprint(w, "[]")
			return
		}
		fmt.Fprintf(w, `[{"Id":"one","Names":["/job"],"State":"running","Created":%d}]`, created.Unix())
	case removed:
		w.WriteHeader(http.StatusNotFound)
	default:
		first := 0
		if tail, err := strconv.Atoi(r.URL.Query().Get("tail")); err == nil {
			first = max(0, len(lines)-tail)
		}
		if first < d.damagedAt {
			return
		}
		fmt.Fprint(w, strings.Join(lines[first:], ""))
		if r.URL.Query().Get("follow") == "" {
			return
		}
		flush()
		for sent, ended := len(lines), false; ; {
			d.mu.Lock()
			fresh := strings.Join(d.lines[sent:], "")
			sent = len(d.lines)
			d.mu.Unlock()
			fmt.Fprint(w, fresh)
			flush()
			if ended {
				return
			}
			select {
			case <-d.stopped:
				ended = true
			case <-r.Context().Done():
				return
			case <-time.After(5 * time.Millisecond):
			}
		}
	}
}

type fakeWeb struct {
	mu       sync.Mutex
	answers  []int // statuses for the first requests
	received map[string]int
}

func (web *fakeWeb) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	web.mu.Lock()
	defer web.mu.Unlock()
	if len(web.answers) > 0 {
		status := web.answers[0]
		web.answers = web.answers[1:]
		w.WriteHeader(status)
		return
	}
	data, _ := io.ReadAll(r.Body)
	var req collectorlogspb.ExportLogsServiceRequest
	_ = proto.Unmarshal(data, &req)
	for _, resource := range req.ResourceLogs {
		for _, scope := range resource.ScopeLogs {
			for _, record := range scope.LogRecords {
				web.received[record.Body.GetStringValue()]++
			}
		}
	}
}

func (web *fakeWeb) waitFor(t *testing.T, first, count int) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for {
		web.mu.Lock()
		missing := 0
		for i := first; i < count; i++ {
			if n := web.received[fmt.Sprintf("line-%d", i)]; n == 0 {
				missing++
			} else if n > 1 {
				t.Errorf("line-%d arrived %d times", i, n)
			}
		}
		web.mu.Unlock()
		if missing == 0 || t.Failed() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d lines are missing", missing)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// follow starts a collector; stop ends it the way a shutdown does.
func follow(t *testing.T, docker *fakeDocker, web *fakeWeb, dir string, cursor state.LogCursor) (a *Agent, stop func()) {
	dockerServer, webServer := httptest.NewServer(docker), httptest.NewServer(web)
	a, _ = New(config.Config{DataDir: dir, DockerDiscoveryEnabled: true, DockerLogsEnabled: true, DockerLogTailLines: 100, CheckInterval: time.Hour, HTTPTimeout: 5 * time.Second,
		DockerSocketPath: "tcp://" + strings.TrimPrefix(dockerServer.URL, "http://"), WebBaseURL: webServer.URL, AgentAPIKey: "test"})
	if err := a.loadState(); err != nil {
		t.Fatal(err)
	}
	if !cursor.At.IsZero() {
		a.logCursors["one"] = cursor
	}
	a.logsSince = time.Now().Add(-time.Minute)
	ctx, cancel := context.WithCancel(t.Context())
	done := a.startDockerLogCollector(ctx)
	var once sync.Once
	stop = func() {
		once.Do(func() {
			cancel()
			<-done
			dockerServer.CloseClientConnections()
			dockerServer.Close()
			webServer.Close()
		})
	}
	t.Cleanup(stop)
	return a, stop
}

func TestEveryLineOfAContainerThatIsRemovedAtOnce(t *testing.T) {
	t.Parallel()
	docker := &fakeDocker{stopped: make(chan struct{}), start: make(chan struct{})}
	web := &fakeWeb{received: map[string]int{}, answers: []int{503}} // and Web is away for a moment
	follow(t, docker, web, t.TempDir(), state.LogCursor{})
	docker.mu.Lock()
	docker.created = time.Now().Truncate(time.Second)
	docker.mu.Unlock()
	docker.write(250) // more than the initial tail
	docker.start <- struct{}{}
	time.Sleep(300 * time.Millisecond)
	docker.write(30)
	docker.mu.Lock()
	docker.removed = true
	docker.mu.Unlock()
	close(docker.stopped)
	web.waitFor(t, 0, 280)
}

func TestFollowedLogContinuesAfterARestartOfTheCollector(t *testing.T) {
	t.Parallel()
	docker := &fakeDocker{created: time.Now().Add(-time.Hour), stopped: make(chan struct{}), start: make(chan struct{})}
	web, dir := &fakeWeb{received: map[string]int{}}, t.TempDir()
	docker.write(10)
	_, stop := follow(t, docker, web, dir, state.LogCursor{})
	web.waitFor(t, 0, 10)
	docker.write(120)
	web.waitFor(t, 0, 130)
	stop()
	docker.write(1500)
	follow(t, docker, web, dir, state.LogCursor{})
	web.waitFor(t, 0, 1630)
	docker.write(5)
	web.waitFor(t, 0, 1635)
}

func TestFollowsALogWithADamagedRecord(t *testing.T) {
	t.Parallel()
	docker := &fakeDocker{created: time.Now().Add(-time.Hour), stopped: make(chan struct{}), start: make(chan struct{}), damagedAt: 40}
	web := &fakeWeb{received: map[string]int{}}
	docker.write(60)
	follow(t, docker, web, t.TempDir(), state.LogCursor{At: docker.created.Add(30 * time.Millisecond), Count: 1})
	web.waitFor(t, 40, 60)
	docker.write(20)
	web.waitFor(t, 40, 80)
}

func TestRefusedLinesDoNotHoldBackLaterOnes(t *testing.T) {
	t.Parallel()
	docker := &fakeDocker{created: time.Now().Add(-time.Hour), stopped: make(chan struct{}), start: make(chan struct{})}
	web := &fakeWeb{received: map[string]int{}, answers: []int{400}}
	docker.write(100)
	a, _ := follow(t, docker, web, t.TempDir(), state.LogCursor{At: docker.created, Count: 1})
	deadline := time.Now().Add(10 * time.Second)
	for {
		a.mu.RLock()
		passed := a.logCursors["one"].At.After(docker.created.Add(99 * time.Millisecond))
		a.mu.RUnlock()
		if passed {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the refused batch is still first in line")
		}
		time.Sleep(10 * time.Millisecond)
	}
	docker.write(5)
	web.waitFor(t, 100, 105)
}
