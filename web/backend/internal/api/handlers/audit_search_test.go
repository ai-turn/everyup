package handlers_test

import (
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The screen says "로그인 실패", the row stores auth.login.failed: a term matches on its codes as well
// as on its text, and every term has to match.
func TestAudit_SearchTermsMatchTextOrCodes(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "admin", "password": "wrong-pass"})
	ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "ghost", "password": "wrong-pass"})
	id, _ := createUser(t, "minji", "viewer", "minjipass1")
	ts.doRequest(t, "PUT", fmt.Sprintf("/api/v1/users/%d/role", id), map[string]string{"role": "admin"}, auth...)
	database.NewAuditRepository().Record(models.Actor{Kind: models.ActorToken, UserID: id, Name: "ci"}, models.AuditMonitor, "server.create", "web-1", "", nil)

	failed := `{"q":"실패","actions":["auth.login.failed"]}`
	for _, tc := range []struct {
		terms string
		want  []string // username/action
	}{
		{failed, []string{"ghost/auth.login.failed", "admin/auth.login.failed"}},
		{failed + `,{"q":"ghost"}`, []string{"ghost/auth.login.failed"}},
		{`{"q":"없는","parts":["\"reason\":\"unknown_account\""]}`, []string{"ghost/auth.login.failed"}},
		{`{"q":"역할","fields":["role"]}`, []string{"admin/user.role"}},
		{`{"q":"토큰","actors":["token"]}`, []string{"ci/server.create"}},
		{`{"q":"minji"},{"q":"서버","actions":["server.create"]}`, []string{"ci/server.create"}}, // by the token's owner
		{`{"q":"%"}`, nil},
	} {
		got := []string{}
		for _, r := range auditRows(t, ts, auth, "terms="+url.QueryEscape("["+tc.terms+"]")) {
			got = append(got, r.Username+"/"+r.Action)
		}
		if strings.Join(got, " ") != strings.Join(tc.want, " ") {
			t.Errorf("terms %s = %v, want %v", tc.terms, got, tc.want)
		}
	}

	eleven := "[" + strings.TrimSuffix(strings.Repeat(`{"q":"a"},`, 11), ",") + "]"
	for _, bad := range []string{`{`, `[{"actions":["auth.login"]}]`, eleven} {
		for _, path := range []string{"/api/v1/audit?terms=", "/api/v1/audit/export?terms="} {
			if resp, _ := ts.doRequest(t, "GET", path+url.QueryEscape(bad), nil, auth...); resp.StatusCode != http.StatusBadRequest {
				t.Errorf("%s%s = %d, want 400", path, bad, resp.StatusCode)
			}
		}
	}
}

func seedAudit(t *testing.T, n int, at func(i int) time.Time) {
	t.Helper()
	tx, err := database.DB.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < n; i++ {
		if _, err := tx.Exec(`INSERT INTO audit_events (actor_kind, username, kind, action, target, created_at) VALUES ('user', 'seed', 'monitor', 'monitor.update', ?, ?)`,
			fmt.Sprintf("m%05d", i), at(i)); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

// A year of log comes out whole, newest first, whatever order it was written in (an expiry is
// recorded late, dated at the expiry). The old export stopped at the latest 10,000 rows.
func TestAudit_ExportHasEveryRowOfAYear(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	const n = 10500
	now := time.Now()
	seedAudit(t, n, func(i int) time.Time { return now.Add(-time.Duration((i*7919)%n+1) * 45 * time.Minute) }) // up to 328 days back

	if rows := auditRows(t, ts, auth, "period=365d&limit=9999"); len(rows) != 500 {
		t.Fatalf("list returned %d rows, want the 500 cap", len(rows))
	}
	req := httptest.NewRequest("GET", "/api/v1/audit/export?period=365d&kind=monitor", nil)
	req.Header.Set("Authorization", auth[1])
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	records, err := csv.NewReader(resp.Body).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(records)-1 != n || resp.Header.Get("X-Audit-Count") != fmt.Sprint(n) {
		t.Fatalf("%d rows, X-Audit-Count=%s, want %d", len(records)-1, resp.Header.Get("X-Audit-Count"), n)
	}
	seen, last := map[string]bool{}, now.Add(time.Hour)
	for _, r := range records[1:] {
		at, err := time.Parse(time.RFC3339, r[0])
		if err != nil || at.After(last) {
			t.Fatalf("row %v out of order after %v (%v)", r, last, err)
		}
		last, seen[r[5]] = at, true
	}
	if len(seen) != n {
		t.Fatalf("%d distinct rows, want %d", len(seen), n)
	}
}

// A page that cannot be read must break the download, not end the file early as if it were whole.
func TestAudit_ExportFailureBreaksTheDownload(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	seedAudit(t, 3000, func(i int) time.Time { return time.Now().Add(-time.Duration(i) * time.Second) })
	// The ids are read, then the second page hits a row that cannot be scanned.
	if _, err := database.DB.Exec(`UPDATE audit_events SET user_id = 'broken' WHERE target = 'm01500'`); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("GET", "/api/v1/audit/export?kind=monitor", nil)
	req.Header.Set("Authorization", auth[1])
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		return // refused outright is a visible failure too
	}
	defer resp.Body.Close()
	if body, err := io.ReadAll(resp.Body); err == nil {
		t.Fatalf("truncated export (%d bytes) read as complete", len(body))
	}
}
