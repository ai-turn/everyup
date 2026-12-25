package handlers

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"golang.org/x/crypto/bcrypt"
)

// UsersHandler manages team accounts (환경 설정 › 사용자). Every route is admin-only through
// middleware.RoleGuard; nothing here sends email, the admin copies links and passwords.
type UsersHandler struct {
	repo *database.UserRepository
}

func NewUsersHandler() *UsersHandler { return &UsersHandler{repo: database.NewUserRepository()} }

func validRole(r string) bool { return r == models.RoleAdmin || r == models.RoleViewer }

// publicURL is EVERYUP_PUBLIC_URL without a trailing slash, or "" when it is not set.
func publicURL() string {
	if cfg := config.Get(); cfg != nil {
		return cfg.Server.PublicURL
	}
	return ""
}

// linkResponse builds the URL handed to the admin. Without EVERYUP_PUBLIC_URL only the path is
// known: the server cannot tell its own public address and must not trust the Host header for it.
// The UI puts the address the admin has open in front and shows the result before it is copied.
func linkResponse(purpose, token string, expires time.Time) fiber.Map {
	path := "/invite/" + token
	if purpose == database.LinkReset {
		path = "/reset/" + token
	}
	url := publicURL()
	if url != "" {
		url += path
	}
	return fiber.Map{"kind": purpose, "path": path, "url": url, "expires_at": expires}
}

// target loads the :id user. On nil the error response is already written; return its error.
func (h *UsersHandler) target(c *fiber.Ctx) (*models.User, error) {
	id, err := c.ParamsInt("id")
	if err != nil {
		return nil, fail(c, fiber.StatusBadRequest, ErrCodeInvalidRequest, "invalid user id")
	}
	if me := c.Locals("user").(*models.User); me.ID == int64(id) {
		return nil, fail(c, fiber.StatusBadRequest, "SELF_CHANGE", "You cannot change your own role or account state here")
	}
	u, err := h.repo.FindByID(int64(id))
	if err != nil || u.DeletedAt != nil {
		return nil, fail(c, fiber.StatusNotFound, ErrCodeNotFound, "user not found")
	}
	return u, nil
}

func (h *UsersHandler) record(c *fiber.Ctx, action string, u *models.User, changes []models.AuditChange) {
	recordAudit(c, models.AuditUser, action, displayName(u), strconv.FormatInt(u.ID, 10), changes)
}

func (h *UsersHandler) writeError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, database.ErrLastAdmin):
		return fail(c, fiber.StatusConflict, "LAST_ADMIN", "At least one active admin must remain")
	case errors.Is(err, sql.ErrNoRows):
		return fail(c, fiber.StatusNotFound, ErrCodeNotFound, "user not found")
	}
	return internalError(c, ErrCodeDatabase, err)
}

// List handles GET /users.
func (h *UsersHandler) List(c *fiber.Ctx) error {
	users, err := h.repo.List()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": users})
}

