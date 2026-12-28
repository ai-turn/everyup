package alerter

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// Every kind of alert opens the screen of what it is about, from the send to the link in the message.
func TestTargetLink_PerAlertKind(t *testing.T) {
	maintenanceFixture(t)
	now := time.Now()
	exec(t, `INSERT INTO direct_telemetry_connections (observed_service_id, api_key_hash, api_key_masked, signals, is_active, created_at, updated_at)
		VALUES ('app-a', 'h', 'm', '["logs"]', 1, ?, ?)`, now, now)
	if err := database.NewAgentRepository().UpsertServices("agent-a", now, []models.AgentService{{Key: "shop:web", Name: "web", Healthy: true, Seen: true}}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("EVERYUP_PUBLIC_URL", "https://up.example.com")
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { t.Setenv("EVERYUP_PUBLIC_URL", ""); config.Load("") })

	links := make(chan string, 1)
	hook := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		var p WebhookPayload
		_ = json.NewDecoder(r.Body).Decode(&p)
		links <- p.URL
	}))
	t.Cleanup(hook.Close)
	netguard.AllowPrivate = true
	t.Cleanup(func() { netguard.AllowPrivate = false })
	exec(t, `INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('ch', 'hook', 'webhook', ?, 1)`, `{"url":"`+hook.URL+`"}`)

	m := NewManager()
	rule := models.AlertRule{Operator: models.AlertOperatorGTE, Severity: models.AlertSeverityWarning}
	str := func(s string) *string { return &s }
	log := func(app, agent, name string) func() {
		return func() { m.DispatchLogAlertForRule(rule, app, agent, name, "error", "boom", nil) }
	}
	request := func(app, agent, name string) func() {
		return func() { m.DispatchApiRequestAlertForRule(rule, app, agent, name, "GET", "/", 500, 1) }
	}
	metric := func(app, agent, name string) func() {
		return func() { m.DispatchOtelMetricAlertForRule(rule, app, agent, name, "queue", "{}", 9) }
	}
	send := func(n Notification) func() { return func() { m.DispatchToChannels(n, nil) } }
	window := func(r models.AlertRule) func() {
		return send(Notification{AlertType: AlertTypeApiRequest, App: RuleApp(&r), ServerKey: "agent-a", Time: now})
	}
	for _, tc := range []struct {
		name, want string
		send       func()
	}{
		{"app log", "/logs/app-a?at=TIME&level=error", log("app-a", "", "app-a")},
		{"app request", "/api/app-a?at=TIME", request("app-a", "", "app-a")},
		{"app metric", "/metrics/app-a?at=TIME", metric("app-a", "", "app-a")},
		{"container log", "/services/agent-a/shop:web?tab=logs&at=TIME&level=error", log("", "agent-a", "web")},
		{"container request", "/services/agent-a/shop:web?tab=requests&at=TIME", request("", "agent-a", "web")},
		{"container metric", "/services/agent-a/shop:web?tab=metrics&at=TIME", metric("", "agent-a", "web")},
		{"unknown container", "/alerts?tab=history", log("", "agent-a", "gone")},
		{"unknown app", "/alerts?tab=history", log("legacy", "", "legacy")},
		{"error rate of an app", "/api/app-a?at=TIME", window(models.AlertRule{ServiceID: str("app-a")})},
		{"error rate of a container", "/services/agent-a/shop:web?tab=requests&at=TIME", window(models.AlertRule{AgentID: str("agent-a"), ServiceKey: str("shop:web")})},
		{"error rate of a whole Collector", "/servers/srv-a/api?at=TIME", window(models.AlertRule{AgentID: str("agent-a")})},
		{"resource", "/infrastructure/host-a", send(Notification{AlertType: AlertTypeResource, HostID: "host-a"})},
		{"breach of this server itself", "/incidents/b-3", send(Notification{AlertType: AlertTypeResource, HostID: webHostID, AckID: "b-3"})},
		{"monitor outage", "/uptime/mon-a", send(Notification{AlertType: AlertTypeEndpoint, ServiceID: "mon-a", AckID: "4"})},
		{"monitor recovery", "/incidents/4", send(Notification{AlertType: AlertTypeEndpoint, ServiceID: "mon-a", AckID: "4", Recovered: true})},
		{"monitor", "/uptime/mon-a", send(Notification{AlertType: AlertTypeEndpoint, ServiceID: "mon-a"})},
		{"container down", "/services/agent-a/shop:web", send(Notification{AlertType: AlertTypeEndpoint, ServiceID: "agent-a/shop:web"})},
		{"startup", "/alerts?tab=history", send(Notification{AlertType: AlertTypeSystem})},
	} {
		tc.send()
		select {
		case got := <-links:
			if u, err := url.Parse(got); err == nil && u.Query().Has("at") {
				if at, err := time.Parse(time.RFC3339, u.Query().Get("at")); err != nil || time.Since(at) > time.Minute {
					t.Errorf("%s: at = %q", tc.name, u.Query().Get("at"))
				}
				got = strings.Replace(got, "at="+url.QueryEscape(u.Query().Get("at")), "at=TIME", 1)
			}
			if got != "https://up.example.com"+tc.want {
				t.Errorf("%s: %s, want %s", tc.name, got, tc.want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%s: nothing sent", tc.name)
		}
	}
}
