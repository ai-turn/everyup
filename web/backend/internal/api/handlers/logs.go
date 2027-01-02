package handlers

import (
	"strconv"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// LogHandler handles log-related requests
type LogHandler struct {
	repo *database.LogRepository
}

// NewLogHandler creates a new log handler
func NewLogHandler() *LogHandler {
	return &LogHandler{
		repo: database.NewLogRepository(),
	}
}

// GetAll returns logs with filters and pagination
func (h *LogHandler) GetAll(c *fiber.Ctx) error {
	window := windowOf(c, 0)
	filter := models.LogFilter{
		ServiceID:   c.Query("serviceId"),
		ServiceName: c.Query("serviceName"),
		Level:       models.LogLevel(c.Query("level")),
		Search:      c.Query("search"),
		TraceID:     c.Query("traceId"),
		AttrKey:     c.Query("attrKey"),
		AttrValue:   c.Query("attrValue"),
		From:        window.From,
		To:          window.To,
		Deadline:    time.Now().Add(logQueryTime),
	}

	// Parse pagination
	if limit := c.Query("limit"); limit != "" {
		if parsed, err := strconv.Atoi(limit); err == nil {
			filter.Limit = parsed
		}
	}
	if filter.Limit <= 0 {
		filter.Limit = 50
	}
	if filter.Limit > 1000 {
		filter.Limit = 1000
	}

	if offset := c.Query("offset"); offset != "" {
		if parsed, err := strconv.Atoi(offset); err == nil {
			filter.Offset = parsed
		}
	}

	// Parse page number (alternative to offset)
	if page := c.Query("page"); page != "" {
		if parsed, err := strconv.Atoi(page); err == nil && parsed > 0 {
			filter.Offset = (parsed - 1) * filter.Limit
		}
	}

	logs, total, err := h.repo.GetAll(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": logs, "total": total}})
}

// logsPageWindow is the window of the logs page unless the request has its own: far enough back
// to catch last night, recent enough that a finished incident stops counting.
const logsPageWindow = 24 * time.Hour

// GetSummary returns each log service's error/warn activity over the window in up to 25 buckets (24 hours:
// one an hour), optionally for one server's apps. GET /logs/summary?serverId=&from=&to=
func (h *LogHandler) GetSummary(c *fiber.Ctx) error {
	window := windowOf(c, logsPageWindow)
	summaries, err := h.repo.Summary(window.From, window.To, window.step(25), c.Query("serverId"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": summaries})
}

// GetPatterns returns the most frequent error/warn log patterns over the window, for one Docker environment or, without agentId, for direct
// connections, optionally only one server's apps.
// GET /logs/patterns?agentId=&serverId=&limit= (default 10)&from=&to=
func (h *LogHandler) GetPatterns(c *fiber.Ctx) error {
	limit, _ := strconv.Atoi(c.Query("limit", "10"))
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	window := windowOf(c, logsPageWindow)
	patterns, err := h.repo.Patterns(window.From, window.To, c.Query("agentId"), c.Query("serverId"), limit)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": patterns})
}

// GetByServiceID returns logs for a specific service
func (h *LogHandler) GetByServiceID(c *fiber.Ctx) error {
	window := windowOf(c, 0)
	serviceID := c.Params("id")

	filter := models.LogFilter{
		ServiceID: serviceID,
		Level:     models.LogLevel(c.Query("level")),
		Search:    c.Query("search"),
		TraceID:   c.Query("traceId"),
		AttrKey:   c.Query("attrKey"),
		AttrValue: c.Query("attrValue"),
		From:      window.From,
		To:        window.To,
		Limit:     50,
		Deadline:  time.Now().Add(logQueryTime),
	}

	if limit := c.Query("limit"); limit != "" {
		if parsed, err := strconv.Atoi(limit); err == nil {
			filter.Limit = parsed
		}
	}

	logs, total, err := h.repo.GetAll(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    logs,
		"total":   total,
	})
}
