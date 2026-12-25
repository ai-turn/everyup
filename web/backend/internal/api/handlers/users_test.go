package handlers_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"golang.org/x/crypto/bcrypt"
)

// createUser inserts an active user with the given role and returns its id and a session token.
func createUser(t *testing.T, username, role, password string) (int64, string) {
	t.Helper()
	hash, _ := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	u, err := database.NewUserRepository().CreateMember(username, username, role, string(hash), false)
	if err != nil {
		t.Fatalf("create %s: %v", username, err)
	}
	token, err := crypto.SignToken(crypto.UserClaims{UserID: u.ID, Username: u.Username, Role: u.Role})
	if err != nil {
		t.Fatal(err)
	}
	return u.ID, token
}

func cookieToken(t *testing.T, resp *http.Response) string {
	t.Helper()
	for _, c := range resp.Cookies() {
		if c.Name == "jwt_token" && c.Value != "" {
			return c.Value
		}
	}
	t.Fatal("no jwt_token cookie")
	return ""
}

var routeParam = regexp.MustCompile(`:[A-Za-z]+`)

// Every write route behind the JWT group refuses a viewer, except the short exception list.
// Routes are read from the app itself, so a new write route is covered without editing this test.
func TestRoleGuard_ViewerBlockedOnEveryWriteRoute(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "testpass123")
	_, viewer := createUser(t, "viewer@example.com", models.RoleViewer, "viewerpass1")

	allowed := map[string]bool{
		"POST /api/v1/auth/password":       true,
		"POST /api/v1/incidents/:id/ack":   true,
		"DELETE /api/v1/incidents/:id/ack": true,
	}
	checked := 0
	for _, r := range ts.App.GetRoutes(true) {
		switch r.Method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		default:
			continue
		}
		if !strings.HasPrefix(r.Path, "/api/v1/") {
			continue
		}
		path := routeParam.ReplaceAllString(r.Path, "x")
		// Public routes (login, ingest, agent sync, push, links) never reach the guard.
		if strings.HasPrefix(path, "/api/v1/push/") {
			continue
		}
		if _, res := ts.doRequest(t, r.Method, path, nil); res.Error == nil || res.Error.Message != "Missing or invalid authorization token" {
			continue
		}
		resp, res := ts.doRequest(t, r.Method, path, nil, authHeader(viewer)...)
		key := r.Method + " " + r.Path
		blocked := resp.StatusCode == http.StatusForbidden && res.Error != nil &&
			(res.Error.Code == "READ_ONLY" || res.Error.Code == "FORBIDDEN")
		if allowed[key] == blocked {
			t.Errorf("%s: status=%d error=%+v, want blocked=%v", key, resp.StatusCode, res.Error, !allowed[key])
		}
		checked++
	}
	if checked < 50 {
		t.Fatalf("only %d protected write routes checked; route discovery broke", checked)
	}

	// Reserved for incident acknowledgement (team feature 4): the guard lets it through to the router.
	req := httptest.NewRequest("POST", "/api/v1/incidents/abc/ack", nil)
	req.Header.Set("Authorization", "Bearer "+viewer)
	if resp, err := ts.App.Test(req, -1); err != nil || resp.StatusCode == http.StatusForbidden {
		t.Fatalf("incident ack must stay open to viewers, got %v %v", resp.StatusCode, err)
	}
	// Reads stay open.
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(viewer)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("viewer GET /servers = %d", resp.StatusCode)
	}
	// Admin-only reads.
	for _, p := range []string{"/api/v1/users", "/api/v1/audit", "/api/v1/agents/x/key"} {
		if resp, _ := ts.doRequest(t, "GET", p, nil, authHeader(viewer)...); resp.StatusCode != http.StatusForbidden {
			t.Errorf("viewer GET %s = %d, want 403", p, resp.StatusCode)
		}
	}
}

func TestRoleChangeAppliesToExistingSession(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	id, other := createUser(t, "second@example.com", models.RoleAdmin, "secondpass1")

	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/users/"+strconv.FormatInt(id, 10)+"/role", map[string]string{"role": "viewer"}, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("demote = %d", resp.StatusCode)
	}
	// The JWT still says admin; the guard reads the DB.
	resp, res := ts.doRequest(t, "POST", "/api/v1/servers", map[string]string{"name": "x"}, authHeader(other)...)
	if resp.StatusCode != http.StatusForbidden || res.Error.Code != "READ_ONLY" {
		t.Fatalf("demoted admin write = %d %+v, want READ_ONLY", resp.StatusCode, res.Error)
	}
	_, res = ts.doRequest(t, "GET", "/api/v1/auth/me", nil, authHeader(other)...)
	if !strings.Contains(string(res.Data), `"role":"viewer"`) {
		t.Fatalf("/auth/me = %s", res.Data)
	}

	// Disabling ends the session at once.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/users/"+strconv.FormatInt(id, 10)+"/disable", nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("disable = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(other)...); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("disabled user read = %d, want 401", resp.StatusCode)
	}
}

