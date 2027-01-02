package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/api/middleware"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

type AgentHandler struct {
	repo             *database.AgentRepository
	logRepo          *database.LogRepository
	reqRepo          *database.ApiRequestRepository
	otelMetricRepo   *database.OtelMetricRepository
	spanRepo         *database.SpanRepository
	ruleEvaluator    *alerter.RuleEvaluator
	serviceEvaluator *alerter.ServiceRuleEvaluator
}

func NewAgentHandler() *AgentHandler {
	return &AgentHandler{
		repo:           database.NewAgentRepository(),
		logRepo:        database.NewLogRepository(),
		reqRepo:        database.NewApiRequestRepository(),
		otelMetricRepo: database.NewOtelMetricRepository(),
		spanRepo:       database.NewSpanRepository(),
	}
}

// SetEvaluators wires alert rule evaluators so agent syncs can trigger evaluation.
func (h *AgentHandler) SetEvaluators(rule *alerter.RuleEvaluator, svc *alerter.ServiceRuleEvaluator) {
	h.ruleEvaluator = rule
	h.serviceEvaluator = svc
}

type agentEnrollRequest struct {
	AgentName string `json:"agentName"`
	Version   string `json:"version"`
}

type agentEnrollResponse struct {
	AgentID string `json:"agentId"`
}

type agentServicesRequest struct {
	ConfigHash   string                  `json:"configHash"`
	AgentID      string                  `json:"agentId"`
	AgentName    string                  `json:"agentName"`
	ObservedAt   time.Time               `json:"observedAt"`
	Services     []models.AgentService   `json:"services"`
	Capabilities models.CapabilityReport `json:"capabilities"`
	// Databases are those in containers that the Collector reads. Problem is "" while it can.
	Databases []struct {
		ID      string `json:"id"`
		Problem string `json:"problem"`
	} `json:"databases"`
}

type agentEventsRequest struct {
	AgentID string              `json:"agentId"`
	Events  []models.AgentEvent `json:"events"`
}

type agentMetricsRequest struct {
	AgentID   string  `json:"agentId"`
	CPUUsage  float64 `json:"cpuUsage"`
	MemTotal  float64 `json:"memTotal"`
	MemUsed   float64 `json:"memUsed"`
	MemUsage  float64 `json:"memUsage"`
	DiskTotal float64 `json:"diskTotal"`
	DiskUsed  float64 `json:"diskUsed"`
	DiskUsage float64 `json:"diskUsage"`
	DiskMount string  `json:"diskMount"` // the disk of the three values above: the fullest one
	Disks     []struct {
		Mount string  `json:"mount"`
		Used  float64 `json:"used"` // bytes
		Size  float64 `json:"size"`
	} `json:"disks"` // empty from a Collector that measures one path
	NetIn      *float64  `json:"netIn"` // null: could not be measured
	NetOut     *float64  `json:"netOut"`
	RecordedAt time.Time `json:"recordedAt"`
}

// extractBearerToken pulls the token from "Authorization: Bearer <token>".
func extractBearerToken(c *fiber.Ctx) string {
	parts := strings.SplitN(c.Get("Authorization"), " ", 2)
	if len(parts) == 2 && strings.ToLower(parts[0]) == "bearer" {
		return strings.TrimSpace(parts[1])
	}
	return ""
}

// requireAgentKey authenticates a sync request by matching the Bearer token hash
// to the agent identified by :agentId in the URL path.
func (h *AgentHandler) requireAgentKey(c *fiber.Ctx) (bool, error) {
	token := extractBearerToken(c)
	if token == "" {
		return false, c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "UNAUTHORIZED", "message": "missing Docker collector API key"},
		})
	}
	agent, found, err := h.repo.FindAgentByKeyHash(hashAgentKey(token))
	if err != nil {
		return false, internalError(c, "DATABASE_ERROR", err)
	}
	if !found || agent.ID != c.Params("agentId") {
		return false, c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "UNAUTHORIZED", "message": "invalid Docker collector API key"},
		})
	}
	return true, nil
}

