package handlers

import (
	_ "embed"

	"github.com/gofiber/fiber/v2"
)

var (
	//go:embed collector_install.sh
	collectorInstallScript string
	//go:embed collector_install.ps1
	collectorInstallPowerShell string
	//go:embed collector_versions.sh
	collectorVersionsScript string
	//go:embed collector_versions.ps1
	collectorVersionsPowerShell string
	//go:embed collector_pm2.js
	collectorPM2Script string
)

// CollectorInstallScript serves the secret-free installer for Linux servers without Docker. The API key
// reaches the script on standard input, in front of it (see the usage line at its top).
func CollectorInstallScript(c *fiber.Ctx) error {
	return sendInstaller(c, "text/x-shellscript; charset=utf-8", collectorInstallScript)
}

// CollectorInstallPowerShell serves the secret-free installer for Windows servers. Plain text, so that
// Invoke-RestMethod returns it as a string.
func CollectorInstallPowerShell(c *fiber.Ctx) error {
	return sendInstaller(c, "text/plain; charset=utf-8", collectorInstallPowerShell)
}

// CollectorVersionsScript and CollectorVersionsPowerShell serve what the installers add to a server to send
// the versions of its programs (POST /api/v1/inventory).
func CollectorVersionsScript(c *fiber.Ctx) error {
	return sendInstaller(c, "text/x-shellscript; charset=utf-8", collectorVersionsScript)
}

func CollectorVersionsPowerShell(c *fiber.Ctx) error {
	return sendInstaller(c, "text/plain; charset=utf-8", collectorVersionsPowerShell)
}

// CollectorPM2Script serves the secret-free script that connects an app PM2 runs, on Linux and Windows. The
// settings, the API key among them, reach it on standard input, in front of it (see its top).
func CollectorPM2Script(c *fiber.Ctx) error {
	return sendInstaller(c, "text/plain; charset=utf-8", collectorPM2Script)
}

func sendInstaller(c *fiber.Ctx, contentType, script string) error {
	c.Set(fiber.HeaderContentType, contentType)
	c.Set(fiber.HeaderCacheControl, "public, max-age=300")
	return c.SendString(script)
}