func TestSelfChangeAndLastAdmin(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	me, _ := database.NewUserRepository().FindByUsername("admin")
	for _, c := range []struct{ method, path string }{
		{"PUT", "/role"}, {"POST", "/disable"}, {"DELETE", ""},
	} {
		resp, res := ts.doRequest(t, c.method, "/api/v1/users/"+strconv.FormatInt(me.ID, 10)+c.path, map[string]string{"role": "viewer"}, authHeader(admin)...)
		if resp.StatusCode != http.StatusBadRequest || res.Error.Code != "SELF_CHANGE" {
			t.Errorf("%s self%s = %d %+v", c.method, c.path, resp.StatusCode, res.Error)
		}
	}

	repo := database.NewUserRepository()
	b, _ := createUser(t, "b@example.com", models.RoleAdmin, "bpassword1")
	if err := repo.SetRole(me.ID, models.RoleViewer); err != nil {
		t.Fatalf("demote first of two admins: %v", err)
	}
	if err := repo.SetRole(b, models.RoleViewer); !errors.Is(err, database.ErrLastAdmin) {
		t.Fatalf("demote last admin err = %v", err)
	}
	if err := repo.SetDisabled(b, true, time.Now()); !errors.Is(err, database.ErrLastAdmin) {
		t.Fatalf("disable last admin err = %v", err)
	}
	if err := repo.SoftDelete(b, time.Now()); !errors.Is(err, database.ErrLastAdmin) {
		t.Fatalf("delete last admin err = %v", err)
	}
	// An invited admin without a password does not count as the remaining admin.
	if _, err := repo.CreateMember("inv", "inv@example.com", models.RoleAdmin, "", false); err != nil {
		t.Fatal(err)
	}
	if err := repo.SetRole(b, models.RoleViewer); !errors.Is(err, database.ErrLastAdmin) {
		t.Fatalf("invited admin counted as active: %v", err)
	}
}

