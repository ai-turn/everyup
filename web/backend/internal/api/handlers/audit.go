package handlers

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/clientip"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// ── Recording ────────────────────────────────────────────────────────────────
//
// One recorder for every change a person or API token makes. Handlers that know the target call
// recordAudit / recordAuditUpdate; AuditWrites (mounted on the JWT group) records any other
// successful write by method and path, so a route nobody wired up still leaves a row.
//
// Why here and not in each repository's write (the design's first idea): repositories take no
// context, so they cannot know who is asking, and giving ~40 write methods an actor parameter
// would touch every caller and test. The middleware net is the stronger guarantee anyway: it
// catches writes in repositories nobody thought of. Its rows show "상세 기록 없음" (no change
// details) in the UI, which marks a handler still to wire. The exception is API tokens: they also
// change outside requests (owner disabled, expiry), so APITokenRepository records itself and takes
// the actor as a parameter.

const auditedLocal = "audited"

// secretValue replaces the value of a secret field. The fact that it changed is kept, the value never.
const secretValue = "(바뀜)"

// actorOf reads who is making this request: an API token (named after the token; its owner is in
// Locals("user")), a signed-in user, or nobody (system).
func actorOf(c *fiber.Ctx) models.Actor {
	a := models.Actor{Kind: models.ActorSystem, IP: clientip.Of(c)}
	if u, ok := c.Locals("user").(*models.User); ok && u != nil {
		a.Kind, a.UserID, a.Name = models.ActorUser, u.ID, displayName(u)
	}
	if name := apiTokenName(c.Locals("apiToken")); name != "" {
		a.Kind, a.Name = models.ActorToken, name
	}
	return a
}

func displayName(u *models.User) string {
	if u.Name != "" {
		return u.Name
	}
	return u.Username
}

// apiTokenName is the name of the token behind the request, or "" for a person.
func apiTokenName(v any) string {
	if tok, ok := v.(*models.APIToken); ok && tok != nil {
		return tok.Name
	}
	return ""
}

// RecordAudit records one change made by the caller of this request. Exported for other packages'
// handlers (incident acknowledgement calls it with models.AuditIncident).
func RecordAudit(c *fiber.Ctx, kind, action, target, targetID string, changes []models.AuditChange) {
	c.Locals(auditedLocal, true)
	database.NewAuditRepository().Record(actorOf(c), kind, action, target, targetID, changes)
}

func recordAudit(c *fiber.Ctx, kind, action, target, targetID string, changes []models.AuditChange) {
	RecordAudit(c, kind, action, target, targetID, changes)
}

// recordAuditUpdate records only the fields that differ between before and after. A save that
// changed nothing leaves no row.
func recordAuditUpdate(c *fiber.Ctx, kind, action, target, targetID string, before, after any) {
	c.Locals(auditedLocal, true)
	if changes := auditDiff(before, after); len(changes) > 0 {
		recordAudit(c, kind, action, target, targetID, changes)
	}
}

// Fields that are bookkeeping or live state, not something a person changed (plus any "last…").
var auditIgnored = map[string]bool{
	"id": true, "createdAt": true, "updatedAt": true, "created_at": true, "updated_at": true,
	"status": true, "uptime": true, "responseTime": true, "latencyHistory": true, "recentChecks": true,
	"activeIncident": true, "maintenance": true, "certExpiresAt": true, "apiKeyMasked": true,
	"uptime90d": true, "uptimeDays": true, "firingSince": true, "pushDueAt": true, "os": true,
}

// isSecretField: credentials, channel configs (webhook URLs, bot tokens, SMTP passwords), request
// headers and request bodies that may carry credentials, and blobs (logos).
func isSecretField(field string) bool {
	l := strings.ToLower(field)
	if l == "body" {
		return true
	}
	for _, s := range []string{"password", "secret", "token", "apikey", "hash", "config", "header", "logo"} {
		if strings.Contains(l, s) {
			return true
		}
	}
	return false
}