func (h *AgentHandler) Enroll(c *fiber.Ctx) error {
	token := extractBearerToken(c)
	if token == "" {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "UNAUTHORIZED", "message": "missing Docker collector API key"},
		})
	}
	agent, found, err := h.repo.FindAgentByKeyHash(hashAgentKey(token))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if !found {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "UNAUTHORIZED", "message": "invalid Docker collector API key"},
		})
	}
	// Update version from request body if provided.
	var req agentEnrollRequest
	if err := c.BodyParser(&req); err == nil && req.Version != "" {
		_ = h.repo.UpsertAgent(models.Agent{
			ID:         agent.ID,
			Name:       agent.Name,
			Version:    req.Version,
			LastSeenAt: time.Now(),
		})
	}
	setupRepo := database.ConnectionSetupRepository{}
	if err := setupRepo.ReportEnrollment(agent.ID); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(agentEnrollResponse{AgentID: agent.ID})
}

func (h *AgentHandler) SyncServices(c *fiber.Ctx) error {
	if authorized, err := h.requireAgentKey(c); !authorized || err != nil {
		return err
	}
	// Clone: Fiber reuses the request buffer, and the evaluators below keep the ID after the response.
	agentID := strings.Clone(c.Params("agentId"))
	var req agentServicesRequest
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, "INVALID_REQUEST", err.Error())
	}
	if req.AgentID != "" && req.AgentID != agentID {
		return agentBadRequest(c, "INVALID_REQUEST", "agentId mismatch")
	}
	// Older Agents do not send capabilities; keep the last known report rather
	// than replacing it with a zero-value document during a rolling upgrade.
	if !req.Capabilities.CheckedAt.IsZero() {
		if err := h.repo.UpdateCapabilityReport(agentID, req.Capabilities); err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
	}
	if err := h.repo.UpsertServices(agentID, req.ObservedAt, req.Services); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	setupRepo := database.ConnectionSetupRepository{}
	if err := setupRepo.ReportCollector(agentID, req.ConfigHash); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	for _, service := range req.Services {
		if service.Seen {
			_ = setupRepo.Record("agent", agentID, service.Name, "uptime")
		}
	}
	if h.serviceEvaluator != nil {
		for _, svc := range req.Services {
			if !svc.Seen {
				continue // not checked yet: no verdict to judge
			}
			go h.serviceEvaluator.EvaluateAgent(agentID, svc.Key, svc.Name, svc.Healthy, svc.LastStatus, 0, svc.LastError)
		}
	}
	problems := map[string]string{}
	for _, d := range req.Databases {
		if d.Problem != "" && !slices.Contains(models.DBProblems, d.Problem) {
			d.Problem = "other"
		}
		problems[strings.Clone(d.ID)] = strings.Clone(d.Problem)
	}
	ids, err := database.NewDBInstanceRepository().SyncCollector(agentID, problems)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"databases": ids}) // null: nothing is known of its server, so it forgets nothing
}

func (h *AgentHandler) SyncEvents(c *fiber.Ctx) error {
	if authorized, err := h.requireAgentKey(c); !authorized || err != nil {
		return err
	}
	agentID := c.Params("agentId")
	var req agentEventsRequest
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, "INVALID_REQUEST", err.Error())
	}
	if req.AgentID != "" && req.AgentID != agentID {
		return agentBadRequest(c, "INVALID_REQUEST", "agentId mismatch")
	}
	if err := h.repo.InsertEvents(agentID, req.Events); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *AgentHandler) SyncMetrics(c *fiber.Ctx) error {
	if authorized, err := h.requireAgentKey(c); !authorized || err != nil {
		return err
	}
	// Clone: see SyncServices.
	agentID := strings.Clone(c.Params("agentId"))
	var req agentMetricsRequest
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, "INVALID_REQUEST", err.Error())
	}
	if req.AgentID != "" && req.AgentID != agentID {
		return agentBadRequest(c, "INVALID_REQUEST", "agentId mismatch")
	}
	if req.RecordedAt.IsZero() {
		req.RecordedAt = time.Now()
	}
	systemMetricRepo := database.NewSystemMetricRepository()
	metric := &models.SystemMetric{
		HostID:    agentID,
		CPUUsage:  req.CPUUsage,
		MemTotal:  req.MemTotal,
		MemUsed:   req.MemUsed,
		MemUsage:  req.MemUsage,
		DiskTotal: req.DiskTotal,
		DiskUsed:  req.DiskUsed,
		DiskUsage: req.DiskUsage,
		NetIn:     req.NetIn,
		NetOut:    req.NetOut,
		CreatedAt: req.RecordedAt,
	}
	metric.DiskMount = req.DiskMount
	for _, disk := range req.Disks {
		if disk.Mount != "" && disk.Used >= 0 && disk.Size > 0 {
			metric.Disks = append(metric.Disks, models.DiskUsage{Mount: disk.Mount, Used: disk.Used, Size: disk.Size})
		}
	}
	if len(req.Disks) == 0 && req.DiskTotal > 0 && req.DiskUsed > 0 && req.DiskUsage > 0 { // the Collector measures one path
		const gib = 1 << 30
		metric.Disks = []models.DiskUsage{{Used: req.DiskUsed * gib, Size: req.DiskUsed * gib / req.DiskUsage * 100}}
	}
	if err := systemMetricRepo.Create(metric); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	recordReceipt(&middleware.IngestPrincipal{AgentID: agentID}, "host", "infrastructure")
	if h.ruleEvaluator != nil {
		go h.ruleEvaluator.EvaluateAgent(agentID, req.AgentID, metric)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// generateAgentKey creates a random key with prefix "evup_svc_" and returns (plaintext, sha256hex).
func generateAgentKey() (string, string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", "", fmt.Errorf("rand: %w", err)
	}
	plain := "evup_svc_" + hex.EncodeToString(b)
	sum := sha256.Sum256([]byte(plain))
	return plain, hex.EncodeToString(sum[:]), nil
}

