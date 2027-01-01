package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	"golang.org/x/net/http/httpguts"
)

// ServiceHandler handles service-related requests
type ServiceHandler struct {
	repo       *database.ServiceRepository
	servers    *database.ServerRepository
	metricRepo *database.MetricRepository
	scheduler  *checker.Scheduler
}

// NewServiceHandler creates a new service handler
func NewServiceHandler(scheduler *checker.Scheduler) *ServiceHandler {
	return &ServiceHandler{
		repo:       database.NewServiceRepository(),
		servers:    database.NewServerRepository(),
		metricRepo: database.NewMetricRepository(),
		scheduler:  scheduler,
	}
}

// GetAll returns all services, optionally filtered by ?type=http,tcp
func (h *ServiceHandler) GetAll(c *fiber.Ctx) error {
	var typeFilter []string
	if typeParam := c.Query("type"); typeParam != "" {
		typeFilter = strings.Split(typeParam, ",")
	}

	services, err := h.repo.GetAll(typeFilter...)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}

	// Fetch sparkline data for all services in one batch query
	sparklines, _ := h.metricRepo.GetRecentResponseTimesBatch(24)
	includeChecks := c.Query("include") == "checks"
	var recentChecks map[string][]models.Metric
	activeIncidents := make(map[string]models.Incident)
	if includeChecks {
		recentChecks, err = h.metricRepo.GetRecentChecksBatch(10)
		if err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
		incidents, err := database.NewIncidentRepository().GetActive()
		if err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
		for _, incident := range incidents {
			if _, exists := activeIncidents[incident.ServiceID]; !exists {
				activeIncidents[incident.ServiceID] = incident
			}
		}
	}

	windows, err := database.NewMaintenanceRepository().List()
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	now := time.Now()
	// Enrich services with their latest check status and uptime/latency.
	for i := range services {
		service := &services[i]
		var checks []models.Metric
		if includeChecks && service.Type.IsUptimeMonitor() {
			checks = recentChecks[service.ID]
			if checks == nil {
				checks = []models.Metric{}
			}
			service.RecentChecks = &checks
		}
		h.enrichService(service, sparklines[service.ID], checks)
		if service.IsActive && service.Type.IsUptimeMonitor() {
			service.Maintenance = models.ActiveMaintenanceFor(windows, service.ID, service.ServerID, now)
		}
		if service.IsActive && service.Status == models.StatusUnhealthy {
			if incident, exists := activeIncidents[service.ID]; exists {
				episode := uptimeEpisode(database.UptimeIncident{
					ServiceID: service.ID, ServiceName: service.Name, ServerID: service.ServerID,
					Message: incident.Message, StartedAt: incident.StartedAt,
				}, time.Now())
				service.ActiveIncident = &episode
			}
		}
	}

	// Clear hash from response — frontend uses apiKeyMasked instead
	for i := range services {
		services[i].ApiKey = ""
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    services,
	})
}

// GetByID returns a service by ID
func (h *ServiceHandler) GetByID(c *fiber.Ctx) error {
	id := c.Params("id")

	service, err := h.repo.GetByID(id)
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

	h.enrichService(service, nil, nil)
	if service.IsActive && service.Type.IsUptimeMonitor() {
		if service.Maintenance, err = database.NewMaintenanceRepository().ActiveFor(service.ID, service.ServerID, time.Now()); err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
	}

	// Clear hash from response — frontend uses apiKeyMasked instead
	service.ApiKey = ""

	return c.JSON(fiber.Map{
		"success": true,
		"data":    service,
	})
}

func (h *ServiceHandler) enrichService(service *models.Service, history []int, metrics []models.Metric) {
	service.Status = models.StatusUnknown
	if !service.IsActive || service.Type == models.ServiceTypeLog {
		return
	}
	if service.Type != models.ServiceTypePush {
		service.LatencyHistory = history
	}
	if metrics == nil {
		metrics, _ = h.metricRepo.GetByServiceID(service.ID, 1)
	}
	if len(metrics) > 0 {
		service.LastCheckAt = &metrics[0].CheckedAt
		if metrics[0].Status == models.CheckStatusSuccess {
			service.Status = models.StatusHealthy
		} else {
			service.Status = models.StatusUnhealthy
		}
	}
	if h.scheduler != nil {
		service.PushDueAt = h.scheduler.PushDueAt(service, service.LastCheckAt)
	}
	end := timeWindow{}.end()
	summary, _ := h.metricRepo.GetSummary(service.ID, end.Add(-24*time.Hour), end)
	if summary != nil && summary.TotalChecks > 0 {
		service.Uptime = &summary.Uptime
	}
	// The headline uptime is 90 days, the same figure as the detail's history bar; 24h is secondary.
	if days, err := h.metricRepo.GetUptimeData(service.ID, 90, models.KST); err == nil {
		if mean, ok := dayMeanUptime(days); ok {
			service.Uptime90d = &mean
			service.UptimeDays = min(len(days), 90)
		}
	}
	// A heartbeat has no response time; its checks record 0.
	if summary != nil && summary.SuccessfulChecks > 0 && service.Type != models.ServiceTypePush {
		avg := int(summary.AvgResponseTime)
		service.ResponseTime = &avg
	}
}

