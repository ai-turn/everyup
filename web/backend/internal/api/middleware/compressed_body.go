package middleware

import (
	"strings"

	"github.com/gofiber/fiber/v2"
)

// RefuseCompressedBodies answers 415 to a compressed request body outside the given path. Fiber
// decompresses such a body without a limit wherever a handler reads it, sign-in included, so a 300 KB
// request could take a gigabyte. Only OTLP senders compress; their handler limits the size itself.
func RefuseCompressedBodies(except string) fiber.Handler {
	return func(c *fiber.Ctx) error {
		encoding := c.Get(fiber.HeaderContentEncoding)
		if encoding == "" || strings.EqualFold(encoding, "identity") || strings.HasPrefix(c.Path(), except) {
			return c.Next()
		}
		return c.Status(fiber.StatusUnsupportedMediaType).JSON(fiber.Map{
			"success": false,
			"error":   fiber.Map{"code": "UNSUPPORTED_ENCODING", "message": "Compressed request bodies are not accepted here"},
		})
	}
}