func TestSoftDeleteKeepsRowAndFreesLoginID(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	id, token := createUser(t, "gone@example.com", models.RoleViewer, "gonepass12")
	if resp, _ := ts.doRequest(t, "DELETE", "/api/v1/users/"+strconv.FormatInt(id, 10), nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("delete = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(token)...); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("deleted user read = %d", resp.StatusCode)
	}
	u, err := database.NewUserRepository().FindByID(id)
	if err != nil || u.DeletedAt == nil || u.Name != "gone@example.com" {
		t.Fatalf("row after delete: %+v %v", u, err)
	}
	_, res := ts.doRequest(t, "POST", "/api/v1/users", map[string]string{"username": "gone@example.com", "role": "viewer"}, authHeader(admin)...)
	if !res.Success {
		t.Fatalf("re-invite freed login ID: %+v", res.Error)
	}
}

type linkData struct {
	Path string `json:"path"`
	URL  string `json:"url"`
	Kind string `json:"kind"`
}

func TestInviteLinkSingleUseAndHashed(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")

	resp, res := ts.doRequest(t, "POST", "/api/v1/users", map[string]string{
		"name": "도윤", "username": "doyun@example.com", "role": "viewer",
	}, authHeader(admin)...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("invite = %d %+v", resp.StatusCode, res.Error)
	}
	var created struct {
		User models.User `json:"user"`
		Link linkData    `json:"link"`
	}
	_ = json.Unmarshal(res.Data, &created)
	if created.User.Status != models.UserInvited || created.Link.Kind != "invite" || !strings.HasPrefix(created.Link.Path, "/invite/") {
		t.Fatalf("created = %+v", created)
	}
	token := strings.TrimPrefix(created.Link.Path, "/invite/")
	if len(token) != 43 {
		t.Fatalf("token length %d, want 43 (32 bytes base64url)", len(token))
	}

	var stored string
	var expires time.Time
	_ = database.DB.QueryRow(`SELECT token_hash, expires_at FROM user_links`).Scan(&stored, &expires)
	if stored == token || stored != database.HashLinkToken(token) {
		t.Fatalf("stored %q, want SHA-256 of the token only", stored)
	}
	if d := time.Until(expires); d < 71*time.Hour || d > 73*time.Hour {
		t.Fatalf("invite expires in %v, want 72h", d)
	}

	// The invited user cannot log in before accepting.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "doyun@example.com", "password": "x"}); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("invited login = %d", resp.StatusCode)
	}

	if _, res := ts.doRequest(t, "GET", "/api/v1/auth/invite/"+token, nil); !strings.Contains(string(res.Data), "doyun@example.com") {
		t.Fatalf("link info = %s %+v", res.Data, res.Error)
	}
	resp, res = ts.doRequest(t, "POST", "/api/v1/auth/invite/"+token, map[string]string{"name": "정도윤", "password": "doyunpass1"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("accept = %d %+v", resp.StatusCode, res.Error)
	}
	session := cookieToken(t, resp)
	_, res = ts.doRequest(t, "GET", "/api/v1/auth/me", nil, authHeader(session)...)
	if !strings.Contains(string(res.Data), `"name":"정도윤"`) || !strings.Contains(string(res.Data), `"role":"viewer"`) {
		t.Fatalf("me after accept = %s", res.Data)
	}

	resp, res = ts.doRequest(t, "POST", "/api/v1/auth/invite/"+token, map[string]string{"password": "another123"})
	if resp.StatusCode != http.StatusNotFound || res.Error.Code != "LINK_INVALID" {
		t.Fatalf("second use = %d %+v", resp.StatusCode, res.Error)
	}
}

func TestLinkExpires(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "testpass123")
	repo := database.NewUserRepository()
	u, _ := repo.CreateMember("late", "late@example.com", models.RoleViewer, "", false)
	token, _, err := repo.CreateLink(u.ID, database.LinkInvite, time.Now().Add(-database.InviteTTL-time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/invite/"+token, map[string]string{"password": "latepass12"})
	if resp.StatusCode != http.StatusNotFound || res.Error.Code != "LINK_INVALID" {
		t.Fatalf("expired accept = %d %+v", resp.StatusCode, res.Error)
	}
	// A reissued link replaces the old one.
	first, _, _ := repo.CreateLink(u.ID, database.LinkInvite, time.Now())
	second, _, _ := repo.CreateLink(u.ID, database.LinkInvite, time.Now())
	if _, _, err := repo.FindLink(first, database.LinkInvite, time.Now()); err == nil {
		t.Fatal("old link still open after reissue")
	}
	if _, _, err := repo.FindLink(second, database.LinkInvite, time.Now()); err != nil {
		t.Fatalf("new link: %v", err)
	}
	// Purposes do not cross: an invite token is not a reset token.
	if _, _, err := repo.FindLink(second, database.LinkReset, time.Now()); err == nil {
		t.Fatal("invite token accepted as reset")
	}
}

func TestResetLinkEndsSessions(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	id, old := createUser(t, "jiho@example.com", models.RoleViewer, "jihopass12")

	_, res := ts.doRequest(t, "POST", "/api/v1/users/"+strconv.FormatInt(id, 10)+"/link", nil, authHeader(admin)...)
	var link linkData
	_ = json.Unmarshal(res.Data, &link)
	if link.Kind != "reset" || !strings.HasPrefix(link.Path, "/reset/") {
		t.Fatalf("link = %+v", link)
	}
	var expires time.Time
	_ = database.DB.QueryRow(`SELECT expires_at FROM user_links WHERE purpose = 'reset'`).Scan(&expires)
	if d := time.Until(expires); d < 23*time.Hour || d > 25*time.Hour {
		t.Fatalf("reset expires in %v, want 24h", d)
	}
	token := strings.TrimPrefix(link.Path, "/reset/")
	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/reset-link/"+token, map[string]string{"password": "newjihopass"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("reset = %d %+v", resp.StatusCode, res.Error)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(old)...); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("old session after reset = %d, want 401", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(cookieToken(t, resp))...); resp.StatusCode != http.StatusOK {
		t.Fatalf("new session = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/reset-link/"+token, map[string]string{"password": "again12345"}); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("reset reuse = %d", resp.StatusCode)
	}
}

func TestTemporaryPasswordMustBeChanged(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	_, res := ts.doRequest(t, "POST", "/api/v1/users", map[string]string{
		"username": "sua@example.com", "role": "viewer", "method": "password",
	}, authHeader(admin)...)
	var created struct {
		User models.User `json:"user"`
		Temp string      `json:"temporary_password"`
	}
	_ = json.Unmarshal(res.Data, &created)
	// No public address is configured: the UI puts the address the admin has open.
	if !strings.Contains(string(res.Data), `"login_url":""`) {
		t.Fatalf("login_url without a public address: %s", res.Data)
	}
	if created.Temp == "" || created.User.Status != models.UserPending {
		t.Fatalf("created = %s", res.Data)
	}
	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "sua@example.com", "password": created.Temp})
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(res.Data), `"must_change_password":true`) {
		t.Fatalf("temp login = %d %s", resp.StatusCode, res.Data)
	}
	session := cookieToken(t, resp)
	if resp, res := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(session)...); resp.StatusCode != http.StatusForbidden || res.Error.Code != "PASSWORD_CHANGE_REQUIRED" {
		t.Fatalf("read before change = %d %+v", resp.StatusCode, res.Error)
	}
	resp, res = ts.doRequest(t, "POST", "/api/v1/auth/password", map[string]string{"current_password": created.Temp, "new_password": "suapassword"}, authHeader(session)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("change = %d %+v", resp.StatusCode, res.Error)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(cookieToken(t, resp))...); resp.StatusCode != http.StatusOK {
		t.Fatalf("read after change = %d", resp.StatusCode)
	}
}

