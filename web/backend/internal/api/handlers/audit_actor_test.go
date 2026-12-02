package handlers

import (
	"net/http/httptest"
	"testing"

	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

// Token auth (team feature 2) puts the token's owner in Locals("user") and the token in
// Locals("apiToken"). The log names the token, and a token never reads the log even when its
// owner is an admin.
func TestAuditActorAndAdminSession(t *testing.T) {
	type token struct{ Name string }
	admin := &models.User{ID: 7, Username: "kim@acme.dev", Name: "김민준", Role: models.RoleAdmin}
	cases := []struct {
		name      string
		user      *models.User
		apiToken  any
		wantActor models.Actor
		wantAdmin bool
	}{
		{"signed-in admin", admin, nil, models.Actor{Kind: models.ActorUser, UserID: 7, Name: "김민준"}, true},
		{"admin's token", admin, &token{Name: "ci-deploy"}, models.Actor{Kind: models.ActorToken, UserID: 7, Name: "ci-deploy"}, false},
		{"viewer", &models.User{ID: 8, Username: "park", Role: models.RoleViewer}, nil, models.Actor{Kind: models.ActorUser, UserID: 8, Name: "park"}, false},
		{"nobody", nil, nil, models.Actor{Kind: models.ActorSystem}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app := fiber.New()
			var got models.Actor
			var isAdmin bool
			app.Get("/", func(c *fiber.Ctx) error {
				if tc.user != nil {
					c.Locals("user", tc.user)
				}
				if tc.apiToken != nil {
					c.Locals("apiToken", tc.apiToken)
				}
				got, isAdmin = actorOf(c), adminSession(c)
				return nil
			})
			if _, err := app.Test(httptest.NewRequest("GET", "/", nil)); err != nil {
				t.Fatal(err)
			}
			got.IP = ""
			if got != tc.wantActor || isAdmin != tc.wantAdmin {
				t.Fatalf("actor=%+v admin=%v, want %+v %v", got, isAdmin, tc.wantActor, tc.wantAdmin)
			}
		})
	}
}

func TestAuditDiff(t *testing.T) {
	type rule struct {
		ID        string            `json:"id"`
		Name      string            `json:"name"`
		Threshold float64           `json:"threshold"`
		Headers   map[string]string `json:"headers"`
		Config    string            `json:"config"`
		LastSeen  string            `json:"lastSeenAt"`
	}
	before := rule{ID: "1", Name: "p95", Threshold: 800, Headers: map[string]string{"Authorization": "a"}, Config: `{"a":1,"b":2}`, LastSeen: "x"}
	after := rule{ID: "2", Name: "p95", Threshold: 500, Headers: map[string]string{"Authorization": "b"}, Config: `{"b":2,"a":1}`, LastSeen: "y"}
	got := auditDiff(before, after)
	if len(got) != 2 || got[0].Field != "headers" || got[0].After != secretValue || got[0].Before != nil ||
		got[1].Field != "threshold" || got[1].Before != float64(800) || got[1].After != float64(500) {
		t.Fatalf("diff = %+v", got)
	}
}
