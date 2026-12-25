package handlers_test

import "testing"

// The two outage metrics only make sense on their own rule type, and no_report not below 2 minutes.
func TestAlertRule_OutageMetrics(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	for _, tc := range []struct {
		name, method, path string
		body               map[string]interface{}
		want               int
	}{
		{"no_report", "POST", "", map[string]interface{}{"name": "r", "type": "resource", "metric": "no_report", "duration": 10}, 201},
		{"no_report too short", "POST", "", map[string]interface{}{"name": "r", "type": "resource", "metric": "no_report", "duration": 1}, 400},
		{"no_report as an uptime rule", "POST", "", map[string]interface{}{"name": "r", "type": "service", "metric": "no_report", "duration": 5}, 400},
		{"container_down", "POST", "", map[string]interface{}{"name": "r", "type": "service", "metric": "container_down", "duration": 3}, 201},
		{"container_down as an infrastructure rule", "POST", "", map[string]interface{}{"name": "r", "type": "resource", "metric": "container_down", "duration": 3}, 400},
		{"container_down on a monitor", "POST", "", map[string]interface{}{"name": "r", "type": "service", "metric": "container_down", "serviceId": "mon-1"}, 400},
		{"built-in rule to 10 minutes", "PUT", "/preset-no-report", map[string]interface{}{"duration": 10}, 200},
		{"built-in rule to 1 minute", "PUT", "/preset-no-report", map[string]interface{}{"duration": 1}, 400},
		{"built-in rule deleted", "DELETE", "/preset-container-down", nil, 200},
	} {
		resp, _ := ts.doRequest(t, tc.method, "/api/v1/alert-rules"+tc.path, tc.body, auth...)
		if resp.StatusCode != tc.want {
			t.Errorf("%s: got %d, want %d", tc.name, resp.StatusCode, tc.want)
		}
	}
}