// hashAgentKey returns the SHA-256 hex digest of a plaintext key.
func hashAgentKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

// Create pre-registers a new service (agent) and returns a short-lived join
// code. The long-lived API key stays server-side until the installer exchanges
// that code, so it is not exposed in the initial browser flow.
func (h *AgentHandler) Create(c *fiber.Ctx) error {
	var req struct {
		Name    string              `json:"name"`
		Profile models.AgentProfile `json:"profile"`
		// ServerID installs the Docker Collector on an existing server (ADR 0012); empty creates its own.
		ServerID string `json:"serverId"`
		// Infrastructure ("docker" or "otel") keeps one source of host metrics on that server.
		Infrastructure string `json:"infrastructure"`
	}
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, "INVALID_REQUEST", "invalid request body")
	}
	if req.Infrastructure != "" && req.Infrastructure != database.MergeInfrastructureDocker && req.Infrastructure != database.MergeInfrastructureOTel {
		return agentBadRequest(c, "VALIDATION_ERROR", "infrastructure must be docker or otel")
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		return agentBadRequest(c, "VALIDATION_ERROR", "name is required")
	}
	profile, err := normalizeAgentProfile(req.Profile)
	if err != nil {
		return agentBadRequest(c, "VALIDATION_ERROR", err.Error())
	}

	plain, hash, err := generateAgentKey()
	if err != nil {
		return internalError(c, "KEY_GENERATION_ERROR", err)
	}
	keyEnc, err := crypto.Encrypt(plain)
	if err != nil {
		return internalError(c, ErrCodeSecret, err)
	}

	agent := models.Agent{
		ID:      "agent_" + uuid.NewString(),
		Name:    req.Name,
		Profile: profile,
	}
	joinCode, joinHash, expiresAt, err := newAgentJoinCode(time.Now())
	if err != nil {
		return internalError(c, "KEY_GENERATION_ERROR", err)
	}
	if err := h.repo.CreateAgentWithJoinCode(&agent, hash, keyEnc, joinHash, expiresAt, strings.TrimSpace(req.ServerID), req.Infrastructure); err != nil {
		if errors.Is(err, database.ErrServerMissing) || errors.Is(err, database.ErrServerHasDocker) || errors.Is(err, database.ErrInfrastructureSourceRequired) {
			return serverWriteError(c, err)
		}
		return internalError(c, "DATABASE_ERROR", err)
	}
	recordAudit(c, models.AuditMonitor, "collector.create", agent.Name, agent.ID, nil)

	return c.Status(fiber.StatusCreated).JSON(fiber.Map{
		"success": true,
		"data": fiber.Map{
			"id":        agent.ID,
			"name":      agent.Name,
			"profile":   agent.Profile,
			"joinCode":  joinCode,
			"expiresAt": expiresAt,
		},
	})
}

