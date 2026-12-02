package handlers

import (
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // page time zones must load on hosts without a zoneinfo database
	"unicode"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

const (
	statusPageNameMax    = 80
	statusPageEntriesMax = 200
	statusPageLogoMax    = 256 << 10
	statusPageHistory    = 90
	statusPageIncidents  = 30
	// How far ahead "예정된 점검" looks.
	statusPageMaintenanceHorizon = 30 * 24 * time.Hour
)

// clock is the handlers' "now" for maintenance windows and status pages. Tests pin it so a run near
// midnight in the page's zone cannot move a check onto the previous day.
var clock = time.Now

var statusPageSlugPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`)

var statusPageLogoTypes = map[string]bool{"image/png": true, "image/svg+xml": true, "image/jpeg": true, "image/webp": true}

// StatusPageHandler serves the status page editor (JWT) and the public page, logo and badges.
type StatusPageHandler struct {
	repo        *database.StatusPageRepository
	services    *database.ServiceRepository
	metrics     *database.MetricRepository
	incidents   *database.IncidentRepository
	maintenance *database.MaintenanceRepository
}

func NewStatusPageHandler() *StatusPageHandler {
	return &StatusPageHandler{
		repo:        database.NewStatusPageRepository(),
		services:    database.NewServiceRepository(),
		metrics:     database.NewMetricRepository(),
		incidents:   database.NewIncidentRepository(),
		maintenance: database.NewMaintenanceRepository(),
	}
}

func statusPageNotFound(c *fiber.Ctx) error {
	return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": ErrCodeNotFound, "message": "status page not found"}})
}

func (h *StatusPageHandler) pageFromParam(c *fiber.Ctx) (*models.StatusPage, error) {
	id, err := strconv.ParseInt(c.Params("id"), 10, 64)
	if err != nil {
		return nil, sql.ErrNoRows
	}
	page, err := h.repo.Get(id)
	if err != nil {
		return nil, err
	}
	fillBadgeSlugs(page.Entries)
	return page, nil
}

// List returns every page, oldest first.
func (h *StatusPageHandler) List(c *fiber.Ctx) error {
	pages, err := h.repo.List()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": pages})
}

// Create makes an unpublished page with a free slug (status, status-2, ...).
func (h *StatusPageHandler) Create(c *fiber.Ctx) error {
	var req struct {
		Name     string `json:"name"`
		Timezone string `json:"timezone"`
	}
	_ = c.BodyParser(&req)
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "상태 페이지"
	}
	if utf8.RuneCountInString(name) > statusPageNameMax {
		return agentBadRequest(c, ErrCodeValidation, "name is too long")
	}
	timezone := req.Timezone
	if _, err := loadPageLocation(timezone); err != nil {
		timezone = "UTC"
	}
	slug := "status"
	for n := 2; ; n++ {
		taken, err := h.repo.SlugTaken(slug, 0)
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		if !taken {
			break
		}
		slug = fmt.Sprintf("status-%d", n)
	}
	id, err := h.repo.Create(name, slug, timezone)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	page, err := h.repo.Get(id)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAudit(c, models.AuditSettings, "status_page.create", page.Name, strconv.FormatInt(id, 10), nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": page})
}

// Get returns one page with its rows and each monitor's badge slug.
func (h *StatusPageHandler) Get(c *fiber.Ctx) error {
	page, err := h.pageFromParam(c)
	if errors.Is(err, sql.ErrNoRows) {
		return statusPageNotFound(c)
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": page})
}

// Update replaces the page's settings and rows. `logo` is a data URL; "" clears it, omitted keeps it.
func (h *StatusPageHandler) Update(c *fiber.Ctx) error {
	current, err := h.pageFromParam(c)
	if errors.Is(err, sql.ErrNoRows) {
		return statusPageNotFound(c)
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	var req struct {
		models.StatusPage
		Logo *string `json:"logo"`
	}
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, "invalid JSON body")
	}
	page := req.StatusPage
	page.ID = current.ID
	if msg := h.validatePage(&page); msg != "" {
		return agentBadRequest(c, ErrCodeValidation, msg)
	}
	var logo []byte
	var logoType string
	if req.Logo != nil {
		if logo, logoType, err = decodeLogo(*req.Logo); err != nil {
			return agentBadRequest(c, ErrCodeValidation, err.Error())
		}
	}
	if err := h.repo.Save(&page, logo, logoType); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if saved, err := h.repo.Get(current.ID); err == nil {
		action := "status_page.update"
		if saved.Published != current.Published {
			action = map[bool]string{true: "status_page.publish", false: "status_page.unpublish"}[saved.Published]
		}
		recordAuditUpdate(c, models.AuditSettings, action, saved.Name, strconv.FormatInt(saved.ID, 10), current, saved)
	}
	return h.Get(c)
}

// Delete removes a page. Its public address and badges stop at once.
func (h *StatusPageHandler) Delete(c *fiber.Ctx) error {
	id, err := strconv.ParseInt(c.Params("id"), 10, 64)
	if err != nil {
		return statusPageNotFound(c)
	}
	existing, _ := h.repo.Get(id)
	if err := h.repo.Delete(id); errors.Is(err, sql.ErrNoRows) {
		return statusPageNotFound(c)
	} else if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if existing != nil {
		recordAudit(c, models.AuditSettings, "status_page.delete", existing.Name, strconv.FormatInt(id, 10), nil)
	}
	return c.JSON(fiber.Map{"success": true})
}

// validatePage trims and checks what a visitor will see; it returns a message, or "" when valid.
func (h *StatusPageHandler) validatePage(p *models.StatusPage) string {
	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" || utf8.RuneCountInString(p.Name) > statusPageNameMax {
		return "name must be 1-80 characters"
	}
	if !statusPageSlugPattern.MatchString(p.Slug) {
		return "slug must be 1-40 lowercase letters, digits or hyphens, starting and ending with a letter or digit"
	}
	if taken, err := h.repo.SlugTaken(p.Slug, p.ID); err != nil || taken {
		return "slug is already used by another status page"
	}
	if p.Theme != "visitor" && p.Theme != "light" && p.Theme != "dark" {
		return "theme must be visitor, light or dark"
	}
	if _, err := loadPageLocation(p.Timezone); err != nil {
		return "unknown time zone"
	}
	if len(p.Entries) > statusPageEntriesMax {
		return "too many rows"
	}
	monitors, err := h.services.GetAll()
	if err != nil {
		return "could not read monitors"
	}
	isMonitor := make(map[string]bool, len(monitors))
	for _, m := range monitors {
		isMonitor[m.ID] = m.Type.IsUptimeMonitor()
	}
	seen := make(map[string]bool)
	for i := range p.Entries {
		e := &p.Entries[i]
		e.Name = strings.TrimSpace(e.Name)
		e.BadgeSlug = ""
		if e.Name == "" || utf8.RuneCountInString(e.Name) > statusPageNameMax {
			return "every row needs a name of 1-80 characters"
		}
		if e.ServiceID == "" {
			continue
		}
		if !isMonitor[e.ServiceID] {
			return "only uptime monitors can be published"
		}
		if seen[e.ServiceID] {
			return "a monitor can appear only once"
		}
		seen[e.ServiceID] = true
	}
	return ""
}

// loadPageLocation accepts IANA names only; "Local" would mean the server's zone.
func loadPageLocation(name string) (*time.Location, error) {
	if name == "" || name == "Local" {
		return nil, errors.New("unknown time zone")
	}
	return time.LoadLocation(name)
}

// decodeLogo reads a base64 data URL of a small image. "" clears the logo (empty, non-nil result).
func decodeLogo(dataURL string) ([]byte, string, error) {
	if dataURL == "" {
		return []byte{}, "", nil
	}
	head, payload, ok := strings.Cut(dataURL, ",")
	contentType, isBase64 := strings.CutSuffix(strings.TrimPrefix(head, "data:"), ";base64")
	if !ok || !strings.HasPrefix(head, "data:") || !isBase64 || !statusPageLogoTypes[contentType] {
		return nil, "", errors.New("logo must be a PNG, SVG, JPEG or WebP image")
	}
	data, err := base64.StdEncoding.DecodeString(payload)
	if err != nil || len(data) == 0 {
		return nil, "", errors.New("logo is not valid base64")
	}
	if len(data) > statusPageLogoMax {
		return nil, "", errors.New("logo must be 256 KB or smaller")
	}
	return data, contentType, nil
}

// badgeSlug turns a display name into a badge path segment: letters and digits (any script) kept,
// the rest folded into single hyphens. "결제 API" becomes "결제-api".
func badgeSlug(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(name) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			b.WriteRune(r)
			dash = false
		} else {
			dash = true
		}
	}
	if b.Len() == 0 {
		return "monitor"
	}
	return b.String()
}

// fillBadgeSlugs gives each monitor row a slug unique within the page; repeats get -2, -3 in row order.
func fillBadgeSlugs(entries []models.StatusPageEntry) {
	used := make(map[string]bool)
	for i := range entries {
		if entries[i].ServiceID == "" {
			continue
		}
		base := badgeSlug(entries[i].Name)
		slug := base
		for n := 2; used[slug]; n++ {
			slug = fmt.Sprintf("%s-%d", base, n)
		}
		used[slug] = true
		entries[i].BadgeSlug = slug
	}
}

// ---------------------------------------------------------------------------
// Public payload. Only display names and computed numbers leave the server: no monitor IDs, names,
// URLs, hosts or check errors.

// publicDay is one cell of the 90-day bar. Uptime leaves out checks taken during maintenance and is
// absent when every check that day was; Maintenance marks a day a window covered (grey stripes).
type publicDay struct {
	Date        string   `json:"date"`
	Uptime      *float64 `json:"uptime,omitempty"`
	Maintenance bool     `json:"maintenance,omitempty"`
}

type publicLatency struct {
	Time string `json:"time"`
	Ms   int    `json:"ms"`
}

type publicMonitor struct {
	Name string `json:"name"`
	// up | down | maintenance | pending (no check yet) | paused
	Status string `json:"status"`
	// Uptime is the 90-day figure, the same average of daily uptime the app shows; null with no record.
	Uptime        *float64        `json:"uptime"`
	Days          []publicDay     `json:"days"`
	DownSince     *time.Time      `json:"downSince,omitempty"`
	ResponseTimes []publicLatency `json:"responseTimes,omitempty"`
}

type publicItem struct {
	Section string         `json:"section,omitempty"`
	Monitor *publicMonitor `json:"monitor,omitempty"`
}

type publicIncident struct {
	Monitor   string     `json:"monitor"`
	StartedAt time.Time  `json:"startedAt"`
	EndedAt   *time.Time `json:"endedAt,omitempty"`
}

type publicStatusPage struct {
	Name             string           `json:"name"`
	LogoURL          string           `json:"logoUrl,omitempty"`
	Theme            string           `json:"theme"`
	Timezone         string           `json:"timezone"`
	ShowUptime       bool             `json:"showUptime"`
	ShowIncidents    bool             `json:"showIncidents"`
	ShowMaintenance  bool             `json:"showMaintenance"`
	ShowResponseTime bool             `json:"showResponseTime"`
	Items            []publicItem     `json:"items"`
	Incidents        []publicIncident `json:"incidents"`
	// Ongoing and upcoming maintenance for published monitors; only while ShowMaintenance.
	Maintenances []models.PublicMaintenance `json:"maintenances"`
	LastCheckAt  *time.Time                 `json:"lastCheckAt,omitempty"`
	GeneratedAt  time.Time                  `json:"generatedAt"`
}

// averageDailyUptime is the app's 90-day figure: the mean of the days with checks outside maintenance.
func averageDailyUptime(days []models.UptimeData) (float64, bool) {
	var sum float64
	counted := 0
	for _, d := range days {
		if d.Checks > 0 {
			sum += d.Uptime
			counted++
		}
	}
	if counted == 0 {
		return 0, false
	}
	return sum / float64(counted), true
}

// buildPublic computes what a visitor sees.
// ponytail: computed per request (a few grouped queries per monitor); the public limiter bounds the
// load. Cache per slug if pages with many monitors get heavy traffic.
// nextRuns keeps the ongoing run and the next one of each window: a weekly window would otherwise
// fill "예정된 점검" with four copies of itself. Runs arrive soonest first.
func nextRuns(runs []models.PublicMaintenance) []models.PublicMaintenance {
	out := make([]models.PublicMaintenance, 0, len(runs))
	seen := map[string]bool{}
	for _, run := range runs {
		key := run.Name + "|" + strings.Join(run.Monitors, "|")
		if !run.Ongoing && seen[key] {
			continue
		}
		if !run.Ongoing {
			seen[key] = true
		}
		out = append(out, run)
	}
	return out
}

func (h *StatusPageHandler) buildPublic(page *models.StatusPage) (*publicStatusPage, error) {
	loc, err := loadPageLocation(page.Timezone)
	if err != nil {
		loc = time.UTC
	}
	services, err := h.services.GetAll()
	if err != nil {
		return nil, err
	}
	byID := make(map[string]models.Service, len(services))
	for _, s := range services {
		if s.Type.IsUptimeMonitor() {
			byID[s.ID] = s
		}
	}
	latest, err := h.metrics.GetRecentChecksBatch(1)
	if err != nil {
		return nil, err
	}
	windows, err := h.maintenance.List()
	if err != nil {
		return nil, err
	}
	displayNames := map[string]string{}
	now := clock()
	out := &publicStatusPage{
		Name: page.Name, Theme: page.Theme, Timezone: page.Timezone,
		ShowUptime: page.ShowUptime, ShowIncidents: page.ShowIncidents,
		ShowMaintenance: page.ShowMaintenance, ShowResponseTime: page.ShowResponseTime,
		Items: make([]publicItem, 0, len(page.Entries)), Incidents: make([]publicIncident, 0),
		Maintenances: make([]models.PublicMaintenance, 0), GeneratedAt: now,
	}
	if page.HasLogo {
		out.LogoURL = fmt.Sprintf("/api/v1/public/status/%s/logo?v=%d", page.Slug, page.UpdatedAt.Unix())
	}
	for _, entry := range page.Entries {
		if entry.ServiceID == "" {
			out.Items = append(out.Items, publicItem{Section: entry.Name})
			continue
		}
		svc, ok := byID[entry.ServiceID]
		if !ok {
			continue
		}
		m := &publicMonitor{Name: entry.Name, Status: "pending", Days: make([]publicDay, 0)}
		if checks := latest[svc.ID]; len(checks) > 0 {
			m.Status = "down"
			if checks[0].Status == models.CheckStatusSuccess {
				m.Status = "up"
			}
			if out.LastCheckAt == nil || checks[0].CheckedAt.After(*out.LastCheckAt) {
				at := checks[0].CheckedAt
				out.LastCheckAt = &at
			}
		}
		if !svc.IsActive {
			m.Status = "paused"
		} else if models.ActiveMaintenanceFor(windows, svc.ID, svc.ServerID, now) != nil {
			m.Status = "maintenance" // 점검 중, not 장애, whatever the last check said
		}
		displayNames[svc.ID] = entry.Name
		days, err := h.metrics.GetUptimeData(svc.ID, statusPageHistory, loc)
		if err != nil {
			return nil, err
		}
		for _, d := range days {
			day := publicDay{Date: d.Date, Maintenance: d.Maintenance > 0}
			if d.Checks > 0 {
				uptime := d.Uptime
				day.Uptime = &uptime
			}
			m.Days = append(m.Days, day)
		}
		if avg, ok := averageDailyUptime(days); ok {
			m.Uptime = &avg
		}
		if page.ShowResponseTime && svc.Type != models.ServiceTypePush {
			points, err := h.metrics.GetHistoryBuckets(svc.ID, now.Add(-24*time.Hour), 60)
			if err != nil {
				return nil, err
			}
			for _, p := range points {
				if p.LatencyMs > 0 {
					m.ResponseTimes = append(m.ResponseTimes, publicLatency{Time: p.Time, Ms: int(p.LatencyMs + 0.5)})
				}
			}
		}
		episodes, err := h.incidents.GetUptimeIncidentsForService(svc.ID, statusPageIncidents, 50)
		if err != nil {
			return nil, err
		}
		for _, ep := range episodes {
			if ep.ResolvedAt == nil && m.Status == "down" {
				started := ep.StartedAt
				m.DownSince = &started
			}
			// An open episode on a paused monitor is not an ongoing outage a visitor should see.
			if ep.ResolvedAt == nil && m.Status != "down" {
				continue
			}
			if ep.ResolvedAt != nil && !page.ShowIncidents {
				continue
			}
			out.Incidents = append(out.Incidents, publicIncident{Monitor: entry.Name, StartedAt: ep.StartedAt, EndedAt: ep.ResolvedAt})
		}
		out.Items = append(out.Items, publicItem{Monitor: m})
	}
	if page.ShowMaintenance {
		windows, err := h.maintenance.PublicForMonitors(displayNames, now, statusPageMaintenanceHorizon)
		if err != nil {
			return nil, err
		}
		out.Maintenances = nextRuns(windows)
	}
	sort.SliceStable(out.Incidents, func(i, j int) bool { return out.Incidents[i].StartedAt.After(out.Incidents[j].StartedAt) })
	return out, nil
}

// publishedPage returns the page for a public request, or nil when it is missing or not published.
func (h *StatusPageHandler) publishedPage(slug string) (*models.StatusPage, error) {
	if !statusPageSlugPattern.MatchString(slug) {
		return nil, nil
	}
	page, err := h.repo.GetBySlug(slug)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !page.Published) {
		return nil, nil
	}
	return page, err
}

// Public serves GET /public/status/:slug without authentication.
func (h *StatusPageHandler) Public(c *fiber.Ctx) error {
	page, err := h.publishedPage(c.Params("slug"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if page == nil {
		return statusPageNotFound(c)
	}
	payload, err := h.buildPublic(page)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	c.Set("Cache-Control", "no-cache")
	return c.JSON(fiber.Map{"success": true, "data": payload})
}

// Preview is the public payload for the editor, published or not.
func (h *StatusPageHandler) Preview(c *fiber.Ctx) error {
	page, err := h.pageFromParam(c)
	if errors.Is(err, sql.ErrNoRows) {
		return statusPageNotFound(c)
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	payload, err := h.buildPublic(page)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": payload})
}

// Logo serves a published page's logo; EditorLogo serves any page's to the signed-in editor.
func (h *StatusPageHandler) Logo(c *fiber.Ctx) error {
	data, contentType, err := h.repo.Logo(c.Params("slug"))
	return sendLogo(c, data, contentType, err, "public, max-age=86400")
}

func (h *StatusPageHandler) EditorLogo(c *fiber.Ctx) error {
	id, _ := strconv.ParseInt(c.Params("id"), 10, 64)
	data, contentType, err := h.repo.LogoByID(id)
	return sendLogo(c, data, contentType, err, "no-cache")
}

// sendLogo answers with the image. An SVG opened directly runs in this origin, so the response carries
// a sandbox CSP that blocks scripts.
func sendLogo(c *fiber.Ctx, data []byte, contentType string, err error, cache string) error {
	if errors.Is(err, sql.ErrNoRows) {
		return c.SendStatus(fiber.StatusNotFound)
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	c.Set("Content-Type", contentType)
	c.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	c.Set("Cache-Control", cache)
	return c.Send(data)
}

// Page serves the public page's HTML shell (its own small bundle, not the app). An unknown or
// unpublished slug still gets the shell, which shows "not found", but with a 404 status.
func (h *StatusPageHandler) Page(c *fiber.Ctx) error {
	page, err := h.publishedPage(c.Params("slug"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if page == nil {
		c.Status(fiber.StatusNotFound)
	}
	return c.SendFile("./web/status.html")
}
