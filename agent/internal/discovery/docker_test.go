package discovery

import (
	"io"
	"maps"
	"net/http"
	"strings"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestTargetFromContainerNamesComposeProjectAndService(t *testing.T) {
	target := TargetFromContainer("abcdef1234567890", "shop-api-1", map[string]string{
		ComposeProjectLabel: "shop",
		ComposeServiceLabel: "api",
	})
	if target.ServiceName != "shop/api" {
		t.Fatalf("ServiceName = %q, want shop/api", target.ServiceName)
	}
	if target.Key != "shop:api" {
		t.Fatalf("Key = %q, want shop:api", target.Key)
	}
	if target.HealthType != "docker" {
		t.Fatalf("HealthType = %q, want docker", target.HealthType)
	}
}

func TestTargetFromContainerUsesContainerNameWithoutLabels(t *testing.T) {
	target := TargetFromContainer("abcdef1234567890", "demo-prod", nil)
	if target.ServiceName != "demo-prod" {
		t.Fatalf("ServiceName = %q, want demo-prod", target.ServiceName)
	}
	if target.Key != "demo-prod" {
		t.Fatalf("Key = %q, want demo-prod", target.Key)
	}
	if target.ID != "abcdef1234567890" {
		t.Fatalf("ID = %q", target.ID)
	}
}

func TestTargetFromContainerFallsBackToShortID(t *testing.T) {
	target := TargetFromContainer("abcdef1234567890", "", nil)
	if target.ServiceName != "abcdef123456" {
		t.Fatalf("ServiceName = %q, want short ID", target.ServiceName)
	}
	if target.Key != "abcdef1234567890" {
		t.Fatalf("Key = %q, want full ID fallback", target.Key)
	}
}

func TestSplitDockerLogLinesPlainText(t *testing.T) {
	lines := splitDockerLogLines([]byte("one\n\ntwo\r\n"))
	if len(lines) != 2 || lines[0] != "one" || lines[1] != "two" {
		t.Fatalf("lines = %#v", lines)
	}
}

func TestSplitDockerLogLinesStripsMultiplexHeaders(t *testing.T) {
	payload := []byte{
		1, 0, 0, 0, 0, 0, 0, 4,
		'o', 'n', 'e', '\n',
		2, 0, 0, 0, 0, 0, 0, 4,
		't', 'w', 'o', '\n',
	}
	lines := splitDockerLogLines(payload)
	if len(lines) != 2 || lines[0] != "one" || lines[1] != "two" {
		t.Fatalf("lines = %#v", lines)
	}
}

func TestNewDockerClientAcceptsTCPProxyPath(t *testing.T) {
	client := NewDockerClient("tcp://docker-socket-proxy:2375", 0)
	if client.socketPath != "tcp://docker-socket-proxy:2375" {
		t.Fatalf("socketPath = %q", client.socketPath)
	}
}

func TestContainerStateByName(t *testing.T) {
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		body := io.NopCloser(strings.NewReader(`[{"Id":"1","Names":["/everyup-ebpf"],"State":"running"}]`))
		return &http.Response{StatusCode: http.StatusOK, Body: body, Header: make(http.Header)}, nil
	})

	state, found, err := client.ContainerStateByName(t.Context(), "everyup-ebpf")
	if err != nil || !found || state != "running" {
		t.Fatalf("state=%q found=%t err=%v", state, found, err)
	}
}

func TestContainerMetaMapAddsUpReplicas(t *testing.T) {
	inspects := map[string]string{
		"a": `{"RestartCount":4,"State":{"StartedAt":"2026-12-25T02:00:00Z","OOMKilled":true}}`,
		"b": `{"RestartCount":2,"State":{"StartedAt":"2026-12-25T02:00:00Z"}}`,
	}
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		labels := `"Labels":{"com.docker.compose.project":"p","com.docker.compose.service":"api"}`
		status, body := http.StatusOK, `[{"Id":"a","Names":["/p-api-1"],`+labels+`},{"Id":"b","Names":["/p-api-2"],`+labels+`}]`
		if id, ok := strings.CutPrefix(strings.TrimSuffix(req.URL.Path, "/json"), "/containers/"); ok && id != "json" {
			if body = inspects[id]; body == "" {
				status = http.StatusInternalServerError
			}
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})
	metas, err := client.ContainerMetaMap(t.Context())
	if got := metas["p:api"]; err != nil || got.RestartCount != 6 || got.StartedAt.IsZero() || !got.OOMKilled {
		t.Fatalf("metas = %+v, %v", metas, err)
	}
	// Web would read the smaller sum, and the full one after it, as six restarts.
	delete(inspects, "a")
	if metas, _ = client.ContainerMetaMap(t.Context()); !metas["p:api"].StartedAt.IsZero() {
		t.Fatalf("a failed inspect must leave the start time out: %+v", metas)
	}
}

