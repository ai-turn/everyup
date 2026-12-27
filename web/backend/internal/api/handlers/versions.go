package handlers

import (
	"errors"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/api/middleware"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/inventory"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

// IngestInventory handles POST /api/v1/inventory: the whole list of what one server has installed, in the
// form inventory.Parse describes. It replaces the list this key sent before.
func IngestInventory(c *fiber.Ctx) error {
	principal, ok := c.Locals("ingestPrincipal").(*middleware.IngestPrincipal)
	if !ok || principal == nil {
		return unauthorizedOTLP(c)
	}
	if principal.AgentID == "" && principal.InfrastructureResourceID == "" {
		return fail(c, fiber.StatusForbidden, ErrCodeForbidden, "only a Docker Collector's or an infrastructure connection's key can send this")
	}
	items, digest, err := inventory.Parse(c.Body())
	if err == nil && len(items) == 0 {
		err = inventory.ErrFormat // never what a server really has; it would only delete the last list
	}
	if errors.Is(err, inventory.ErrTooMany) {
		return fail(c, fiber.StatusRequestEntityTooLarge, ErrCodeInvalidRequest, err.Error())
	}
	if err != nil {
		return agentBadRequest(c, ErrCodeInvalidRequest, err.Error())
	}
	if err := database.NewInventoryRepository().Replace(principal.AgentID, principal.InfrastructureResourceID, items, digest); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// recordRuntime keeps the language runtime that OpenTelemetry names in every batch of an app or container.
func recordRuntime(principal *middleware.IngestPrincipal, resource map[string]interface{}) {
	version := firstString(resource, "process.runtime.version")
	if version == "" || (principal.AgentID == "" && !principal.Direct) {
		return
	}
	name, version, ok := inventory.Runtime(firstString(resource, "process.runtime.name"), version, firstString(resource, "telemetry.sdk.language"))
	if !ok {
		return
	}
	owner, serviceName := principal.ServiceID, ""
	if principal.AgentID != "" {
		owner, serviceName = principal.AgentID, principal.ResolveServiceName(firstString(resource, "service.name"))
	}
	if err := database.NewInventoryRepository().RecordRuntime(owner, serviceName, name, version); err != nil {
		log.Printf("record language runtime: %v", err)
	}
}

// VersionHandler serves the 버전 screen.
type VersionHandler struct {
	repo    *database.InventoryRepository
	servers *database.ServerRepository
}

func NewVersionHandler() *VersionHandler {
	return &VersionHandler{repo: database.NewInventoryRepository(), servers: database.NewServerRepository()}
}

// List handles GET /api/v1/versions?q=&serverId=&limit=.
func (h *VersionHandler) List(c *fiber.Ctx) error {
	search := c.Query("q")
	if utf8.RuneCountInString(search) > 200 {
		return agentBadRequest(c, ErrCodeValidation, "q must be at most 200 characters")
	}
	list, err := h.repo.List(search, c.Query("serverId"), min(max(c.QueryInt("limit", 100), 1), 5000))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": list})
}

// read fills entry from the request body and returns a message when it is invalid.
func (h *VersionHandler) read(c *fiber.Ctx, entry *models.ManualVersion) string {
	var request struct {
		Name     string `json:"name"`
		Version  string `json:"version"`
		ServerID string `json:"serverId"`
		Place    string `json:"place"`
	}
	if err := c.BodyParser(&request); err != nil {
		return "invalid request body"
	}
	entry.Name, entry.Version = strings.TrimSpace(request.Name), strings.TrimSpace(request.Version)
	entry.ServerID, entry.Place = strings.TrimSpace(request.ServerID), strings.TrimSpace(request.Place)
	entry.UpdatedAt = time.Now()
	for _, field := range []string{entry.Name, entry.Version, entry.Place} {
		if utf8.RuneCountInString(field) > 200 {
			return "each value must be at most 200 characters"
		}
	}
	switch {
	case entry.Name == "" || entry.Version == "":
		return "name and version are required"
	case (entry.ServerID == "") == (entry.Place == ""):
		return "either serverId or place is required"
	}
	return ""
}

func versionWriteError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, database.ErrServerMissing):
		return agentBadRequest(c, ErrCodeValidation, "server not found")
	case errors.Is(err, database.ErrManualVersionExists):
		return fail(c, fiber.StatusConflict, "VERSION_EXISTS", err.Error())
	}
	return internalError(c, ErrCodeDatabase, err)
}

// audited is the entry as the audit log shows it: with the server's name, not its id.
func (h *VersionHandler) audited(entry models.ManualVersion) models.ManualVersion {
	if server, _ := h.servers.GetByID(entry.ServerID); server != nil {
		entry.ServerID, entry.Place = "", server.Name
	}
	return entry
}

func (h *VersionHandler) Create(c *fiber.Ctx) error {
	entry := models.ManualVersion{ID: uuid.NewString(), CreatedAt: time.Now()}
	if invalid := h.read(c, &entry); invalid != "" {
		return agentBadRequest(c, ErrCodeValidation, invalid)
	}
	if err := h.repo.SaveManual(&entry); err != nil {
		return versionWriteError(c, err)
	}
	recordAudit(c, models.AuditMonitor, "version.create", entry.Name+" "+entry.Version, entry.ID, nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": entry})
}

func (h *VersionHandler) Update(c *fiber.Ctx) error {
	before, err := h.repo.ManualByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	if before == nil {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "version not found")
	}
	entry := *before
	if invalid := h.read(c, &entry); invalid != "" {
		return agentBadRequest(c, ErrCodeValidation, invalid)
	}
	if err := h.repo.SaveManual(&entry); err != nil {
		return versionWriteError(c, err)
	}
	recordAuditUpdate(c, models.AuditMonitor, "version.update", entry.Name+" "+entry.Version, entry.ID, h.audited(*before), h.audited(entry))
	return c.JSON(fiber.Map{"success": true, "data": entry})
}

func (h *VersionHandler) Delete(c *fiber.Ctx) error {
	entry, err := h.repo.ManualByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}
	if entry == nil {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "version not found")
	}
	if err := h.repo.DeleteManual(entry.ID); err != nil {
		return internalError(c, ErrCodeDelete, err)
	}
	recordAudit(c, models.AuditMonitor, "version.delete", entry.Name+" "+entry.Version, entry.ID, nil)
	return c.SendStatus(fiber.StatusNoContent)
}
