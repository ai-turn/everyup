package checker

import (
	"runtime"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

func allowPrivate(t *testing.T, allow bool) {
	t.Helper()
	old := netguard.AllowPrivate
	netguard.AllowPrivate = allow
	t.Cleanup(func() { netguard.AllowPrivate = old })
}

func TestHTTPCheckKeywordAndRequest(t *testing.T) {
	var gotMethod, gotBody, gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotMethod, gotBody, gotAuth = r.Method, string(b), r.Header.Get("Authorization")
		io.WriteString(w, `{"status":"OK","db":"up"}`+strings.Repeat(" ", keywordReadLimit)+"TAIL")
	}))
	defer srv.Close()

	allowPrivate(t, false)
	if res := NewHTTPChecker().Check(&models.HTTPConfig{URL: srv.URL, Method: "GET", Timeout: 2000}); res.Status != models.CheckStatusFailure {
		t.Fatal("loopback reached without the opt-in")
	}
	allowPrivate(t, true)
	c := NewHTTPChecker()
	check := func(cfg models.HTTPConfig) *CheckResult {
		cfg.URL, cfg.Timeout = srv.URL, 2000
		if cfg.Method == "" {
			cfg.Method = "GET"
		}
		return c.Check(&cfg)
	}

	res := check(models.HTTPConfig{Method: "POST", Body: `{"ping":1}`, Headers: map[string]string{"Authorization": "Bearer x"}, Keyword: "ok"})
	if res.Status != models.CheckStatusSuccess || gotMethod != "POST" || gotBody != `{"ping":1}` || gotAuth != "Bearer x" {
		t.Fatalf("POST with body/header and case-insensitive keyword: %+v method=%s body=%q auth=%q", res, gotMethod, gotBody, gotAuth)
	}
	if res := check(models.HTTPConfig{Keyword: "ok", KeywordCaseSensitive: true}); res.Status != models.CheckStatusFailure || !strings.Contains(res.ErrorMessage, `"ok"`) {
		t.Fatalf("case-sensitive miss: %+v", res)
	}
	if res := check(models.HTTPConfig{Keyword: "TAIL"}); res.Status != models.CheckStatusFailure {
		t.Fatal("keyword past 64 KB must not count")
	}
	if res := check(models.HTTPConfig{Keyword: "down", KeywordMode: models.KeywordModeAbsent}); res.Status != models.CheckStatusSuccess {
		t.Fatalf("absent keyword missing: %+v", res)
	}
	if res := check(models.HTTPConfig{Keyword: "UP", KeywordMode: models.KeywordModeAbsent}); res.Status != models.CheckStatusFailure || !strings.Contains(res.ErrorMessage, "금지 키워드") {
		t.Fatalf("absent keyword present: %+v", res)
	}
}

// Ping needs an unprivileged ICMP socket; skip where the OS does not offer one (Windows, a
// restricted ping_group_range). The Docker image is covered by its own check.
func TestICMPCheckLoopback(t *testing.T) {
	allowPrivate(t, true)
	res := NewICMPChecker().Check(&models.TCPConfig{Host: "127.0.0.1", Timeout: 1000})
	if runtime.GOOS == "windows" && res.ErrorMessage != PingUnsupportedMessage {
		t.Fatalf("windows has no unprivileged ICMP socket; want the readable message, got %q", res.ErrorMessage)
	}
	if res.ErrorMessage == PingUnsupportedMessage || res.ErrorMessage == PingNotPermittedMessage {
		t.Skipf("no unprivileged ICMP here: %s", res.ErrorMessage)
	}
	if res.Status != models.CheckStatusSuccess {
		t.Fatalf("ping 127.0.0.1: %+v", res)
	}
	allowPrivate(t, false)
	if res := NewICMPChecker().Check(&models.TCPConfig{Host: "127.0.0.1", Timeout: 1000}); res.Status != models.CheckStatusFailure || !strings.Contains(res.ErrorMessage, netguard.AllowPrivateEnv) {
		t.Fatalf("ping loopback without opt-in: %+v", res)
	}
}
