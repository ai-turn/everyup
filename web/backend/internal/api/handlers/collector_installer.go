package handlers

import (
	_ "embed"

	"github.com/gofiber/fiber/v2"
)

//go:embed collector_install.sh
var collectorInstallScript string

// CollectorInstallScript serves the secret-free installer for servers without Docker. The API key
// reaches the script on standard input, in front of it (see the usage line at its top).
func CollectorInstallScript(c *fiber.Ctx) error {
	c.Set(fiber.HeaderContentType, "text/x-shellscript; charset=utf-8")
	c.Set(fiber.HeaderCacheControl, "public, max-age=300")
	return c.SendString(collectorInstallScript)
}