// Create adds an independently configured HTTP or TCP uptime monitor and
// immediately registers it with the live checker scheduler.
func (h *ServiceHandler) Create(c *fiber.Ctx) error {
	service, err := h.parseUptimeService(c, "")
	if err != nil {
		return uptimeValidationError(c, err)
	}
	var opts struct {
		AlertOnDown bool `json:"alertOnDown"`
	}
	_ = c.BodyParser(&opts) // the body already parsed above; this only reads the extra flag
	if service.ServerID, err = h.servers.ResolveForTarget(database.ServerTargetMonitor, service.ServerID, service.Name); err != nil {
		return serverWriteError(c, err)
	}
	if service.Type == models.ServiceTypePush {
		service.PushToken = newPushToken()
	}
	// A server created just above stays behind, empty, if this insert fails.
	if err := h.repo.Create(service); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if opts.AlertOnDown {
		if err := createMonitorDownRule(service); err != nil {
			_ = h.repo.Delete(service.ID) // keep add-with-alert all or nothing
			return internalError(c, "DATABASE_ERROR", err)
		}
	}
	if h.scheduler != nil {
		h.scheduler.AddService(service)
	}
	recordAudit(c, models.AuditMonitor, "monitor.create", service.Name, service.ID, nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": service})
}

// createMonitorDownRule adds the health-check rule behind the add dialog's
// "장애가 생기면 알림" box: any failed check (HTTP status >= 400, a TCP port that
// does not answer, or a missed or failed heartbeat) alerts every enabled channel.
// The consecutive count is the incident threshold so the rule and the incident agree on "down".
func createMonitorDownRule(service *models.Service) error {
	consecutive := checker.FailureThreshold(service)
	now := time.Now()
	serviceID := service.ID
	return database.NewAlertRuleRepository().Create(&models.AlertRule{
		ID:        uuid.NewString(),
		Name:      service.Name + " 장애",
		Type:      models.AlertRuleTypeService,
		ServiceID: &serviceID,
		Metric:    models.AlertMetricHTTPStatus,
		Operator:  models.AlertOperatorGTE,
		Threshold: 400,
		Duration:  consecutive,
		Severity:  models.AlertSeverityCritical,
		IsEnabled: true,
		CreatedAt: now,
		UpdatedAt: now,
	})
}

// Update replaces an independently configured HTTP or TCP uptime monitor and
// refreshes its in-memory schedule.
func (h *ServiceHandler) Update(c *fiber.Ctx) error {
	id := c.Params("id")
	existing, err := h.repo.GetByID(id)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	} else if existing == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": "SERVICE_NOT_FOUND"}})
	}
	service, err := h.parseUptimeService(c, id)
	if err != nil {
		return uptimeValidationError(c, err)
	}
	service.KeepStoredHeaders(existing.Headers)
	if (existing.Type == models.ServiceTypePush) != (service.Type == models.ServiceTypePush) {
		return agentBadRequest(c, "VALIDATION_ERROR", "a heartbeat monitor cannot change to or from another type")
	}
	if service.ServerID != "" && service.ServerID != existing.ServerID {
		if err := h.servers.MoveTarget(database.ServerTargetMonitor, id, service.ServerID); err != nil {
			return serverWriteError(c, err)
		}
	}
	if err := h.repo.Update(service); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	stored, err := h.repo.GetByID(id)
	if err != nil || stored == nil {
		return internalError(c, "DATABASE_ERROR", fmt.Errorf("reload service %s: %v", id, err))
	}
	service.ServerID = stored.ServerID
	service.PushToken, service.LastPushAt = stored.PushToken, stored.LastPushAt
	if h.scheduler != nil {
		h.scheduler.AddService(service)
	}
	recordMonitorUpdate(c, existing, stored)
	return c.JSON(fiber.Map{"success": true, "data": service})
}

