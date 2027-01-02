package handlers

import (
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// ServerTrafficHandler answers for all apps and containers of a server together what the handlers of
// one app or container answer for it, with the same conditions and the same shape.
type ServerTrafficHandler struct {
	serverRepo *database.ServerRepository
	logRepo    *database.LogRepository
	reqRepo    *database.ApiRequestRepository
}

func NewServerTrafficHandler() *ServerTrafficHandler {
	return &ServerTrafficHandler{serverRepo: database.NewServerRepository(), logRepo: database.NewLogRepository(), reqRepo: database.NewApiRequestRepository()}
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

func serverRequestFilter(c *fiber.Ctx) (*models.ApiRequestFilter, time.Duration) {
	filter, step := directApiRequestFilter(c)
	filter.ServerID, filter.ServiceID = c.Params("id"), ""
	return filter, step
}

// GetRequests lists the server's requests, newest first. GET /servers/:id/requests
func (h *ServerTrafficHandler) GetRequests(c *fiber.Ctx) error {
	filter, _ := serverRequestFilter(c)
	requests, total, err := h.reqRepo.List(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": requests, "total": total}})
}

// GetRequestStats returns the request trends of the server and, as targets, what each app and container
// has of them. GET /servers/:id/request-stats
func (h *ServerTrafficHandler) GetRequestStats(c *fiber.Ctx) error {
	filter, step := serverRequestFilter(c)
	stats, err := h.reqRepo.RequestStats(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetRequestOverview returns the trends, the kinds of failure and the endpoints of one window together.
// GET /servers/:id/request-overview
func (h *ServerTrafficHandler) GetRequestOverview(c *fiber.Ctx) error {
	return requestOverview(c, h.reqRepo)(serverRequestFilter(c))
}

// requestOverview answers with what the requests screen shows of one window.
func requestOverview(c *fiber.Ctx, repo *database.ApiRequestRepository) func(*models.ApiRequestFilter, time.Duration) error {
	return func(filter *models.ApiRequestFilter, step time.Duration) error {
		overview, err := repo.RequestOverview(filter, step)
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		return c.JSON(fiber.Map{"success": true, "data": overview})
	}
}

// GetRequestStatusSummary returns the status classes, error rate and p95 of all requests of the server
// together. GET /servers/:id/request-status-summary
func (h *ServerTrafficHandler) GetRequestStatusSummary(c *fiber.Ctx) error {
	filter, _ := serverRequestFilter(c)
	summary, err := h.reqRepo.StatusSummary(filter)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": summary})
}

// GetRequestEndpoints returns the endpoints of the server's apps and containers, each with whose it is:
// the same path of two apps is two endpoints. GET /servers/:id/request-endpoints
func (h *ServerTrafficHandler) GetRequestEndpoints(c *fiber.Ctx) error {
	filter, step := serverRequestFilter(c)
	stats, err := h.reqRepo.EndpointStats(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetRequestErrors returns the kinds of failure of the server's apps and containers, each with whose it
// is. GET /servers/:id/request-errors
func (h *ServerTrafficHandler) GetRequestErrors(c *fiber.Ctx) error {
	filter, step := serverRequestFilter(c)
	groups, err := h.reqRepo.ErrorGroups(filter, step)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": groups})
}