func normalizeAgentProfile(profile models.AgentProfile) (models.AgentProfile, error) {
	switch profile.Kind {
	case "", models.AgentProfileAllInOne:
		return models.DefaultAgentProfile(), nil
	case models.AgentProfileBasic:
		return models.AgentProfile{
			Kind:         models.AgentProfileBasic,
			Capabilities: []string{models.AgentCapabilityUptime, models.AgentCapabilityLogs},
		}, nil
	case models.AgentProfileCustom:
		requested := make(map[string]bool, len(profile.Capabilities))
		for _, capability := range profile.Capabilities {
			capability = strings.TrimSpace(capability)
			switch capability {
			case models.AgentCapabilityUptime, models.AgentCapabilityLogs, models.AgentCapabilityInfrastructure, models.AgentCapabilityAPI, models.AgentCapabilityMetrics:
				requested[capability] = true
			default:
				return models.AgentProfile{}, fmt.Errorf("unsupported capability: %s", capability)
			}
		}
		if len(requested) == 0 {
			return models.AgentProfile{}, fmt.Errorf("select at least one capability")
		}
		// Docker target discovery is the shared identity source for logs and
		// eBPF trace attribution, so it is an effective prerequisite.
		if requested[models.AgentCapabilityLogs] || requested[models.AgentCapabilityAPI] {
			requested[models.AgentCapabilityUptime] = true
		}
		effective := make([]string, 0, len(requested))
		for _, capability := range []string{
			models.AgentCapabilityUptime,
			models.AgentCapabilityLogs,
			models.AgentCapabilityInfrastructure,
			models.AgentCapabilityAPI,
			models.AgentCapabilityMetrics,
		} {
			if requested[capability] {
				effective = append(effective, capability)
			}
		}
		return models.AgentProfile{Kind: models.AgentProfileCustom, Capabilities: effective}, nil
	default:
		return models.AgentProfile{}, fmt.Errorf("unsupported profile: %s", profile.Kind)
	}
}

// Delete deactivates an agent (service), revoking its API key without deleting data.
func (h *AgentHandler) Delete(c *fiber.Ctx) error {
	name := h.agentName(c.Params("agentId"))
	if err := h.repo.DeactivateAgent(c.Params("agentId")); err != nil {
		if err == sql.ErrNoRows {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
				"success": false,
				"error":   fiber.Map{"code": "NOT_FOUND", "message": "Docker environment not found"},
			})
		}
		return internalError(c, "DATABASE_ERROR", err)
	}
	recordAudit(c, models.AuditMonitor, "collector.disconnect", name, c.Params("agentId"), nil)
	return c.SendStatus(fiber.StatusNoContent)
}

// agentName is for the audit log; "" when the Docker environment is unknown.
func (h *AgentHandler) agentName(id string) string {
	agents, _ := h.repo.GetAllAgents()
	for _, a := range agents {
		if a.ID == id {
			return a.Name
		}
	}
	return ""
}

func (h *AgentHandler) GetAll(c *fiber.Ctx) error {
	agents, err := h.repo.GetAllAgents()
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": agents})
}

// GetKey returns the agent's full API key (decrypted) for display in the UI.
// available is false for agents created before key storage existed — those have
// only the hash and must be rotated to obtain a viewable key.
func (h *AgentHandler) GetKey(c *fiber.Ctx) error {
	enc, found, err := h.repo.GetAgentKeyEnc(c.Params("agentId"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if !found {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": ErrCodeNotFound, "message": "Docker environment not found"},
		})
	}
	if enc == "" {
		return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"apiKey": "", "available": false}})
	}
	plain, err := crypto.Decrypt(enc)
	if err != nil {
		return internalError(c, ErrCodeSecret, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"apiKey": plain, "available": true}})
}

// RotateKey issues a new API key for an agent, invalidating the previous one.
func (h *AgentHandler) RotateKey(c *fiber.Ctx) error {
	plain, hash, err := generateAgentKey()
	if err != nil {
		return internalError(c, "KEY_GENERATION_ERROR", err)
	}
	keyEnc, err := crypto.Encrypt(plain)
	if err != nil {
		return internalError(c, ErrCodeSecret, err)
	}
	if err := h.repo.UpdateAgentKey(c.Params("agentId"), hash, keyEnc); err != nil {
		if err == sql.ErrNoRows {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
				"success": false,
				"error":   fiber.Map{"code": ErrCodeNotFound, "message": "Docker environment not found"},
			})
		}
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"apiKey": plain}})
}