// Delete removes an independent monitor and cancels its scheduled checks.
func (h *ServiceHandler) Delete(c *fiber.Ctx) error {
	existing, _ := h.repo.GetByID(c.Params("id"))
	if err := deleteMonitor(h.repo, h.scheduler, c.Params("id")); err != nil {
		if err == sql.ErrNoRows {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": "SERVICE_NOT_FOUND"}})
		}
		return internalError(c, "DATABASE_ERROR", err)
	}
	if existing != nil {
		recordAudit(c, models.AuditMonitor, "monitor.delete", existing.Name, existing.ID, nil)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// recordMonitorUpdate names the common one-field edits (pause, resume, move to another server) and
// shows server names instead of IDs.
func recordMonitorUpdate(c *fiber.Ctx, before, after *models.Service) {
	changes := auditDiff(before, after)
	c.Locals(auditedLocal, true)
	if len(changes) == 0 {
		return
	}
	action := "monitor.update"
	if len(changes) == 1 {
		switch changes[0].Field {
		case "isActive":
			action = map[bool]string{true: "monitor.resume", false: "monitor.pause"}[after.IsActive]
		case "serverId":
			action = "monitor.move"
		}
	}
	servers := database.NewServerRepository()
	for i, ch := range changes {
		if ch.Field != "serverId" {
			continue
		}
		for _, v := range []*any{&changes[i].Before, &changes[i].After} {
			if id, ok := (*v).(string); ok {
				if srv, err := servers.GetByID(id); err == nil && srv != nil {
					*v = srv.Name
				}
			}
		}
	}
	recordAudit(c, models.AuditMonitor, action, after.Name, after.ID, changes)
}

// deleteMonitor removes the monitor row, its schedule and its health rules.
// sql.ErrNoRows when the monitor is missing.
func deleteMonitor(repo *database.ServiceRepository, scheduler *checker.Scheduler, id string) error {
	if err := repo.Delete(id); err != nil {
		return err
	}
	if scheduler != nil {
		scheduler.RemoveService(id)
	}
	// The monitor is gone either way; a failed cleanup only leaves orphaned rules.
	if err := database.NewAlertRuleRepository().DeleteUptimeRulesForMonitor(id); err != nil {
		log.Printf("[Services] delete rules for monitor %s: %v", id, err)
	}
	return nil
}

func (h *ServiceHandler) parseUptimeService(c *fiber.Ctx, id string) (*models.Service, error) {
	var req models.ServiceCreateRequest
	if err := c.BodyParser(&req); err != nil {
		return nil, fmt.Errorf("invalid request body")
	}
	req.ID = id
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		return nil, fmt.Errorf("name is required")
	}
	if !req.Type.IsUptimeMonitor() {
		return nil, fmt.Errorf("type must be http, tcp, icmp or push")
	}
	service := req.ToService()
	if service.ID == "" {
		service.ID = uuid.NewString()
	}
	if service.Type == models.ServiceTypePush {
		// Nothing is checked, so there is no target; the interval is how often the job runs.
		service.URL, service.Port, service.GracePeriod = "", 0, req.GracePeriod
		service.Method, service.Headers, service.Body = "", nil, ""
		service.Keyword, service.KeywordMode, service.KeywordCaseSensitive = "", "", false
		if service.Interval < minPushInterval || service.Interval > maxPushWait {
			return nil, fmt.Errorf("interval must be between %d seconds and %d days", minPushInterval, maxPushWait/86400)
		}
		if service.GracePeriod < 0 || service.GracePeriod > maxPushWait {
			return nil, fmt.Errorf("grace period must be between 0 and %d days", maxPushWait/86400)
		}
		return service, nil
	}
	service.GracePeriod = 0
	if service.Interval < 5 {
		return nil, fmt.Errorf("interval must be at least 5 seconds")
	}
	switch service.Type {
	case models.ServiceTypeHTTP:
		if err := netguard.ValidateURL(service.URL); err != nil {
			return nil, err
		}
		service.Method = strings.ToUpper(service.Method)
		switch service.Method {
		case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS":
		default:
			return nil, fmt.Errorf("method must be GET, HEAD, POST, PUT, PATCH, DELETE or OPTIONS")
		}
		for name, value := range service.Headers {
			if !httpguts.ValidHeaderFieldName(name) || !httpguts.ValidHeaderFieldValue(value) {
				return nil, fmt.Errorf("invalid header %q", name)
			}
		}
	case models.ServiceTypeTCP:
		if service.Port < 1 || service.Port > 65535 {
			return nil, fmt.Errorf("port must be between 1 and 65535")
		}
		if err := netguard.ValidateHost(service.URL); err != nil {
			return nil, err
		}
	case models.ServiceTypeICMP:
		service.Port = 0
		if err := netguard.ValidateHost(service.URL); err != nil {
			return nil, err
		}
	}
	if service.Type != models.ServiceTypeHTTP {
		// Only HTTP sends a request; drop what an edit from HTTP might carry over.
		service.Method, service.Headers, service.Body = "", nil, ""
		service.Keyword, service.KeywordMode, service.KeywordCaseSensitive = "", "", false
	}
	return service, nil
}

// uptimeValidationError tells a private target apart, so the form can say how to allow it.
func uptimeValidationError(c *fiber.Ctx, err error) error {
	return agentBadRequest(c, validationErrorCode(err), err.Error())
}

// validationErrorCode names a target netguard refused, so a form can say why (and, for a
// private address, how to allow it) or a name that does not resolve; anything else is VALIDATION_ERROR.
func validationErrorCode(err error) string {
	switch {
	case errors.Is(err, netguard.ErrPrivateTarget):
		return ErrCodePrivateTargetBlocked
	case errors.Is(err, netguard.ErrMetadataTarget):
		return ErrCodeMetadataTargetBlocked
	case errors.As(err, new(*net.DNSError)):
		return ErrCodeTargetNotFound
	}
	return ErrCodeValidation
}
