package handlers

import (
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

// NotificationHandler handles notification channel operations
type NotificationHandler struct {
	repo    *database.NotificationRepository
	manager *alerter.Manager
}

// NewNotificationHandler creates a new notification handler
func NewNotificationHandler() *NotificationHandler {
	return &NotificationHandler{
		repo:    database.NewNotificationRepository(),
		manager: alerter.NewManager(),
	}
}

func testNotificationPayload() alerter.Notification {
	return alerter.Notification{
		AlertType:   alerter.AlertTypeTest,
		ServiceID:   "test",
		ServiceName: "Notification Test",
		Status:      models.StatusHealthy,
		Message:     "This is a test notification. Your EVERYUP notification channel is connected correctly.",
		Time:        time.Now(),
	}
}

// validateNotificationChannelRequest checks the name and builds the provider;
// every type's required fields, URL guards and SSRF checks live in
// alerter.NewProvider so sending and validation cannot drift apart.
func validateNotificationChannelRequest(req models.NotificationChannelCreateRequest) (alerter.AlertProvider, error) {
	if req.Name == "" {
		return nil, fmt.Errorf("channel name is required")
	}
	configJSON, err := json.Marshal(req.Config)
	if err != nil {
		return nil, fmt.Errorf("invalid configuration")
	}
	return alerter.NewProvider(req.Type, string(configJSON))
}

func sendTestNotification(c *fiber.Ctx, provider alerter.AlertProvider) error {
	if err := provider.Send(testNotificationPayload()); err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "SEND_ERROR",
				"message": err.Error(),
			},
		})
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data": fiber.Map{
			"message": "Test notification sent successfully",
		},
	})
}

// GetHealth returns per-channel usage/health stats over the last `days` (default 7).
// GET /notification-channels/health?days=7
func (h *NotificationHandler) GetHealth(c *fiber.Ctx) error {
	days := 7
	if d := c.Query("days"); d != "" {
		if v, err := strconv.Atoi(d); err == nil && v > 0 && v <= 90 {
			days = v
		}
	}

	stats, err := h.repo.GetHealth(days)
	if err != nil {
		return internalError(c, ErrCodeFetch, err)
	}

	out := make([]*models.NotificationChannelHealth, 0, len(stats))
	for _, v := range stats {
		out = append(out, v)
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    out,
	})
}

// GetAll returns all notification channels
func (h *NotificationHandler) GetAll(c *fiber.Ctx) error {
	channels, err := h.repo.GetAll()
	if err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "FETCH_ERROR",
				"message": "Failed to fetch notification channels",
			},
		})
	}

	masked := make([]models.NotificationChannel, len(channels))
	for i := range channels {
		masked[i] = channels[i].MaskConfig()
	}

	return c.JSON(fiber.Map{
		"success": true,
		"data":    masked,
	})
}

// Create creates a new notification channel
func (h *NotificationHandler) Create(c *fiber.Ctx) error {
	var req models.NotificationChannelCreateRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_REQUEST",
				"message": "Invalid request body",
			},
		})
	}

	if _, err := validateNotificationChannelRequest(req); err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    validationErrorCode(err),
				"message": err.Error(),
			},
		})
	}

	// Marshal config to JSON
	configJSON, err := json.Marshal(req.Config)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_CONFIG",
				"message": "Invalid configuration",
			},
		})
	}

	channel := &models.NotificationChannel{
		ID:        uuid.New().String(),
		Name:      req.Name,
		Type:      req.Type,
		Config:    string(configJSON),
		IsEnabled: true,
		CreatedAt: time.Now(),
	}

	if err := h.repo.Create(channel); err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "CREATE_ERROR",
				"message": "Failed to create notification channel",
			},
		})
	}

	recordAudit(c, models.AuditAlert, "channel.create", channel.Name, channel.ID, nil)
	return c.Status(201).JSON(fiber.Map{
		"success": true,
		"data":    channel.MaskConfig(),
	})
}

