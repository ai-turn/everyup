package handlers_test

import (
	"testing"
	"time"

	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"

	"github.com/aiturn/everyup/internal/database"
)

// From the reports of a server to the alert and the screens it opens.
func TestDiskForecastFromReportsToScreens(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "disk-forecast-1"))
	_, result := ts.doRequest(t, "POST", "/api/v1/infrastructure-resources", map[string]any{"name": "web-01", "adapter": "otel-collector"}, auth...)
	host := decodeData[struct{ ID, ApiKey string }](t, result.Data)
	if resp, res := ts.doRequest(t, "POST", "/api/v1/alert-rules/preset-disk-forecast/toggle", nil, auth...); resp.StatusCode != 200 {
		t.Fatalf("toggle: %d %+v", resp.StatusCode, res.Error)
	}

	const gib = 1 << 30
	start := time.Now().Truncate(10 * time.Minute).Add(-3 * time.Hour)
	for i := 0; i <= 18; i++ {
		at := start.Add(time.Duration(i) * 10 * time.Minute)
		stamp := uint64(at.UnixNano())
		data := 70 + float64(i)/2 // 3% an hour
		req := &collectormetricspb.ExportMetricsServiceRequest{ResourceMetrics: []*metricspb.ResourceMetrics{{ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: []*metricspb.Metric{
			hostGauge("system.filesystem.usage", "By", 85*gib, stamp, "state", "used", "device", "/dev/sda1", "mountpoint", "/"),
			hostGauge("system.filesystem.usage", "By", 15*gib, stamp, "state", "free", "device", "/dev/sda1", "mountpoint", "/"),
			hostGauge("system.filesystem.usage", "By", data*gib, stamp, "state", "used", "device", "/dev/sdb1", "mountpoint", "/data"),
			hostGauge("system.filesystem.usage", "By", (100-data)*gib, stamp, "state", "free", "device", "/dev/sdb1", "mountpoint", "/data"),
		}}}}}}
		if status := postOTLPStatus(t, ts, "/api/v1/otlp/v1/metrics", host.ApiKey, req); status != 200 {
			t.Fatalf("metrics: %d", status)
		}
	}

	type forecast struct {
		Mount                            string
		Percent, BytesPerHour, HoursLeft float64
	}
	type history struct {
		Points        []struct{ DiskMount string }
		DiskForecasts []forecast
		Disk          *struct {
			Mount  string
			Points []struct {
				Timestamp time.Time
				Usage     float64
			}
		}
	}
	_, result = ts.doRequest(t, "GET", "/api/v1/hosts/"+host.ID+"/system/metrics?range=6h&disk=%2Fdata", nil, auth...)
	got := decodeData[history](t, result.Data)
	if len(got.DiskForecasts) != 1 || got.DiskForecasts[0].Mount != "/data" || got.DiskForecasts[0].Percent != 79 ||
		got.DiskForecasts[0].HoursLeft < 6.9 || got.DiskForecasts[0].HoursLeft > 7.1 {
		t.Errorf("forecasts = %+v", got.DiskForecasts)
	}
	if got.Disk == nil || got.Disk.Mount != "/data" || len(got.Disk.Points) != 19 || got.Disk.Points[18].Usage != 79 || got.Points[0].DiskMount != "/" {
		t.Errorf("history = %s", result.Data)
	}

	// The rules are judged in the background.
	type incident struct {
		TargetID, TargetPath, Message string
		Disk                          *string
	}
	var opened string
	for i := 0; i < 100 && opened == ""; i++ {
		database.DB.QueryRow(`SELECT 'b-' || id FROM alert_breaches WHERE target_id = ?`, database.DiskTarget(host.ID, "/data")).Scan(&opened)
		time.Sleep(20 * time.Millisecond)
	}
	_, result = ts.doRequest(t, "GET", "/api/v1/incidents/"+opened, nil, auth...)
	if in := decodeData[incident](t, result.Data); in.TargetID != host.ID || in.TargetPath != "/infrastructure/"+host.ID || in.Disk == nil || *in.Disk != "/data" {
		t.Errorf("incident %q = %s", opened, result.Data)
	}

	if err := database.NewInfrastructureResourceRepository().Delete(host.ID); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM disk_usage`).Scan(&left); err != nil || left != 0 {
		t.Errorf("%d disk rows left after the server was deleted (%v)", left, err)
	}
}

func TestDiskForecastRuleValidation(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "disk-forecast-2"))
	for _, tc := range []struct {
		change map[string]any
		want   int
	}{
		{map[string]any{}, 201},
		{map[string]any{"threshold": 0.5}, 400},
		{map[string]any{"threshold": 200}, 400},
		{map[string]any{"operator": "gt"}, 400},
		{map[string]any{"type": "service"}, 400},
	} {
		body := map[string]any{"name": "disk", "type": "resource", "metric": "disk_forecast", "operator": "lte", "threshold": 12, "duration": 1, "severity": "warning"}
		for k, v := range tc.change {
			body[k] = v
		}
		if resp, res := ts.doRequest(t, "POST", "/api/v1/alert-rules", body, auth...); resp.StatusCode != tc.want {
			t.Errorf("%v: %d %+v, want %d", tc.change, resp.StatusCode, res.Error, tc.want)
		}
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/alert-rules/preset-disk-forecast", map[string]any{"threshold": 500}, auth...); resp.StatusCode != 400 {
		t.Errorf("update past a week: %d, want 400", resp.StatusCode)
	}
}