// Invite handles POST /users. method "link" (default) returns a 72-hour single-use invite link;
// "password" returns a temporary password that must be changed at first login, and the address to
// log in at (empty without EVERYUP_PUBLIC_URL, like the link's url).
func (h *UsersHandler) Invite(c *fiber.Ctx) error {
	var body struct {
		Name     string `json:"name"`
		Username string `json:"username"`
		Role     string `json:"role"`
		Method   string `json:"method"`
	}
	if err := c.BodyParser(&body); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid body")
	}
	body.Name, body.Username = strings.TrimSpace(body.Name), strings.TrimSpace(body.Username)
	if body.Username == "" || strings.Contains(body.Username, "#") || !validRole(body.Role) {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "username and a valid role are required")
	}
	if body.Name == "" {
		body.Name = body.Username
	}
	if _, err := h.repo.FindByUsername(body.Username); err == nil {
		return fail(c, fiber.StatusConflict, "USERNAME_TAKEN", "A user with this login ID already exists")
	}

	if body.Method == "password" {
		raw := make([]byte, 12)
		if _, err := rand.Read(raw); err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		temp := base64.RawURLEncoding.EncodeToString(raw)
		hash, err := bcrypt.GenerateFromPassword([]byte(temp), bcrypt.DefaultCost)
		if err != nil {
			return fail(c, fiber.StatusInternalServerError, "HASH_ERROR", "failed to hash password")
		}
		user, err := h.repo.CreateMember(body.Name, body.Username, body.Role, string(hash), true)
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		h.record(c, "user.invite", user, []models.AuditChange{
			{Field: "username", After: user.Username}, {Field: "role", After: user.Role}, {Field: "inviteMethod", After: "password"},
		})
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": fiber.Map{
			"user": user, "temporary_password": temp, "login_url": publicURL(),
		}})
	}

	user, err := h.repo.CreateMember(body.Name, body.Username, body.Role, "", false)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	token, expires, err := h.repo.CreateLink(user.ID, database.LinkInvite, time.Now())
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	user, _ = h.repo.FindByID(user.ID)
	h.record(c, "user.invite", user, []models.AuditChange{
		{Field: "username", After: user.Username}, {Field: "role", After: user.Role}, {Field: "inviteMethod", After: "link"},
		{Field: "inviteExpiresAt", After: expires},
	})
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"success": true, "data": fiber.Map{
		"user": user, "link": linkResponse(database.LinkInvite, token, expires),
	}})
}

// SetRole handles PUT /users/:id/role. Applies on the user's next request (JWTAuth reads the DB).
func (h *UsersHandler) SetRole(c *fiber.Ctx) error {
	u, err := h.target(c)
	if u == nil {
		return err
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := c.BodyParser(&body); err != nil || !validRole(body.Role) {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "role must be admin or viewer")
	}
	if err := h.repo.SetRole(u.ID, body.Role); err != nil {
		return h.writeError(c, err)
	}
	if u.Role != body.Role {
		h.record(c, "user.role", u, []models.AuditChange{{Field: "role", Before: u.Role, After: body.Role}})
	}
	return c.JSON(fiber.Map{"success": true})
}

// Disable handles POST /users/:id/disable; Enable handles POST /users/:id/enable.
func (h *UsersHandler) Disable(c *fiber.Ctx) error { return h.setDisabled(c, true) }
func (h *UsersHandler) Enable(c *fiber.Ctx) error  { return h.setDisabled(c, false) }

func (h *UsersHandler) setDisabled(c *fiber.Ctx, disabled bool) error {
	u, err := h.target(c)
	if u == nil {
		return err
	}
	if err := h.repo.SetDisabled(u.ID, disabled, time.Now()); err != nil {
		return h.writeError(c, err)
	}
	action := "user.enable"
	if disabled {
		action = "user.disable"
	}
	h.record(c, action, u, nil)
	return c.JSON(fiber.Map{"success": true})
}

// Delete handles DELETE /users/:id (soft delete; also cancels an open invite).
func (h *UsersHandler) Delete(c *fiber.Ctx) error {
	u, err := h.target(c)
	if u == nil {
		return err
	}
	if err := h.repo.SoftDelete(u.ID, time.Now()); err != nil {
		return h.writeError(c, err)
	}
	action := "user.delete"
	if u.Status == models.UserInvited {
		action = "user.invite.cancel"
	}
	h.record(c, action, u, nil)
	return c.JSON(fiber.Map{"success": true})
}

// Link handles POST /users/:id/link: a fresh invite link for someone who has not joined yet,
// otherwise a 24-hour password reset link. Either replaces the user's earlier open link.
func (h *UsersHandler) Link(c *fiber.Ctx) error {
	u, err := h.target(c)
	if u == nil {
		return err
	}
	if u.DisabledAt != nil {
		return fail(c, fiber.StatusConflict, "USER_DISABLED", "Enable the user first")
	}
	purpose := database.LinkReset
	if u.Status == models.UserInvited {
		purpose = database.LinkInvite
	}
	token, expires, err := h.repo.CreateLink(u.ID, purpose, time.Now())
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	h.record(c, "user.link."+purpose, u, nil)
	return c.JSON(fiber.Map{"success": true, "data": linkResponse(purpose, token, expires)})
}