// Test sends a test notification
func (h *NotificationHandler) Test(c *fiber.Ctx) error {
	id := c.Params("id")

	channel, err := h.repo.GetByID(id)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "FETCH_ERROR",
				"message": "Failed to fetch channel",
			},
		})
	}

	if channel == nil {
		return c.Status(404).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "NOT_FOUND",
				"message": "Channel not found",
			},
		})
	}

	provider, err := alerter.NewProvider(channel.Type, channel.Config)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_CONFIG",
				"message": err.Error(),
			},
		})
	}

	recordAudit(c, models.AuditAlert, "channel.test", channel.Name, channel.ID, nil)
	return sendTestNotification(c, provider)
}

// TestConfig sends a test notification using the submitted configuration without saving it.
func (h *NotificationHandler) TestConfig(c *fiber.Ctx) error {
	var req models.NotificationChannelCreateRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_REQUEST",
				"message": "Invalid request body",
			},
		})
	}

	// Testing an edit before saving: the form leaves the secret empty, so fill it
	// from the stored channel the same way Update does.
	if id := c.Query("channelId"); id != "" {
		if stored, err := h.repo.GetByID(id); err == nil && stored != nil {
			stored.KeepStoredSecret(&req)
		}
	}

	provider, err := validateNotificationChannelRequest(req)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    validationErrorCode(err),
				"message": err.Error(),
			},
		})
	}

	recordAudit(c, models.AuditAlert, "channel.test", req.Name, c.Query("channelId"), nil)
	return sendTestNotification(c, provider)
}

// Update updates a notification channel
func (h *NotificationHandler) Update(c *fiber.Ctx) error {
	id := c.Params("id")

	channel, err := h.repo.GetByID(id)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "FETCH_ERROR",
				"message": "Failed to fetch channel",
			},
		})
	}

	if channel == nil {
		return c.Status(404).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "NOT_FOUND",
				"message": "Channel not found",
			},
		})
	}

	var req models.NotificationChannelCreateRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_REQUEST",
				"message": "Invalid request body",
			},
		})
	}

	channel.KeepStoredSecret(&req)

	if _, err := validateNotificationChannelRequest(req); err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    validationErrorCode(err),
				"message": err.Error(),
			},
		})
	}

	// Marshal config to JSON
	configJSON, err := json.Marshal(req.Config)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "INVALID_CONFIG",
				"message": "Invalid configuration",
			},
		})
	}

	before := *channel
	channel.Name = req.Name
	channel.Type = req.Type
	channel.Config = string(configJSON)

	if err := h.repo.Update(channel); err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "UPDATE_ERROR",
				"message": "Failed to update notification channel",
			},
		})
	}

	recordAuditUpdate(c, models.AuditAlert, "channel.update", channel.Name, id, before, channel)
	return c.JSON(fiber.Map{
		"success": true,
		"data":    channel.MaskConfig(),
	})
}

// Toggle toggles the enabled state of a notification channel
func (h *NotificationHandler) Toggle(c *fiber.Ctx) error {
	id := c.Params("id")

	channel, err := h.repo.GetByID(id)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "FETCH_ERROR",
				"message": "Failed to fetch channel",
			},
		})
	}

	if channel == nil {
		return c.Status(404).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "NOT_FOUND",
				"message": "Channel not found",
			},
		})
	}

	newState := !channel.IsEnabled
	if err := h.repo.SetEnabled(id, newState); err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "TOGGLE_ERROR",
				"message": "Failed to toggle notification channel",
			},
		})
	}
	recordAudit(c, models.AuditAlert, map[bool]string{true: "channel.enable", false: "channel.disable"}[newState], channel.Name, id, nil)

	return c.JSON(fiber.Map{
		"success": true,
		"data": fiber.Map{
			"id":        id,
			"isEnabled": newState,
		},
	})
}

// Delete deletes a notification channel
func (h *NotificationHandler) Delete(c *fiber.Ctx) error {
	id := c.Params("id")

	channel, _ := h.repo.GetByID(id)
	if err := h.repo.Delete(id); err != nil {
		return c.Status(500).JSON(fiber.Map{
			"success": false,
			"error": fiber.Map{
				"code":    "DELETE_ERROR",
				"message": "Failed to delete notification channel",
			},
		})
	}

	if channel != nil {
		recordAudit(c, models.AuditAlert, "channel.delete", channel.Name, id, nil)
	}
	return c.JSON(fiber.Map{
		"success": true,
		"message": "Notification channel deleted successfully",
	})
}
