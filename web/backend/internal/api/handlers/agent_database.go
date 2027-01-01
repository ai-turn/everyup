package handlers

import (
	_ "embed"
	"regexp"
	"strings"

	"github.com/gofiber/fiber/v2"
)

//go:embed agent_database.sh
var agentDatabaseTemplate string

// agentDatabaseScript has the functions it shares with collector_install.sh from there, so that the two
// commands make the same accounts and ask in the same words.
var agentDatabaseScript = regexp.MustCompile(`(?m)^#functions (.*)$`).ReplaceAllStringFunc(agentDatabaseTemplate, func(line string) string {
	var out []string
	for _, name := range strings.Fields(line)[1:] {
		body := shellFunction(collectorInstallScript, name)
		if body == "" {
			panic("collector_install.sh has no function " + name)
		}
		out = append(out, body)
	}
	return strings.Join(out, "\n")
})

// shellFunction returns a function that is written on one line, or ends with a line of its own.
func shellFunction(script, name string) string {
	return regexp.MustCompile(`(?m)^` + name + `\(\) \{(.* \}$|(?s:.*?)^\}$)`).FindString(script)
}

// DatabaseScript serves the command that connects a database in a container to the Docker Collector. It holds
// no secret: the administrator runs it on the server, and Web has no way to make the Collector do the same.
func DatabaseScript(c *fiber.Ctx) error {
	return sendInstaller(c, "text/x-shellscript; charset=utf-8", agentDatabaseScript)
}
