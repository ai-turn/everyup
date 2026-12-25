package middleware

import (
	"bytes"
	"log"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func TestRecoveryLogsCauseAndHidesStackInProduction(t *testing.T) {
	// The passed mode decides; the environment variable must not.
	for _, tc := range []struct {
		mode, env string
		stack     bool
	}{{"production", "", false}, {"production", "development", false}, {"development", "production", true}} {
		t.Run(tc.mode+"/env="+tc.env, func(t *testing.T) {
			t.Setenv("EVERYUP_SERVER_MODE", tc.env)
			var out bytes.Buffer
			previous := log.Writer()
			log.SetOutput(&out)
			defer log.SetOutput(previous)

			app := fiber.New()
			app.Use(Recovery(tc.mode))
			app.Get("/push/:token", func(*fiber.Ctx) error {
				var missing map[string]int
				missing["x"] = 1
				return nil
			})
			resp, err := app.Test(httptest.NewRequest("GET", "/push/private-token", nil), -1) // no time limit: a busy machine took over the default second
			if err != nil {
				t.Fatal(err)
			}
			if resp.StatusCode != fiber.StatusInternalServerError {
				t.Errorf("status = %d, want 500", resp.StatusCode)
			}

			logged := out.String()
			first, _, _ := strings.Cut(logged, "\n")
			for _, want := range []string{"assignment to entry in nil map", "recovery_test.go:", `GET "/push/***"`} {
				if !strings.Contains(first, want) {
					t.Errorf("first line %q lacks %q", first, want)
				}
			}
			if got := strings.Contains(logged, "goroutine "); got != tc.stack {
				t.Errorf("stack trace logged = %v, want %v", got, tc.stack)
			}
			if !tc.stack && strings.Count(logged, "\n") != 1 {
				t.Errorf("want one line, got:\n%s", logged)
			}
		})
	}
}
