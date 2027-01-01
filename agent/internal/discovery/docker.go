package discovery

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	ComposeProjectLabel = "com.docker.compose.project"
	ComposeServiceLabel = "com.docker.compose.service"
)

type Target struct {
	ID          string // Docker container ID; the API handle for logs/stats; changes on recreation
	Key         string // stable service identity, survives container recreation (see stableServiceKey)
	ServiceName string
	HealthType  string // "http" | "docker" (container-state liveness)
	HealthURL   string
	State       string // Docker container state ("running", "exited", etc.); docker liveness only
	StatusText  string // Docker status line ("Up 2 hours", "Exited (137) 2m ago")
	CreatedAt   time.Time
	Image       string // reference the container was started with, such as "nginx:1.27"
	ImageID     string
}

// Down is the one judgement of a container: it is not running, or its own HEALTHCHECK fails. Docker
// puts that in the status line ("Up 8 minutes (unhealthy)"), so it costs no inspect call. A check still
// in its start period reads "(health: starting)" and is not down.
func (t Target) Down() bool {
	return t.State != "running" || strings.HasSuffix(t.StatusText, "(unhealthy)")
}

// ContainerMeta is per-container provenance for the service header: the image
// reference (with tag), how many times the container has restarted, when it
// last started (the UI derives uptime from StartedAt), whether it last stopped
// for lack of memory, and its limits. Image comes from the cheap list call; the rest requires a
// per-container inspect.
type ContainerMeta struct {
	Image        string
	RestartCount int // summed over the replicas of a service, so that it only rises when one restarts
	StartedAt    time.Time
	OOMKilled    bool
	// Limits set on the container, summed over the running replicas; 0 when one of them has none.
	CPULimit    float64 // cores
	MemoryLimit int64   // bytes
}

type DockerLogLine struct {
	Time    time.Time
	Message string
	Raw     string
}

// ReadLogsSince streams complete records with bounded memory. Tail only bounds
// initial history; subsequent reads must drain the backlog, oldest first.
func (c *DockerClient) ReadLogsSince(ctx context.Context, containerID string, since time.Time, tail int, visit func(DockerLogLine) error) error {
	containerID = strings.TrimSpace(containerID)
	if containerID == "" {
		return fmt.Errorf("container ID is required")
	}
	if tail <= 0 {
		tail = 100
	}
	if tail > 1000 {
		tail = 1000
	}

	if since.IsZero() {
		return c.requestLogs(ctx, containerID, url.Values{"tail": {strconv.Itoa(tail)}}, visit)
	}
	newer := false
	// Docker's since filter is second-granular in common deployments. Query a
	// one-second overlap and let the caller drop records already persisted.
	err := c.requestLogs(ctx, containerID, url.Values{
		"tail":  {"all"},
		"since": {strconv.FormatInt(since.Add(-time.Second).Unix(), 10)},
	}, func(line DockerLogLine) error {
		newer = newer || line.Time.After(since)
		return visit(line)
	})
	if newer || ctx.Err() != nil {
		return err
	}
	if found, damagedErr := c.readPastDamage(ctx, containerID, since, visit); found {
		return damagedErr
	}
	return err
}

// ErrContainerGone says that the container was removed, or is being removed, so its log cannot be read.
var ErrContainerGone = errors.New("the container is removed")

// FollowLogs streams the lines a container writes until it stops; Docker first delivers everything the
// container wrote, also when it is removed. It starts with the last tail lines, or with every line since
// the given time when tail is 0. Only a tail can start behind a damaged record (see readPastDamage).
func (c *DockerClient) FollowLogs(ctx context.Context, containerID string, since time.Time, tail int, visit func(DockerLogLine) error) error {
	values := url.Values{"follow": {"1"}, "tail": {strconv.Itoa(tail)}}
	if tail <= 0 {
		values.Set("tail", "all")
		values.Set("since", strconv.FormatInt(since.Add(-time.Second).Unix(), 10))
	}
	return c.requestLogs(ctx, containerID, values, visit)
}

