package handlers_test

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type createdToken struct {
	Token  models.APIToken `json:"token"`
	Secret string          `json:"secret"`
}

func createAPIToken(t *testing.T, ts *testServer, jwt, name, scope string, days int) createdToken {
	t.Helper()
	resp, res := ts.doRequest(t, "POST", "/api/v1/api-tokens",
		map[string]any{"name": name, "scope": scope, "expires_in_days": days}, authHeader(jwt)...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create token = %d %+v", resp.StatusCode, res.Error)
	}
	var out createdToken
	if err := json.Unmarshal(res.Data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func status(t *testing.T, ts *testServer, method, path, bearer string) (int, string) {
	t.Helper()
	resp, res := ts.doRequest(t, method, path, map[string]string{}, authHeader(bearer)...)
	code := ""
	if res.Error != nil {
		code = res.Error.Code
	}
	return resp.StatusCode, code
}

var tokenFormat = regexp.MustCompile(`^eu_[0-9A-Za-z]{40}$`)

func TestAPIToken_ShownOnceStoredAsHash(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	created := createAPIToken(t, ts, admin, "  ci-deploy  ", "read", 90)

	if !tokenFormat.MatchString(created.Secret) {
		t.Fatalf("token %q is not eu_ + 40 base62", created.Secret)
	}
	if created.Token.Name != "ci-deploy" || created.Token.Prefix != created.Secret[:7]+"…"+created.Secret[39:] {
		t.Fatalf("name/prefix = %q %q", created.Token.Name, created.Token.Prefix)
	}
	if created.Token.ExpiresAt == nil || time.Until(*created.Token.ExpiresAt) < 89*24*time.Hour {
		t.Fatalf("expires_at = %v, want ~90 days", created.Token.ExpiresAt)
	}
	// The secret is nowhere in the database and never in the list.
	var hash string
	if err := database.DB.QueryRow(`SELECT token_hash FROM api_tokens`).Scan(&hash); err != nil || hash != database.HashAPIToken(created.Secret) {
		t.Fatalf("stored hash = %q %v", hash, err)
	}
	var leaks int
	database.DB.QueryRow(`SELECT COUNT(*) FROM api_tokens WHERE token_hash = ? OR prefix = ? OR name = ?`,
		created.Secret, created.Secret, created.Secret).Scan(&leaks)
	if leaks != 0 {
		t.Fatal("raw token stored")
	}
	_, res := ts.doRequest(t, "GET", "/api/v1/api-tokens", nil, authHeader(admin)...)
	if strings.Contains(string(res.Data), created.Secret) || strings.Contains(string(res.Data), hash) {
		t.Fatalf("list leaks the token: %s", res.Data)
	}
	if !strings.Contains(string(res.Data), `"creator_name":"admin"`) {
		t.Fatalf("list = %s", res.Data)
	}

	// No expiry.
	never := createAPIToken(t, ts, admin, "grafana", "read", 0)
	if never.Token.ExpiresAt != nil {
		t.Fatalf("expires_at = %v, want none", never.Token.ExpiresAt)
	}
	// Validation.
	for _, body := range []map[string]any{
		{"name": "", "scope": "read", "expires_in_days": 90},
		{"name": strings.Repeat("가", 65), "scope": "read", "expires_in_days": 90},
		{"name": "x", "scope": "admin", "expires_in_days": 90},
		{"name": "x", "scope": "read"},
		{"name": "x", "scope": "read", "expires_in_days": -1},
	} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/api-tokens", body, authHeader(admin)...); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("create %v = %d, want 400", body, resp.StatusCode)
		}
	}
}

func TestAPIToken_ReadScope(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	read := createAPIToken(t, ts, admin, "dash", "read", 90).Secret

	for _, c := range []struct {
		method, path string
		want         int
		code         string
	}{
		{"GET", "/api/v1/servers", http.StatusOK, ""},
		{"HEAD", "/api/v1/servers", http.StatusOK, ""},
		{"POST", "/api/v1/servers", http.StatusForbidden, "READ_ONLY_TOKEN"},
		{"DELETE", "/api/v1/servers/1", http.StatusForbidden, "READ_ONLY_TOKEN"},
		{"POST", "/api/v1/incidents/1/ack", http.StatusForbidden, "READ_ONLY_TOKEN"}, // viewer exceptions are not token exceptions
		{"GET", "/api/v1/agents/x/key", http.StatusForbidden, "FORBIDDEN"},
		{"GET", "/api/v1/users", http.StatusForbidden, "TOKEN_FORBIDDEN"},
		{"GET", "/api/v1/api-tokens", http.StatusForbidden, "TOKEN_FORBIDDEN"},
		{"GET", "/api/v1/audit", http.StatusForbidden, "TOKEN_FORBIDDEN"},
		{"GET", "/api/v1/auth/me", http.StatusForbidden, "TOKEN_FORBIDDEN"},
	} {
		got, code := status(t, ts, c.method, c.path, read)
		if got != c.want || (c.code != "" && code != c.code) {
			t.Errorf("read token %s %s = %d %s, want %d %s", c.method, c.path, got, code, c.want, c.code)
		}
	}
}

