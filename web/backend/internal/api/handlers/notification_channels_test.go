package handlers_test

import (
	"encoding/json"
	"testing"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Webhook, email and ntfy channels: secrets are masked in the API, kept when the
// edit form sends them back masked, and private targets are refused (SSRF).
func TestNotificationChannel_NewTypes(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	// IP literals so validation needs no DNS.
	_, created := ts.doRequest(t, "POST", "/api/v1/notifications", map[string]interface{}{
		"name": "n8n", "type": "webhook",
		"config": map[string]string{"url": "https://1.1.1.1/hook/abc", "headerName": "X-Key", "headerValue": "s3cret"},
	}, auth...)
	if !created.Success {
		t.Fatalf("create webhook: %v", created.Error)
	}
	var ch models.NotificationChannel
	json.Unmarshal(created.Data, &ch)
	var shown models.WebhookConfig
	json.Unmarshal([]byte(ch.Config), &shown)
	if shown.URL != "***" || shown.HeaderValue != "***" || shown.HeaderName != "X-Key" {
		t.Fatalf("response config not masked: %s", ch.Config)
	}

	_, updated := ts.doRequest(t, "PUT", "/api/v1/notifications/"+ch.ID, map[string]interface{}{
		"name": "n8n", "type": "webhook",
		"config": map[string]string{"url": "***", "headerName": "X-Token", "headerValue": ""},
	}, auth...)
	if !updated.Success {
		t.Fatalf("update webhook: %v", updated.Error)
	}
	stored, _ := database.NewNotificationRepository().GetByID(ch.ID)
	var cfg models.WebhookConfig
	json.Unmarshal([]byte(stored.Config), &cfg)
	if cfg.URL != "https://1.1.1.1/hook/abc" || cfg.HeaderValue != "s3cret" || cfg.HeaderName != "X-Token" {
		t.Fatalf("stored after masked update = %+v", cfg)
	}

	for name, body := range map[string]map[string]interface{}{
		"private webhook": {"type": "webhook", "config": map[string]string{"url": "http://127.0.0.1:8080/hook"}},
		"metadata ntfy":   {"type": "ntfy", "config": map[string]string{"serverUrl": "http://169.254.169.254", "topic": "ops"}},
		"private smtp":    {"type": "email", "config": map[string]interface{}{"host": "192.168.0.10", "from": "a@b.c", "to": []string{"d@e.f"}}},
		"unknown type":    {"type": "pager", "config": map[string]string{}},
	} {
		body["name"] = name
		resp, _ := ts.doRequest(t, "POST", "/api/v1/notifications", body, auth...)
		if resp.StatusCode != 400 {
			t.Errorf("%s: status %d, want 400", name, resp.StatusCode)
		}
	}

	_, email := ts.doRequest(t, "POST", "/api/v1/notifications", map[string]interface{}{
		"name": "ops mail", "type": "email",
		"config": map[string]interface{}{"host": "1.1.1.1", "port": 587, "security": "starttls", "username": "u", "password": "pw", "from": "alerts@example.com", "to": []string{"ops@example.com"}},
	}, auth...)
	if !email.Success {
		t.Fatalf("create email: %v", email.Error)
	}
	json.Unmarshal(email.Data, &ch)
	var mail models.EmailConfig
	json.Unmarshal([]byte(ch.Config), &mail)
	if mail.Password != "***" || mail.Username != "u" || len(mail.To) != 1 {
		t.Fatalf("email config shown = %s", ch.Config)
	}
}
