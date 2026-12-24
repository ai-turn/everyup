package handlers

import (
	"fmt"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// auditDayOptions are the audit log retention choices (환경 설정 › 데이터 수집 및 보존).
var auditDayOptions = map[int]bool{30: true, 90: true, 180: true, 365: true}

func auditDaysOf(cfg *config.Config) int {
	if cfg.Retention.AuditDays <= 0 {
		return 90
	}
	return cfg.Retention.AuditDays
}

// settingsData is the GET/PUT /settings payload.
func settingsData(consecutiveFailures int, metrics, logs string, auditDays, collectInterval int) fiber.Map {
	return fiber.Map{
		// ackNotify is read from app_settings directly; the others go through config.
		"alerts":    fiber.Map{"consecutiveFailures": consecutiveFailures, "ackNotify": database.AckNotifyEnabled()},
		"retention": fiber.Map{"metrics": metrics, "logs": logs, "auditDays": auditDays},
		"system":    fiber.Map{"collectInterval": collectInterval},
	}
}

// SettingsHandler handles system settings requests
type SettingsHandler struct {
	// runningCollectInterval is the interval the collector started with. The collector reads the
	// setting once at startup, so a saved change stays pending until the next start.
	runningCollectInterval int
}

// NewSettingsHandler creates a new settings handler. Call it at startup, after the saved settings are applied.
func NewSettingsHandler() *SettingsHandler {
	h := &SettingsHandler{}
	if cfg := config.Get(); cfg != nil {
		h.runningCollectInterval = cfg.System.CollectInterval
	}
	return h
}

// withReadOnly adds what the screen shows but cannot change: the interval in use and the keys set by
// environment variables. They are not settings, so they stay out of the audit diff and the stored values.
func (h *SettingsHandler) withReadOnly(data fiber.Map) fiber.Map {
	data["fromEnv"] = config.EnvSettings()
	data["system"].(fiber.Map)["runningCollectInterval"] = h.runningCollectInterval
	return data
}

// Get returns the current mutable system settings
func (h *SettingsHandler) Get(c *fiber.Ctx) error {
	cfg := config.Get()
	if cfg == nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    ErrCodeConfigUnavailable,
				"message": genericMessage(ErrCodeConfigUnavailable),
			},
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"data":    h.withReadOnly(settingsData(cfg.Alerts.ConsecutiveFailures, cfg.Retention.Metrics, cfg.Retention.Logs, auditDaysOf(cfg), cfg.System.CollectInterval)),
	})
}

// UpdateSettingsRequest is the request body for updating settings
type UpdateSettingsRequest struct {
	Alerts *struct {
		ConsecutiveFailures int   `json:"consecutiveFailures"`
		AckNotify           *bool `json:"ackNotify"`
	} `json:"alerts"`
	Retention *struct {
		Metrics   string `json:"metrics"`
		Logs      string `json:"logs"`
		AuditDays int    `json:"auditDays"`
	} `json:"retention"`
	System *struct {
		CollectInterval int `json:"collectInterval"`
	} `json:"system"`
}

// Update updates mutable system settings
func (h *SettingsHandler) Update(c *fiber.Ctx) error {
	cfg := config.Get()
	if cfg == nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    ErrCodeConfigUnavailable,
				"message": genericMessage(ErrCodeConfigUnavailable),
			},
		})
	}

	var req UpdateSettingsRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    ErrCodeInvalidRequest,
				"message": genericMessage(ErrCodeInvalidRequest),
			},
		})
	}

	// Read current values as defaults
	consecutiveFailures := cfg.Alerts.ConsecutiveFailures
	metricsRetention := cfg.Retention.Metrics
	logsRetention := cfg.Retention.Logs
	collectInterval := cfg.System.CollectInterval
	auditDays := auditDaysOf(cfg)
	before := settingsData(consecutiveFailures, metricsRetention, logsRetention, auditDays, collectInterval)
	if req.Alerts != nil && req.Alerts.AckNotify != nil {
		if err := database.SetAckNotify(*req.Alerts.AckNotify); err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
	}

	// Apply provided fields
	if req.Alerts != nil {
		if req.Alerts.ConsecutiveFailures > 0 {
			consecutiveFailures = req.Alerts.ConsecutiveFailures
		}
	}
	if req.Retention != nil {
		if req.Retention.Metrics != "" {
			metricsRetention = req.Retention.Metrics
		}
		if req.Retention.Logs != "" {
			logsRetention = req.Retention.Logs
		}
		if req.Retention.AuditDays != 0 {
			if !auditDayOptions[req.Retention.AuditDays] {
				return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "auditDays must be 30, 90, 180 or 365")
			}
			auditDays = req.Retention.AuditDays
		}
	}
	if req.System != nil {
		if req.System.CollectInterval > 0 {
			collectInterval = req.System.CollectInterval
		}
	}

	after := settingsData(consecutiveFailures, metricsRetention, logsRetention, auditDays, collectInterval)
	was, now := flatSettings(before), flatSettings(after)
	// Store only what changed: a client that sends the whole payload back must not pin the defaults
	// and environment values it echoes.
	changed := map[string]string{}
	for k, v := range now {
		if k != "alerts.ackNotify" && was[k] != v {
			changed[k] = fmt.Sprint(v)
		}
	}
	if err := database.SaveSettings(changed); err != nil {
		return internalError(c, ErrCodeUpdateFailed, err)
	}
	config.ApplySettings(changed)

	// Flattened one level so the log reads "retention.auditDays 90 → 30"; shrinking retention is a change like any other.
	recordAuditUpdate(c, models.AuditSettings, "settings.update", "환경 설정", "", was, now)

	return c.JSON(fiber.Map{"success": true, "data": h.withReadOnly(after)})
}

func flatSettings(m fiber.Map) map[string]any {
	out := map[string]any{}
	for group, v := range m {
		for k, val := range v.(fiber.Map) {
			out[group+"."+k] = val
		}
	}
	return out
}