// A write token does what an admin does, except the token-denied areas. Routes are read from the
// app, so a new route under /users, /api-tokens, /audit or /auth is covered without editing this.
func TestAPIToken_WriteScopeNeverReachesAccountsTokensAudit(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	write := createAPIToken(t, ts, admin, "ci", "write", 90).Secret

	if got, code := status(t, ts, "POST", "/api/v1/servers", write); got == http.StatusForbidden || got == http.StatusUnauthorized {
		t.Fatalf("write token POST /servers = %d %s", got, code)
	}
	if got, _ := status(t, ts, "GET", "/api/v1/agents/x/key", write); got == http.StatusForbidden {
		t.Fatal("write token is admin-like for secrets outside the denied areas")
	}

	denied := regexp.MustCompile(`^/api/v1/(users|api-tokens|audit|auth)(/|$)`)
	checked := 0
	for _, r := range ts.App.GetRoutes(true) {
		path := routeParam.ReplaceAllString(r.Path, "1")
		if !denied.MatchString(path) || r.Method == "OPTIONS" || r.Method == "TRACE" || r.Method == "CONNECT" {
			continue
		}
		// Public auth routes (login, setup, links) are outside the JWT group and need no token.
		if _, res := ts.doRequest(t, r.Method, path, nil); res.Error == nil || res.Error.Message != "Missing or invalid authorization token" {
			continue
		}
		if got, code := status(t, ts, r.Method, path, write); got != http.StatusForbidden || code != "TOKEN_FORBIDDEN" {
			t.Errorf("write token %s %s = %d %s, want 403 TOKEN_FORBIDDEN", r.Method, r.Path, got, code)
		}
		checked++
	}
	if checked < 10 {
		t.Fatalf("only %d denied routes checked; route discovery broke", checked)
	}
}

func TestAPIToken_RevokedExpiredAndUnknownAre401(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	tok := createAPIToken(t, ts, admin, "ci", "read", 7)

	if got, _ := status(t, ts, "GET", "/api/v1/servers", "eu_"+strings.Repeat("a", 40)); got != http.StatusUnauthorized {
		t.Fatalf("unknown token = %d", got)
	}
	database.DB.Exec(`UPDATE api_tokens SET expires_at = ? WHERE id = ?`, time.Now().Add(-time.Second), tok.Token.ID)
	if got, _ := status(t, ts, "GET", "/api/v1/servers", tok.Secret); got != http.StatusUnauthorized {
		t.Fatalf("expired token = %d", got)
	}
	// Expired tokens stay in the list until removed.
	_, res := ts.doRequest(t, "GET", "/api/v1/api-tokens", nil, authHeader(admin)...)
	if !strings.Contains(string(res.Data), `"name":"ci"`) {
		t.Fatalf("expired token left the list: %s", res.Data)
	}

	live := createAPIToken(t, ts, admin, "live", "read", 90)
	id := strconv.FormatInt(live.Token.ID, 10)
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/api-tokens/"+id, map[string]string{"name": "renamed"}, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("rename = %d", resp.StatusCode)
	}
	if got, _ := status(t, ts, "GET", "/api/v1/servers", live.Secret); got != http.StatusOK {
		t.Fatalf("renamed token = %d, want 200", got)
	}
	if resp, _ := ts.doRequest(t, "DELETE", "/api/v1/api-tokens/"+id, nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("revoke = %d", resp.StatusCode)
	}
	if got, _ := status(t, ts, "GET", "/api/v1/servers", live.Secret); got != http.StatusUnauthorized {
		t.Fatalf("revoked token = %d", got)
	}
	if resp, _ := ts.doRequest(t, "DELETE", "/api/v1/api-tokens/"+id, nil, authHeader(admin)...); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("second revoke = %d, want 404", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/api-tokens/"+id, map[string]string{"name": "x"}, authHeader(admin)...); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("rename revoked = %d, want 404", resp.StatusCode)
	}
}

