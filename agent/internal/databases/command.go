package databases

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/webclient"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/pmetric"
)

// The server's administrator connects a database with a command that runs `everyup-agent database ...` in the
// Collector's container. That is a second process, which asks the running one over a socket in the data
// folder: only processes in this container can open it.

const socketName = "databases.sock"

// needsAccount is the exit code that asks agent_database.sh for an account.
const needsAccount = 4

type order struct {
	Action string `json:"action"` // "find", "connect" or "forget"
	Database
}

type answer struct {
	Code int    `json:"code"`
	Text string `json:"text"`
}

func (m *Manager) listen(ctx context.Context) {
	path := filepath.Join(filepath.Dir(m.path), socketName)
	_ = os.Remove(path) // of a Collector that did not end by itself
	listener, err := net.Listen("unix", path)
	if err != nil {
		log.Printf("databases cannot be connected: %v", err)
		return
	}
	_ = os.Chmod(path, 0o600)
	server := &http.Server{ReadHeaderTimeout: patience, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var o order
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&o); err != nil {
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(m.obey(r.Context(), o))
	})}
	go func() {
		<-ctx.Done()
		_ = server.Close()
	}()
	_ = server.Serve(listener)
}

// Command is the other end: it returns the exit code. The password comes on standard input, so that it is in
// no list of processes.
func Command(dataDir string, args []string, in io.Reader, out io.Writer) int {
	const usage = "usage: everyup-agent database find <container> | connect <id> <kind> <container> [<user>|- [<service>]] | forget <id>"
	o := order{}
	switch {
	case len(args) == 2 && args[0] == "find":
		o.Container = args[1]
	case len(args) == 2 && args[0] == "forget":
		o.ID = args[1]
	case len(args) >= 4 && len(args) <= 6 && args[0] == "connect":
		o.ID, o.Kind, o.Container = args[1], args[2], args[3]
		if len(args) == 6 {
			o.Service = args[5]
		}
		if len(args) > 4 {
			password, err := io.ReadAll(io.LimitReader(in, 1<<12))
			if err != nil {
				fmt.Fprintln(out, err)
				return 1
			}
			o.Password = strings.TrimRight(string(password), "\r\n")
			if o.User = args[4]; o.User == "-" { // Redis knows a password without a user
				o.User = ""
			}
		}
	default:
		fmt.Fprintln(out, usage)
		return 2
	}
	o.Action = args[0]
	data, _ := json.Marshal(o)
	client := http.Client{Timeout: 2 * time.Minute, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", filepath.Join(dataDir, socketName))
	}}}
	resp, err := client.Post("http://collector/", "application/json", bytes.NewReader(data))
	if err != nil {
		fmt.Fprintln(out, "The Docker Collector does not answer. See its log: docker logs everyup-agent")
		return 1
	}
	defer resp.Body.Close()
	var a answer
	if err := json.NewDecoder(resp.Body).Decode(&a); err != nil {
		fmt.Fprintln(out, "The Docker Collector did not understand this command.")
		return 1
	}
	if a.Text != "" {
		fmt.Fprintln(out, a.Text)
	}
	return a.Code
}

func (m *Manager) obey(ctx context.Context, o order) answer {
	switch o.Action {
	case "find":
		containers, err := m.docker.ContainersByKey(ctx, map[string]bool{o.Container: true})
		if err != nil {
			return answer{1, "The Docker Collector could not read the containers: " + err.Error()}
		}
		c, found := containers[o.Container]
		switch {
		case !found:
			return answer{1, "There is no container " + o.Container + " on this server."}
		case !c.Running:
			return answer{1, "The container " + c.Name + " is not running. Start it and run this command again."}
		}
		return answer{0, c.ID}
	case "forget":
		known, err := m.Forget(o.ID)
		if err != nil {
			return answer{1, "Could not delete the stored password: " + err.Error()}
		}
		if !known {
			return answer{1, "No database with this ID is connected on this server: " + o.ID}
		}
		return answer{}
	case "connect":
		return m.connect(ctx, o.Database)
	}
	return answer{1, "unknown action"}
}

