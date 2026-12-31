package handlers

import (
	"database/sql"
	"slices"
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
	// upcoming | active | past. A weekly window is past once it was ended or replaced by a changed schedule.
	State string `json:"state"`
	// The run in progress, else the next one; for a past window, its last run.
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
		v.State, v.Occurrence = "past", w.LastRun(now)
	}
	// Deleted servers and monitors drop out of the list; the window keeps covering the rest.
	for _, id := range w.ServerIDs {
		if name, ok := serverNames[id]; ok {
			v.Targets = append(v.Targets, MaintenanceTarget{Kind: "server", ID: id, Name: name})
		}
	}
	for _, id := range w.MonitorIDs {
		// A monitor of a chosen server is part of that server.
		if m, ok := monitors[id]; ok && !slices.Contains(w.ServerIDs, m.ServerID) {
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

// sameTargets compares what two windows cover now. Deleted targets, and monitors already covered through
// their server, do not count: the dialog leaves them out when it saves.
func sameTargets(a, b *models.MaintenanceWindow, serverNames map[string]string, monitors map[string]models.Service) bool {
	covered := func(w *models.MaintenanceWindow) []string {
		var ids []string
		for _, id := range w.ServerIDs {
			if _, ok := serverNames[id]; ok {
				ids = append(ids, "server "+id)
			}
		}
		for _, id := range w.MonitorIDs {
			if m, ok := monitors[id]; ok && !slices.Contains(w.ServerIDs, m.ServerID) {
				ids = append(ids, "monitor "+id)
			}
		}
		slices.Sort(ids)
		return slices.Compact(ids)
	}
	return slices.Equal(covered(a), covered(b))
}

// Update changes a window. One that has ended is read-only: its runs are history. A weekly window's past
// runs are worked out from its schedule, so a new schedule applies from now on only; if the window has run
// before, the old one ends now under its own ID and the change becomes a new window.
func (h *MaintenanceHandler) Update(c *fiber.Ctx) error {
	now := time.Now()
	existing, err := h.repo.Get(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if existing == nil {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	}
	if existing.Ended(now) {
		return maintenanceError(c, fiber.StatusConflict, "MAINTENANCE_ENDED", "a maintenance window that has ended cannot be changed")
	}
	w, serverNames, monitors, err := h.parse(c, now)
	if w == nil {
		return err
	}
	w.ID, w.CreatedAt, w.UpdatedAt = existing.ID, existing.CreatedAt, now
	weekly := existing.Repeat == models.MaintenanceRepeatWeekly
	newTargets := !sameTargets(existing, w, serverNames, monitors)
	newSchedule := existing.Repeat != w.Repeat || (weekly && (!slices.Equal(existing.Weekdays, w.Weekdays) ||
		existing.StartTime != w.StartTime || existing.EndTime != w.EndTime || existing.Timezone != w.Timezone))
	if w.Repeat == models.MaintenanceRepeatWeekly {
		if weekly {
			w.StartsAt = existing.StartsAt
		}
		if (newSchedule || newTargets) && (w.StartsAt == nil || w.StartsAt.Before(now)) {
			w.StartsAt = &now
		}
	}
	if (newSchedule || (weekly && newTargets)) && existing.LastRun(now) != nil {
		ended := *existing
		ended.EndsAt, ended.UpdatedAt = &now, now
		w.ID, w.CreatedAt = uuid.NewString(), now
		err = h.repo.Replace(&ended, w)
	} else {
		err = h.repo.Update(w)
	}
	if err == sql.ErrNoRows {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	} else if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	// The bound of a weekly window is bookkeeping, not something a person changed.
	before, after := *existing, *w
	for _, m := range []*models.MaintenanceWindow{&before, &after} {
		if m.Repeat == models.MaintenanceRepeatWeekly {
			m.StartsAt = nil
		}
	}
	recordAuditUpdate(c, models.AuditSettings, "maintenance.update", w.Name, w.ID, before, after)
	return c.JSON(fiber.Map{"success": true, "data": maintenanceView(*w, serverNames, monitors, now)})
}

// End stops the run in progress now and keeps it as history (지금 끝내기). It returns the window that goes
// on: the weekly window with its next run, or the one-time window, now past.
func (h *MaintenanceHandler) End(c *fiber.Ctx) error {
	now := time.Now()
	existing, err := h.repo.Get(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if existing == nil {
		return maintenanceError(c, fiber.StatusNotFound, ErrCodeNotFound, "maintenance window not found")
	}
	ended, next, ok := existing.End(now, uuid.NewString())
	if !ok {
		return maintenanceError(c, fiber.StatusConflict, "MAINTENANCE_NOT_ACTIVE", "the maintenance window is not in progress")
	}
	if err := h.repo.Replace(&ended, next); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAudit(c, models.AuditSettings, "maintenance.end", ended.Name, ended.ID, nil)
	serverNames, monitors, err := h.targetIndex()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if next == nil {
		next = &ended
	}
	return c.JSON(fiber.Map{"success": true, "data": maintenanceView(*next, serverNames, monitors, now)})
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

// ForMonitor lists the maintenance runs that covered one uptime monitor in the window (90 days), newest
// first, with the checks each kept out of uptime. The outage history and the 90-day bar use it.
func (h *MaintenanceHandler) ForMonitor(c *fiber.Ctx) error {
	window := daysWindow(c, 90)
	service, err := h.services.GetByID(c.Params("id"))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if service == nil {
		return c.JSON(fiber.Map{"success": true, "data": []database.MonitorMaintenance{}})
	}
	runs, err := h.repo.ForMonitor(service.ID, service.ServerID, window.From, window.end())
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	for i := range runs { // the window may end in the past
		runs[i].Active = runs[i].Active && time.Now().Before(runs[i].EndsAt)
	}
	return c.JSON(fiber.Map{"success": true, "data": runs})
}
