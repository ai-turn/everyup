package handlers

import (
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"

	"github.com/aiturn/everyup/internal/models"
)

// A token request is acknowledged as "토큰 <name>" with no user ID (so only an admin can withdraw
// it), even though its creator is in c.Locals("user"); a person is named by display name.
func TestRequestActor(t *testing.T) {
	type apiToken struct{ Name string } // stands in for the API token feature's model
	cases := []struct {
		token    *apiToken
		user     *models.User
		wantName string
		wantID   bool
	}{
		{nil, &models.User{ID: 7, Username: "kim@example.com", Name: "김민준"}, "김민준", true},
		{nil, &models.User{ID: 7, Username: "kim@example.com"}, "kim@example.com", true},
		{&apiToken{Name: "ci-deploy"}, &models.User{ID: 7, Name: "김민준"}, "토큰 ci-deploy", false},
	}
	for _, tc := range cases {
		app := fiber.New()
		var name string
		var id *int64
		app.Get("/", func(c *fiber.Ctx) error {
			if tc.token != nil {
				c.Locals("apiToken", tc.token)
			}
			c.Locals("user", tc.user)
			name, id = requestActor(c)
			return nil
		})
		if _, err := app.Test(httptest.NewRequest("GET", "/", nil)); err != nil {
			t.Fatal(err)
		}
		if name != tc.wantName || (id != nil) != tc.wantID {
			t.Errorf("actor = %q, id=%v; want %q, id=%v", name, id, tc.wantName, tc.wantID)
		}
	}
}
