package handlers

import (
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/clientip"
	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
	"golang.org/x/crypto/bcrypt"
)

const minPasswordLength = 8

// maxPasswordBytes is as much as bcrypt takes: 72 letters, or 24 Hangul syllables.
const maxPasswordBytes = 72

// setAuthCookie sets a secure httpOnly JWT cookie on the response.
func setAuthCookie(c *fiber.Ctx, token string) {
	c.Cookie(&fiber.Cookie{
		Name:     "jwt_token",
		Value:    token,
		HTTPOnly: true,
		Secure:   c.Protocol() == "https",
		SameSite: "Lax",
		Path:     "/",
		MaxAge:   int((7 * 24 * time.Hour).Seconds()),
	})
}

// clearAuthCookie clears the JWT cookie.
func clearAuthCookie(c *fiber.Ctx) {
	c.Cookie(&fiber.Cookie{
		Name:     "jwt_token",
		Value:    "",
		HTTPOnly: true,
		Secure:   c.Protocol() == "https",
		SameSite: "Lax",
		Path:     "/",
		MaxAge:   -1,
	})
}

func fail(c *fiber.Ctx, status int, code, message string) error {
	return c.Status(status).JSON(fiber.Map{
		"success": false,
		"error":   fiber.Map{"code": code, "message": message},
	})
}

// sessionData is what login, setup and /auth/me return about the signed-in user.
func sessionData(u *models.User) fiber.Map {
	return fiber.Map{
		"user_id":              u.ID,
		"username":             u.Username,
		"name":                 u.Name,
		"role":                 u.Role,
		"must_change_password": u.MustChangePassword,
	}
}

// startSession signs a JWT bound to the user's current token_version and sets the cookie.
func startSession(c *fiber.Ctx, u *models.User) error {
	token, err := crypto.SignToken(crypto.UserClaims{
		UserID:       u.ID,
		Username:     u.Username,
		Role:         u.Role,
		TokenVersion: u.TokenVersion,
	})
	if err != nil {
		return fail(c, fiber.StatusInternalServerError, "TOKEN_ERROR", "failed to sign token")
	}
	setAuthCookie(c, token)
	return c.JSON(fiber.Map{"success": true, "data": sessionData(u)})
}

// hashPassword enforces the length rule. On "" the error response is already written; return its error.
func hashPassword(c *fiber.Ctx, password string) (string, error) {
	if len(password) < minPasswordLength {
		return "", fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "password must be at least 8 characters")
	}
	if len(password) > maxPasswordBytes {
		return "", fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "password must be at most 72 bytes")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", fail(c, fiber.StatusInternalServerError, "HASH_ERROR", "failed to hash password")
	}
	return string(hash), nil
}

// recordAuth records a sign-in event. These routes are public, so the actor is passed in: the user
// once they are known, otherwise the identifier that was typed (never the password). Best effort:
// a failed write never blocks login.
func recordAuth(c *fiber.Ctx, actor models.Actor, action string, target *models.User, meta map[string]any) {
	e := &models.AuditEvent{
		ActorKind: actor.Kind, UserID: actor.UserID, Username: actor.Name, IP: clientip.Of(c),
		Kind: models.AuditAuth, Action: action,
	}
	if target != nil {
		e.Target, e.TargetID = displayName(target), strconv.FormatInt(target.ID, 10)
	}
	if meta != nil {
		b, _ := json.Marshal(meta)
		e.Metadata = string(b)
	}
	c.Locals(auditedLocal, true)
	_ = database.NewAuditRepository().Create(e)
}

func userActor(u *models.User) models.Actor {
	return models.Actor{Kind: models.ActorUser, UserID: u.ID, Name: displayName(u)}
}

// typedActor is whoever typed this login ID; it is not proof of who they are.
func typedActor(identifier string) models.Actor {
	if r := []rune(identifier); len(r) > 100 {
		identifier = string(r[:100])
	}
	return models.Actor{Kind: models.ActorAnonymous, Name: identifier}
}

// AuthHandler handles authentication endpoints.
type AuthHandler struct{}

func NewAuthHandler() *AuthHandler { return &AuthHandler{} }

// SetupStatus reports whether the first-run setup has been completed.
// GET /auth/setup/status  (public)
func (h *AuthHandler) SetupStatus(c *fiber.Ctx) error {
	repo := database.NewUserRepository()
	count, err := repo.Count()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{
		"success": true,
		"data":    fiber.Map{"needs_setup": count == 0},
	})
}

