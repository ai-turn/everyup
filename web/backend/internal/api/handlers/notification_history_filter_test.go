package handlers_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The history type filter takes a comma list, so one UI category can cover
// several stored alert types (업타임 = endpoint + uptime). An old browser tab still sends "healthcheck".
func TestNotificationHistory_AlertTypeList(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	if err := database.NewNotificationRepository().Create(&models.NotificationChannel{
		ID: "c1", Name: "ops", Type: "slack", Config: `{"webhookUrl":"https://hooks.slack.com/services/x"}`, IsEnabled: true, CreatedAt: time.Now(),
	}); err != nil {
		t.Fatalf("channel: %v", err)
	}
	repo := database.NewNotificationHistoryRepository()
	for _, alertType := range []string{"endpoint", "uptime", "otel_metric", "log"} {
		if err := repo.Create(&models.NotificationHistory{
			ChannelID: "c1", ChannelName: "ops", ChannelType: "slack", AlertType: alertType,
			Message: alertType, Status: "sent", CreatedAt: time.Now(),
		}); err != nil {
			t.Fatalf("seed %s: %v", alertType, err)
		}
	}

	for _, tc := range []struct {
		query string
		want  int
	}{
		{"endpoint,uptime", 2},
		{"endpoint,healthcheck", 2},
		{"otel_metric", 1},
		{"", 4},
	} {
		path := "/api/v1/notification-history"
		if tc.query != "" {
			path += "?alert_type=" + tc.query
		}
		_, result := ts.doRequest(t, "GET", path, nil, auth...)
		if !result.Success {
			t.Fatalf("%s: %v", tc.query, result.Error)
		}
		var page struct {
			Items []struct {
				AlertType string `json:"alertType"`
			} `json:"items"`
			Total int `json:"total"`
		}
		if err := json.Unmarshal(result.Data, &page); err != nil {
			t.Fatal(err)
		}
		if len(page.Items) != tc.want || page.Total != tc.want {
			t.Errorf("alert_type=%q: items=%d total=%d, want %d", tc.query, len(page.Items), page.Total, tc.want)
		}
	}
}

// A new install has sent nothing: the stats are zeros, not a 500 from an unencodable NaN.
func TestNotificationHistory_StatsWithoutHistory(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	resp, got := ts.doRequest(t, "GET", "/api/v1/notification-history/stats", nil, auth...)
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(got.Data), `"successRate":0`) {
		t.Fatalf("status=%d body=%s", resp.StatusCode, got.Data)
	}
}
