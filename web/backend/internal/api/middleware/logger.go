package middleware

import (
	"regexp"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/logger"
)

// Logger returns logger middleware configuration
func Logger() fiber.Handler {
	return logger.New(logger.Config{
		Format:     "${time} | ${status} | ${latency} | ${method} ${safePath}\n",
		TimeFormat: time.RFC3339,
		TimeZone:   "Local",
		CustomTags: map[string]logger.LogFunc{
			"safePath": func(output logger.Buffer, c *fiber.Ctx, _ *logger.Data, _ string) (int, error) {
				return output.WriteString(RedactPath(c.Path()))
			},
		},
	})
}

// pushTokenPath matches the secret segment of a heartbeat URL.
var pushTokenPath = regexp.MustCompile(`(/push/)[^/]+`)

// RedactPath hides credentials that travel in a URL path, so access logs never hold them.
func RedactPath(path string) string {
	return pushTokenPath.ReplaceAllString(path, "${1}***")
}
