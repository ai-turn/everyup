package handlers

import (
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// MetricHandler handles metric-related requests
type MetricHandler struct {
	repo        *database.MetricRepository
	serviceRepo *database.ServiceRepository
}

// NewMetricHandler creates a new metric handler
func NewMetricHandler() *MetricHandler {
	return &MetricHandler{
		repo:        database.NewMetricRepository(),
		serviceRepo: database.NewServiceRepository(),
	}
}

// GetByServiceID returns metrics for a specific service
func (h *MetricHandler) GetByServiceID(c *fiber.Ctx) error {
	serviceID := c.Params("id")

	// Check if service exists
	service, err := h.serviceRepo.GetByID(serviceID)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	if service == nil {
		return c.Status(404).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "SERVICE_NOT_FOUND",
				"message": "Service not found",
			},
		})
	}

	// Get limit from query params
	limit := 100
	if l := c.Query("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 {
			limit = parsed
		}
	}

	metrics, err := h.repo.GetByServiceID(serviceID, limit)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    metrics,
	})
}

// GetSummary returns metric summary for a service
func (h *MetricHandler) GetSummary(c *fiber.Ctx) error {
	serviceID := c.Params("id")

	// Get duration from query params (default 24h)
	duration := 24 * time.Hour
	if d := c.Query("duration"); d != "" {
		switch d {
		case "1h":
			duration = time.Hour
		case "6h":
			duration = 6 * time.Hour
		case "24h":
			duration = 24 * time.Hour
		case "7d":
			duration = 7 * 24 * time.Hour
		case "30d":
			duration = 30 * 24 * time.Hour
		}
	}

	summary, err := h.repo.GetSummary(serviceID, duration)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    summary,
	})
}

// GetHistory returns an uptime monitor's checks bucketed for the uptime strips.
func (h *MetricHandler) GetHistory(c *fiber.Ctx) error {
	return h.history(c, false)
}

// GetResponseHistory is GetHistory plus the window's p95 over the raw checks, for
// the response-time card ({points, p95Ms}).
func (h *MetricHandler) GetResponseHistory(c *fiber.Ctx) error {
	return h.history(c, true)
}

// history buckets a monitor's checks with the same ranges and bucket sizes as
// Docker service history.
func (h *MetricHandler) history(c *fiber.Ctx, withP95 bool) error {
	since, bucketMins := historyRange(c.Query("range", "24h"))
	hist, err := h.repo.GetHistoryBuckets(c.Params("id"), time.Now().Add(-since), bucketMins)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if withP95 {
		return c.JSON(fiber.Map{"success": true, "data": hist})
	}
	return c.JSON(fiber.Map{"success": true, "data": hist.Points})
}

// historyRange maps a range query to its window and bucket size (1h 2분 · 6h 5분 · 24h 20분).
func historyRange(r string) (time.Duration, int) {
	switch r {
	case "1h":
		return time.Hour, 2
	case "6h":
		return 6 * time.Hour, 5
	default: // 24h
		return 24 * time.Hour, 20
	}
}

// maxHistoryBatch caps how many monitors one batch request may ask for.
const maxHistoryBatch = 500

// GetHistoryBatch returns the GetHistory buckets of several monitors at once
// ({id: points}), so the overview's strips and hero chart cost one request per
// refresh instead of one per monitor. Unknown IDs come back as empty lists.
func (h *MetricHandler) GetHistoryBatch(c *fiber.Ctx) error {
	ids := strings.Split(c.Query("ids"), ",")
	if len(ids) > maxHistoryBatch {
		return agentBadRequest(c, ErrCodeValidation, "too many ids")
	}
	since, bucketMins := historyRange(c.Query("range", "24h"))
	from := time.Now().Add(-since)
	out := make(map[string][]models.ServiceHistoryPoint, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		hist, err := h.repo.GetHistoryBuckets(id, from, bucketMins)
		if err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
		if hist.Points == nil {
			hist.Points = []models.ServiceHistoryPoint{}
		}
		out[id] = hist.Points
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// GetRecentChecks returns recent check results (success + failure) across all non-log services
func (h *MetricHandler) GetRecentChecks(c *fiber.Ctx) error {
	limit := 200
	if l := c.Query("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 500 {
			limit = parsed
		}
	}

	entries, err := h.repo.GetRecentChecks(limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if entries == nil {
		entries = []models.CheckEntry{}
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    entries,
	})
}

// GetAllFailures returns recent failures across all services
func (h *MetricHandler) GetAllFailures(c *fiber.Ctx) error {
	limit := 50
	if l := c.Query("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 200 {
			limit = parsed
		}
	}

	failures, err := h.repo.GetAllFailures(limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if failures == nil {
		failures = []models.FailureWithService{}
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    failures,
	})
}

// GetKpiSummary returns aggregate KPI for the uptime list page hero
func (h *MetricHandler) GetKpiSummary(c *fiber.Ctx) error {
	kpi, err := h.repo.GetKpiSummary()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": kpi})
}

// GetUptimeSummaryAll returns per-service uptime percentages
func (h *MetricHandler) GetUptimeSummaryAll(c *fiber.Ctx) error {
	days := 90
	if d := c.Query("days"); d != "" {
		if parsed, err := strconv.Atoi(d); err == nil && parsed > 0 {
			days = parsed
		}
	}

	summaries, err := h.repo.GetUptimeSummaryAll(days)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if summaries == nil {
		summaries = []models.ServiceUptimeSummary{}
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    summaries,
	})
}

// GetUptime returns uptime data for calendar view
func (h *MetricHandler) GetUptime(c *fiber.Ctx) error {
	serviceID := c.Params("id")

	// Get days from query params (default 30)
	days := 30
	if d := c.Query("days"); d != "" {
		if parsed, err := strconv.Atoi(d); err == nil && parsed > 0 {
			days = parsed
		}
	}

	data, err := h.repo.GetUptimeData(serviceID, days, models.KST)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	// Transform to frontend expected format. A day spent wholly in maintenance has no uptime and
	// stays out of the overall percentage; its checks never counted.
	uptimeDays := make([]fiber.Map, 0, len(data))

	for _, d := range data {
		day := fiber.Map{
			"date": d.Date, "checks": d.Checks, "success": d.Success,
			"maintenance": d.Maintenance, "maintenanceFailures": d.MaintenanceFailures,
		}
		if d.Checks == 0 {
			day["status"] = "maintenance"
			uptimeDays = append(uptimeDays, day)
			continue
		}

		// Determine status based on uptime percentage
		status := "up"
		if d.Uptime < 50 {
			status = "down"
		} else if d.Uptime < 100 {
			status = "partial"
		}
		day["status"], day["uptime"] = status, d.Uptime
		uptimeDays = append(uptimeDays, day)
	}

	// Calculate overall percentage (the same figure as a monitor's uptime90d)
	percentage := 100.0
	if mean, ok := dayMeanUptime(data); ok {
		percentage = mean
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data": fiber.Map{
			"percentage": percentage,
			"days":       uptimeDays,
		},
	})
}

// dayMeanUptime is the history bar's overall uptime: the mean of the days that
// had checks outside maintenance. The monitor list's uptime90d uses it too, so
// the list and the detail never show two different 90-day figures.
func dayMeanUptime(data []models.UptimeData) (float64, bool) {
	var total float64
	counted := 0
	for _, d := range data {
		if d.Checks == 0 {
			continue
		}
		total += d.Uptime
		counted++
	}
	if counted == 0 {
		return 0, false
	}
	return total / float64(counted), true
}
