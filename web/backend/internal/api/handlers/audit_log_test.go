package handlers_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
)

type auditRow struct {
	ActorKind string `json:"actorKind"`
	UserID    int64  `json:"userId"`
	Username  string `json:"username"`
	Kind      string `json:"kind"`
	Action    string `json:"action"`
	Target    string `json:"target"`
	TargetID  string `json:"targetId"`
	Changes   []struct {
		Field  string `json:"field"`
		Before any    `json:"before"`
		After  any    `json:"after"`
	} `json:"changes"`
	IP       string `json:"ip"`
	Metadata string `json:"metadata"`
}

func auditRows(t *testing.T, ts *testServer, auth []string, query string) []auditRow {
	t.Helper()
	resp, result := ts.doRequest(t, "GET", "/api/v1/audit?"+query, nil, auth...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("audit list status=%d error=%+v", resp.StatusCode, result.Error)
	}
	var data struct{ Events []auditRow }
	if err := json.Unmarshal(result.Data, &data); err != nil {
		t.Fatal(err)
	}
	return data.Events
}

func findAudit(rows []auditRow, action string) *auditRow {
	for i := range rows {
		if rows[i].Action == action {
			return &rows[i]
		}
	}
	return nil
}

// A failed login keeps the identifier that was typed (shown faint, it proves nothing) and the IP,
// never the password. Unknown accounts are kept too (owner's decision).
func TestAudit_FailedLoginKeepsTypedIdentifierNotPassword(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "admin", "password": "wrong-secret-1"})
	ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "ghost@acme.dev", "password": "wrong-secret-2"})

	rows := auditRows(t, ts, auth, "kind=auth&period=24h")
	all, _ := json.Marshal(rows)
	if strings.Contains(string(all), "wrong-secret") {
		t.Fatalf("a password reached the audit log: %s", all)
	}

	var known, unknown *auditRow
	for i, r := range rows {
		if r.Action != "auth.login.failed" {
			continue
		}
		if r.Username == "admin" {
			known = &rows[i]
		} else if r.Username == "ghost@acme.dev" {
			unknown = &rows[i]
		}
	}
	if known == nil || known.ActorKind != "anonymous" || known.Target != "admin" || !strings.Contains(known.Metadata, `"attempt":1`) {
		t.Fatalf("failed login on a real account: %+v", known)
	}
	if unknown == nil || unknown.ActorKind != "anonymous" || unknown.Target != "" || !strings.Contains(unknown.Metadata, "unknown_account") {
		t.Fatalf("failed login on an unknown account: %+v", unknown)
	}
	if findAudit(rows, "auth.login") == nil {
		t.Fatal("successful login not recorded")
	}
}

// Updates store only the changed fields; secrets are stored as "(바뀜)", never their value.
func TestAudit_UpdateStoresChangedFieldsAndHidesSecrets(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	_, created := ts.doRequest(t, "POST", "/api/v1/notifications", map[string]any{
		"name": "Ops", "type": "discord", "config": map[string]string{"webhookUrl": "https://discord.com/api/webhooks/1/old-secret"},
	}, auth...)
	var ch struct{ ID string }
	_ = json.Unmarshal(created.Data, &ch)
	ts.doRequest(t, "PUT", "/api/v1/notifications/"+ch.ID, map[string]any{
		"name": "Ops alerts", "type": "discord", "config": map[string]string{"webhookUrl": "https://discord.com/api/webhooks/1/new-secret"},
	}, auth...)

	rows := auditRows(t, ts, auth, "kind=alert")
	all, _ := json.Marshal(rows)
	if strings.Contains(string(all), "secret") {
		t.Fatalf("a channel secret reached the audit log: %s", all)
	}
	upd := findAudit(rows, "channel.update")
	if upd == nil || upd.Target != "Ops alerts" || upd.TargetID != ch.ID || upd.ActorKind != "user" || upd.Username != "admin" {
		t.Fatalf("channel update row: %+v", upd)
	}
	got := map[string][2]any{}
	for _, c := range upd.Changes {
		got[c.Field] = [2]any{c.Before, c.After}
	}
	if len(got) != 2 || got["name"] != [2]any{"Ops", "Ops alerts"} || got["config"] != [2]any{nil, "(바뀜)"} {
		t.Fatalf("changes = %+v, want name and config only", upd.Changes)
	}
	if findAudit(rows, "channel.create") == nil {
		t.Fatal("channel create not recorded")
	}

	// Saving the same values again changes nothing and leaves no row.
	ts.doRequest(t, "PUT", "/api/v1/notifications/"+ch.ID, map[string]any{
		"name": "Ops alerts", "type": "discord", "config": map[string]string{"webhookUrl": "https://discord.com/api/webhooks/1/new-secret"},
	}, auth...)
	count := 0
	for _, r := range auditRows(t, ts, auth, "kind=alert") {
		if r.Action == "channel.update" {
			count++
		}
	}
	if count != 1 {
		t.Fatalf("a no-op save left a row: %d channel.update rows", count)
	}
}