// connect tries the database with exactly what would be used from then on, and keeps it when that works.
// Without an account it takes the one it has, or none for a database that asks for none.
func (m *Manager) connect(ctx context.Context, d Database) answer {
	if ports[d.Kind] == 0 {
		return answer{1, "EveryUp cannot read this kind of database in a container: " + d.Kind + ". Use mysql, mariadb, postgresql, redis, sqlserver, oracle, mongodb or elasticsearch."}
	}
	m.mu.Lock()
	m.trying[d.Container]++ // its network is in use
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		if m.trying[d.Container]--; m.trying[d.Container] == 0 {
			delete(m.trying, d.Container)
		}
		m.mu.Unlock()
		m.lookAtNetworks()
	}()
	m.mu.Lock()
	stored, again := m.list[d.ID]
	double := ""
	for _, other := range m.list {
		if other.ID != d.ID && other.Container == d.Container {
			double = other.ID
		}
	}
	m.mu.Unlock()
	if double != "" {
		return answer{1, "This database is connected to EveryUp already, as " + double + "."}
	}

	given := d.User != "" || d.Password != ""
	if !given {
		if refusal := m.askWeb(ctx, d.ID); refusal != "" {
			return answer{1, refusal}
		}
		if again && stored.Container == d.Container {
			d.User, d.Password, d.Service = stored.User, stored.Password, stored.Service
		}
	}

	containers, err := m.docker.ContainersByKey(ctx, map[string]bool{d.Container: true})
	if err != nil {
		return answer{1, "The Docker Collector could not read the containers: " + err.Error()}
	}
	c := containers[d.Container]
	if !c.Running {
		return answer{1, "The container " + d.Container + " is not running. Start it and run this command again."}
	}
	m.mu.Lock()
	host, problem := m.reach(ctx, c)
	m.mu.Unlock()
	if problem != nil {
		return answer{1, problem.text}
	}
	address := net.JoinHostPort(host, strconv.Itoa(ports[d.Kind]))
	conn, err := (&net.Dialer{Timeout: patience}).DialContext(ctx, "tcp", address)
	if err != nil {
		return answer{1, fmt.Sprintf("Nothing answers at port %d of the container %s. Check that the database has started, and that it listens for other containers and not only for its own (bind-address, listen_addresses, bind or bindIp).", ports[d.Kind], c.Name)}
	}
	_ = conn.Close()
	if d.User == "" && d.Password == "" && !withoutSQL(d.Kind) {
		return answer{needsAccount, ""}
	}

	t := try(ctx, d, host)
	if !t.works {
		code := 1
		if t.problem == ProblemPassword {
			code = needsAccount
			if !given { // what was stored does not work any more, or the database asks for an account: no news
				return answer{code, ""}
			}
		}
		return answer{code, t.text(d)}
	}
	d.Kind = t.known.kind
	m.mu.Lock()
	if old := m.list[d.ID]; old != nil {
		old.stop()
	}
	previous := m.list[d.ID]
	m.list[d.ID] = newReading(d)
	err = m.save()
	if err != nil {
		delete(m.list, d.ID)
		if previous != nil {
			m.list[d.ID] = previous
		}
	}
	m.mu.Unlock()
	if err != nil {
		return answer{1, "Could not store the account: " + err.Error()}
	}
	return answer{0, t.text(d)}
}

// askWeb finds out whether Web takes this database from this server. Otherwise everything would be for nothing.
func (m *Manager) askWeb(ctx context.Context, id string) string {
	err := m.web.SendDatabase(ctx, id, "metrics", nil)
	var status *webclient.StatusError
	switch {
	case err == nil:
		return ""
	case !errors.As(err, &status):
		return "Could not reach EveryUp: " + err.Error()
	case status.Code == http.StatusUnauthorized:
		return "EveryUp does not accept this Docker Collector's API key any more. Install the Docker Collector again, then run this command."
	case status.Code == http.StatusForbidden:
		return "This database was added to another server in EveryUp, or deleted. Copy the command from this server's DB tab."
	}
	return fmt.Sprintf("EveryUp does not take databases (HTTP %d). Check its version.", status.Code)
}

