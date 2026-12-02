package handlers_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// Unknown API paths and the removed public status page URLs are 404s, not the SPA's HTML shell.
func TestRemovedAndUnknownPathsAre404(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "not-found-1"))
	for _, path := range []string{"/api/v1/status-pages", "/api/v1/no-such-route"} {
		if resp, body := ts.doRequest(t, "GET", path, nil, auth...); resp.StatusCode != http.StatusNotFound || body.Success {
			t.Errorf("%s: %d %+v", path, resp.StatusCode, body)
		}
	}
	for _, path := range []string{"/status/acme", "/status/acme/badge/api/status.svg", "/api/v1/public/status/acme"} {
		resp, err := ts.App.Test(httptest.NewRequest("GET", path, nil), -1)
		if err != nil || resp.StatusCode == http.StatusOK {
			t.Errorf("%s: %v %v", path, resp, err)
		}
	}
}