// A write no handler records itself still leaves a row: the net under the explicit calls.
func TestAudit_UnwiredWriteIsStillRecorded(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	ids := []string{}
	for _, name := range []string{"web-1", "web-2"} {
		_, r := ts.doRequest(t, "POST", "/api/v1/servers", map[string]string{"name": name}, auth...)
		var srv struct{ ID string }
		_ = json.Unmarshal(r.Data, &srv)
		ids = append(ids, srv.ID)
	}
	resp, _ := ts.doRequest(t, "POST", "/api/v1/same-host-dismissals", map[string]string{"dockerServerId": ids[0], "serverId": ids[1]}, auth...)
	if resp.StatusCode >= 400 {
		t.Fatalf("dismiss status=%d", resp.StatusCode)
	}
	row := findAudit(auditRows(t, ts, auth, ""), "api.post")
	if row == nil || row.Target != "/same-host-dismissals" || row.Kind != "monitor" || row.Username != "admin" {
		t.Fatalf("fallback row: %+v", row)
	}
	// A rejected write is not a change.
	ts.doRequest(t, "POST", "/api/v1/same-host-dismissals", map[string]string{}, auth...)
	n := 0
	for _, r := range auditRows(t, ts, auth, "") {
		if r.Action == "api.post" {
			n++
		}
	}
	if n != 1 {
		t.Fatalf("rejected write recorded: %d rows", n)
	}
}

// Viewers cannot read or export the log.
func TestAudit_ExportIsAdminOnlyCSVAndRecorded(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, viewer := createUser(t, "viewer", "viewer", "viewerpass1")

	if resp, _ := ts.doRequest(t, "GET", "/api/v1/audit/export", nil, authHeader(viewer)...); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("viewer export status=%d, want 403", resp.StatusCode)
	}

	// An attacker-chosen login ID must not become a spreadsheet formula.
	ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "=HYPERLINK(\"x\")", "password": "nope-nope"})

	req := httptest.NewRequest("GET", "/api/v1/audit/export?period=24h&kind=auth", nil)
	req.Header.Set("Authorization", auth[1])
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/csv") {
		t.Fatalf("export status=%d type=%s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	text := string(body)
	if n := strings.Count(strings.TrimSpace(text), "\n"); resp.Header.Get("X-Audit-Count") != fmt.Sprint(n) {
		t.Fatalf("X-Audit-Count=%q, want the %d data rows", resp.Header.Get("X-Audit-Count"), n)
	}
	if !strings.HasPrefix(text, "\xEF\xBB\xBF시각,") {
		t.Fatalf("CSV must start with a BOM and the header row: %q", text[:min(40, len(text))])
	}
	if !strings.Contains(text, `'=HYPERLINK`) || strings.Contains(text, `,=HYPERLINK`) || strings.Contains(text, `"=HYPERLINK`) {
		t.Fatalf("formula not neutralised:\n%s", text)
	}

	row := findAudit(auditRows(t, ts, auth, "kind=settings"), "audit.export")
	if row == nil || len(row.Changes) != 2 || row.Changes[0].Field != "period" || row.Changes[1].After != "auth" {
		t.Fatalf("export not recorded with its filter: %+v", row)
	}
}

// Audit retention is 30/90/180/365 days; shrinking it is itself recorded.
func TestAudit_RetentionSettingIsValidatedAndRecorded(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte(`{}`), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := config.Load(path); err != nil {
		t.Fatal(err)
	}
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	_, got := ts.doRequest(t, "GET", "/api/v1/settings", nil, auth...)
	if !strings.Contains(string(got.Data), `"auditDays":90`) {
		t.Fatalf("default auditDays: %s", got.Data)
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/settings", map[string]any{"retention": map[string]any{"auditDays": 7}}, auth...); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("auditDays 7 status=%d, want 400", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/settings", map[string]any{"retention": map[string]any{"auditDays": 30}}, auth...); resp.StatusCode != http.StatusOK {
		t.Fatalf("auditDays 30 status=%d", resp.StatusCode)
	}
	row := findAudit(auditRows(t, ts, auth, "kind=settings"), "settings.update")
	if row == nil || len(row.Changes) != 1 || row.Changes[0].Field != "retention.auditDays" ||
		row.Changes[0].Before != float64(90) || row.Changes[0].After != float64(30) {
		t.Fatalf("retention change row: %+v", row)
	}
}

