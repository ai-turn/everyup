package handlers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/api/middleware"
)

func TestPushMonitorSignals(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	monitor := map[string]interface{}{"name": "nightly-backup", "type": "push", "interval": 86400, "gracePeriod": 1800}

	_, created := ts.doRequest(t, "POST", "/api/v1/services", monitor, auth...)
	if !created.Success {
		t.Fatalf("create push monitor: %v", created.Error)
	}
	var m struct {
		ID          string `json:"id"`
		PushToken   string `json:"pushToken"`
		GracePeriod int    `json:"gracePeriod"`
		Interval    int    `json:"interval"`
		URL         string `json:"url"`
	}
	if err := json.Unmarshal(created.Data, &m); err != nil {
		t.Fatal(err)
	}
	if len(m.PushToken) < 20 || m.GracePeriod != 1800 || m.URL != "" {
		t.Fatalf("unexpected push monitor: %+v", m)
	}

	push := func(path string) int {
		resp, err := ts.App.Test(httptest.NewRequest(http.MethodGet, "/api/v1/push/"+path, nil))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		return resp.StatusCode
	}
	checks := func() []struct {
		Status       string `json:"status"`
		ErrorMessage string `json:"errorMessage"`
	} {
		_, res := ts.doRequest(t, "GET", "/api/v1/services/"+m.ID+"/metrics?limit=10", nil, auth...)
		var out []struct {
			Status       string `json:"status"`
			ErrorMessage string `json:"errorMessage"`
		}
		_ = json.Unmarshal(res.Data, &out)
		return out
	}
	activeIncidents := func() int {
		_, res := ts.doRequest(t, "GET", "/api/v1/services/"+m.ID+"/incidents", nil, auth...)
		var out []struct {
			Active bool `json:"active"`
		}
		_ = json.Unmarshal(res.Data, &out)
		n := 0
		for _, i := range out {
			if i.Active {
				n++
			}
		}
		return n
	}

	if code := push(m.PushToken); code != http.StatusOK {
		t.Fatalf("signal status=%d", code)
	}
	if got := checks(); len(got) != 1 || got[0].Status != "success" {
		t.Fatalf("after a signal: %+v", got)
	}
	_, res := ts.doRequest(t, "GET", "/api/v1/services/"+m.ID, nil, auth...)
	var due struct{ LastPushAt, PushDueAt time.Time }
	if err := json.Unmarshal(res.Data, &due); err != nil {
		t.Fatal(err)
	}
	if want := due.LastPushAt.Add(time.Duration(m.Interval+m.GracePeriod) * time.Second); due.PushDueAt.Sub(want).Abs() > time.Second {
		t.Fatalf("pushDueAt = %v, want %v", due.PushDueAt, want)
	}
	// An explicit failure opens an incident at once: the job itself said it failed.
	if code := push(m.PushToken + "/fail?msg=disk%20full"); code != http.StatusOK {
		t.Fatalf("fail signal status=%d", code)
	}
	if got := checks(); len(got) != 2 || got[0].Status != "failure" || got[0].ErrorMessage != "disk full" {
		t.Fatalf("after a failure: %+v", got)
	}
	if n := activeIncidents(); n != 1 {
		t.Fatalf("active incidents after failure = %d, want 1", n)
	}
	if code := push(m.PushToken + "?status=ok"); code != http.StatusOK {
		t.Fatalf("recovery signal status=%d", code)
	}
	if n := activeIncidents(); n != 0 {
		t.Fatalf("active incidents after recovery = %d, want 0", n)
	}

	// Saving keeps the URL; the type cannot change.
	_, saved := ts.doRequest(t, "PUT", "/api/v1/services/"+m.ID, map[string]interface{}{"name": "nightly-backup", "type": "push", "interval": 3600, "gracePeriod": 60}, auth...)
	if !saved.Success || !json.Valid(saved.Data) {
		t.Fatalf("save: %v", saved.Error)
	}
	if code := push(m.PushToken); code != http.StatusOK {
		t.Fatalf("signal after save status=%d", code)
	}
	if _, res := ts.doRequest(t, "PUT", "/api/v1/services/"+m.ID, map[string]interface{}{"name": "x", "type": "http", "url": "https://example.com"}, auth...); res.Success {
		t.Fatal("push monitor changed to http")
	}

	// Paused: the job still gets 200, nothing is recorded.
	before := len(checks())
	_, paused := ts.doRequest(t, "PUT", "/api/v1/services/"+m.ID, map[string]interface{}{"name": "nightly-backup", "type": "push", "interval": 3600, "isActive": false}, auth...)
	if !paused.Success {
		t.Fatalf("pause: %v", paused.Error)
	}
	if code := push(m.PushToken); code != http.StatusOK || len(checks()) != before {
		t.Fatalf("paused monitor recorded a signal (status=%d)", code)
	}

	// A new URL retires the old one.
	_, regen := ts.doRequest(t, "POST", "/api/v1/services/"+m.ID+"/push-token", nil, auth...)
	var fresh struct {
		PushToken string `json:"pushToken"`
	}
	if err := json.Unmarshal(regen.Data, &fresh); err != nil || fresh.PushToken == "" || fresh.PushToken == m.PushToken {
		t.Fatalf("regenerate: %v %+v", regen.Error, fresh)
	}
	if code := push(m.PushToken); code != http.StatusNotFound {
		t.Fatalf("old URL status=%d, want 404", code)
	}
	if code := push(fresh.PushToken); code != http.StatusOK {
		t.Fatalf("new URL status=%d", code)
	}
}

func TestPushMonitorValidation(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	for _, body := range []map[string]interface{}{
		{"name": "too-often", "type": "push", "interval": 10},
		{"name": "negative-grace", "type": "push", "interval": 60, "gracePeriod": -1},
	} {
		if _, res := ts.doRequest(t, "POST", "/api/v1/services", body, auth...); res.Success {
			t.Errorf("%v was accepted", body["name"])
		}
	}
}

func TestRedactPathHidesPushToken(t *testing.T) {
	if got := middleware.RedactPath("/api/v1/push/abcDEF123/fail"); got != "/api/v1/push/***/fail" {
		t.Fatalf("RedactPath = %q", got)
	}
}