// WatchStarts calls started once it is connected and then for every container that starts.
func (c *DockerClient) WatchStarts(ctx context.Context, started func()) error {
	return c.WatchContainers(ctx, started, func(ContainerEvent) { started() }, "start")
}

// WatchContainers calls connected once, and visit for every event with one of the actions.
func (c *DockerClient) WatchContainers(ctx context.Context, connected func(), visit func(ContainerEvent), actions ...string) error {
	filters, _ := json.Marshal(map[string][]string{"type": {"container"}, "event": actions})
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://docker/events?"+url.Values{"filters": {string(filters)}}.Encode(), nil)
	if err != nil {
		return err
	}
	resp, err := c.streamClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("docker events returned %d", resp.StatusCode)
	}
	connected()
	for decoder := json.NewDecoder(resp.Body); ; {
		var event ContainerEvent
		if err := decoder.Decode(&event); err != nil {
			return err
		}
		visit(event)
	}
}

func (c *DockerClient) requestLogs(ctx context.Context, containerID string, values url.Values, visit func(DockerLogLine) error) error {
	values.Set("stdout", "1")
	values.Set("stderr", "1")
	values.Set("timestamps", "1")
	endpoint := fmt.Sprintf("http://docker/containers/%s/logs?%s", url.PathEscape(containerID), values.Encode())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return fmt.Errorf("create docker logs request: %w", err)
	}
	client := c.logsClient
	if values.Has("follow") {
		client = c.streamClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("query docker logs: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusConflict {
		return ErrContainerGone
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("docker logs returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return readDockerLogs(resp.Body, visit)
}

// ContainerMetaMap returns container provenance keyed by stable service key
// (matching Target.Key), so the agent can attach it to each synced service.
// ponytail: one inspect call per container each web sync (N+1 socket GETs); a
// handful of containers on a compose host makes this negligible. Best-effort —
// a container whose inspect fails still reports its image from the list.
func (c *DockerClient) ContainerMetaMap(ctx context.Context) (map[string]ContainerMeta, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, err
	}
	metas := make(map[string]ContainerMeta, len(containers))
	unknown := map[string]bool{} // a replica's count is missing this time: no start time says so to Web
	running, noCPULimit, noMemoryLimit := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, container := range containers {
		if container.State == "running" {
			running[stableServiceKey(container.ID, containerName(container), container.Labels)] = true
		}
	}
	for _, container := range containers {
		key := stableServiceKey(container.ID, containerName(container), container.Labels)
		meta := metas[key]
		meta.Image, meta.StartedAt = container.Image, time.Time{}
		if inspect, err := c.containerInspect(ctx, container.ID); err == nil {
			meta.RestartCount += inspect.RestartCount
			meta.OOMKilled = meta.OOMKilled || inspect.State.OOMKilled
			// A never-started container reports "0001-01-01T00:00:00Z"; parse
			// leaves StartedAt as the zero time, which the UI treats as "no uptime".
			if started, perr := time.Parse(time.RFC3339Nano, inspect.State.StartedAt); perr == nil {
				meta.StartedAt = started
			}
			// A stopped replica, such as what `docker compose run` leaves behind, uses none of the server.
			if container.State == "running" || !running[key] {
				cpu, memory := inspect.HostConfig.cpuLimit(), inspect.HostConfig.Memory
				meta.CPULimit += cpu
				meta.MemoryLimit += memory
				noCPULimit[key] = noCPULimit[key] || cpu == 0
				noMemoryLimit[key] = noMemoryLimit[key] || memory == 0
			}
		} else {
			unknown[key], noCPULimit[key], noMemoryLimit[key] = true, true, true
		}
		metas[key] = meta
	}
	for key, meta := range metas {
		if unknown[key] {
			meta.StartedAt = time.Time{}
		}
		if noCPULimit[key] {
			meta.CPULimit = 0
		}
		if noMemoryLimit[key] {
			meta.MemoryLimit = 0
		}
		metas[key] = meta
	}
	return metas, nil
}

type dockerInspectResponse struct {
	RestartCount int `json:"RestartCount"`
	State        struct {
		StartedAt string `json:"StartedAt"`
		OOMKilled bool   `json:"OOMKilled"`
	} `json:"State"`
	HostConfig dockerHostConfig `json:"HostConfig"`
}

type dockerHostConfig struct {
	NanoCPUs  int64 `json:"NanoCpus"` // --cpus, compose cpus and deploy.resources.limits
	CPUQuota  int64 `json:"CpuQuota"` // --cpu-quota: microseconds in every period
	CPUPeriod int64 `json:"CpuPeriod"`
	Memory    int64 `json:"Memory"`
}

func (h dockerHostConfig) cpuLimit() float64 {
	if h.NanoCPUs > 0 {
		return float64(h.NanoCPUs) / 1e9
	}
	if h.CPUQuota <= 0 {
		return 0
	}
	period := h.CPUPeriod
	if period <= 0 {
		period = 100_000 // the kernel's default
	}
	return float64(h.CPUQuota) / float64(period)
}

func (c *DockerClient) containerInspect(ctx context.Context, containerID string) (dockerInspectResponse, error) {
	endpoint := fmt.Sprintf("http://docker/containers/%s/json", url.PathEscape(containerID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return dockerInspectResponse{}, fmt.Errorf("create docker inspect request: %w", err)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return dockerInspectResponse{}, fmt.Errorf("query docker inspect: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return dockerInspectResponse{}, fmt.Errorf("docker inspect returned %d", resp.StatusCode)
	}
	var inspect dockerInspectResponse
	if err := json.NewDecoder(resp.Body).Decode(&inspect); err != nil {
		return dockerInspectResponse{}, fmt.Errorf("decode docker inspect: %w", err)
	}
	return inspect, nil
}

// ContainerStats is one reading of a running container: its CPU counters, which only grow until it
// restarts, and the memory it uses now. ReadAt is zero when Docker did not answer for it.
type ContainerStats struct {
	ServiceName      string
	ReadAt           time.Time
	CPU              uint64 // nanoseconds of CPU time
	Memory           uint64 // bytes without the file cache
	Periods          uint64 // CFS periods it ran in; 0 without a CPU limit
	ThrottledPeriods uint64 // how many of those it spent stopped at its CPU limit
}

type dockerStatsResponse struct {
	Read     time.Time `json:"read"`
	CPUStats struct {
		CPUUsage struct {
			TotalUsage uint64 `json:"total_usage"`
		} `json:"cpu_usage"`
		ThrottlingData struct {
			Periods          uint64 `json:"periods"`
			ThrottledPeriods uint64 `json:"throttled_periods"`
		} `json:"throttling_data"`
	} `json:"cpu_stats"`
	MemoryStats struct {
		Usage uint64 `json:"usage"`
		Stats struct {
			TotalInactiveFile *uint64 `json:"total_inactive_file"` // cgroup v1 only
			InactiveFile      uint64  `json:"inactive_file"`
		} `json:"stats"`
	} `json:"memory_stats"`
}

// memory is what `docker stats` shows: the file cache the kernel gives back first is not counted.
func (s dockerStatsResponse) memory() uint64 {
	cache := s.MemoryStats.Stats.InactiveFile
	if total := s.MemoryStats.Stats.TotalInactiveFile; total != nil {
		cache = *total // v1 also has inactive_file, without the cgroups inside the container
	}
	if cache < s.MemoryStats.Usage {
		return s.MemoryStats.Usage - cache
	}
	return s.MemoryStats.Usage
}

// ContainerStatsMap reads every running container, keyed by container ID (counters restart with the container).
// ponytail: one stats call per running container, one after another.
func (c *DockerClient) ContainerStatsMap(ctx context.Context) (map[string]ContainerStats, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[string]ContainerStats)
	for _, container := range containers {
		if container.State != "running" {
			continue
		}
		reading := ContainerStats{ServiceName: serviceNameFromDocker(container.ID, containerName(container), container.Labels)}
		// one-shot skips the extra sample Docker otherwise waits for (API >= 1.41).
		endpoint := fmt.Sprintf("http://docker/containers/%s/stats?stream=false&one-shot=true", url.PathEscape(container.ID))
		var stats dockerStatsResponse
		// A container that stopped meanwhile answers with an empty reading.
		if err := c.getJSON(ctx, endpoint, &stats); err == nil && !stats.Read.IsZero() {
			reading.ReadAt, reading.CPU, reading.Memory = stats.Read, stats.CPUStats.CPUUsage.TotalUsage, stats.memory()
			reading.Periods, reading.ThrottledPeriods = stats.CPUStats.ThrottlingData.Periods, stats.CPUStats.ThrottlingData.ThrottledPeriods
		}
		out[container.ID] = reading
	}
	return out, nil
}

func (c *DockerClient) getJSON(ctx context.Context, endpoint string, out interface{}) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return err
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("docker api returned %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// ImageEnv returns the environment an image sets itself. What a container was given on top of it can hold
// passwords and is never read.
func (c *DockerClient) ImageEnv(ctx context.Context, imageID string) ([]string, error) {
	var image struct {
		Config struct {
			Env []string `json:"Env"`
		} `json:"Config"`
	}
	err := c.getJSON(ctx, fmt.Sprintf("http://docker/images/%s/json", url.PathEscape(imageID)), &image)
	return image.Config.Env, err
}

// Archive returns a file or directory of a container as a tar stream, or fs.ErrNotExist. The container keeps
// running, but Docker answers no other request about it until the stream is closed, so read it at once.
func (c *DockerClient) Archive(ctx context.Context, containerID, path string) (io.ReadCloser, error) {
	endpoint := fmt.Sprintf("http://docker/containers/%s/archive?%s", url.PathEscape(containerID), url.Values{"path": {path}}.Encode())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.logsClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode == http.StatusOK {
		return resp.Body, nil
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode == http.StatusNotFound && !strings.Contains(string(body), "No such container") {
		return nil, fs.ErrNotExist
	}
	return nil, fmt.Errorf("docker archive returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
}

type DockerClient struct {
	socketPath string
	client     *http.Client
	logsClient *http.Client
	// streamClient has no time limit: a followed log and the event stream stay open.
	streamClient *http.Client
}

type dockerContainer struct {
	ID              string            `json:"Id"`
	Names           []string          `json:"Names"`
	Image           string            `json:"Image"`
	ImageID         string            `json:"ImageID"`
	Labels          map[string]string `json:"Labels"`
	State           string            `json:"State"`   // "running", "exited", "dead", "created", etc.
	Created         int64             `json:"Created"` // Unix seconds
	Status          string            `json:"Status"`  // human-readable, e.g. "Up 2 hours", "Exited (0) 3 minutes ago"
	HostConfig      struct {
		NetworkMode string `json:"NetworkMode"`
	} `json:"HostConfig"`
	NetworkSettings struct {
		Networks map[string]struct {
			NetworkID         string `json:"NetworkID"`
			IPAddress         string `json:"IPAddress"`
			GlobalIPv6Address string `json:"GlobalIPv6Address"`
		} `json:"Networks"`
	} `json:"NetworkSettings"`
}

func NewDockerClient(socketPath string, timeout time.Duration) *DockerClient {
	if socketPath == "" {
		socketPath = "/var/run/docker.sock"
	}
	if timeout <= 0 {
		timeout = 5 * time.Second
	}

	dialNetwork := "unix"
	dialAddress := socketPath
	if strings.HasPrefix(socketPath, "tcp://") {
		dialNetwork = "tcp"
		dialAddress = strings.TrimPrefix(socketPath, "tcp://")
	}

	transport := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var dialer net.Dialer
			return dialer.DialContext(ctx, dialNetwork, dialAddress)
		},
	}

	return &DockerClient{
		socketPath: socketPath,
		client:     &http.Client{Transport: transport, Timeout: timeout},
		logsClient: &http.Client{Transport: transport, Timeout: max(time.Minute, timeout*12)},

		streamClient: &http.Client{Transport: transport},
	}
}

func (c *DockerClient) fetchContainers(ctx context.Context) ([]dockerContainer, error) {
	// all=true so stopped/exited containers still appear; a docker-liveness
	// target needs to report "down" rather than silently vanishing.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://docker/containers/json?all=true", nil)
	if err != nil {
		return nil, fmt.Errorf("create docker request: %w", err)
	}

	resp, err := c.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("query docker socket %s: %w", c.socketPath, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("docker api returned %d", resp.StatusCode)
	}

	var containers []dockerContainer
	if err := json.NewDecoder(resp.Body).Decode(&containers); err != nil {
		return nil, fmt.Errorf("decode docker response: %w", err)
	}
	return containers, nil
}

// ContainerStateByName returns the Docker state of a named container. It is
// used by compatibility diagnostics to distinguish an unsupported host from a
// compatible host whose isolated eBPF observer simply is not running.
func (c *DockerClient) ContainerStateByName(ctx context.Context, name string) (state string, found bool, err error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return "", false, err
	}
	wanted := strings.TrimPrefix(strings.TrimSpace(name), "/")
	for _, container := range containers {
		for _, candidate := range container.Names {
			if strings.TrimPrefix(candidate, "/") == wanted {
				return container.State, true, nil
			}
		}
	}
	return "", false, nil
}

func (c *DockerClient) ListTargets(ctx context.Context) ([]Target, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, err
	}

	targets := make([]Target, 0, len(containers))
	for _, container := range containers {
		target := TargetFromContainer(container.ID, containerName(container), container.Labels)
		target.State = container.State
		target.StatusText = container.Status
		target.CreatedAt = time.Unix(container.Created, 0)
		target.Image, target.ImageID = container.Image, container.ImageID
		targets = append(targets, target)
	}
	return targets, nil
}

// ServiceIPMap maps each container's network identities — bridge IP(s),
// short ID, container name, and compose service label — to its service name, so the
// telemetry gateway can attribute inbound OTLP by connection source IP and
// eBPF sidecar spans by server.address (Docker's rDNS hands the sidecar the
// compose service alias, e.g. "whoami", not an IP). Best-effort: containers on
// the host network carry no distinct identity here and are simply absent.
// A name claimed by two different services (same compose service name in two
// projects) is dropped from the map
// — a missing span beats a misattributed one.
func (c *DockerClient) ServiceIPMap(ctx context.Context) (map[string]string, map[string]bool, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, nil, err
	}

	keyToService := make(map[string]string)
	observerIPs := make(map[string]bool)
	ambiguous := make(map[string]bool)
	add := func(key, service string) {
		key = strings.TrimSpace(key)
		if key == "" || ambiguous[key] {
			return
		}
		if existing, ok := keyToService[key]; ok && existing != service {
			delete(keyToService, key)
			ambiguous[key] = true
			return
		}
		keyToService[key] = service
	}

	for _, container := range containers {
		if container.State != "running" {
			continue
		}
		name := serviceNameFromDocker(container.ID, containerName(container), container.Labels)
		for _, network := range container.NetworkSettings.Networks {
			for _, ip := range []string{network.IPAddress, network.GlobalIPv6Address} {
				add(ip, name)
				if containerName(container) == "everyup-ebpf" && ip != "" {
					observerIPs[ip] = true
				}
			}
		}
		add(shortID(container.ID), name)
		add("/"+containerName(container), name) // unlike the bare name, no other container's alias can equal it
		add(containerName(container), name)
		add(container.Labels[ComposeServiceLabel], name)
	}
	return keyToService, observerIPs, nil
}