// auditDiff compares the JSON form of before and after field by field (top level) and returns the
// changed fields in name order. nil before or after counts as "all empty".
func auditDiff(before, after any) []models.AuditChange {
	b, a := jsonFields(before), jsonFields(after)
	keys := map[string]bool{}
	for k := range b {
		keys[k] = true
	}
	for k := range a {
		keys[k] = true
	}
	names := make([]string, 0, len(keys))
	for k := range keys {
		if !auditIgnored[k] && !strings.HasPrefix(k, "last") {
			names = append(names, k)
		}
	}
	sort.Strings(names)
	var out []models.AuditChange
	for _, k := range names {
		if reflect.DeepEqual(jsonText(b[k]), jsonText(a[k])) {
			continue
		}
		if isSecretField(k) {
			out = append(out, models.AuditChange{Field: k, After: secretValue})
			continue
		}
		out = append(out, models.AuditChange{Field: k, Before: clip(b[k]), After: clip(a[k])})
	}
	return out
}

// jsonText compares a JSON object stored as a string by content, so re-encoding a channel config
// with its keys in another order is not a change.
func jsonText(v any) any {
	if s, ok := v.(string); ok && strings.HasPrefix(s, "{") {
		var m map[string]any
		if json.Unmarshal([]byte(s), &m) == nil {
			return m
		}
	}
	return v
}

func jsonFields(v any) map[string]any {
	m := map[string]any{}
	if v == nil {
		return m
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return m
	}
	_ = json.Unmarshal(raw, &m)
	return m
}

// clip keeps one long value from bloating a row.
func clip(v any) any {
	if s, ok := v.(string); ok && len([]rune(s)) > 200 {
		return string([]rune(s)[:200]) + "…"
	}
	return v
}

// AuditWrites records every successful write in the JWT group that no handler recorded itself.
func AuditWrites() fiber.Handler {
	return func(c *fiber.Ctx) error {
		err := c.Next()
		switch c.Method() {
		case fiber.MethodGet, fiber.MethodHead, fiber.MethodOptions:
			return err
		}
		if err != nil || c.Response().StatusCode() >= 400 || c.Locals(auditedLocal) != nil {
			return err
		}
		path := strings.TrimPrefix(c.Path(), "/api/v1")
		database.NewAuditRepository().Record(actorOf(c), auditKindForPath(path), "api."+strings.ToLower(c.Method()), path, "", nil)
		return err
	}
}

func auditKindForPath(path string) string {
	for _, p := range []struct{ prefix, kind string }{
		{"/auth/", models.AuditAuth},
		{"/users", models.AuditUser},
		{"/tokens", models.AuditToken},
		{"/api-tokens", models.AuditToken},
		{"/alert-rules", models.AuditAlert},
		{"/notification", models.AuditAlert},
		{"/incidents", models.AuditIncident},
		{"/settings", models.AuditSettings},
		{"/maintenance-windows", models.AuditSettings},
	} {
		if strings.HasPrefix(path, p.prefix) {
			return p.kind
		}
	}
	return models.AuditMonitor
}

// ── Reading ──────────────────────────────────────────────────────────────────

// AuditHandler serves 환경 설정 › 감사 로그. RoleGuard keeps /audit admin-only; on top of that an API
// token can never read it (the owner's role would otherwise let a token read who did what).
type AuditHandler struct {
	auditRepo *database.AuditRepository
}

// NewAuditHandler creates an AuditHandler.
func NewAuditHandler() *AuditHandler {
	return &AuditHandler{auditRepo: database.NewAuditRepository()}
}

func adminSession(c *fiber.Ctx) bool {
	u, _ := c.Locals("user").(*models.User)
	return u != nil && u.Role == models.RoleAdmin && apiTokenName(c.Locals("apiToken")) == ""
}

func forbidAudit(c *fiber.Ctx) error {
	return fail(c, fiber.StatusForbidden, ErrCodeForbidden, "admin sign-in required")
}

var auditPeriods = map[string]time.Duration{
	"24h": 24 * time.Hour, "7d": 7 * 24 * time.Hour, "30d": 30 * 24 * time.Hour,
	"90d": 90 * 24 * time.Hour, "180d": 180 * 24 * time.Hour, "365d": 365 * 24 * time.Hour,
}

