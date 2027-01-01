package databases

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/aiturn/everyup/agent/internal/discovery"
	"github.com/aiturn/everyup/agent/internal/webclient"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/plog/plogotlp"
	"go.opentelemetry.io/collector/pdata/pmetric"
	"go.opentelemetry.io/collector/pdata/pmetric/pmetricotlp"
)

// Docker is what the manager needs of discovery.DockerClient.
type Docker interface {
	ContainersByKey(ctx context.Context, keys map[string]bool) (map[string]discovery.DatabaseContainer, error)
	Self(ctx context.Context) (discovery.Self, error)
	JoinNetwork(ctx context.Context, selfID string, network discovery.Endpoint) error
	LeaveNetwork(ctx context.Context, selfID, networkID string) error
	WatchContainers(ctx context.Context, connected func(), visit func(discovery.ContainerEvent), actions ...string) error
}

// Web takes what was read. The address of each database is its own, so nothing of it becomes an app.
type Web interface {
	SendDatabase(ctx context.Context, id, signal string, data []byte) error
}

// Manager reads the databases that were connected on this server. It finds their containers by the same key as
// everything else, so it goes on by itself after the database or the Collector was made anew. Without any
// database it does nothing at all.
type Manager struct {
	docker Docker
	web    Web
	path   string
	webURL *url.URL

	wake chan struct{}

	mu       sync.Mutex // of what follows, and of one change of the networks at a time
	list     map[string]*reading
	trying   map[string]int       // containers a command tries right now
	stopping map[string]time.Time // container IDs that were told to stop
	avoided  map[string]time.Time // networks that took away the way to Web
}

type reading struct {
	Database
	problem atomic.Value // string
	place   string       // container ID and address that are read now
	cancel  context.CancelFunc
	done    chan struct{}
}

func newReading(d Database) *reading {
	r := &reading{Database: d}
	r.problem.Store("")
	return r
}

func NewManager(docker Docker, web Web, webURL, dataDir string) *Manager {
	parsed, _ := url.Parse(webURL)
	return &Manager{docker: docker, web: web, webURL: parsed, path: filepath.Join(dataDir, "databases.json"), wake: make(chan struct{}, 1),
		list: map[string]*reading{}, trying: map[string]int{}, stopping: map[string]time.Time{}, avoided: map[string]time.Time{}}
}

// Run reads until ctx ends.
func (m *Manager) Run(ctx context.Context) {
	if err := m.load(); err != nil {
		log.Printf("failed to read the connected databases: %v", err)
	}
	m.lookAtNetworks()
	go m.listen(ctx)
	watching := false
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			m.mu.Lock()
			for _, r := range m.list {
				r.stop()
			}
			m.mu.Unlock()
			return
		case <-ticker.C:
		case <-m.wake:
		}
		m.mu.Lock()
		if len(m.list) > 0 && !watching {
			watching = true
			go m.watch(ctx)
		}
		if err := m.reconcile(ctx); err != nil && ctx.Err() == nil {
			log.Printf("database containers could not be read: %v", err)
		}
		m.mu.Unlock()
	}
}

// lookAtNetworks leaves those that are of no use any more, also when no database is connected.
func (m *Manager) lookAtNetworks() {
	m.mu.Lock()
	m.stopping[""] = time.Now()
	m.mu.Unlock()
	m.poke()
}

func (m *Manager) poke() {
	select {
	case m.wake <- struct{}{}:
	default:
	}
}

// watch hears of the signal that ends a database before the database ends. Out of its network by then, the
// Collector is not in the way when `docker compose down` removes it.
func (m *Manager) watch(ctx context.Context) {
	for ctx.Err() == nil {
		err := m.docker.WatchContainers(ctx, m.poke, func(e discovery.ContainerEvent) {
			m.mu.Lock()
			if e.Stops() {
				m.stopping[e.Actor.ID] = time.Now()
			} else if e.Action == "start" {
				delete(m.stopping, e.Actor.ID)
			}
			m.mu.Unlock()
			m.poke()
		}, "start", "kill", "die")
		if ctx.Err() == nil {
			log.Printf("container events ended, connecting again: %v", err)
			select {
			case <-ctx.Done():
			case <-time.After(10 * time.Second):
			}
		}
	}
}

