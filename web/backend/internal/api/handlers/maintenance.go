package handlers

import (
	"database/sql"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

// MaintenanceHandler manages maintenance windows (환경 설정 › 점검 시간).
type MaintenanceHandler struct {
	repo     *database.MaintenanceRepository
	servers  *database.ServerRepository
	services *database.ServiceRepository
}

func NewMaintenanceHandler() *MaintenanceHandler {
	return &MaintenanceHandler{
		repo:     database.NewMaintenanceRepository(),
		servers:  database.NewServerRepository(),
		services: database.NewServiceRepository(),
	}
}

// MaintenanceTarget is a target as the list shows it. A server lists how many monitors it covers now.
type MaintenanceTarget struct {
	Kind         string `json:"kind"` // server | monitor
	ID           string `json:"id"`
	Name         string `json:"name"`
	MonitorCount int    `json:"monitorCount,omitempty"`
}

// MaintenanceView is a window with what the list needs: its state, the run to show and the targets.
type MaintenanceView struct {
	models.MaintenanceWindow
	// upcoming | active | past. Only a one-time window becomes past; a weekly one repeats until deleted.
	State string `json:"state"`
	// The run in progress, else the next one; for a past window, the run it had.
	Occurrence   *models.MaintenanceOccurrence `json:"occurrence,omitempty"`
	Targets      []MaintenanceTarget           `json:"targets"`
	MonitorCount int                           `json:"monitorCount"`
}

func maintenanceError(c *fiber.Ctx, status int, code, message string) error {
	return c.Status(status).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": code, "message": message}})
}

// targetIndex loads the servers and uptime monitors once so views and validation do not query per row.
func (h *MaintenanceHandler) targetIndex() (map[string]string, map[string]models.Service, error) {
	servers, err := h.servers.GetAll(true)
	if err != nil {
		return nil, nil, err
	}
	monitors, err := h.services.GetAll("http", "tcp", "icmp", "push")
	if err != nil {
		return nil, nil, err
	}
	serverNames := make(map[string]string, len(servers))
	for _, s := range servers {
		serverNames[s.ID] = s.Name
	}
	byID := make(map[string]models.Service, len(monitors))
	for _, m := range monitors {
		byID[m.ID] = m
	}
	return serverNames, byID, nil
}

func maintenanceView(w models.MaintenanceWindow, serverNames map[string]string, monitors map[string]models.Service, now time.Time) MaintenanceView {
	v := MaintenanceView{MaintenanceWindow: w, Targets: []MaintenanceTarget{}}
	if o := w.ActiveAt(now); o != nil {
		v.State, v.Occurrence = "active", o
	} else if o := w.Next(now); o != nil {
		v.State, v.Occurrence = "upcoming", o
	} else {
		v.State = "past"
		if w.StartsAt != nil && w.EndsAt != nil {
			v.Occurrence = &models.MaintenanceOccurrence{Start: *w.StartsAt, End: *w.EndsAt}
		}
	}
	// Deleted servers and monitors drop out of the list; the window keeps covering the rest.
	for _, id := range w.ServerIDs {
		if name, ok := serverNames[id]; ok {
			v.Targets = append(v.Targets, MaintenanceTarget{Kind: "server", ID: id, Name: name})
		}
	}
	for _, id := range w.MonitorIDs {
		if m, ok := monitors[id]; ok {
			v.Targets = append(v.Targets, MaintenanceTarget{Kind: "monitor", ID: id, Name: m.Name})
		}
	}
	for i := range v.Targets {
		if v.Targets[i].Kind == "server" {
			for _, m := range monitors {
				if m.ServerID == v.Targets[i].ID {
					v.Targets[i].MonitorCount++
				}
			}
		}
	}
	for _, m := range monitors {
		if w.Covers(m.ID, m.ServerID) {
			v.MonitorCount++
		}
	}
	return v
}

// List returns every window with its state, newest first.
func (h *MaintenanceHandler) List(c *fiber.Ctx) error {
	windows, err := h.repo.List()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	serverNames, monitors, err := h.targetIndex()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	now := time.Now()
	out := make([]MaintenanceView, 0, len(windows))
	for _, w := range windows {
		out = append(out, maintenanceView(w, serverNames, monitors, now))
	}
	return c.JSON(fiber.Map{"success": true, "data": out})
}

// parse reads and validates a window. Targets must exist; a monitor target must be an uptime monitor.
func (h *MaintenanceHandler) parse(c *fiber.Ctx, now time.Time) (*models.MaintenanceWindow, map[string]string, map[string]models.Service, error) {
	var w models.MaintenanceWindow
	if err := c.BodyParser(&w); err != nil {
		return nil, nil, nil, maintenanceError(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "invalid request body")
	}
	if err := w.Validate(now); err != nil {
		return nil, nil, nil, maintenanceError(c, fiber.StatusBadRequest, ErrCodeValidation, err.Error())
	}
	serverNames, monitors, err := h.targetIndex()
	if err != nil {
		return nil, nil, nil, internalError(c, ErrCodeDatabase, err)
	}
	for _, id := range w.ServerIDs {
		if _, ok := serverNames[id]; !ok {
			return nil, nil, nil, maintenanceError(c, fiber.StatusBadRequest, ErrCodeValidation, "unknown server "+id)
		}
	}
	for _, id := range w.MonitorIDs {
		if _, ok := monitors[id]; !ok {
			return nil, nil, nil, maintenanceError(c, fiber.StatusBadRequest, ErrCodeValidation, "unknown uptime monitor "+id)
		}
	}
	return &w, serverNames, monitors, nil
}

func (h *MaintenanceHandler) Create(c *fiber.Ctx) error {
	now := time.Now()
	w, serverNames, monitors, err := h.parse(c, now)
	if w == nil {
		return err
	}
	w.ID, w.CreatedAt, w.UpdatedAt = uuid.NewString(), now, now
	if err := h.repo.Create(w); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAudit(c, models.AuditSettings, "maintenance.create", w.Name, w.ID, nil)
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": maintenanceView(*w, serverNames, monitors, now)})
}

// Update replaces a window. A one-time window that has ended is read-only: its runs are history.
func (h *MaintenanceHandler) Update(c *fiber.Ctx) error {
	now := time.Now()
	existing, err := h.repo.Get(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if existing == nil {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	}
	if existing.Repeat == models.MaintenanceRepeatOnce && existing.EndsAt != nil && !existing.EndsAt.After(now) {
		return maintenanceError(c, fiber.StatusConflict, "MAINTENANCE_ENDED", "a maintenance window that has ended cannot be changed")
	}
	w, serverNames, monitors, err := h.parse(c, now)
	if w == nil {
		return err
	}
	w.ID, w.CreatedAt, w.UpdatedAt = existing.ID, existing.CreatedAt, now
	if err := h.repo.Update(w); err == sql.ErrNoRows {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	} else if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAuditUpdate(c, models.AuditSettings, "maintenance.update", w.Name, w.ID, existing, w)
	return c.JSON(fiber.Map{"success": true, "data": maintenanceView(*w, serverNames, monitors, now)})
}

func (h *MaintenanceHandler) Delete(c *fiber.Ctx) error {
	existing, _ := h.repo.Get(c.Params("id"))
	if err := h.repo.Delete(c.Params("id")); err == sql.ErrNoRows {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	} else if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if existing != nil {
		recordAudit(c, models.AuditSettings, "maintenance.delete", existing.Name, existing.ID, nil)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// ForMonitor lists the maintenance runs that covered one uptime monitor in the last `days` days, newest
// first, with the checks each kept out of uptime. The outage history and the 90-day bar use it.
func (h *MaintenanceHandler) ForMonitor(c *fiber.Ctx) error {
	days := queryInt(c, "days", 90, 1, 365)
	service, err := h.services.GetByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if service == nil {
		return c.JSON(fiber.Map{"success": true, "data": []database.MonitorMaintenance{}})
	}
	now := time.Now()
	runs, err := h.repo.ForMonitor(service.ID, service.ServerID, now.AddDate(0, 0, -days), now)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": runs})
}