// Setup creates the first admin account.
// POST /auth/setup  (public, but rejected if a user already exists)
func (h *AuthHandler) Setup(c *fiber.Ctx) error {
	repo := database.NewUserRepository()

	count, err := repo.Count()
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if count > 0 {
		return fail(c, fiber.StatusForbidden, "ALREADY_SETUP", "Setup has already been completed")
	}

	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.BodyParser(&body); err != nil || body.Username == "" || body.Password == "" {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "username and password are required")
	}
	hash, err := hashPassword(c, body.Password)
	if hash == "" {
		return err
	}

	user, err := repo.Create(body.Username, hash, models.RoleAdmin)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAuth(c, userActor(user), "auth.setup", user, nil)
	return startSession(c, user)
}

// Login authenticates a user and returns a JWT.
// POST /auth/login  (public)
// Ten wrong passwords in a row lock the account for 15 minutes (on top of the per-IP limiter);
// a locked account is refused before the password is checked.
func (h *AuthHandler) Login(c *fiber.Ctx) error {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.BodyParser(&body); err != nil || body.Username == "" || body.Password == "" {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "username and password are required")
	}

	repo := database.NewUserRepository()
	user, err := repo.FindByUsername(body.Username)
	if err == sql.ErrNoRows {
		// Kept on purpose (owner's decision): attempts on IDs that do not exist show who is guessing.
		recordAuth(c, typedActor(body.Username), "auth.login.failed", nil, map[string]any{"reason": "unknown_account"})
		return fail(c, fiber.StatusUnauthorized, "INVALID_CREDENTIALS", "Invalid username or password")
	}
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}

	now := time.Now()
	if user.LockedUntil != nil && now.Before(*user.LockedUntil) {
		recordAuth(c, typedActor(body.Username), "auth.login.failed", user, map[string]any{"reason": "locked"})
		return fail(c, fiber.StatusTooManyRequests, "ACCOUNT_LOCKED", "Too many failed attempts. Try again in 15 minutes.")
	}

	if user.PasswordHash == "" || bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(body.Password)) != nil {
		locked, err := repo.RecordLoginFailure(user.ID, now)
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		recordAuth(c, typedActor(body.Username), "auth.login.failed", user, map[string]any{"reason": "password", "attempt": user.FailedLogins + 1})
		if locked {
			recordAuth(c, typedActor(body.Username), "auth.login.locked", user, map[string]any{"minutes": int(database.LockDuration.Minutes())})
		}
		return fail(c, fiber.StatusUnauthorized, "INVALID_CREDENTIALS", "Invalid username or password")
	}

	// Checked after the password so a wrong guess cannot tell a disabled account from a missing one.
	if user.DisabledAt != nil {
		recordAuth(c, typedActor(body.Username), "auth.login.failed", user, map[string]any{"reason": "disabled"})
		return fail(c, fiber.StatusForbidden, "ACCOUNT_DISABLED", "This account is disabled")
	}

	if err := repo.RecordLoginSuccess(user.ID, now); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAuth(c, userActor(user), "auth.login", nil, nil)
	return startSession(c, user)
}

// Logout clears the JWT cookie.
// POST /auth/logout  (public)
func (h *AuthHandler) Logout(c *fiber.Ctx) error {
	clearAuthCookie(c)
	return c.JSON(fiber.Map{"success": true})
}

// Verify confirms the JWT is valid.
// GET /auth/verify  (protected)
func (h *AuthHandler) Verify(c *fiber.Ctx) error {
	return c.JSON(fiber.Map{"success": true})
}

// Me returns the signed-in user as stored now (role changes show up without a new login).
// A viewer also gets the admin names, so the UI can say whom to ask.
// GET /auth/me  (protected)
func (h *AuthHandler) Me(c *fiber.Ctx) error {
	user := c.Locals("user").(*models.User)
	data := sessionData(user)
	if user.Role != models.RoleAdmin {
		names, err := database.NewUserRepository().AdminNames()
		if err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
		data["admins"] = names
	}
	return c.JSON(fiber.Map{"success": true, "data": data})
}