// The replies are the fields Docker sends with cgroup v2, and with v1 (total_* also counts the cgroups inside).
func TestContainerStatsMap(t *testing.T) {
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		status, body := http.StatusOK, `[{"Id":"v2","Names":["/p-api-1"],"State":"running","Labels":{"com.docker.compose.service":"api"}},`+
			`{"Id":"v1","Names":["/db"],"State":"running"},{"Id":"stopping","Names":["/job"],"State":"running"},{"Id":"fails","Names":["/web"],"State":"running"},`+
			`{"Id":"down","Names":["/old"],"State":"exited"}]`
		switch req.URL.Path {
		case "/containers/v2/stats":
			body = `{"read":"2027-01-01T00:00:00.5Z","precpu_stats":{"cpu_usage":{"total_usage":0}},
				"cpu_stats":{"cpu_usage":{"total_usage":7000},"throttling_data":{"periods":120,"throttled_periods":30}},
				"memory_stats":{"usage":1000,"limit":5000,"stats":{"anon":300,"file":700,"inactive_file":600,"active_file":100}}}`
		case "/containers/v1/stats":
			body = `{"read":"2027-01-01T00:00:00.5Z","cpu_stats":{"cpu_usage":{"total_usage":9},"throttling_data":{"periods":0}},
				"memory_stats":{"usage":1000,"max_usage":1200,"stats":{"cache":0,"inactive_file":10,"total_cache":500,"total_inactive_file":400}}}`
		case "/containers/stopping/stats":
			body = `{"read":"0001-01-01T00:00:00Z","cpu_stats":{},"memory_stats":{}}`
		case "/containers/fails/stats":
			status = http.StatusInternalServerError
		case "/containers/down/stats":
			t.Errorf("stats requested for a stopped container")
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})
	got, err := client.ContainerStatsMap(t.Context())
	at := time.Date(2027, 1, 1, 0, 0, 0, 5e8, time.UTC)
	want := map[string]ContainerStats{
		"v2":       {ServiceName: "api", ReadAt: at, CPU: 7000, Memory: 400, Periods: 120, ThrottledPeriods: 30},
		"v1":       {ServiceName: "db", ReadAt: at, CPU: 9, Memory: 600},
		"stopping": {ServiceName: "job"},
		"fails":    {ServiceName: "web"},
	}
	if err != nil || !maps.Equal(got, want) {
		t.Fatalf("got %+v, %v", got, err)
	}
}

func TestContainerMetaMapAddsUpLimits(t *testing.T) {
	inspects := map[string]string{
		"a":    `{"NanoCpus":500000000,"Memory":100}`,
		"b":    `{"CpuQuota":150000,"CpuPeriod":0,"Memory":200}`,
		"left": `{"NanoCpus":500000000,"Memory":100}`, // docker compose run
		"half": `{"NanoCpus":1000000000,"Memory":0}`,
		"down": `{"CpuQuota":50000,"CpuPeriod":200000,"Memory":300}`,
		"free": `{"CpuQuota":-1}`,
	}
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		row := func(id, service, state string) string {
			return `{"Id":"` + id + `","State":"` + state + `","Labels":{"com.docker.compose.project":"p","com.docker.compose.service":"` + service + `"}}`
		}
		body := "[" + strings.Join([]string{row("a", "api", "running"), row("left", "api", "exited"), row("b", "api", "running"),
			row("half", "mixed", "running"), row("free", "mixed", "running"), row("down", "old", "exited")}, ",") + "]"
		if id := strings.TrimSuffix(strings.TrimPrefix(req.URL.Path, "/containers/"), "/json"); inspects[id] != "" {
			body = `{"State":{"StartedAt":"2026-12-25T02:00:00Z"},"HostConfig":` + inspects[id] + `}`
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})
	metas, err := client.ContainerMetaMap(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]ContainerMeta{
		"p:api":   {CPULimit: 2, MemoryLimit: 300},
		"p:mixed": {}, // one replica may take the whole server
		"p:old":   {CPULimit: 0.25, MemoryLimit: 300},
	} {
		if got := metas[key]; got.CPULimit != want.CPULimit || got.MemoryLimit != want.MemoryLimit {
			t.Errorf("%s = %v cores, %d bytes, want %v, %d", key, got.CPULimit, got.MemoryLimit, want.CPULimit, want.MemoryLimit)
		}
	}
}

func TestServiceIPMapIdentifiesObserverByContainerName(t *testing.T) {
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		body := `[{"Id":"1","Names":["/everyup-ebpf"],"State":"running","NetworkSettings":{"Networks":{"mon":{"IPAddress":"172.19.0.2","GlobalIPv6Address":"fd00::2"}}}},` +
			`{"Id":"2","Names":["/app"],"State":"running","Labels":{"com.docker.compose.service":"everyup-ebpf"},"NetworkSettings":{"Networks":{"mon":{"IPAddress":"172.19.0.3"}}}}]`
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})
	services, observers, err := client.ServiceIPMap(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if services["172.19.0.2"] != "everyup-ebpf" || services["fd00::2"] != "everyup-ebpf" || !observers["172.19.0.2"] || !observers["fd00::2"] || observers["172.19.0.3"] {
		t.Fatalf("services=%v observers=%v", services, observers)
	}
}

