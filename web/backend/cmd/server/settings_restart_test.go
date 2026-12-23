package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// The test binary re-executes itself as the real server (see startServer).
func TestMain(m *testing.M) {
	if os.Getenv("EVERYUP_TEST_SERVER") == "1" {
		main()
		return
	}
	os.Exit(m.Run())
}

const (
	testUser = "admin"
	testPass = "testpass123"
)

type savedValues struct {
	Alerts struct {
		ConsecutiveFailures int `json:"consecutiveFailures"`
	} `json:"alerts"`
	Retention struct {
		Metrics   string `json:"metrics"`
		Logs      string `json:"logs"`
		AuditDays int    `json:"auditDays"`
	} `json:"retention"`
	System struct {
		CollectInterval int `json:"collectInterval"`
	} `json:"system"`
}

func (s savedValues) String() string {
	return fmt.Sprintf("failures=%d metrics=%s logs=%s audit=%d interval=%d",
		s.Alerts.ConsecutiveFailures, s.Retention.Metrics, s.Retention.Logs, s.Retention.AuditDays, s.System.CollectInterval)
}

// withServer runs the server like a container: appDir is /app (config.json from the image),
// dataDir is the /app/data volume. It is killed when fn returns.
func withServer(t *testing.T, appDir, dataDir string, env []string, fn func(call func(method, path string, body any) savedValues)) {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()

	var out bytes.Buffer
	cmd := exec.Command(os.Args[0])
	cmd.Dir = appDir
	cmd.Stdout, cmd.Stderr = &out, &out
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, "EVERYUP_") {
			cmd.Env = append(cmd.Env, kv)
		}
	}
	cmd.Env = append(cmd.Env, "EVERYUP_TEST_SERVER=1", "EVERYUP_SERVER_HOST=127.0.0.1", fmt.Sprintf("EVERYUP_SERVER_PORT=%d", port),
		"EVERYUP_DATABASE_PATH="+filepath.Join(dataDir, "monitoring.db"),
		"EVERYUP_ADMIN_USERNAME="+testUser, "EVERYUP_ADMIN_PASSWORD="+testPass)
	cmd.Env = append(cmd.Env, env...)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		if t.Failed() {
			t.Logf("server log:\n%s", out.String())
		}
	}()

	base := fmt.Sprintf("http://127.0.0.1:%d/api/v1", port)
	client := &http.Client{Timeout: 10 * time.Second}
	for deadline := time.Now().Add(30 * time.Second); ; time.Sleep(100 * time.Millisecond) {
		if resp, err := client.Get(base + "/health"); err == nil {
			resp.Body.Close()
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("server did not start")
		}
	}

	var cookies []*http.Cookie
	call := func(method, path string, body any) savedValues {
		t.Helper()
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest(method, base+path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		for _, c := range cookies {
			req.AddCookie(c)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s %s: status %d", method, path, resp.StatusCode)
		}
		if c := resp.Cookies(); len(c) > 0 {
			cookies = c
		}
		var got struct {
			Data savedValues `json:"data"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&got)
		return got.Data
	}
	call("POST", "/auth/login", map[string]string{"username": testUser, "password": testPass})
	fn(call)
}

// Recreating the container replaces /app/config.json with the image's copy and keeps /app/data.
// Values saved on the settings screen must survive that; values nobody saved must keep following
// config.json, and environment variables win over both.
func TestSettingsSurviveContainerRecreation(t *testing.T) {
	image := func(metrics, logs string) string {
		dir := t.TempDir()
		cfg := fmt.Sprintf(`{"alerts":{"consecutiveFailures":3},"system":{"collectInterval":5},"retention":{"metrics":%q,"logs":%q}}`, metrics, logs)
		if err := os.WriteFile(filepath.Join(dir, "config.json"), []byte(cfg), 0644); err != nil {
			t.Fatal(err)
		}
		return dir
	}
	data := t.TempDir()
	check := func(step, appDir string, env []string, want string) {
		t.Helper()
		withServer(t, appDir, data, env, func(call func(string, string, any) savedValues) {
			if got := call("GET", "/settings", nil).String(); got != want {
				t.Errorf("%s:\n got %s\nwant %s", step, got, want)
			}
		})
	}

	old := image("7d", "3d")
	before, _ := os.ReadFile(filepath.Join(old, "config.json"))
	// Saved while EVERYUP_RETENTION_METRICS is set: that value must not be stored along with the others.
	withServer(t, old, data, []string{"EVERYUP_RETENTION_METRICS=60d"}, func(call func(string, string, any) savedValues) {
		call("PUT", "/settings", map[string]any{"retention": map[string]any{"logs": "30d"}})
		call("PUT", "/settings", map[string]any{"retention": map[string]any{"auditDays": 365}})
		call("PUT", "/settings", map[string]any{"alerts": map[string]any{"consecutiveFailures": 5}})
		// A client may send the whole payload back; only the changed field counts as saved.
		call("PUT", "/settings", map[string]any{
			"retention": map[string]any{"metrics": "60d", "logs": "30d", "auditDays": 365},
			"system":    map[string]any{"collectInterval": 60},
		})
	})
	if after, _ := os.ReadFile(filepath.Join(old, "config.json")); !bytes.Equal(before, after) {
		t.Errorf("saving settings rewrote config.json: %s", after)
	}

	// New image with a different default for the value nobody saved.
	next := image("14d", "3d")
	check("recreated container", next, nil, "failures=5 metrics=14d logs=30d audit=365 interval=60")
	check("environment variable wins", next, []string{"EVERYUP_RETENTION_LOGS=1d"}, "failures=5 metrics=14d logs=1d audit=365 interval=60")
	check("environment variable removed", next, nil, "failures=5 metrics=14d logs=30d audit=365 interval=60")
}

// v1.7.0 and earlier saved the screen's values in config.json. Where that file survives (only the
// binary was replaced, or config.json is mounted), it still counts.
func TestSettingsSavedByOlderVersionStillLoad(t *testing.T) {
	dir := t.TempDir()
	cfg := `{"alerts":{"consecutiveFailures":7},"system":{"collectInterval":30},"retention":{"metrics":"90d","logs":"30d","auditDays":180}}`
	if err := os.WriteFile(filepath.Join(dir, "config.json"), []byte(cfg), 0444); err != nil {
		t.Fatal(err)
	}
	data := t.TempDir()
	withServer(t, dir, data, nil, func(call func(string, string, any) savedValues) {
		if got, want := call("GET", "/settings", nil).String(), "failures=7 metrics=90d logs=30d audit=180 interval=30"; got != want {
			t.Fatalf("got %s\nwant %s", got, want)
		}
		// A read-only mount no longer blocks saving.
		call("PUT", "/settings", map[string]any{"retention": map[string]any{"logs": "14d"}})
	})
	withServer(t, dir, data, nil, func(call func(string, string, any) savedValues) {
		if got, want := call("GET", "/settings", nil).String(), "failures=7 metrics=90d logs=14d audit=180 interval=30"; got != want {
			t.Fatalf("got %s\nwant %s", got, want)
		}
	})
}
