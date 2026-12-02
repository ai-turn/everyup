package middleware

import (
	"regexp"
	"strings"

	"github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

func deny(c *fiber.Ctx, status int, code, message string) error {
	return c.Status(status).JSON(fiber.Map{
		"success": false,
		"error":   fiber.Map{"code": code, "message": message},
	})
}

// JWTAuth validates the JWT from the Authorization header or httpOnly cookie.
// Priority: Authorization: Bearer <token> header > jwt_token cookie.
// The signature alone is not enough: the user row is read on every request, so a disabled or
// deleted account, or a session ended by a password reset (token_version), stops at once, and
// the role in the claims is replaced with the current one (a demotion applies immediately).
// On success, stores claims in c.Locals("claims") and the user in c.Locals("user").
func JWTAuth() fiber.Handler {
	return func(c *fiber.Ctx) error {
		var tokenStr string

		// Priority 1: Authorization header
		auth := c.Get("Authorization")
		if strings.HasPrefix(auth, "Bearer ") {
			tokenStr = auth[7:]
		}

		// Priority 2: httpOnly cookie
		if tokenStr == "" {
			tokenStr = c.Cookies("jwt_token")
		}

		if tokenStr == "" {
			return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "Missing or invalid authorization token")
		}

		claims, err := crypto.VerifyToken(tokenStr)
		if err != nil {
			return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "Token is expired or invalid")
		}

		// ponytail: one primary-key read per request; a handful of users makes a cache pointless.
		user, err := database.NewUserRepository().FindByID(claims.UserID)
		if err != nil || user.DeletedAt != nil || user.DisabledAt != nil || user.TokenVersion != claims.TokenVersion {
			return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "Session has ended")
		}
		claims.Role = user.Role
		claims.Username = user.Username

		c.Locals("claims", claims) // *crypto.UserClaims
		c.Locals("user", user)     // *models.User
		return c.Next()
	}
}

// Viewer write exceptions: the only non-GET calls a viewer may make. Keep this list short; every
// entry is a write the approved role table grants to viewers. Captured-body views need no entry:
// GET /traces/:id returns the body and records the view server-side.
var viewerWrites = []struct {
	method string
	path   *regexp.Regexp
}{
	{fiber.MethodPost, regexp.MustCompile(`^/auth/password$`)},            // own password change
	{fiber.MethodPost, regexp.MustCompile(`^/incidents/[^/]+/ack$`)},      // incident acknowledgement (team feature 4)
	{fiber.MethodDelete, regexp.MustCompile(`^/incidents/[^/]+/ack$`)},    // withdraw own acknowledgement
}

// Admin-only reads: user management, the audit trail, and secrets a viewer must not copy.
var adminReads = regexp.MustCompile(`^/(users|audit)(/|$)|^/agents/[^/]+/key$`)

// A temporary password allows only these until it is changed.
var passwordChangeAllowed = map[string]bool{
	"GET /auth/me": true, "GET /auth/verify": true, "POST /auth/password": true,
}

// RoleGuard enforces roles for the whole JWT group (mount it right after JWTAuth). Hiding a
// button in the UI is guidance only; this is the permission.
func RoleGuard(prefix string) fiber.Handler {
	return func(c *fiber.Ctx) error {
		user, _ := c.Locals("user").(*models.User)
		if user == nil {
			return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "Missing or invalid authorization token")
		}
		path := strings.TrimPrefix(c.Path(), prefix)
		method := c.Method()

		if user.MustChangePassword && !passwordChangeAllowed[method+" "+path] {
			return deny(c, fiber.StatusForbidden, "PASSWORD_CHANGE_REQUIRED", "Change the temporary password first")
		}
		if user.Role == models.RoleAdmin {
			return c.Next()
		}
		if adminReads.MatchString(path) {
			return deny(c, fiber.StatusForbidden, "FORBIDDEN", "admin role required")
		}
		switch method {
		case fiber.MethodGet, fiber.MethodHead, fiber.MethodOptions:
			return c.Next()
		}
		for _, w := range viewerWrites {
			if w.method == method && w.path.MatchString(path) {
				return c.Next()
			}
		}
		return deny(c, fiber.StatusForbidden, "READ_ONLY", "Read-only accounts cannot change anything")
	}
}