// ChangePassword changes the caller's own password. Allowed for every role (RoleGuard exception)
// and the only write a temporary-password account may make. logout_others ends every other
// session; this one gets a fresh cookie.
// POST /auth/password  (protected)
func (h *AuthHandler) ChangePassword(c *fiber.Ctx) error {
	user := c.Locals("user").(*models.User)
	var body struct {
		Current      string `json:"current_password"`
		New          string `json:"new_password"`
		LogoutOthers bool   `json:"logout_others"`
	}
	if err := c.BodyParser(&body); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid body")
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(body.Current)) != nil {
		return fail(c, fiber.StatusBadRequest, "WRONG_PASSWORD", "current password is wrong")
	}
	if body.New == body.Current {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "new password must differ from the current one")
	}
	hash, err := hashPassword(c, body.New)
	if hash == "" {
		return err
	}
	repo := database.NewUserRepository()
	if err := repo.SetPassword(user.ID, hash, false, body.LogoutOthers); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAuth(c, userActor(user), "auth.password.change", nil, map[string]any{"logoutOthers": body.LogoutOthers})
	fresh, err := repo.FindByID(user.ID)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return startSession(c, fresh)
}

// linkPurpose maps the public route to the stored link purpose.
func linkPurpose(c *fiber.Ctx) string {
	if strings.Contains(c.Path(), "/auth/reset-link/") {
		return database.LinkReset
	}
	return database.LinkInvite
}

// LinkInfo tells the public invite / reset page whom the link is for.
// GET /auth/invite/:token, GET /auth/reset-link/:token  (public, rate-limited)
func (h *AuthHandler) LinkInfo(c *fiber.Ctx) error {
	_, user, err := database.NewUserRepository().FindLink(c.Params("token"), linkPurpose(c), time.Now())
	if err != nil {
		return fail(c, fiber.StatusNotFound, "LINK_INVALID", "This link has expired or was already used")
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{
		"name": user.Name, "username": user.Username, "role": user.Role,
	}})
}

// AcceptLink sets the password through an invite or reset link and signs the user in.
// Invites may also set the display name. A reset ends every earlier session of that user.
// POST /auth/invite/:token, POST /auth/reset-link/:token  (public, rate-limited)
func (h *AuthHandler) AcceptLink(c *fiber.Ctx) error {
	purpose := linkPurpose(c)
	var body struct {
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if err := c.BodyParser(&body); err != nil {
		return fail(c, fiber.StatusBadRequest, ErrCodeInvalidInput, "invalid body")
	}
	repo := database.NewUserRepository()
	now := time.Now()
	linkID, user, err := repo.FindLink(c.Params("token"), purpose, now)
	if err != nil {
		return fail(c, fiber.StatusNotFound, "LINK_INVALID", "This link has expired or was already used")
	}
	hash, err := hashPassword(c, body.Password)
	if hash == "" {
		return err
	}
	if ok, err := repo.UseLink(linkID, now); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	} else if !ok {
		return fail(c, fiber.StatusNotFound, "LINK_INVALID", "This link has expired or was already used")
	}
	if name := strings.TrimSpace(body.Name); purpose == database.LinkInvite && name != "" {
		if err := repo.SetName(user.ID, name); err != nil {
			return internalError(c, ErrCodeDatabase, err)
		}
	}
	if err := repo.SetPassword(user.ID, hash, false, purpose == database.LinkReset); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	if err := repo.RecordLoginSuccess(user.ID, now); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	recordAuth(c, userActor(user), "auth."+purpose+".accept", nil, nil)
	fresh, err := repo.FindByID(user.ID)
	if err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}
	return startSession(c, fresh)
}

// Reset deletes all users and rotates the JWT secret, returning the app to first-run state.
// POST /auth/reset  (protected, admin only through RoleGuard)
func (h *AuthHandler) Reset(c *fiber.Ctx) error {
	// Recorded first: the actor's row is about to go. The audit log itself is kept.
	recordAudit(c, models.AuditSettings, "auth.reset", "", "", nil)
	repo := database.NewUserRepository()
	if err := repo.DeleteAll(); err != nil {
		return internalError(c, ErrCodeDatabase, err)
	}

	if err := crypto.RotateSecret(database.DB); err != nil {
		return internalError(c, "SECRET_ERROR", err)
	}

	// Clear the caller's JWT cookie — the rotated secret invalidates all tokens,
	// but the stale cookie would cause repeated 401s until it expires.
	clearAuthCookie(c)

	return c.JSON(fiber.Map{"success": true})
}