// Users: invite, role change and delete are recorded with the target.
func TestAudit_UserChangesAreRecorded(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	id, _ := createUser(t, "minji", "viewer", "minjipass1")
	uid := strconv.FormatInt(id, 10)

	ts.doRequest(t, "PUT", "/api/v1/users/"+uid+"/role", map[string]string{"role": "admin"}, auth...)
	ts.doRequest(t, "POST", "/api/v1/users/"+uid+"/disable", nil, auth...)
	rows := auditRows(t, ts, auth, "kind=user")
	role := findAudit(rows, "user.role")
	if role == nil || role.Target != "minji" || role.TargetID != uid || len(role.Changes) != 1 || role.Changes[0].Before != "viewer" || role.Changes[0].After != "admin" {
		t.Fatalf("role row: %+v", role)
	}
	if findAudit(rows, "user.disable") == nil {
		t.Fatal("disable not recorded")
	}
	// The actor filter narrows to one person.
	if rows := auditRows(t, ts, auth, "actor=user:999"); len(rows) != 0 {
		t.Fatalf("actor filter returned %d rows", len(rows))
	}
}

// Token changes are recorded by the token repository: by the admin through the API, by the system
// when the owner is disabled or the token expires. A dead token used again and again from one IP
// is one row with a count, not one row per request.
func TestAudit_TokenLifecycleAndRejectedUse(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	auth := authHeader(admin)
	tok := createAPIToken(t, ts, admin, "ci-deploy", "write", 30)
	id := strconv.FormatInt(tok.Token.ID, 10)

	// The token acts under its own name.
	resp, _ := ts.doRequest(t, "POST", "/api/v1/servers", map[string]string{"name": "made-by-ci"}, authHeader(tok.Secret)...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("token write = %d", resp.StatusCode)
	}
	ts.doRequest(t, "PUT", "/api/v1/api-tokens/"+id, map[string]string{"name": "ci"}, auth...)
	ts.doRequest(t, "DELETE", "/api/v1/api-tokens/"+id, nil, auth...)
	for i := 0; i < 3; i++ {
		if code, _ := status(t, ts, "GET", "/api/v1/servers", tok.Secret); code != http.StatusUnauthorized {
			t.Fatalf("revoked token = %d", code)
		}
	}

	rows := auditRows(t, ts, auth, "period=24h")
	if r := findAudit(rows, "server.create"); r == nil || r.ActorKind != "token" || r.Username != "ci-deploy" {
		t.Fatalf("token actor: %+v", r)
	}
	if r := findAudit(rows, "token.create"); r == nil || r.TargetID != id || r.Username != "admin" {
		t.Fatalf("create: %+v", r)
	}
	if r := findAudit(rows, "token.rename"); r == nil || r.Target != "ci" || r.Changes[0].Before != "ci-deploy" {
		t.Fatalf("rename: %+v", r)
	}
	if findAudit(rows, "token.revoke") == nil {
		t.Fatal("revoke not recorded")
	}
	n := 0
	for _, r := range rows {
		if r.Action == "token.rejected" {
			n++
			if !strings.Contains(r.Metadata, `"count":3`) || !strings.Contains(r.Metadata, "revoked") {
				t.Fatalf("rejected row: %+v", r)
			}
		}
	}
	if n != 1 {
		t.Fatalf("rejected rows = %d, want 1 with a count", n)
	}

	// Expiry is written once, by the system, dated at the expiry.
	exp := createAPIToken(t, ts, admin, "old-cron", "read", 1)
	past := time.Now().Add(-time.Hour)
	if _, err := database.DB.Exec(`UPDATE api_tokens SET expires_at = ? WHERE id = ?`, past, exp.Token.ID); err != nil {
		t.Fatal(err)
	}
	status(t, ts, "GET", "/api/v1/servers", exp.Secret)
	if err := database.NewAPITokenRepository().RecordExpired(time.Now()); err != nil {
		t.Fatal(err)
	}
	expired := 0
	for _, r := range auditRows(t, ts, auth, "period=24h&kind=token") {
		if r.Action == "token.expire" {
			expired++
			if r.ActorKind != "system" || r.Target != "old-cron" {
				t.Fatalf("expire row: %+v", r)
			}
		}
	}
	if expired != 1 {
		t.Fatalf("expire rows = %d, want 1", expired)
	}
}

// With no trusted proxy configured, a forged X-Forwarded-For neither dodges the sign-in rate limit
// nor lands in the audit log.
func TestClientIP_ForgedForwardedForIsIgnored(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123")) // setup + login use 2 of the 5 attempts
	last := 0
	for i := 0; i < 4; i++ {
		resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "admin", "password": "wrong-pass"},
			"X-Forwarded-For", "198.51.100."+strconv.Itoa(i), "X-Real-IP", "198.51.100."+strconv.Itoa(i))
		last = resp.StatusCode
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("rotating X-Forwarded-For got past the limiter: last status %d", last)
	}
	for _, r := range auditRows(t, ts, auth, "kind=auth&period=24h") {
		if strings.HasPrefix(r.IP, "198.51.100.") {
			t.Fatalf("forged IP recorded: %+v", r)
		}
	}
}