// reconcile makes what is read, and the networks the Collector is in, match the containers that run.
func (m *Manager) reconcile(ctx context.Context) error {
	if len(m.list) == 0 && len(m.trying) == 0 && len(m.stopping) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	keys := map[string]bool{}
	for _, r := range m.list {
		keys[r.Container] = true
	}
	for key := range m.trying {
		keys[key] = true
	}
	containers, err := m.docker.ContainersByKey(ctx, keys)
	if err != nil {
		return err
	}
	for id, at := range m.stopping {
		if time.Since(at) > interval { // it ignored the signal
			delete(m.stopping, id)
		}
	}
	runs := func(key string) bool {
		_, stopping := m.stopping[containers[key].ID]
		return containers[key].Running && !stopping
	}

	// First everything that ends, so that a network can be left before Docker is asked to remove it.
	var ended []*reading
	for _, r := range m.list {
		if !runs(r.Container) {
			if r.cancel != nil {
				r.cancel()
				ended = append(ended, r)
			}
			r.problem.Store(ProblemStopped)
		}
	}
	for _, r := range ended {
		select {
		case <-r.done:
		case <-time.After(20 * time.Millisecond): // an empty MongoDB has ended after 100
		}
		r.cancel, r.place = nil, ""
	}

	self, err := m.docker.Self(ctx)
	if err != nil {
		return err
	}
	used := map[string]bool{}
	for key := range keys {
		if runs(key) {
			for _, place := range containers[key].Networks {
				used[place.NetworkID] = true
			}
		}
	}
	for _, network := range self.Networks {
		if network.Joined && (!used[network.NetworkID] || m.hidesWeb(ctx, network)) {
			if err := m.docker.LeaveNetwork(ctx, self.ID, network.NetworkID); err != nil {
				log.Printf("could not leave the Docker network %s: %v", network.NetworkName, err)
			} else {
				log.Printf("left the Docker network %s", network.NetworkName)
			}
		}
	}

	for _, r := range m.list {
		if !runs(r.Container) {
			continue
		}
		container := containers[r.Container]
		host, problem := m.reach(ctx, container)
		if problem != nil {
			r.stop()
			r.problem.Store(problem.reason)
			continue
		}
		if place := container.ID + " " + host; r.cancel == nil || r.place != place {
			r.stop()
			r.place = place
			m.start(r, host)
		}
	}
	return nil
}

func (r *reading) stop() {
	if r.cancel != nil {
		r.cancel()
		select {
		case <-r.done:
		case <-time.After(2 * time.Second):
		}
		r.cancel, r.place = nil, ""
	}
}

// reachError is a reason of its own with the words for the command.
type reachError struct{ reason, text string }

func (e *reachError) Error() string { return e.text }

// reach returns the address of the container, and enters one of its networks when the Collector is in none.
func (m *Manager) reach(ctx context.Context, c discovery.DatabaseContainer) (string, *reachError) {
	self, err := m.docker.Self(ctx)
	if err != nil {
		return "", &reachError{ProblemNetwork, "The Docker Collector could not read its own networks: " + err.Error()}
	}
	if c.HostNetwork {
		if self.HostNetwork {
			return "127.0.0.1", nil
		}
		return "", &reachError{ProblemNetwork, "This container uses the network of the server itself (network_mode: host), which the Docker Collector cannot enter. Connect it as a database that is installed on the server."}
	}
	if self.HostNetwork { // the server reaches every container
		for _, place := range c.Networks {
			if place.IP != "" {
				return place.IP, nil
			}
		}
	}
	if place, shared := c.SharesNetwork(self.Networks); shared {
		return place.IP, nil
	}
	problem := &reachError{ProblemNetwork, "This container is in no Docker network that the Docker Collector can enter."}
	for _, place := range c.Networks {
		if place.IP == "" {
			continue
		}
		if time.Since(m.avoided[place.NetworkID]) < time.Hour {
			problem.text = hidden(place.NetworkName)
			continue
		}
		before := m.webAnswers()
		if err := m.docker.JoinNetwork(ctx, self.ID, place); err != nil {
			var denied *discovery.DeniedError
			if errors.As(err, &denied) {
				return "", &reachError{ProblemDenied, "The Docker socket proxy does not let the Docker Collector enter the network " + place.NetworkName + ". Put the Docker Collector into this network in its compose.yaml and start it again, or allow POST and NETWORKS in the proxy. Then run this command again."}
			}
			problem.text = "The Docker Collector could not enter the network " + place.NetworkName + ": " + err.Error()
			continue
		}
		log.Printf("entered the Docker network %s to read a database", place.NetworkName)
		if m.lostWeb(ctx, place.NetworkID, before) {
			_ = m.docker.LeaveNetwork(ctx, self.ID, place.NetworkID)
			m.avoided[place.NetworkID] = time.Now()
			problem.text = hidden(place.NetworkName)
			continue
		}
		return place.IP, nil
	}
	return "", problem
}

func hidden(network string) string {
	return "In the Docker network " + network + " the Docker Collector no longer reaches EveryUp, so it left the network again."
}

// webAnswers reports whether something takes connections at Web's address.
func (m *Manager) webAnswers() bool {
	if m.webURL == nil || m.webURL.Host == "" {
		return false
	}
	port := m.webURL.Port()
	if port == "" {
		port = m.webURL.Scheme
	}
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(m.webURL.Hostname(), port), 3*time.Second)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func (m *Manager) lostWeb(ctx context.Context, networkID string, before bool) bool {
	self, err := m.docker.Self(ctx)
	if err != nil {
		return false
	}
	for _, network := range self.Networks {
		if network.NetworkID == networkID && m.hidesWeb(ctx, network) {
			return true
		}
	}
	return before && !m.webAnswers() && !m.webAnswers()
}

