package handlers_test

import (
	"encoding/json"
	"testing"
)

// Resource and request evaluators read the cooldown, so 0 would re-alert on every check: the API
// rejects it with INVALID_COOLDOWN. Ingest-time rules store 0 and must keep accepting it.
func TestAlertRuleCooldownValidation(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	create := func(body map[string]interface{}) (string, int) {
		t.Helper()
		resp, result := ts.doRequest(t, "POST", "/api/v1/alert-rules", body, auth...)
		if resp.StatusCode != 201 {
			return "", resp.StatusCode
		}
		var rule struct {
			ID       string `json:"id"`
			Cooldown int    `json:"cooldown"`
		}
		if err := json.Unmarshal(result.Data, &rule); err != nil {
			t.Fatal(err)
		}
		return rule.ID, rule.Cooldown
	}
	resourceID, cooldown := create(map[string]interface{}{"name": "cpu", "type": "resource", "metric": "cpu", "threshold": 80})
	if resourceID == "" || cooldown != 300 {
		t.Fatalf("omitted cooldown should default to 300, got id=%q cooldown=%d", resourceID, cooldown)
	}
	uptimeID, _ := create(map[string]interface{}{"name": "http", "type": "service", "metric": "http_status", "threshold": 400, "cooldown": 0})
	if uptimeID == "" {
		t.Fatal("uptime rule with cooldown 0 should be created")
	}

	cases := []struct {
		name, method, path string
		body               map[string]interface{}
		want               int
	}{
		{"create resource, negative", "POST", "/api/v1/alert-rules", map[string]interface{}{"name": "cpu", "type": "resource", "metric": "cpu", "threshold": 80, "cooldown": -1}, 400},
		{"create resource, over a day", "POST", "/api/v1/alert-rules", map[string]interface{}{"name": "cpu", "type": "resource", "metric": "cpu", "threshold": 80, "cooldown": 86401}, 400},
		{"update resource to 0", "PUT", "/api/v1/alert-rules/" + resourceID, map[string]interface{}{"cooldown": 0}, 400},
		{"update resource to a day", "PUT", "/api/v1/alert-rules/" + resourceID, map[string]interface{}{"cooldown": 86400}, 200},
		{"update uptime to 0", "PUT", "/api/v1/alert-rules/" + uptimeID, map[string]interface{}{"cooldown": 0}, 200},
		{"update uptime negative", "PUT", "/api/v1/alert-rules/" + uptimeID, map[string]interface{}{"cooldown": -5}, 400},
	}
	for _, tc := range cases {
		resp, result := ts.doRequest(t, tc.method, tc.path, tc.body, auth...)
		if resp.StatusCode != tc.want {
			t.Errorf("%s: status = %d (%v), want %d", tc.name, resp.StatusCode, result.Error, tc.want)
			continue
		}
		if tc.want == 400 && (result.Error == nil || result.Error.Code != "INVALID_COOLDOWN") {
			t.Errorf("%s: error = %v, want INVALID_COOLDOWN", tc.name, result.Error)
		}
	}
}
