package handlers

import (
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// ServerTrafficHandler answers for all apps and containers of a server together what the handlers of
// one app or container answer for it, with the same conditions and the same shape.
type ServerTrafficHandler struct {
	serverRepo *database.ServerRepository
	logRepo    *database.LogRepository
}

func NewServerTrafficHandler() *ServerTrafficHandler {
	return &ServerTrafficHandler{serverRepo: database.NewServerRepository(), logRepo: database.NewLogRepository()}
}

// RequireServer refuses a request for a server that does not exist.
func (h *ServerTrafficHandler) RequireServer(c *fiber.Ctx) error {
	server, err := h.serverRepo.GetByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if server == nil {
		return serverNotFound(c)
	}
	return c.Next()
}

func serverLogFilter(c *fiber.Ctx) models.LogFilter {
	filter := logFilterFromQuery(c)
	filter.ServerID = c.Params("id")
	return filter
}

// GetLogs lists the server's logs, newest first. GET /servers/:id/logs
func (h *ServerTrafficHandler) GetLogs(c *fiber.Ctx) error {
	logs, total, err := h.logRepo.GetAll(serverLogFilter(c))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": logs, "total": total}})
}

// GetLogHistogram returns the log volume of the server and, as targets, how much of it each app and
// container has. GET /servers/:id/log-histogram
func (h *ServerTrafficHandler) GetLogHistogram(c *fiber.Ctx) error {
	step := windowOf(c, 0).barStep(c)
	buckets, targets, err := h.logRepo.TargetHistogram(serverLogFilter(c), step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"stepSeconds": stepSeconds(step), "buckets": buckets, "targets": targets}})
}

// GetLogPatterns returns the server's most frequent errors and warnings. GET /servers/:id/log-patterns
func (h *ServerTrafficHandler) GetLogPatterns(c *fiber.Ctx) error {
	return logPatterns(c, h.logRepo, serverLogFilter(c))
}