// hidesWeb reports whether Web's name belongs to a container of this network. Docker looks a name up in every
// network the Collector is in, so an app's service called "web" can take the place of EveryUp; the API key
// must not go there. With its low priority the network is asked last, which only Docker 28 and newer know.
func (m *Manager) hidesWeb(ctx context.Context, network discovery.Endpoint) bool {
	if m.webURL == nil || !network.Prefix.IsValid() {
		return false
	}
	if _, err := netip.ParseAddr(m.webURL.Hostname()); err == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", m.webURL.Hostname())
	if err != nil || !slices.ContainsFunc(addresses, func(a netip.Addr) bool { return network.Prefix.Contains(a.Unmap()) }) {
		return false
	}
	m.avoided[network.NetworkID] = time.Now()
	return true
}

// start reads the database in the background, again and again after each break.
func (m *Manager) start(r *reading, host string) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	r.cancel, r.done = cancel, done
	r.problem.Store("")
	set := func(problem string) {
		if ctx.Err() == nil {
			r.problem.Store(problem)
		}
	}
	d := r.Database
	go func() {
		defer close(done)
		for wait := 5 * time.Second; ctx.Err() == nil; wait = min(wait*2, interval) {
			err := collect(ctx, d, host, m.sender(ctx, d.ID), func(facts) { wait = 5 * time.Second; set("") }, func(text string) {
				if permissionText.MatchString(text) && !strings.Contains(strings.ToLower(text), "explain") {
					set(ProblemPermission)
				}
			})
			if ctx.Err() != nil {
				return
			}
			problem := problemOf(err)
			log.Printf("database %s cannot be read: %s", d.ID, problem)
			set(problem)
			select {
			case <-ctx.Done():
			case <-time.After(wait):
			}
		}
	}()
}

// sender sends right away. What Web does not take in the moment is lost, as with the server's own values.
func (m *Manager) sender(ctx context.Context, id string) output {
	send := func(signal string, data []byte, err error) {
		if err == nil {
			err = m.web.SendDatabase(ctx, id, signal, data)
		}
		if err != nil && ctx.Err() == nil {
			log.Printf("EveryUp Web did not take the %s of database %s: %v", signal, id, err)
		}
	}
	return output{
		metrics: func(metrics pmetric.Metrics) {
			data, err := pmetricotlp.NewExportRequestFromMetrics(metrics).MarshalProto()
			send("metrics", data, err)
		},
		logs: func(logs plog.Logs) {
			data, err := plogotlp.NewExportRequestFromLogs(logs).MarshalProto()
			send("logs", data, err)
		},
	}
}

// Problems is the state of every database, for Web.
func (m *Manager) Problems() []webclient.Database {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := []webclient.Database{}
	for id, r := range m.list {
		out = append(out, webclient.Database{ID: id, Problem: r.problem.Load().(string)})
	}
	return out
}

// Keep forgets every database that Web does not have any more, with its password.
func (m *Manager) Keep(ids []string) {
	for _, problem := range m.Problems() {
		if !slices.Contains(ids, problem.ID) {
			if _, err := m.Forget(problem.ID); err != nil {
				log.Printf("could not forget database %s: %v", problem.ID, err)
			}
		}
	}
}

// Forget ends the reading of a database. It reports whether it was connected.
func (m *Manager) Forget(id string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r, known := m.list[id]
	if !known {
		return false, nil
	}
	delete(m.list, id)
	if err := m.save(); err != nil {
		m.list[id] = r
		return true, err
	}
	r.stop()
	log.Printf("database %s is no longer read", id)
	m.stopping[""] = time.Now() // see lookAtNetworks
	m.poke()
	return true, nil
}

func (m *Manager) load() error {
	data, err := os.ReadFile(m.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var list []Database
	if err := json.Unmarshal(data, &list); err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, d := range list {
		m.list[d.ID] = newReading(d)
	}
	return nil
}

// save writes the file anew, which only the Collector's user can read.
func (m *Manager) save() error {
	list := []Database{}
	for _, r := range m.list {
		list = append(list, r.Database)
	}
	slices.SortFunc(list, func(a, b Database) int { return strings.Compare(a.ID, b.ID) })
	data, err := json.Marshal(list)
	if err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(m.path), filepath.Base(m.path)+".*.tmp") // mode 600
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(data)
	if err = errors.Join(err, file.Sync(), file.Close()); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), m.path); err != nil {
		return fmt.Errorf("replace %s: %w", m.path, err)
	}
	return nil
}
