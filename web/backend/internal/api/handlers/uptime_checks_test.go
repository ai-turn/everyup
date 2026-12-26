package handlers_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/netguard"
)

// Credential headers are masked in responses, kept when sent back masked, and stored
// encrypted. A private target is refused with a code the form turns into the opt-in hint.
func TestUptimeMonitorHTTPOptions(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	body := map[string]interface{}{
		"name": "api", "type": "http", "url": "https://1.1.1.1/health", "interval": 3600,
		"method":  "post",
		"headers": map[string]string{"Authorization": "Bearer s3cret", "Accept": "application/json"},
		"body":    `{"ping":1}`, "keyword": " ok ", "keywordMode": "absent",
	}
	_, created := ts.doRequest(t, "POST", "/api/v1/services", body, auth...)
	if !created.Success {
		t.Fatalf("create: %v", created.Error)
	}
	var monitor struct {
		ID          string            `json:"id"`
		Method      string            `json:"method"`
		Headers     map[string]string `json:"headers"`
		Keyword     string            `json:"keyword"`
		KeywordMode string            `json:"keywordMode"`
	}
	json.Unmarshal(created.Data, &monitor)
	if monitor.Method != "POST" || monitor.Keyword != "ok" || monitor.KeywordMode != "absent" ||
		monitor.Headers["Authorization"] != "***" || monitor.Headers["Accept"] != "application/json" {
		t.Fatalf("created monitor: %+v", monitor)
	}

	var stored string
	database.DB.QueryRow(`SELECT headers FROM services WHERE id = ?`, monitor.ID).Scan(&stored)
	if stored == "" || json.Valid([]byte(stored)) {
		t.Fatalf("headers must be stored encrypted, got %q", stored)
	}

	body["headers"] = map[string]string{"Authorization": "***", "Accept": "text/plain"}
	if _, updated := ts.doRequest(t, "PUT", "/api/v1/services/"+monitor.ID, body, auth...); !updated.Success {
		t.Fatalf("update: %v", updated.Error)
	}
	saved, _ := database.NewServiceRepository().GetByID(monitor.ID)
	if saved.Headers["Authorization"] != "Bearer s3cret" || saved.Headers["Accept"] != "text/plain" {
		t.Fatalf("masked header was not kept: %+v", saved.Headers)
	}

	for url, code := range map[string]string{
		"http://127.0.0.1:8080/":         "PRIVATE_TARGET_BLOCKED",
		"http://169.254.169.254/latest/": "METADATA_TARGET_BLOCKED",
		"http://db01.invalid/":           "TARGET_NOT_FOUND",
	} {
		_, res := ts.doRequest(t, "POST", "/api/v1/services", map[string]interface{}{"name": "internal", "type": "http", "url": url}, auth...)
		if res.Success || res.Error == nil || res.Error.Code != code {
			t.Fatalf("%s: want %s, got %+v", url, code, res.Error)
		}
	}
	netguard.AllowPrivate = true
	t.Cleanup(func() { netguard.AllowPrivate = false })
	if _, res := ts.doRequest(t, "POST", "/api/v1/services", map[string]interface{}{"name": "internal", "type": "icmp", "host": "127.0.0.1", "interval": 3600}, auth...); !res.Success {
		t.Fatalf("private ping target with the opt-in: %v", res.Error)
	}
}

// The same admin switch opens private addresses to the webhook, email and ntfy channels;
// metadata stays refused, and the codes match the uptime form's.
func TestNotificationChannelsFollowPrivateSwitch(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	webhook := map[string]interface{}{"name": "lan hook", "type": "webhook", "config": map[string]string{"url": "http://127.0.0.1:8080/hook"}}
	smtp := map[string]interface{}{"name": "relay", "type": "email", "config": map[string]interface{}{"host": "127.0.0.1", "port": 25, "security": "none", "from": "a@b.c", "to": []string{"d@e.f"}}}
	metadata := map[string]interface{}{"name": "meta", "type": "ntfy", "config": map[string]string{"serverUrl": "http://169.254.169.254", "topic": "ops"}}

	if _, res := ts.doRequest(t, "POST", "/api/v1/notifications", webhook, auth...); res.Success || res.Error.Code != "PRIVATE_TARGET_BLOCKED" {
		t.Fatalf("private webhook without the switch: %+v", res.Error)
	}
	unknown := map[string]interface{}{"name": "typo", "type": "webhook", "config": map[string]string{"url": "http://db01.invalid/hook"}}
	if _, res := ts.doRequest(t, "POST", "/api/v1/notifications", unknown, auth...); res.Success || res.Error.Code != "TARGET_NOT_FOUND" || !strings.Contains(res.Error.Message, "'db01.invalid'") {
		t.Fatalf("webhook to a name that does not resolve: %+v", res.Error)
	}
	netguard.AllowPrivate = true
	t.Cleanup(func() { netguard.AllowPrivate = false })
	for _, body := range []map[string]interface{}{webhook, smtp} {
		if _, res := ts.doRequest(t, "POST", "/api/v1/notifications", body, auth...); !res.Success {
			t.Fatalf("%s with the switch: %+v", body["name"], res.Error)
		}
	}
	if _, res := ts.doRequest(t, "POST", "/api/v1/notifications", metadata, auth...); res.Success || res.Error.Code != "METADATA_TARGET_BLOCKED" {
		t.Fatalf("metadata ntfy with the switch: %+v", res.Error)
	}
}
