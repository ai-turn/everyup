package handlers

import (
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// APITokensHandler manages API tokens (환경 설정 › API 토큰). Admin JWTs only: RoleGuard keeps
// viewers out and no API token reaches /api-tokens, so a token cannot mint another.
type APITokensHandler struct {
	repo *database.APITokenRepository
}

func NewAPITokensHandler() *APITokensHandler {
	return &APITokensHandler{repo: database.NewAPITokenRepository()}
}

const maxTokenName = 64

func tokenName(raw string) (string, bool) {
	name := strings.TrimSpace(raw)
	return name, name != "" && utf8.RuneCountInString(name) <= maxTokenName
}

// List handles GET /api-tokens: live tokens, expired ones included until removed.
func (h *APITokensHandler) List(c *fiber.Ctx) error {
	tokens, err := h.repo.List()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": tokens})
}

// Create handles POST /api-tokens. expires_in_days 0 means no expiry. The raw token is in this
// response only; the server keeps its SHA-256.
func (h *APITokensHandler) Create(c *fiber.Ctx) error {
	var body struct {
		Name          string `json:"name"`
		Scope         string `json:"scope"`
		ExpiresInDays *int   `json:"expires_in_days"`
	}
	if err := c.BodyParser(&body); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid body")
	}
	name, ok := tokenName(body.Name)
	if !ok {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "name is required (up to 64 characters)")
	}
	if body.Scope != models.TokenScopeRead && body.Scope != models.TokenScopeWrite {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "scope must be read or write")
	}
	if body.ExpiresInDays == nil || *body.ExpiresInDays < 0 || *body.ExpiresInDays > 3650 {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "expires_in_days must be 0 (never) to 3650")
	}
	now := time.Now()
	var expires *time.Time
	if d := *body.ExpiresInDays; d > 0 {
		at := now.AddDate(0, 0, d)
		expires = &at
	}
	me := c.Locals("user").(*models.User)
	tok, raw, err := h.repo.Create(name, body.Scope, me.ID, expires, now)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	audit(me.ID, me.Username, "api_token.create", map[string]any{"token": tok.Name, "scope": tok.Scope, "expiresAt": tok.ExpiresAt})
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": fiber.Map{"token": tok, "secret": raw}})
}

// Rename handles PUT /api-tokens/:id. Only the name changes; scope and expiry are fixed at creation.
func (h *APITokensHandler) Rename(c *fiber.Ctx) error {
	id, err := c.ParamsInt("id")
	if err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "invalid token id")
	}
	var body struct {
		Name string `json:"name"`
	}
	if err := c.BodyParser(&body); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid body")
	}
	name, ok := tokenName(body.Name)
	if !ok {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "name is required (up to 64 characters)")
	}
	old, err := h.repo.FindByID(int64(id))
	if err != nil || old.RevokedAt != nil {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "API token not found")
	}
	if err := h.repo.Rename(old.ID, name); err != nil {
		return h.writeError(c, err)
	}
	me := c.Locals("user").(*models.User)
	audit(me.ID, me.Username, "api_token.rename", map[string]any{"from": old.Name, "to": name})
	return c.JSON(fiber.Map{"success": true})
}

// Revoke handles DELETE /api-tokens/:id: the token stops working at once and leaves the list.
// The same call removes an expired token from the list.
func (h *APITokensHandler) Revoke(c *fiber.Ctx) error {
	id, err := c.ParamsInt("id")
	if err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "invalid token id")
	}
	tok, err := h.repo.FindByID(int64(id))
	if err != nil || tok.RevokedAt != nil {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "API token not found")
	}
	if err := h.repo.Revoke(tok.ID, time.Now()); err != nil {
		return h.writeError(c, err)
	}
	me := c.Locals("user").(*models.User)
	audit(me.ID, me.Username, "api_token.revoke", map[string]any{"token": tok.Name})
	return c.JSON(fiber.Map{"success": true})
}

func (h *APITokensHandler) writeError(c *fiber.Ctx, err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "API token not found")
	}
	return internalError(c, ErrCodeDatabase, err)
}
