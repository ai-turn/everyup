package handlers

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/aiturn/everyup/internal/database"
	"github.com/gofiber/fiber/v2"
)

// A search that ran out of time has a code of its own, so that the screen can say what helps.
func TestQueryTooLongHasItsOwnCode(t *testing.T) {
	app := fiber.New()
	app.Get("/", func(c *fiber.Ctx) error {
		return internalError(c, ErrCodeDatabase, fmt.Errorf("logs: %w", database.ErrQueryTooLong))
	})
	resp, err := app.Test(httptest.NewRequest("GET", "/", nil))
	if err != nil {
		t.Fatal(err)
	}
	var body struct {
		Success bool
		Error   struct{ Code string }
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil || resp.StatusCode != fiber.StatusServiceUnavailable || body.Success || body.Error.Code != "QUERY_TOO_LONG" {
		t.Errorf("%d %+v %v", resp.StatusCode, body, err)
	}
}