// maxAuditTerms bounds one search. The screen sends five at most.
const maxAuditTerms = 10

// auditTerms reads ?terms= (JSON, see database.AuditTerm) or, without it, ?q= as one plain term.
func auditTerms(c *fiber.Ctx) ([]database.AuditTerm, error) {
	raw := c.Query("terms")
	if raw == "" {
		if q := strings.TrimSpace(c.Query("q")); q != "" {
			return []database.AuditTerm{{Text: q}}, nil
		}
		return nil, nil
	}
	var terms []database.AuditTerm
	if err := json.Unmarshal([]byte(raw), &terms); err != nil {
		return nil, err
	}
	if len(terms) > maxAuditTerms {
		return nil, fmt.Errorf("at most %d terms", maxAuditTerms)
	}
	for _, t := range terms {
		// The word goes into the export's own record, so codes without a word are not accepted.
		if strings.TrimSpace(t.Text) == "" || len(t.Actions)+len(t.Actors)+len(t.Fields)+len(t.Parts) > 200 {
			return nil, fmt.Errorf("invalid term")
		}
	}
	return terms, nil
}

// filter reads ?period= (24h·7d·30d·90d·180d·365d, default 7d), ?kind=, ?actor=, ?action= and the
// search (auditTerms).
func (h *AuditHandler) filter(c *fiber.Ctx) (database.AuditFilter, string, error) {
	period := c.Query("period", "7d")
	d, ok := auditPeriods[period]
	if !ok {
		period, d = "7d", auditPeriods["7d"]
	}
	terms, err := auditTerms(c)
	return database.AuditFilter{
		Since: time.Now().Add(-d), Kind: c.Query("kind"), Actor: c.Query("actor"),
		Action: c.Query("action"), Terms: terms, Limit: c.QueryInt("limit", 200),
	}, period, err
}

// GetAll handles GET /api/v1/audit: {events (newest first), total, actors}. actors (who appears in
// the period, for the "누가" filter) only with ?with=actors.
func (h *AuditHandler) GetAll(c *fiber.Ctx) error {
	if !adminSession(c) {
		return forbidAudit(c)
	}
	f, _, err := h.filter(c)
	if err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid search terms")
	}
	events, total, err := h.auditRepo.List(f)
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	data := fiber.Map{"events": events, "total": total}
	if c.Query("with") == "actors" {
		actors, err := h.auditRepo.Actors(f.Since)
		if err != nil {
			return internalError(c, ErrCodeFetch, err)
		}
		data["actors"] = actors
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// Export handles GET /api/v1/audit/export: every row the current filter matches as CSV (UTF-8 with
// BOM so Excel reads Korean), sent a page at a time. The export itself is recorded.
func (h *AuditHandler) Export(c *fiber.Ctx) error {
	if !adminSession(c) {
		return forbidAudit(c)
	}
	f, period, err := h.filter(c)
	if err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid search terms")
	}
	ids, err := h.auditRepo.MatchingIDs(f)
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}

	words := make([]string, len(f.Terms))
	for i, t := range f.Terms {
		words[i] = t.Text
	}
	filters := []models.AuditChange{{Field: "period", After: period}}
	for _, kv := range [][2]string{{"kind", f.Kind}, {"actor", f.Actor}, {"q", strings.Join(words, " ")}} {
		if kv[1] != "" {
			filters = append(filters, models.AuditChange{Field: kv[0], After: kv[1]})
		}
	}
	recordAudit(c, models.AuditSettings, "audit.export", fmt.Sprintf("%d건", len(ids)), "", filters)

	c.Set("X-Audit-Count", fmt.Sprint(len(ids))) // the screen says how many rows the file holds
	c.Set(fiber.HeaderContentType, "text/csv; charset=utf-8")
	c.Set(fiber.HeaderContentDisposition, fmt.Sprintf(`attachment; filename="everyup-audit-%s.csv"`, time.Now().Format("20060102-1504")))
	return c.SendStream(newAuditCSV(h.auditRepo, ids))
}