// ServiceProcessMaps walks each running container's processes (docker top) and
// returns two views the agent refreshes together each cycle:
//
//   - pidToService: host-namespace PID -> service name, so the telemetry
//     gateway can attribute eBPF sidecar spans (service.instance.id "host:pid").
//   - serviceRuntime: service name -> detected runtime ("java", "node", ...),
//     from process commands with the image name as fallback, so the UI can show
//     runtime-specific OTel setup guidance.
//
// Best-effort: a container whose top call fails is simply absent from both
// (its spans are dropped until the next refresh, its runtime stays unknown).
func (c *DockerClient) ServiceProcessMaps(ctx context.Context) (map[int]string, map[string]string, error) {
	containers, err := c.fetchContainers(ctx)
	if err != nil {
		return nil, nil, err
	}

	pidToService := make(map[int]string)
	serviceRuntime := make(map[string]string)
	for _, container := range containers {
		if container.State != "running" {
			continue
		}
		name := serviceNameFromDocker(container.ID, containerName(container), container.Labels)
		pids, cmds, err := c.containerProcesses(ctx, container.ID)
		if err != nil {
			continue
		}
		for _, pid := range pids {
			pidToService[pid] = name
		}
		if runtime := detectRuntime(container.Image, cmds); runtime != "" {
			serviceRuntime[name] = runtime
		}
	}
	return pidToService, serviceRuntime, nil
}