// Two projects with the same service name must stay apart in every index the gateway uses.
func TestSameServiceNameInTwoProjects(t *testing.T) {
	client := NewDockerClient("tcp://unused", 0)
	client.client.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		body := `[{"Id":"0123456789abcdef","Names":["/shop-api-1"],"Image":"node:24","State":"running","Labels":{"com.docker.compose.project":"shop","com.docker.compose.service":"api"},"NetworkSettings":{"Networks":{"shop":{"IPAddress":"172.20.0.2"}}}},` +
			`{"Id":"b","Names":["/blog-api-1"],"Image":"python:3","State":"running","Labels":{"com.docker.compose.project":"blog","com.docker.compose.service":"api"},"NetworkSettings":{"Networks":{"blog":{"IPAddress":"172.21.0.2"}}}}]`
		switch {
		case strings.Contains(req.URL.Path, "/0123456789abcdef/top"):
			body = `{"Titles":["PID","CMD"],"Processes":[["11","node server.js"]]}`
		case strings.Contains(req.URL.Path, "/b/top"):
			body = `{"Titles":["PID","CMD"],"Processes":[["22","python app.py"]]}`
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})
	names, _, err := client.ServiceIPMap(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if names["172.20.0.2"] != "shop/api" || names["172.21.0.2"] != "blog/api" || names["shop-api-1"] != "shop/api" || names["0123456789ab"] != "shop/api" || names["/shop-api-1"] != "shop/api" {
		t.Fatalf("names = %v", names)
	}
	if name, ok := names["api"]; ok {
		t.Fatalf("shared alias resolved to %q", name)
	}
	pids, runtimes, err := client.ServiceProcessMaps(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if pids[11] != "shop/api" || pids[22] != "blog/api" || runtimes["shop/api"] != "node" || runtimes["blog/api"] != "python" {
		t.Fatalf("pids = %v runtimes = %v", pids, runtimes)
	}
}

func TestParseDockerLogLinesWithTimestamp(t *testing.T) {
	lines := parseDockerLogLines([]byte("2026-06-26T01:02:03.000000004Z hello world\nplain line\n"))
	if len(lines) != 2 {
		t.Fatalf("lines = %#v", lines)
	}
	if lines[0].Time.IsZero() || lines[0].Message != "hello world" {
		t.Fatalf("first line = %#v", lines[0])
	}
	if !lines[1].Time.IsZero() || lines[1].Message != "plain line" {
		t.Fatalf("second line = %#v", lines[1])
	}
}

func TestParseTopRows(t *testing.T) {
	titles := []string{"UID", "PID", "PPID", "CMD"}
	processes := [][]string{
		{"root", "768", "740", "java -jar /app.jar"},
		{"root", "not-a-pid", "740", "zombie"},
		{"root", "801"}, // short row: PID column present, CMD missing
		{"root"},        // short row: PID column missing, skipped
	}
	pids, cmds := parseTopRows(titles, processes)
	if len(pids) != 2 || pids[0] != 768 || pids[1] != 801 {
		t.Fatalf("pids = %v, want [768 801]", pids)
	}
	if len(cmds) != 2 || cmds[0] != "java -jar /app.jar" {
		t.Fatalf("cmds = %v", cmds)
	}

	if pids, _ := parseTopRows([]string{"UID", "CMD"}, processes); pids != nil {
		t.Fatalf("no PID column should yield nil, got %v", pids)
	}
}

func TestDetectRuntime(t *testing.T) {
	cases := []struct {
		image string
		cmds  []string
		want  string
	}{
		{"mycompany/api:1.2", []string{"java -jar /app.jar"}, "java"}, // custom image, cmd wins
		{"mycompany/web:latest", []string{"sh -c start", "/usr/bin/node server.js"}, "node"},
		{"backend:2", []string{"gunicorn app:app -w 4"}, "python"},
		{"tool:1", []string{"/usr/local/bin/python3.12 -m http.server"}, "python"},
		{"eclipse-temurin:17-jre", nil, "java"},            // image fallback
		{"node:20-alpine", []string{"/whoami"}, "node"},    // unknown cmd -> image
		{"traefik/whoami:latest", []string{"/whoami"}, ""}, // Go binary: unknown, by design
		{"python:3.12", nil, "python"},
		{"mcr.microsoft.com/dotnet/aspnet:8.0", nil, "dotnet"},
	}
	for _, tc := range cases {
		if got := detectRuntime(tc.image, tc.cmds); got != tc.want {
			t.Fatalf("detectRuntime(%q, %v) = %q, want %q", tc.image, tc.cmds, got, tc.want)
		}
	}
}