func TestChangePasswordLogsOutOtherSessions(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "testpass123")
	_, token := createUser(t, "v@example.com", models.RoleViewer, "viewerpass1")
	_, other := createUser(t, "v2@example.com", models.RoleViewer, "viewerpass1")
	_ = other

	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/password", map[string]any{"current_password": "wrong", "new_password": "viewerpass2"}, authHeader(token)...)
	if resp.StatusCode != http.StatusBadRequest || res.Error.Code != "WRONG_PASSWORD" {
		t.Fatalf("wrong current = %d %+v", resp.StatusCode, res.Error)
	}
	resp, _ = ts.doRequest(t, "POST", "/api/v1/auth/password", map[string]any{"current_password": "viewerpass1", "new_password": "viewerpass2", "logout_others": true}, authHeader(token)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("change = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(token)...); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("old session = %d, want 401", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(cookieToken(t, resp))...); resp.StatusCode != http.StatusOK {
		t.Fatalf("this session's new cookie = %d", resp.StatusCode)
	}
}

func TestLoginLockout(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "testpass123")
	repo := database.NewUserRepository()
	id, _ := createUser(t, "lock@example.com", models.RoleViewer, "lockpass12")

	now := time.Now()
	for i := 1; i <= database.MaxFailedLogins; i++ {
		locked, err := repo.RecordLoginFailure(id, now)
		if err != nil {
			t.Fatal(err)
		}
		if locked != (i == database.MaxFailedLogins) {
			t.Fatalf("failure %d locked=%v", i, locked)
		}
	}
	u, _ := repo.FindByID(id)
	if u.LockedUntil == nil || u.LockedUntil.Sub(now) != database.LockDuration {
		t.Fatalf("locked_until = %v", u.LockedUntil)
	}

	// The right password is refused while locked.
	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "lock@example.com", "password": "lockpass12"})
	if resp.StatusCode != http.StatusTooManyRequests || res.Error.Code != "ACCOUNT_LOCKED" {
		t.Fatalf("locked login = %d %+v", resp.StatusCode, res.Error)
	}

	// After the window the password works again and clears the counter.
	_, _ = database.DB.Exec(`UPDATE users SET locked_until = ? WHERE id = ?`, now.Add(-time.Minute), id)
	resp, _ = ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "lock@example.com", "password": "wrongpass1"})
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong after unlock = %d", resp.StatusCode)
	}
	// One row for the refused login while locked, one for the wrong password; the actor is whoever
	// typed the ID (not proven to be the user), the account is the target.
	var failed int
	_ = database.DB.QueryRow(`SELECT COUNT(*) FROM audit_events WHERE action = 'auth.login.failed' AND actor_kind = 'anonymous'
		AND username = 'lock@example.com' AND target_id = ?`, strconv.FormatInt(id, 10)).Scan(&failed)
	if failed != 2 {
		t.Fatalf("login failure audit rows = %d, want 2", failed)
	}
}