type dockerTopResponse struct {
	Titles    []string   `json:"Titles"`
	Processes [][]string `json:"Processes"`
}

func (c *DockerClient) containerProcesses(ctx context.Context, containerID string) ([]int, []string, error) {
	endpoint := fmt.Sprintf("http://docker/containers/%s/top", url.PathEscape(containerID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, nil, fmt.Errorf("create docker top request: %w", err)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return nil, nil, fmt.Errorf("query docker top: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, nil, fmt.Errorf("docker top returned %d", resp.StatusCode)
	}
	var top dockerTopResponse
	if err := json.NewDecoder(resp.Body).Decode(&top); err != nil {
		return nil, nil, fmt.Errorf("decode docker top response: %w", err)
	}
	pids, cmds := parseTopRows(top.Titles, top.Processes)
	return pids, cmds, nil
}

// parseTopRows extracts the PID and CMD columns from a docker top response.
func parseTopRows(titles []string, processes [][]string) ([]int, []string) {
	pidCol, cmdCol := -1, -1
	for i, title := range titles {
		switch strings.ToUpper(strings.TrimSpace(title)) {
		case "PID":
			pidCol = i
		case "CMD", "COMMAND":
			cmdCol = i
		}
	}
	var pids []int
	var cmds []string
	for _, row := range processes {
		if pidCol >= 0 && pidCol < len(row) {
			if pid, err := strconv.Atoi(strings.TrimSpace(row[pidCol])); err == nil && pid > 0 {
				pids = append(pids, pid)
			}
		}
		if cmdCol >= 0 && cmdCol < len(row) {
			if cmd := strings.TrimSpace(row[cmdCol]); cmd != "" {
				cmds = append(cmds, cmd)
			}
		}
	}
	return pids, cmds
}

// runtimeCommands maps a process executable basename (version digits trimmed,
// so "python3.12" matches "python") to a runtime.
var runtimeCommands = map[string]string{
	"java":     "java",
	"node":     "node",
	"nodejs":   "node",
	"bun":      "node",
	"python":   "python",
	"gunicorn": "python",
	"uvicorn":  "python",
	"dotnet":   "dotnet",
}

// runtimeImageHints maps an image-name substring to a runtime; checked only
// when no process command matched (custom app images hide their base image, so
// commands are the stronger signal).
var runtimeImageHints = []struct{ hint, runtime string }{
	{"temurin", "java"}, {"openjdk", "java"}, {"corretto", "java"}, {"zulu", "java"},
	{"node", "node"},
	{"python", "python"}, {"pypy", "python"},
	{"golang", "go"},
	{"dotnet", "dotnet"}, {"aspnet", "dotnet"},
}

// detectRuntime classifies a container's language runtime from its process
// commands, falling back to the image name. Returns "" when unknown — Go
// binaries are usually indistinguishable here, and that is fine: eBPF tracing
// covers them without any runtime-specific setup.
func detectRuntime(image string, cmds []string) string {
	for _, cmd := range cmds {
		fields := strings.Fields(cmd)
		if len(fields) == 0 {
			continue
		}
		exe := strings.ToLower(fields[0])
		if idx := strings.LastIndexByte(exe, '/'); idx >= 0 {
			exe = exe[idx+1:]
		}
		// "python3.12" / "node20" style version suffixes.
		exe = strings.TrimRightFunc(exe, func(r rune) bool { return r == '.' || (r >= '0' && r <= '9') })
		if runtime, ok := runtimeCommands[exe]; ok {
			return runtime
		}
	}

	image = strings.ToLower(image)
	if idx := strings.IndexByte(image, ':'); idx >= 0 {
		image = image[:idx] // drop the tag; hints like "python" would match tag digits' prefix otherwise
	}
	for _, h := range runtimeImageHints {
		if strings.Contains(image, h.hint) {
			return h.runtime
		}
	}
	return ""
}

func TargetFromContainer(containerID, fallbackName string, labels map[string]string) Target {
	serviceName := serviceNameFromDocker(containerID, fallbackName, labels)
	return Target{
		ID:          containerID,
		Key:         stableServiceKey(containerID, fallbackName, labels),
		ServiceName: serviceName,
		HealthType:  "docker",
	}
}

// stableServiceKey returns a service identity that survives container
// recreation; `docker compose up` hands out a fresh container ID each time, so
// keying on the ID orphans the card and splits its history on every redeploy.
// Precedence: compose project:service, container name, then container ID.
// ':' is used as the compose separator because it is path-segment-safe; '/'
// would break the :key route param.
func stableServiceKey(containerID, fallbackName string, labels map[string]string) string {
	project := strings.TrimSpace(labels[ComposeProjectLabel])
	service := strings.TrimSpace(labels[ComposeServiceLabel])
	if project != "" && service != "" {
		return project + ":" + service
	}
	if fallbackName != "" {
		return fallbackName
	}
	return containerID
}

// serviceNameFromDocker is the name people see and every signal is stored under.
// Always project/service for Compose, not only when two projects collide: adding
// the project on the day a second one starts would split the first one's history.
func serviceNameFromDocker(containerID, fallbackName string, labels map[string]string) string {
	if service := strings.TrimSpace(labels[ComposeServiceLabel]); service != "" {
		if project := strings.TrimSpace(labels[ComposeProjectLabel]); project != "" {
			return project + "/" + service
		}
		return service
	}
	if fallbackName != "" {
		return fallbackName
	}
	return shortID(containerID)
}

func containerName(container dockerContainer) string {
	if len(container.Names) == 0 {
		return shortID(container.ID)
	}
	name := strings.TrimPrefix(container.Names[0], "/")
	if name == "" {
		return shortID(container.ID)
	}
	return name
}

func shortID(id string) string {
	if len(id) <= 12 {
		return id
	}
	return id[:12]
}

func splitDockerLogLines(data []byte) []string {
	data = stripDockerStreamHeaders(data)
	parts := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
	lines := make([]string, 0, len(parts))
	for _, part := range parts {
		line := strings.TrimSpace(part)
		if line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

func parseDockerLogLines(data []byte) []DockerLogLine {
	lines := splitDockerLogLines(data)
	parsed := make([]DockerLogLine, 0, len(lines))
	for _, line := range lines {
		entry := DockerLogLine{Raw: line, Message: line}
		stamp, rest, ok := strings.Cut(line, " ")
		if ok {
			if ts, err := time.Parse(time.RFC3339Nano, stamp); err == nil {
				entry.Time = ts
				entry.Message = strings.TrimSpace(rest)
			}
		}
		if entry.Message == "" {
			entry.Message = entry.Raw
		}
		if entry.Message != "" {
			parsed = append(parsed, entry)
		}
	}
	return parsed
}
func stripDockerStreamHeaders(data []byte) []byte {
	var output bytes.Buffer
	for len(data) >= 8 {
		streamType := data[0]
		if streamType != 1 && streamType != 2 {
			return data
		}
		size := int(data[4])<<24 | int(data[5])<<16 | int(data[6])<<8 | int(data[7])
		if size < 0 || len(data) < 8+size {
			return data
		}
		output.Write(data[8 : 8+size])
		data = data[8+size:]
	}
	if output.Len() == 0 {
		return data
	}
	output.Write(data)
	return output.Bytes()
}
