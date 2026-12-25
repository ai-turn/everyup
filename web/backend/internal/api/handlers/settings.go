package handlers

import (
	"database/sql"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// auditDayOptions are the audit log retention choices (환경 설정 › 데이터 수집 및 보존).
var auditDayOptions = map[int]bool{30: true, 90: true, 180: true, 365: true}

// maxRetentionDays keeps a typed-in number from overflowing time.Duration, which would put the
// cutoff in the future and delete everything.
const maxRetentionDays = 3650

var retentionText = regexp.MustCompile(`^[0-9]{1,6}[dhmy]?$`)

// validRetention: at least a day, in the units docs/reference/web.md lists.
func validRetention(v string) bool {
	d := config.GetRetentionDuration(v)
	return retentionText.MatchString(v) && strings.Trim(v, "0dhmy") != "" && d >= 24*time.Hour && d <= maxRetentionDays*24*time.Hour
}

func orDefault(v, fallback int) int {
	if v <= 0 {
		return fallback
	}
	return v
}

// settingsData is the GET/PUT /settings payload. A number that is not set shows the default the
// checker uses for it (checker.FailureThreshold, Scheduler.cleanup).
func settingsData(cfg *config.Config) fiber.Map {
	r := cfg.Retention
	return fiber.Map{
		// ackNotify is read from app_settings directly; the others go through config.
		"alerts": fiber.Map{"consecutiveFailures": orDefault(cfg.Alerts.ConsecutiveFailures, 3), "ackNotify": database.AckNotifyEnabled()},
		"retention": fiber.Map{
			"metrics": r.Metrics, "logs": r.Logs, "systemMetrics": r.SystemMetrics, "auditDays": orDefault(r.AuditDays, 90),
			"apiRequestsDays": orDefault(r.ApiRequestsDays, 14), "spansDays": orDefault(r.SpansDays, 7), "otelMetricsDays": orDefault(r.OtelMetricsDays, 7),
		},
		"system": fiber.Map{"collectInterval": cfg.System.CollectInterval},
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

// withReadOnly adds what the screen shows but cannot change: the interval in use, the keys set by
// environment variables, the rules a new failure count would also change and the next cleanup. They
// are not settings, so they stay out of the audit diff and the stored values.
func (h *SettingsHandler) withReadOnly(data fiber.Map) (fiber.Map, error) {
	alerts := data["alerts"].(fiber.Map)
	following, err := database.NewAlertRuleRepository().CountFollowingFailureCount(alerts["consecutiveFailures"].(int))
	if err != nil {
		return nil, err
	}
	alerts["followingRules"] = following
	data["retention"].(fiber.Map)["nextCleanupAt"] = checker.NextCleanup(time.Now())
	data["fromEnv"] = config.EnvSettings()
	data["system"].(fiber.Map)["runningCollectInterval"] = h.runningCollectInterval
	return data, nil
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
	data, err := h.withReadOnly(settingsData(cfg))
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// UpdateSettingsRequest is the request body for updating settings
type UpdateSettingsRequest struct {
	Alerts *struct {
		ConsecutiveFailures int   `json:"consecutiveFailures"`
		AckNotify           *bool `json:"ackNotify"`
	} `json:"alerts"`
	Retention *struct {
		Metrics         string `json:"metrics"`
		Logs            string `json:"logs"`
		SystemMetrics   string `json:"systemMetrics"`
		ApiRequestsDays *int   `json:"apiRequestsDays"`
		SpansDays       *int   `json:"spansDays"`
		OtelMetricsDays *int   `json:"otelMetricsDays"`
		AuditDays       int    `json:"auditDays"`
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

	// next is the config with the provided fields; what the body leaves out keeps its value.
	next, before := *cfg, settingsData(cfg)
	if req.Alerts != nil && req.Alerts.ConsecutiveFailures > 0 {
		next.Alerts.ConsecutiveFailures = req.Alerts.ConsecutiveFailures
	}
	if r := req.Retention; r != nil {
		for _, f := range []struct {
			name  string
			value string
			dst   *string
		}{{"metrics", r.Metrics, &next.Retention.Metrics}, {"logs", r.Logs, &next.Retention.Logs}, {"systemMetrics", r.SystemMetrics, &next.Retention.SystemMetrics}} {
			// An echoed value is not checked: an environment variable may set one the screen would not.
			if f.value == "" || f.value == *f.dst {
				continue
			}
			if !validRetention(f.value) {
				return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, fmt.Sprintf("%s must be from 1d to %dd", f.name, maxRetentionDays))
			}
			*f.dst = f.value
		}
		for _, f := range []struct {
			name  string
			value *int
			dst   *int
		}{{"apiRequestsDays", r.ApiRequestsDays, &next.Retention.ApiRequestsDays}, {"spansDays", r.SpansDays, &next.Retention.SpansDays}, {"otelMetricsDays", r.OtelMetricsDays, &next.Retention.OtelMetricsDays}} {
			if f.value == nil || (*f.value > 0 && *f.value == *f.dst) {
				continue
			}
			if *f.value < 1 || *f.value > maxRetentionDays {
				return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, fmt.Sprintf("%s must be from 1 to %d", f.name, maxRetentionDays))
			}
			*f.dst = *f.value
		}
		if r.AuditDays != 0 {
			if !auditDayOptions[r.AuditDays] {
				return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "auditDays must be 30, 90, 180 or 365")
			}
			next.Retention.AuditDays = r.AuditDays
		}
	}
	if req.System != nil && req.System.CollectInterval > 0 {
		next.System.CollectInterval = req.System.CollectInterval
	}

	after := settingsData(&next)
	if req.Alerts != nil && req.Alerts.AckNotify != nil {
		after["alerts"].(fiber.Map)["ackNotify"] = *req.Alerts.AckNotify
	}
	was, now := flatSettings(before), flatSettings(after)
	// Store only what changed: a client that sends the whole payload back must not pin the defaults
	// and environment values it echoes.
	changed := map[string]string{}
	for k, v := range now {
		if k != "alerts.ackNotify" && was[k] != v {
			changed[k] = fmt.Sprint(v)
		}
	}
	const failures, ack = "alerts.consecutiveFailures", "alerts.ackNotify"
	var movedRules int64
	err := database.SaveSettings(changed, func(tx *sql.Tx) (err error) {
		if was[ack] != now[ack] {
			if err := database.SetAckNotify(tx, now[ack].(bool)); err != nil {
				return err
			}
		}
		// The down rules on the old count move with it, or incidents and alerts would disagree on "down".
		if was[failures] != now[failures] {
			movedRules, err = database.NewAlertRuleRepository().MoveFailureCount(tx, was[failures].(int), now[failures].(int))
		}
		return err
	})
	if err != nil {
		return internalError(c, ErrCodeUpdateFailed, err)
	}
	config.ApplySettings(changed)

	// Flattened one level so the log reads "retention.auditDays 90 → 30"; shrinking retention is a change like any other.
	if movedRules > 0 {
		now[auditChangedRules] = movedRules
	}
	recordAuditUpdate(c, models.AuditSettings, "settings.update", "환경 설정", "", was, now)

	data, err := h.withReadOnly(after)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// auditChangedRules is how many alert rules a new failure count changed with it. Only the audit log has it.
const auditChangedRules = "alerts.changedRules"

func flatSettings(m fiber.Map) map[string]any {
	out := map[string]any{}
	for group, v := range m {
		for k, val := range v.(fiber.Map) {
			out[group+"."+k] = val
		}
	}
	return out
}