func (h *AgentHandler) GetServices(c *fiber.Ctx) error {
	services, err := h.repo.GetServices(c.Params("agentId"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": services})
}

func (h *AgentHandler) DeleteService(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")
	if err := h.repo.DeleteService(agentID, key); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *AgentHandler) GetEvents(c *fiber.Ctx) error {
	limit, _ := strconv.Atoi(c.Query("limit", "100"))
	events, err := h.repo.GetEvents(c.Params("agentId"), limit)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": events})
}

// GetAllServicesFlat returns all agent services across all agents with agent name included.
func (h *AgentHandler) GetAllServicesFlat(c *fiber.Ctx) error {
	services, err := h.repo.GetAllServicesFlat()
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": services})
}

// GetServiceHistory returns time-bucketed response-time history for one agent service.
func (h *AgentHandler) GetServiceHistory(c *fiber.Ctx) error {
	return h.serviceHistory(c, false)
}

// GetServiceResponseHistory is GetServiceHistory plus the window's p95 over the raw
// checks, for the response-time card ({points, p95Ms}).
func (h *AgentHandler) GetServiceResponseHistory(c *fiber.Ctx) error {
	return h.serviceHistory(c, true)
}

func (h *AgentHandler) serviceHistory(c *fiber.Ctx, withP95 bool) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	window := windowOf(c, 24*time.Hour)
	hist, err := h.repo.GetServiceHistoryBuckets(agentID, key, window.From, window.end(), window.lineStep())
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if withP95 {
		return c.JSON(fiber.Map{"success": true, "data": hist})
	}
	return c.JSON(fiber.Map{"success": true, "data": hist.Points})
}

// GetServiceUptime returns per-day uptime percentages for one agent service.
func (h *AgentHandler) GetServiceUptime(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")
	days, _ := strconv.Atoi(c.Query("days", "90"))
	if days <= 0 || days > 365 {
		days = 90
	}

	data, err := h.repo.GetServiceUptimeByDay(agentID, key, days)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// GetAgentUptime returns per-day uptime rolled up across all services of one agent.
func (h *AgentHandler) GetAgentUptime(c *fiber.Ctx) error {
	days, _ := strconv.Atoi(c.Query("days", "90"))
	if days <= 0 || days > 365 {
		days = 90
	}
	data, err := h.repo.GetAgentUptimeByDay(c.Params("agentId"), days)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// GetAgentIncidents returns unhealthy episodes derived from service history.
func (h *AgentHandler) GetAgentIncidents(c *fiber.Ctx) error {
	window := daysWindow(c, 30)
	limit, _ := strconv.Atoi(c.Query("limit", "20"))
	data, err := h.repo.GetAgentIncidents(c.Params("agentId"), window.From, window.end(), limit)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// GetServiceKeyEvents returns agent_events filtered to a specific service key.
func (h *AgentHandler) GetServiceKeyEvents(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")
	limit, _ := strconv.Atoi(c.Query("limit", "50"))

	events, err := h.repo.GetServiceKeyEvents(agentID, key, limit)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": events})
}

// GetDeploys returns deploy events for chart markers, one service (key) or all.
// GET /agents/:agentId/deploys?from=&to=&key=&restarts=1 (also the crashes that Docker restarted)
func (h *AgentHandler) GetDeploys(c *fiber.Ctx) error {
	window := windowOf(c, 24*time.Hour)
	events, err := h.repo.GetDeploys(c.Params("agentId"), c.Query("key"), window.From, window.end(), c.QueryBool("restarts"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": events})
}

// GetServiceLogs returns logs for a service identified by agentId+key using service_name as the filter.
func (h *AgentHandler) GetServiceLogs(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := logFilterFromQuery(c)
	filter.AgentID, filter.ServiceName = agentID, service.Name
	logs, total, err := h.logRepo.GetAll(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	// Nest under data so the frontend's request() unwrap (returns json.data) yields
	// { data, total } — total is otherwise dropped as an envelope sibling.
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": logs, "total": total}})
}

// GetServiceLogHistogram returns per-level log counts bucketed over time for
// the volume chart. GET /agents/:agentId/services/:key/log-histogram
func (h *AgentHandler) GetServiceLogHistogram(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := logFilterFromQuery(c)
	filter.AgentID, filter.ServiceName = agentID, service.Name
	step := windowOf(c, 0).barStep(c)
	buckets, err := h.logRepo.Histogram(filter, step)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return logHistogram(c, buckets, step)
}

// GetServiceLogPatterns returns the most frequent errors and warnings among the logs of the list's
// conditions. GET /agents/:agentId/services/:key/log-patterns
func (h *AgentHandler) GetServiceLogPatterns(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	filter := logFilterFromQuery(c)
	filter.AgentID, filter.ServiceName = agentID, service.Name
	return logPatterns(c, h.logRepo, filter)
}

// GetServiceRequests returns API requests for a service identified by agentId+key using service_name as the filter.
func (h *AgentHandler) GetServiceRequests(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	limit, _ := strconv.Atoi(c.Query("limit", "100"))
	offset, _ := strconv.Atoi(c.Query("offset", "0"))
	minStatus, _ := strconv.Atoi(c.Query("minStatus", "0"))
	maxStatus, _ := strconv.Atoi(c.Query("maxStatus", "0"))
	filter := &models.ApiRequestFilter{
		AgentID:     agentID,
		ServiceName: service.Name,
		Search:      c.Query("search"),
		ErrorsOnly:  c.Query("errorsOnly") == "true",
		TraceID:     c.Query("traceId"),
		MinStatus:   minStatus,
		MaxStatus:   maxStatus,
		Limit:       limit,
		Offset:      offset,
		// One endpoint from the endpoint table: exact template, not the search substring.
		PathTemplate: c.Query("pathTemplate"),
		ErrorMessage: requestErrorMessage(c),
	}
	if method := c.Query("method"); method != "" {
		filter.Methods = []string{method}
	}
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
	requests, total, err := h.reqRepo.List(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	// Nest under data so the frontend's request() unwrap (returns json.data) yields
	// { data, total } — total is otherwise dropped as an envelope sibling.
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"data": requests, "total": total}})
}

// GetServiceRequestStats returns time-bucketed request aggregates (volume,
// errors, p50, p95) for a service's trends chart.
// GET /agents/:agentId/services/:key/request-stats?from=&to=&bucketMins=
func (h *AgentHandler) GetServiceRequestStats(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := &models.ApiRequestFilter{AgentID: agentID, ServiceName: service.Name}
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
	stats, err := h.reqRepo.RequestStats(filter, window.barStep(c))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetAgentRequestStats returns time-bucketed request aggregates rolled up across
// ALL of a project's (agent's) services — the project-level Requests trend.
// GET /agents/:agentId/request-stats?from=&to=&bucketMins=
func (h *AgentHandler) GetAgentRequestStats(c *fiber.Ctx) error {
	agentID := c.Params("agentId")

	filter := &models.ApiRequestFilter{AgentID: agentID}
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
	stats, err := h.reqRepo.RequestStats(filter, window.barStep(c))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// requestWindowFilter adds the request's window to a filter, and seriesFrom/seriesTo: the window of the
// per-bucket trends when only a part of it is counted. It returns the length of a bucket of the trends.
func requestWindowFilter(c *fiber.Ctx, base models.ApiRequestFilter) (*models.ApiRequestFilter, time.Duration) {
	window := windowOf(c, 0)
	base.From, base.To = window.From, window.To
	series, _ := seriesWindow(c, window)
	if series != window {
		base.SeriesFrom, base.SeriesTo = series.From, series.To
	}
	return &base, series.barStep(c)
}

// GetAgentRequestStatusSummary returns the status-class distribution
// across all of an agent's services. GET /agents/:agentId/request-status-summary
func (h *AgentHandler) GetAgentRequestStatusSummary(c *fiber.Ctx) error {
	filter, _ := requestWindowFilter(c, models.ApiRequestFilter{AgentID: c.Params("agentId")})
	summary, err := h.reqRepo.StatusSummary(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": summary})
}

// GetServiceRequestStatusSummary is the per-service variant.
// GET /agents/:agentId/services/:key/request-status-summary
func (h *AgentHandler) GetServiceRequestStatusSummary(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	filter, _ := requestWindowFilter(c, models.ApiRequestFilter{AgentID: agentID, ServiceName: service.Name})
	summary, err := h.reqRepo.StatusSummary(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": summary})
}

// GetServiceRequestOverview is the trends, the kinds of failure and the endpoints of one window together.
// GET /agents/:agentId/services/:key/request-overview
func (h *AgentHandler) GetServiceRequestOverview(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	return requestOverview(c, h.reqRepo)(requestWindowFilter(c, models.ApiRequestFilter{AgentID: agentID, ServiceName: service.Name}))
}

// GetServiceRequestEndpoints is the per-endpoint table for one service.
// GET /agents/:agentId/services/:key/request-endpoints
func (h *AgentHandler) GetServiceRequestEndpoints(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	filter, step := requestWindowFilter(c, models.ApiRequestFilter{AgentID: agentID, ServiceName: service.Name})
	stats, err := h.reqRepo.EndpointStats(filter, step)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": stats})
}

// GetServiceRequestErrors groups one container's failed requests by endpoint +
// status + message. GET /agents/:agentId/services/:key/request-errors
func (h *AgentHandler) GetServiceRequestErrors(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	filter, step := requestWindowFilter(c, models.ApiRequestFilter{AgentID: agentID, ServiceName: service.Name})
	groups, err := h.reqRepo.ErrorGroups(filter, step)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": groups})
}

// GetServiceOtelMetricNames returns the distinct OTLP metrics a service has
// exported, for the metric picker. GET /agents/:agentId/services/:key/otel-metrics
func (h *AgentHandler) GetServiceOtelMetricNames(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	names, err := h.otelMetricRepo.ListNames(&models.OtelMetricFilter{
		AgentID:     agentID,
		ServiceName: service.Name,
	})
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if names == nil {
		names = []models.OtelMetricName{}
	}
	return c.JSON(fiber.Map{"success": true, "data": names})
}

// GetServiceOtelMetricPoints returns data points for one metric.
// GET /agents/:agentId/services/:key/otel-metrics/points?name=...&from=&to=&limit=
func (h *AgentHandler) GetServiceOtelMetricPoints(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")
	name := c.Query("name")
	if name == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "VALIDATION_ERROR", "message": "name query parameter is required"},
		})
	}

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := &models.OtelMetricFilter{
		AgentID:     agentID,
		ServiceName: service.Name,
		MetricName:  name,
	}
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
	if limit, _ := strconv.Atoi(c.Query("limit", "0")); limit > 0 {
		filter.Limit = limit
	}

	points, err := h.otelMetricRepo.ListPoints(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if points == nil {
		points = []models.OtelMetric{}
	}
	return c.JSON(fiber.Map{"success": true, "data": points})
}

// applyTraceQuery reads the shared trace list filters off the request.
func applyTraceQuery(c *fiber.Ctx, filter *models.TraceFilter) {
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
	filter.MinDurationMs, _ = strconv.Atoi(c.Query("minDurationMs"))
	filter.ErrorsOnly = c.Query("errorsOnly") == "true"
	filter.SortBySlowest = c.Query("sort") == "slowest"
	filter.Limit, _ = strconv.Atoi(c.Query("limit"))
}

// GetServiceTraces lists the service's traces, newest or slowest first. This is
// the discovery path for traces the api_requests projection drops.
// GET /agents/:agentId/services/:key/traces?sort=&errorsOnly=&minDurationMs=
func (h *AgentHandler) GetServiceTraces(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := &models.TraceFilter{AgentID: agentID, ServiceName: service.Name}
	applyTraceQuery(c, filter)
	traces, err := h.spanRepo.ListTraces(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if traces == nil {
		traces = []models.TraceSummary{}
	}
	return c.JSON(fiber.Map{"success": true, "data": traces})
}

// applyMetricWindow copies the request's window onto a metric filter.
func applyMetricWindow(c *fiber.Ctx, filter *models.OtelMetricFilter) {
	window := windowOf(c, 0)
	filter.From, filter.To = window.From, window.To
}

// GetServiceOtelMetricQuantiles returns p50/p95/p99 recovered from an explicit
// histogram's stored buckets, or null data when the metric is not a histogram.
// GET /agents/:agentId/services/:key/otel-metrics/quantiles?name=...&from=&to=
func (h *AgentHandler) GetServiceOtelMetricQuantiles(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	name := c.Query("name")
	if name == "" {
		return agentBadRequest(c, "VALIDATION_ERROR", "name query parameter is required")
	}

	service, err := h.repo.GetServiceByKey(agentID, c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	filter := &models.OtelMetricFilter{AgentID: agentID, ServiceName: service.Name, MetricName: name}
	applyMetricWindow(c, filter)
	if err := applyMetricSelection(c, filter); err != nil {
		return agentBadRequest(c, ErrCodeValidation, err.Error())
	}
	quantiles, err := h.otelMetricRepo.HistogramQuantiles(filter)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": quantiles})
}

// dockerCollectorMetric reports whether the Docker Collector itself sends the metric for the containers.
// It does not say that the container's app sends metrics.
func dockerCollectorMetric(name string) bool {
	return slices.Contains(database.DockerCollectorMetrics, name)
}

// GetMetricContainers returns the names of the containers whose app sent metrics in the last 15 minutes.
// GET /agents/:agentId/metric-containers
func (h *AgentHandler) GetMetricContainers(c *fiber.Ctx) error {
	names, err := h.otelMetricRepo.ServicesWithAppMetrics(c.Params("agentId"), time.Now().Add(-15*time.Minute))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": names})
}

// containerUsageLine is the length of the lines in the container list.
const containerUsageLine = 6 * time.Hour

// GetContainerUsage returns the CPU and memory of every container, in one read so that a list does not ask
// per container: the value now and a line of the last 6 hours, or with a window its average, highest and line.
// GET /agents/:agentId/container-usage?from=&to=
func (h *AgentHandler) GetContainerUsage(c *fiber.Ctx) error {
	now := time.Now()
	data := fiber.Map{}
	read := func() ([]*database.ContainerUsageLine, error) {
		return h.otelMetricRepo.ContainerUsageLines(c.Params("agentId"), now.Add(-containerUsageLine), now)
	}
	if window := windowOf(c, 0); !window.From.IsZero() {
		if window.To.IsZero() {
			window.To = now
		}
		_, hourly := window.hourly(otelMetricDays)
		step, from := window.usageLineStep(hourly), window.From
		if hourly {
			from = from.Truncate(time.Hour)
		}
		// When the values are: the first step starts at from.
		data["from"], data["stepSeconds"] = from.UnixMilli(), stepSeconds(step)
		read = func() ([]*database.ContainerUsageLine, error) {
			return h.otelMetricRepo.ContainerUsageWindow(c.Params("agentId"), window.From, window.To, step, hourly)
		}
	}
	usage, err := read()
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	data["containers"] = usage
	return h.withHostCapacity(c, c.Params("agentId"), data)
}

// GetServiceUsage returns one container's CPU and memory: the lowest and highest sample of each step, and
// the average and maximum of all samples. Over a week, each step's average and maximum instead.
// GET /agents/:agentId/services/:key/usage?from=&to=
func (h *AgentHandler) GetServiceUsage(c *fiber.Ctx) error {
	window := windowOf(c, 6*time.Hour)
	service, err := h.repo.GetServiceByKey(c.Params("agentId"), c.Params("key"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}
	read, step := h.otelMetricRepo.ContainerUsage, window.sampleStep()
	if long, ok := window.hourly(otelMetricDays); ok {
		read, step = h.otelMetricRepo.ContainerLongUsage, long
	}
	usage, err := read(service.AgentID, service.Name, window.From, window.end(), step)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return h.withHostCapacity(c, service.AgentID, fiber.Map{"stepSeconds": stepSeconds(step), "cpu": usage.CPU, "memory": usage.Memory, "summary": usage.Summary})
}

func otelMetricDays(r config.RetentionConfig) string { return strconv.Itoa(r.OtelMetricsDays) + "d" }

// withHostCapacity adds what the usage is a share of. Both are 0 from a Collector that does not send them.
func (h *AgentHandler) withHostCapacity(c *fiber.Ctx, agentID string, data fiber.Map) error {
	cores, memory, err := h.repo.HostCapacity(agentID)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	data["cores"], data["memoryTotal"] = cores, memory
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// GetServiceLogFilter returns the per-service ingest log-level filter (empty = accept all).
func (h *AgentHandler) GetServiceLogFilter(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	levels, err := h.repo.GetLogLevelFilterByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"levels": levels}})
}

// SetServiceLogFilter sets which log levels are stored at OTLP ingest for a service.
// An empty list means accept all levels. The filter survives agent re-syncs.
func (h *AgentHandler) SetServiceLogFilter(c *fiber.Ctx) error {
	agentID := c.Params("agentId")
	key := c.Params("key")

	var req struct {
		Levels []string `json:"levels"`
	}
	if err := c.BodyParser(&req); err != nil {
		return agentBadRequest(c, "INVALID_REQUEST", "invalid request body")
	}
	clean := make([]string, 0, len(req.Levels))
	for _, l := range req.Levels {
		if !validLogLevel(l) {
			return agentBadRequest(c, "VALIDATION_ERROR", "invalid log level: "+l)
		}
		clean = append(clean, l)
	}

	service, err := h.repo.GetServiceByKey(agentID, key)
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if service == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "NOT_FOUND", "message": "service not found"},
		})
	}

	if err := h.repo.SetLogLevelFilter(agentID, key, strings.Join(clean, ",")); err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"levels": clean}})
}

func validLogLevel(l string) bool {
	switch models.LogLevel(l) {
	case models.LogLevelError, models.LogLevelWarn, models.LogLevelInfo, models.LogLevelDebug, models.LogLevelTrace:
		return true
	}
	return false
}

func agentBadRequest(c *fiber.Ctx, code, message string) error {
	return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
		"success": false,
		"error": fiber.Map{
			"code":    code,
			"message": message,
		},
	})
}
