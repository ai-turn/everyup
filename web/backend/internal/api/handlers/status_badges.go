package handlers

import (
	"fmt"
	"html"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// Badge fills are the light theme's status fills: a badge cannot know the theme of the page it sits on.
const (
	badgeLabelFill = "#555"
	badgeOK        = "#1f8f5a"
	badgeAttn      = "#a06e14"
	badgeCrit      = "#cf3a3a"
	badgeWait      = "#70707a"
	badgeLabelMax  = 40
)

// badgeTextWidth approximates Verdana 11px (the shields.io font) so the boxes fit their text.
// ponytail: a coarse width table, not font metrics; a few px of slack on unusual text.
func badgeTextWidth(s string) int {
	w := 0.0
	for _, r := range s {
		switch {
		case r > 0x2e80: // CJK and Hangul are full width
			w += 11
		case strings.ContainsRune("il.,:;|!'", r):
			w += 3.6
		case r == ' ':
			w += 3.9
		case strings.ContainsRune("ftrjI()[]-", r):
			w += 4.6
		case strings.ContainsRune("mwMW%", r):
			w += 10.5
		case r >= 'A' && r <= 'Z':
			w += 7.6
		default:
			w += 6.9
		}
	}
	return int(math.Ceil(w))
}

// badgeSVG draws a shields.io flat badge. glyph is "", "circle", "square" or "dashed": the status shape
// on the value side, so the state reads without colour.
func badgeSVG(label, value, fill, glyph string) string {
	lw := badgeTextWidth(label) + 12
	gw := 0
	if glyph != "" {
		gw = 14
	}
	vw := badgeTextWidth(value) + 12 + gw
	shape := ""
	switch glyph {
	case "circle":
		shape = fmt.Sprintf(`<circle cx="%d" cy="10" r="4" fill="#fff"/>`, lw+10)
	case "square":
		shape = fmt.Sprintf(`<rect x="%d" y="6" width="8" height="8" rx="1.5" fill="#fff"/>`, lw+6)
	case "dashed":
		shape = fmt.Sprintf(`<circle cx="%d" cy="10" r="3.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-dasharray="2 1.5"/>`, lw+10)
	}
	l, v := html.EscapeString(label), html.EscapeString(value)
	lx, vx := lw/2, lw+gw+(vw-gw)/2
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%[1]d" height="20" role="img" aria-label="%[2]s: %[3]s"><title>%[2]s: %[3]s</title>`+
		`<linearGradient id="s" x2="0" y2="100%%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>`+
		`<clipPath id="r"><rect width="%[1]d" height="20" rx="3" fill="#fff"/></clipPath>`+
		`<g clip-path="url(#r)"><rect width="%[4]d" height="20" fill="%[5]s"/><rect x="%[4]d" width="%[6]d" height="20" fill="%[7]s"/><rect width="%[1]d" height="20" fill="url(#s)"/></g>%[8]s`+
		`<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">`+
		`<text x="%[9]d" y="15" fill="#010101" fill-opacity=".3">%[2]s</text><text x="%[9]d" y="14">%[2]s</text>`+
		`<text x="%[10]d" y="15" fill="#010101" fill-opacity=".3">%[3]s</text><text x="%[10]d" y="14">%[3]s</text></g></svg>`,
		lw+vw, l, v, lw, badgeLabelFill, vw, fill, shape, lx, vx)
}

// formatBadgePercent floors to two decimals so 99.996% never reads as 100%.
func formatBadgePercent(p float64) string {
	return strconv.FormatFloat(math.Floor(p*100)/100, 'f', -1, 64) + "%"
}

// Badge serves /status/:slug/badge/:monitor/status.svg and uptime.svg (24 hours) while the page is
// published. ?lang=en switches the words, ?label= replaces the left text.
func (h *StatusPageHandler) Badge(c *fiber.Ctx) error {
	kind := c.Params("kind")
	if kind != "status.svg" && kind != "uptime.svg" {
		return c.SendStatus(fiber.StatusNotFound)
	}
	page, err := h.publishedPage(c.Params("slug"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if page == nil {
		return c.SendStatus(fiber.StatusNotFound)
	}
	fillBadgeSlugs(page.Entries)
	monitor := c.Params("monitor") // UnescapePath: a Korean slug arrives decoded
	var entry *models.StatusPageEntry
	for i := range page.Entries {
		if page.Entries[i].BadgeSlug != "" && page.Entries[i].BadgeSlug == monitor {
			entry = &page.Entries[i]
		}
	}
	if entry == nil {
		return c.SendStatus(fiber.StatusNotFound)
	}
	svc, err := h.services.GetByID(entry.ServiceID)
	if err != nil || svc == nil {
		return c.SendStatus(fiber.StatusNotFound)
	}
	en := c.Query("lang") == "en"
	word := func(ko, english string) string {
		if en {
			return english
		}
		return ko
	}
	label := strings.TrimSpace(c.Query("label"))
	if utf8.RuneCountInString(label) > badgeLabelMax {
		label = string([]rune(label)[:badgeLabelMax])
	}

	var svg string
	if kind == "status.svg" {
		if label == "" {
			label = word("상태", "status")
		}
		value, fill, glyph := word("대기", "pending"), badgeWait, "dashed"
		windows, err := h.maintenance.List()
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		switch {
		case !svc.IsActive:
			value = word("대기", "paused")
		case models.ActiveMaintenanceFor(windows, svc.ID, svc.ServerID, time.Now()) != nil:
			value = word("점검 중", "maintenance")
		default:
			checks, err := h.metrics.GetByServiceID(svc.ID, 1)
			if err != nil {
				return internalError(c, ErrCodeDatabase, err)
			}
			if len(checks) > 0 && checks[0].Status == models.CheckStatusSuccess {
				value, fill, glyph = word("정상", "up"), badgeOK, "circle"
			} else if len(checks) > 0 {
				value, fill, glyph = word("장애", "down"), badgeCrit, "square"
			}
		}
		svg = badgeSVG(label, value, fill, glyph)
	} else {
		if label == "" {
			label = word("업타임 24시간", "uptime 24h")
		}
		summary, err := h.metrics.GetSummary(svc.ID, 24*time.Hour)
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		value, fill := word("기록 없음", "no data"), badgeWait
		if summary.TotalChecks > 0 {
			value = formatBadgePercent(summary.Uptime)
			switch {
			case summary.Uptime >= 99.5:
				fill = badgeOK
			case summary.Uptime >= 50:
				fill = badgeAttn
			default:
				fill = badgeCrit
			}
		}
		svg = badgeSVG(label, value, fill, "")
	}
	c.Set("Content-Type", "image/svg+xml; charset=utf-8")
	c.Set("Cache-Control", "max-age=60")
	return c.SendString(svg)
}