// Tokens follow their creator: disabled or deleted revokes them, a demotion caps them at reading.
func TestAPIToken_FollowsCreator(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	ids := map[string]int64{}
	tokens := map[string]string{}
	for _, name := range []string{"demoted", "disabled", "deleted"} {
		id, jwt := createUser(t, name+"@example.com", models.RoleAdmin, "password123")
		ids[name] = id
		tokens[name] = createAPIToken(t, ts, jwt, name, "write", 90).Secret
	}
	user := func(name string) string { return "/api/v1/users/" + strconv.FormatInt(ids[name], 10) }

	ts.doRequest(t, "PUT", user("demoted")+"/role", map[string]string{"role": "viewer"}, authHeader(admin)...)
	if got, code := status(t, ts, "POST", "/api/v1/servers", tokens["demoted"]); got != http.StatusForbidden || code != "READ_ONLY_TOKEN" {
		t.Fatalf("demoted creator's write token = %d %s", got, code)
	}
	if got, _ := status(t, ts, "GET", "/api/v1/servers", tokens["demoted"]); got != http.StatusOK {
		t.Fatalf("demoted creator's token read = %d", got)
	}
	// The list says why: the scope is still write, the creator's current role is viewer.
	if _, res := ts.doRequest(t, "GET", "/api/v1/api-tokens", nil, authHeader(admin)...); strings.Count(string(res.Data), `"creator_role":"viewer"`) != 1 ||
		strings.Count(string(res.Data), `"creator_role":"admin"`) != 2 {
		t.Fatalf("creator roles in the list = %s", res.Data)
	}

	ts.doRequest(t, "POST", user("disabled")+"/disable", nil, authHeader(admin)...)
	ts.doRequest(t, "DELETE", user("deleted"), nil, authHeader(admin)...)
	// Enabling again does not bring a revoked token back.
	ts.doRequest(t, "POST", user("disabled")+"/enable", nil, authHeader(admin)...)
	for _, name := range []string{"disabled", "deleted"} {
		if got, _ := status(t, ts, "GET", "/api/v1/servers", tokens[name]); got != http.StatusUnauthorized {
			t.Errorf("%s creator's token = %d, want 401", name, got)
		}
		var revoked int
		database.DB.QueryRow(`SELECT COUNT(*) FROM api_tokens WHERE created_by = ? AND revoked_at IS NOT NULL`, ids[name]).Scan(&revoked)
		if revoked != 1 {
			t.Errorf("%s creator's token not revoked", name)
		}
	}
}

func TestAPIToken_LastUsedAtMostOnceAMinute(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	tok := createAPIToken(t, ts, admin, "ci", "read", 90)
	lastUsed := func() (string, string) {
		var at, ip string
		database.DB.QueryRow(`SELECT COALESCE(last_used_at, ''), last_used_ip FROM api_tokens WHERE id = ?`, tok.Token.ID).Scan(&at, &ip)
		return at, ip
	}
	if at, _ := lastUsed(); at != "" {
		t.Fatalf("fresh token last_used_at = %q", at)
	}
	status(t, ts, "GET", "/api/v1/servers", tok.Secret)
	first, ip := lastUsed()
	if first == "" || ip == "" {
		t.Fatalf("first use not recorded: %q %q", first, ip)
	}
	status(t, ts, "GET", "/api/v1/servers", tok.Secret)
	if again, _ := lastUsed(); again != first {
		t.Fatalf("second use within a minute wrote again: %q -> %q", first, again)
	}
	database.DB.Exec(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, time.Now().Add(-2*time.Minute), tok.Token.ID)
	stale, _ := lastUsed()
	status(t, ts, "GET", "/api/v1/servers", tok.Secret)
	if later, _ := lastUsed(); later == stale {
		t.Fatal("use after a minute was not recorded")
	}
}

func TestAPIToken_ViewerAndResetKeepOut(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	_, viewer := createUser(t, "viewer@example.com", models.RoleViewer, "viewerpass1")
	tok := createAPIToken(t, ts, admin, "ci", "write", 0)

	if got, _ := status(t, ts, "GET", "/api/v1/api-tokens", viewer); got != http.StatusForbidden {
		t.Fatalf("viewer GET /api-tokens = %d", got)
	}
	// Account reset wipes users; no token may survive to act for a new admin with the same id.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/reset", nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("reset = %d", resp.StatusCode)
	}
	ts.setupAdmin(t, "admin2", "testpass123")
	if got, _ := status(t, ts, "GET", "/api/v1/servers", tok.Secret); got != http.StatusUnauthorized {
		t.Fatalf("token after account reset = %d, want 401", got)
	}
}
