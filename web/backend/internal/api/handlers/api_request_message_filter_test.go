package handlers_test

import (
	"encoding/json"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func TestErrorGroupMessageFilterForDirectAndAgent(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, created := ts.doRequest(t, "POST", "/api/v1/observed-services", map[string]interface{}{
		"name": "orders", "signals": []string{"traces"},
	}, auth...)
	var observed models.ObservedService
	if err := json.Unmarshal(created.Data, &observed); err != nil {
		t.Fatal(err)
	}
	agent := models.Agent{ID: "agent-message-filter", Name: "host", LastSeenAt: time.Now()}
	agentRepo := database.NewAgentRepository()
	if err := agentRepo.UpsertAgent(agent); err != nil {
		t.Fatal(err)
	}
	if err := agentRepo.UpsertServices(agent.ID, time.Now(), []models.AgentService{{AgentID: agent.ID, Key: "api", Name: "orders", Seen: true}}); err != nil {
		t.Fatal(err)
	}
	for _, direct := range []bool{true, false} {
		t.Run(strconv.FormatBool(direct), func(t *testing.T) {
			base := "/api/v1/agents/" + agent.ID + "/services/api"
			var rows []models.ApiRequest
			for i, message := range []string{"upstream timeout", "connection refused", "", ""} {
				row := models.ApiRequest{RequestID: strconv.Itoa(i), Method: "POST", Path: "/orders", PathTemplate: "/orders", StatusCode: 200, IsError: i < 3, Error: message, CreatedAt: time.Now()}
				if direct {
					row.ServiceID = observed.ID
					base = "/api/v1/observed-services/" + observed.ID
				} else {
					row.AgentID = agent.ID
					row.ServiceName = "orders"
				}
				rows = append(rows, row)
			}
			if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
				t.Fatal(err)
			}
			for _, message := range []string{"upstream timeout", "connection refused", ""} {
				q := url.Values{"method": {"POST"}, "pathTemplate": {"/orders"}, "minStatus": {"200"}, "maxStatus": {"200"}, "errorMessage": {message}}
				_, response := ts.doRequest(t, "GET", base+"/requests?"+q.Encode(), nil, auth...)
				var result struct {
					Data  []models.ApiRequest `json:"data"`
					Total int                 `json:"total"`
				}
				if err := json.Unmarshal(response.Data, &result); err != nil {
					t.Fatal(err)
				}
				if result.Total != 1 || len(result.Data) != 1 || result.Data[0].Error != message || !result.Data[0].IsError {
					t.Fatalf("message %q: %+v", message, result)
				}
			}
			_, response := ts.doRequest(t, "GET", base+"/requests?method=POST&pathTemplate=%2Forders", nil, auth...)
			var result struct {
				Total int `json:"total"`
			}
			if err := json.Unmarshal(response.Data, &result); err != nil {
				t.Fatal(err)
			}
			if result.Total != 4 {
				t.Fatalf("clearing message filter must restore endpoint: %+v", result)
			}
		})
	}
}