type trial struct {
	works   bool
	problem string
	known   facts
	errors  []string
}

// try reads the database for some seconds without sending anything.
func try(ctx context.Context, d Database, host string) trial {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	var mu sync.Mutex
	t := trial{}
	arrived := make(chan struct{}, 100)
	out := output{metrics: func(pmetric.Metrics) { arrived <- struct{}{} }, logs: func(plog.Logs) {}}
	ended := make(chan error, 1)
	go func() {
		ended <- collect(ctx, d, host, out, func(known facts) {
			mu.Lock()
			t.known = known
			mu.Unlock()
		}, func(text string) {
			mu.Lock()
			if !slices.Contains(t.errors, text) && !strings.Contains(strings.ToLower(text), "explain") {
				t.errors = append(t.errors, text)
			}
			mu.Unlock()
		})
	}()
	left := 2 // the receiver and, for most, SQL of our own
	if withoutSQL(d.Kind) {
		left = 1
	}
	var err error
	for left > 0 && err == nil {
		select {
		case <-arrived:
			left--
		case err = <-ended:
		}
	}
	if err == nil {
		time.Sleep(time.Second) // the other values of the same round
		cancel()
		<-ended
	}
	mu.Lock()
	defer mu.Unlock()
	t.works = err == nil
	if err != nil {
		t.problem = problemOf(err)
		if errors.Is(err, context.DeadlineExceeded) && len(t.errors) > 0 {
			t.problem = ProblemOther
			if permissionText.MatchString(strings.Join(t.errors, " ")) {
				t.problem = ProblemPermission
			}
		} else {
			t.errors = []string{err.Error()}
		}
	}
	return t
}

// text says what happened in the words of collector_install.sh.
func (t trial) text(d Database) string {
	label := labels[d.Kind]
	if !t.works {
		with := "this password"
		if d.User != "" {
			with = "the user " + d.User + " with this password"
		}
		said := map[string]string{
			ProblemPassword:    "The database did not accept " + with + ".",
			ProblemPermission:  "The account lacks a permission, or the database does not let the Docker Collector log in.",
			ProblemUnreachable: "The database does not answer.",
			ProblemOther:       "The connection did not work.",
		}[t.problem]
		return said + quoted(t.errors)
	}
	lines := []string{"Connected to " + labels[t.known.kind] + " " + t.known.version + "."}
	switch t.known.lacking {
	case "pg_stat_statements":
		lines = append(lines, "Note: pg_stat_statements is off, so queries, queries per second and the response time are missing. To turn it on, start the container with the command: postgres -c shared_preload_libraries=pg_stat_statements. Then run this command again.")
	case "performance_schema":
		lines = append(lines, "Note: performance_schema is off, so slow queries and the response time are missing. To turn it on, start the container of "+label+" with the option --performance-schema=ON. This command does not have to run again.")
	}
	lacking := slices.DeleteFunc(slices.Clone(t.errors), func(text string) bool { return !permissionText.MatchString(text) })
	if len(lacking) > 0 {
		lines = append(lines, "Note: some values are missing because the account lacks a permission:"+quoted(lacking))
	}
	return strings.Join(lines, "\n")
}

func quoted(errors []string) (out string) {
	for _, text := range errors[:min(len(errors), 3)] {
		if runes := []rune(text); len(runes) > 300 {
			text = string(runes[:300])
		}
		out += "\n  " + strings.ReplaceAll(text, "\n", " ")
	}
	return out
}

var _ Docker = (*discovery.DockerClient)(nil)