// bcrypt takes 72 bytes. A longer password is an input error on every route that sets one, not a 500.
func TestPasswordOver72BytesIsAnInputError(t *testing.T) {
	ts := setupTestServer(t)
	long := strings.Repeat("가", 24) + "a" // 73 bytes, 25 characters
	if resp, got := ts.doRequest(t, "POST", "/api/v1/auth/setup", map[string]string{"username": "admin", "password": long}); resp.StatusCode != http.StatusBadRequest {
		t.Errorf("setup: status %d %s, want 400", resp.StatusCode, got.Data)
	}
	if resp, got := ts.doRequest(t, "POST", "/api/v1/auth/setup", map[string]string{"username": "admin", "password": long[:72]}); resp.StatusCode >= 300 {
		t.Errorf("setup with 72 bytes: status %d %s", resp.StatusCode, got.Data)
	}
}

// Disabling ends sessions and open links for good: enabling the account again must not revive them.
func TestEnableDoesNotReviveSessionsOrLinks(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	repo := database.NewUserRepository()
	id, session := createUser(t, "back@example.com", models.RoleViewer, "backpass12")
	reset, _, err := repo.CreateLink(id, database.LinkReset, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"/disable", "/enable"} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/users/"+strconv.FormatInt(id, 10)+action, nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
			t.Fatalf("%s = %d", action, resp.StatusCode)
		}
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers", nil, authHeader(session)...); resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("session from before the disable = %d, want 401", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/auth/reset-link/"+reset, nil); resp.StatusCode != http.StatusNotFound {
		t.Errorf("reset link from before the disable = %d, want 404", resp.StatusCode)
	}
	// The password still works, so the person can come back.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/login", map[string]string{"username": "back@example.com", "password": "backpass12"}); resp.StatusCode != http.StatusOK {
		t.Errorf("login after enable = %d", resp.StatusCode)
	}
}

// Whoever changes their own password closes the reset link an admin made earlier: the link would
// still replace the new password.
func TestChangePasswordClosesResetLink(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "testpass123")
	id, session := createUser(t, "self@example.com", models.RoleViewer, "selfpass12")
	reset, _, err := database.NewUserRepository().CreateLink(id, database.LinkReset, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/password", map[string]any{"current_password": "selfpass12", "new_password": "selfpass34"}, authHeader(session)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("change password = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/reset-link/"+reset, map[string]string{"password": "linkpass12"}); resp.StatusCode != http.StatusNotFound {
		t.Errorf("reset link after the change = %d, want 404", resp.StatusCode)
	}
}

// The role of an invited person can be corrected; the link already sent keeps working with the new role.
func TestInvitedRoleChangeKeepsLink(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	repo := database.NewUserRepository()
	u, _ := repo.CreateMember("inv", "inv@example.com", models.RoleAdmin, "", false)
	invite, _, _ := repo.CreateLink(u.ID, database.LinkInvite, time.Now())
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/users/"+strconv.FormatInt(u.ID, 10)+"/role", map[string]string{"role": "viewer"}, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("role change = %d", resp.StatusCode)
	}
	resp, res := ts.doRequest(t, "POST", "/api/v1/auth/invite/"+invite, map[string]string{"password": "invitepass1"})
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(res.Data), `"role":"viewer"`) {
		t.Fatalf("accept after role change = %d %s", resp.StatusCode, res.Data)
	}
}

// The list says when an unused reset link expires, so the UI can ask before replacing it.
func TestUserListShowsOpenResetLink(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	repo := database.NewUserRepository()
	id, _ := createUser(t, "r@example.com", models.RoleViewer, "resetpass12")
	if _, res := ts.doRequest(t, "GET", "/api/v1/users", nil, authHeader(admin)...); strings.Contains(string(res.Data), "reset_expires_at") {
		t.Fatalf("no link yet: %s", res.Data)
	}
	token, expires, _ := repo.CreateLink(id, database.LinkReset, time.Now())
	_, res := ts.doRequest(t, "GET", "/api/v1/users", nil, authHeader(admin)...)
	var users []models.User
	_ = json.Unmarshal(res.Data, &users)
	if len(users) != 2 || users[1].ResetExpiresAt == nil || !users[1].ResetExpiresAt.Equal(expires) || users[1].InviteExpiresAt != nil {
		t.Fatalf("list = %s", res.Data)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/auth/reset-link/"+token, map[string]string{"password": "newpass1234"}); resp.StatusCode != http.StatusOK {
		t.Fatalf("reset = %d", resp.StatusCode)
	}
	if _, res := ts.doRequest(t, "GET", "/api/v1/users", nil, authHeader(admin)...); strings.Contains(string(res.Data), "reset_expires_at") {
		t.Fatalf("used link still listed: %s", res.Data)
	}
}
