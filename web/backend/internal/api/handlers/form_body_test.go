package handlers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"
)

// Every write address answers a form body it cannot use with an ordinary response, signed in or not.
func TestFormBodiesNeverFailTheServer(t *testing.T) {
	loadTestConfig(t) // saving the settings needs one
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "password123")
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "srv"}, authHeader(token)...)
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(created.Data, &agent); err != nil || agent.ID == "" {
		t.Fatalf("create agent: %v %s", err, created.Data)
	}
	agentKey := revealAgentAPIKey(t, ts, agent.ID, authHeader(token)...)

	// The lists of objects in the request bodies.
	form := url.Values{
		"services.999999999999999999.name":  {"x"},
		"events.999999999999999999.message": {"x"},
	}
	// The first round goes without credentials, before the sign-in limiter has counted enough to answer 429.
	// The admin comes last, because its round issues a new agent key.
	for _, credential := range []string{"", agentKey, token} {
		for _, route := range ts.App.GetRoutes(true) {
			// Resetting the accounts would turn the remaining answers into 401s.
			if route.Method != http.MethodPost && route.Method != http.MethodPut || !strings.HasPrefix(route.Path, "/api/v1/") || route.Path == "/api/v1/auth/reset" {
				continue
			}
			path := strings.NewReplacer(":agentId", agent.ID, ":", "", "*", "x").Replace(route.Path)
			req := httptest.NewRequest(route.Method, path, strings.NewReader(form.Encode()))
			req.Header.Set(fiber.HeaderContentType, fiber.MIMEApplicationForm)
			if credential != "" {
				req.Header.Set(fiber.HeaderAuthorization, "Bearer "+credential)
			}
			resp, err := ts.App.Test(req, -1)
			if err != nil {
				t.Fatalf("%s %s: %v", route.Method, route.Path, err)
			}
			resp.Body.Close()
			if resp.StatusCode >= 500 {
				t.Errorf("%s %s (with credentials: %v) = %d", route.Method, route.Path, credential != "", resp.StatusCode)
			}
		}
	}
}
