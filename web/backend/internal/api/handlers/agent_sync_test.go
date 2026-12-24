package handlers_test

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
)

// Fiber reuses the request buffer, so an evaluator that outlives the response must own its server ID:
// a mangled ID is a server nobody put in maintenance, and its alerts would go out.
func TestAgentSyncKeepsTheServerIDAfterTheResponse(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "agent-sync-1"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "srv"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	key := authHeader(decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey)
	for _, r := range []map[string]any{
		{"name": "cpu", "type": "resource", "metric": "cpu", "operator": "gt", "threshold": 80, "cooldown": 300},
		{"name": "down", "type": "service", "metric": "http_status", "operator": "gte", "threshold": 500},
	} {
		if _, res := ts.doRequest(t, "POST", "/api/v1/alert-rules", r, auth...); !res.Success {
			t.Fatalf("rule: %+v", res.Error)
		}
	}

	for i := 0; i < 40; i++ {
		ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/metrics", map[string]any{"cpuUsage": 97}, key...)
		ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/services", map[string]any{"observedAt": time.Now(),
			"services": []map[string]any{{"key": "ctr", "name": "ctr", "seen": true, "healthy": false, "lastStatus": 503}}}, key...)
		ts.doRequest(t, "GET", "/api/v1/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", nil)
	}
	time.Sleep(300 * time.Millisecond)

	rows, err := database.DB.Query(`SELECT host_id FROM alert_rule_state`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	seen := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		seen[id] = true
	}
	if len(seen) != 2 || !seen[agentID] || !seen[agentID+"/ctr"] {
		t.Fatalf("rules judged %v, want only %s and its container", seen, agentID)
	}
}
