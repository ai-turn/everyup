package handlers

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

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
// catches writes in repositories nobody thought of. Its rows show "변경 상세 없음" (no change
// details) in the UI, which marks a handler still to wire. The exception is API tokens: they also
// change outside requests (owner disabled, expiry), so APITokenRepository records itself and takes
// the actor as a parameter.

const auditedLocal = "audited"

// secretValue replaces the value of a secret field. The fact that it changed is kept, the value never.
const secretValue = "(바뀜)"

// actorOf reads who is making this request: an API token (named after the token; its owner is in
// Locals("user")), a signed-in user, or nobody (system).
func actorOf(c *fiber.Ctx) models.Actor {
	a := models.Actor{Kind: models.ActorSystem, IP: c.IP()}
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

// apiTokenName reads the Name of the *models.APIToken that token auth stores in Locals("apiToken").
// ponytail: reflection so this builds before or after team feature 2 (API tokens) lands; replace
// with a type assertion once both are on main.
func apiTokenName(v any) string {
	rv := reflect.Indirect(reflect.ValueOf(v))
	if rv.Kind() != reflect.Struct {
		return ""
	}
	if f := rv.FieldByName("Name"); f.Kind() == reflect.String {
		return f.String()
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
		{"/status-pages", models.AuditSettings},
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

// filter reads ?period= (24h·7d·30d·90d·180d·365d, default 7d), ?kind=, ?actor=, ?action=, ?q=.
func (h *AuditHandler) filter(c *fiber.Ctx) (database.AuditFilter, string) {
	period := c.Query("period", "7d")
	d, ok := auditPeriods[period]
	if !ok {
		period, d = "7d", auditPeriods["7d"]
	}
	return database.AuditFilter{
		Since: time.Now().Add(-d), Kind: c.Query("kind"), Actor: c.Query("actor"),
		Action: c.Query("action"), Query: c.Query("q"), Limit: c.QueryInt("limit", 200),
	}, period
}

// GetAll handles GET /api/v1/audit: {events (newest first), total, actors}. actors (who appears in
// the period, for the "누가" filter) only with ?with=actors.
func (h *AuditHandler) GetAll(c *fiber.Ctx) error {
	if !adminSession(c) {
		return forbidAudit(c)
	}
	f, _ := h.filter(c)
	if f.Limit > 500 {
		f.Limit = 500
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

// Export handles GET /api/v1/audit/export: the current filter as CSV (UTF-8 with BOM so Excel reads
// Korean). The export itself is recorded.
func (h *AuditHandler) Export(c *fiber.Ctx) error {
	if !adminSession(c) {
		return forbidAudit(c)
	}
	f, period := h.filter(c)
	f.Limit = 10000
	events, total, err := h.auditRepo.List(f)
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}

	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF") // UTF-8 BOM
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"시각", "주체 유형", "누가", "종류", "동작", "대상", "대상 ID", "변경", "IP", "Trace ID"})
	for _, e := range events {
		changes := ""
		if len(e.Changes) > 0 {
			b, _ := json.Marshal(e.Changes)
			changes = string(b)
		}
		_ = w.Write(csvSafe([]string{e.CreatedAt.Format(time.RFC3339), e.ActorKind, e.Username, e.Kind, e.Action,
			e.Target, e.TargetID, changes, e.IP, e.TraceID}))
	}
	w.Flush()

	filters := []models.AuditChange{{Field: "period", After: period}}
	for _, kv := range [][2]string{{"kind", f.Kind}, {"actor", f.Actor}, {"q", f.Query}} {
		if kv[1] != "" {
			filters = append(filters, models.AuditChange{Field: kv[0], After: kv[1]})
		}
	}
	recordAudit(c, models.AuditSettings, "audit.export", fmt.Sprintf("%d건", len(events)), "", filters)

	if total > len(events) {
		c.Set("X-Audit-Truncated", fmt.Sprint(total))
	}
	c.Set(fiber.HeaderContentType, "text/csv; charset=utf-8")
	c.Set(fiber.HeaderContentDisposition, fmt.Sprintf(`attachment; filename="everyup-audit-%s.csv"`, time.Now().Format("20060102-1504")))
	return c.Send(buf.Bytes())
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