// auditCSV is the export as a reader: it fetches the next page only when the client has taken the
// last one, so a year of log never sits in memory and a slow download does not hold the DB. A
// failed page is a read error, which drops the connection: the browser reports a failed download
// instead of saving a file that silently ends early.
type auditCSV struct {
	repo *database.AuditRepository
	ids  []int64
	buf  bytes.Buffer
}

const auditCSVPage = 1000

func newAuditCSV(repo *database.AuditRepository, ids []int64) *auditCSV {
	r := &auditCSV{repo: repo, ids: ids}
	r.buf.WriteString("\xEF\xBB\xBF") // UTF-8 BOM
	w := csv.NewWriter(&r.buf)
	_ = w.Write([]string{"시각", "주체 유형", "사용자", "종류", "동작", "대상", "대상 ID", "변경", "IP", "Trace ID", "비고", "토큰을 만든 사람"})
	w.Flush()
	return r
}

func (r *auditCSV) Read(p []byte) (int, error) {
	for r.buf.Len() == 0 {
		if len(r.ids) == 0 {
			return 0, io.EOF
		}
		page := r.ids[:min(auditCSVPage, len(r.ids))]
		events, err := r.repo.ByIDs(page)
		if err != nil {
			return 0, err
		}
		r.ids = r.ids[len(page):]
		w := csv.NewWriter(&r.buf)
		for _, e := range events {
			changes := ""
			if len(e.Changes) > 0 {
				b, _ := json.Marshal(e.Changes)
				changes = string(b)
			}
			_ = w.Write(csvSafe([]string{e.CreatedAt.Format(time.RFC3339), e.ActorKind, e.Username, e.Kind, e.Action,
				e.Target, e.TargetID, changes, e.IP, e.TraceID, auditNote(e), e.OwnerName}))
		}
		w.Flush()
	}
	return r.buf.Read(p)
}

// auditNote is what the screen says in parentheses after the sentence, when no other column holds it:
// why a sign-in failed, how many times. describeAudit (auditDisplay.ts) says the same words;
// auditNotes.json holds both to them.
func auditNote(e models.AuditEvent) string {
	var m struct {
		Reason             string `json:"reason"`
		Attempt            int    `json:"attempt"`
		Minutes            int    `json:"minutes"`
		Count              int    `json:"count"`
		CapturedBodyEvents *int   `json:"capturedBodyEvents"`
		LogoutOthers       bool   `json:"logoutOthers"`
	}
	_ = json.Unmarshal([]byte(e.Metadata), &m) // a row without metadata leaves it empty
	switch e.Action {
	case "auth.login.failed":
		note := map[string]string{"unknown_account": "없는 계정", "locked": "잠긴 계정", "disabled": "비활성 계정", "password": "비밀번호 불일치"}[m.Reason]
		if m.Reason == "password" && m.Attempt > 0 {
			note += fmt.Sprintf(", %d회째", m.Attempt)
		}
		return note
	case "auth.login.locked":
		if m.Minutes > 0 {
			return fmt.Sprintf("%d분", m.Minutes)
		}
	case "auth.password.change":
		if m.LogoutOthers {
			return "다른 모든 기기에서 로그아웃"
		}
	case "auth.setup":
		return "관리자 계정 추가"
	case "collector.create":
		return "연결 코드 발급"
	case "token.rejected":
		note := "폐기된 토큰"
		if m.Reason == "expired" {
			note = "만료된 토큰"
		}
		if m.Count > 1 {
			note += fmt.Sprintf(", 1시간 안에 %d회", m.Count)
		}
		return note
	case "trace.body.view":
		if m.CapturedBodyEvents != nil {
			return fmt.Sprintf("%d건", *m.CapturedBodyEvents)
		}
	}
	if strings.HasPrefix(e.Action, "api.") {
		return "상세 기록 없음"
	}
	return ""
}

// csvSafe stops spreadsheet formula injection: a failed login stores whatever identifier was
// typed, so a cell may start with = + - @.
func csvSafe(row []string) []string {
	for i, v := range row {
		if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
			row[i] = "'" + v
		}
	}
	return row
}
