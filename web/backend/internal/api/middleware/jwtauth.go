package middleware

import (
	"regexp"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/clientip"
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
// A Bearer value starting with "eu_" is an API token instead (see apiTokenAuth).
// On success, stores claims in c.Locals("claims") and the user in c.Locals("user"); for an API
// token also the token in c.Locals("apiToken"). Records name the actor "토큰 <Name>" when
// apiToken is set, else the user's name.
func JWTAuth() fiber.Handler {
	return func(c *fiber.Ctx) error {
		var tokenStr string

		// Priority 1: Authorization header
		auth := c.Get("Authorization")
		if strings.HasPrefix(auth, "Bearer ") {
			tokenStr = auth[7:]
		}
		if strings.HasPrefix(tokenStr, database.APITokenPrefix) {
			return apiTokenAuth(c, tokenStr)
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

// apiTokenAuth accepts an API token (Authorization header only). It must be live, unexpired, and
// its creator still active: disabling or deleting a user also revokes their tokens, this is the
// second lock. The token acts for its creator with at most the creator's current role, so a write
// token made by an admin who is later demoted only reads. RoleGuard applies the scope.
func apiTokenAuth(c *fiber.Ctx, raw string) error {
	now := time.Now()
	repo := database.NewAPITokenRepository()
	tok, err := repo.FindByToken(raw)
	if err == nil && (tok.RevokedAt != nil || tok.Expired(now)) {
		// A known but dead token is worth a line in the audit log (a script still using it, or a
		// leaked one being tried). Unknown values are not: nothing ties them to a name.
		if tok.RevokedAt == nil {
			_ = repo.RecordExpired(now)
		}
		repo.RecordRejected(tok, clientip.Of(c), now)
	}
	if err != nil || tok.RevokedAt != nil || tok.Expired(now) {
		return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "API token is unknown, expired or revoked")
	}
	user, err := database.NewUserRepository().FindByID(tok.CreatedBy)
	if err != nil || user.DeletedAt != nil || user.DisabledAt != nil {
		return deny(c, fiber.StatusUnauthorized, "UNAUTHORIZED", "API token is unknown, expired or revoked")
	}
	_ = repo.Touch(tok, clientip.Of(c), now) // a failed stamp must not fail the request

	role := models.RoleViewer
	if tok.Scope == models.TokenScopeWrite && user.Role == models.RoleAdmin {
		role = models.RoleAdmin
	}
	c.Locals("claims", &crypto.UserClaims{UserID: user.ID, Username: "토큰 " + tok.Name, Role: role})
	c.Locals("user", user)    // the creator, so role checks keep working
	c.Locals("apiToken", tok) // *models.APIToken
	return c.Next()
}

// Viewer write exceptions: the only non-GET calls a viewer may make. Keep this list short; every
// entry is a write the approved role table grants to viewers. Captured-body views need no entry:
// GET /traces/:id returns the body and records the view server-side.
var viewerWrites = []struct {
	method string
	path   *regexp.Regexp
}{
	{fiber.MethodPost, regexp.MustCompile(`^/auth/password$`)},         // own password change
	{fiber.MethodPost, regexp.MustCompile(`^/incidents/[^/]+/ack$`)},   // incident acknowledgement (team feature 4)
	{fiber.MethodDelete, regexp.MustCompile(`^/incidents/[^/]+/ack$`)}, // withdraw own acknowledgement
}

// Admin-only reads: user management, API tokens, the audit trail, and secrets a viewer must not copy.
var adminReads = regexp.MustCompile(`^/(users|audit|api-tokens)(/|$)|^/agents/[^/]+/key$`)

// No API token reaches these, whatever its scope: a token must not manage accounts, mint or see
// tokens, read the audit trail, or touch sessions and passwords.
var tokenDenied = regexp.MustCompile(`^/(users|audit|api-tokens|auth)(/|$)`)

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

		if tok, ok := c.Locals("apiToken").(*models.APIToken); ok {
			return tokenGuard(c, tok, user, path, method)
		}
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

// tokenGuard is RoleGuard for API tokens. A write token made by a current admin may do what an
// admin may, minus tokenDenied; anything else reads only, like a viewer without its exceptions.
func tokenGuard(c *fiber.Ctx, tok *models.APIToken, user *models.User, path, method string) error {
	if tokenDenied.MatchString(path) {
		return deny(c, fiber.StatusForbidden, "TOKEN_FORBIDDEN", "API tokens cannot manage users, tokens, the audit log or sessions")
	}
	if tok.Scope == models.TokenScopeWrite && user.Role == models.RoleAdmin {
		return c.Next()
	}
	if adminReads.MatchString(path) {
		return deny(c, fiber.StatusForbidden, "FORBIDDEN", "admin role required")
	}
	if method == fiber.MethodGet || method == fiber.MethodHead {
		return c.Next()
	}
	return deny(c, fiber.StatusForbidden, "READ_ONLY_TOKEN", "This API token can only read")
}
