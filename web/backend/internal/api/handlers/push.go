package handlers

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"strings"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/checker"
	"github.com/aiturn/everyup/internal/database"
	"github.com/gofiber/fiber/v2"
)

const (
	minPushInterval = 30
	maxPushWait     = 31 * 86400 // a monthly job plus a day
	maxPushMessage  = 200
)

// newPushToken returns the secret path segment of a heartbeat URL (144 random bits, URL-safe).
func newPushToken() string {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		panic("crypto/rand unavailable: " + err.Error())
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// PushHandler receives heartbeat signals. The token in the URL is the only credential.
type PushHandler struct {
	repo      *database.ServiceRepository
	scheduler *checker.Scheduler
}

func NewPushHandler(scheduler *checker.Scheduler) *PushHandler {
	return &PushHandler{repo: database.NewServiceRepository(), scheduler: scheduler}
}

// Receive records a signal: GET or POST /push/:token, with ?status=fail or /fail for a failure and
// an optional ?msg=. A paused monitor answers 200 and records nothing so the job does not fail.
func (h *PushHandler) Receive(c *fiber.Ctx) error {
	svc, err := h.repo.GetByPushToken(c.Params("token"))
	if err != nil {
		return internalError(c, "DATABASE_ERROR", err)
	}
	if svc == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"ok": false, "error": "unknown heartbeat URL"})
	}
	ok := !strings.HasSuffix(c.Path(), "/fail") && !strings.EqualFold(c.Query("status"), "fail")
	if h.scheduler != nil {
		if err := h.scheduler.RecordPush(svc, ok, pushMessage(c.Query("msg"))); err != nil {
			return internalError(c, "DATABASE_ERROR", err)
		}
	}
	return c.JSON(fiber.Map{"ok": true})
}

// pushMessage keeps the job's note short and printable.
func pushMessage(msg string) string {
	msg = strings.Join(strings.Fields(strings.ToValidUTF8(msg, "")), " ")
	for utf8.RuneCountInString(msg) > maxPushMessage {
		_, size := utf8.DecodeLastRuneInString(msg)
		msg = msg[:len(msg)-size]
	}
	return msg
}

// RegeneratePushToken issues a new heartbeat URL; the old one stops working at once.
func (h *ServiceHandler) RegeneratePushToken(c *fiber.Ctx) error {
	token := newPushToken()
	if err := h.repo.SetPushToken(c.Params("id"), token); err != nil {
		if err == sql.ErrNoRows {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": fiber.Map{"code": "SERVICE_NOT_FOUND"}})
		}
		return internalError(c, "DATABASE_ERROR", err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{"pushToken": token}})
}
