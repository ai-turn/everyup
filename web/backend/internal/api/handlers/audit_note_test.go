package handlers_test

import (
	"encoding/csv"
	"encoding/json"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The CSV's 보충 column says what the screen says after the sentence. auditCodes.test.ts checks
// describeAudit against the same file, so the two cannot drift apart.
func TestAuditCSV_NoteAndTokenOwner(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	raw, err := os.ReadFile("../../../../frontend/src/features/audit/auditNotes.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Action   string          `json:"action"`
		Metadata json.RawMessage `json:"metadata"`
		Note     string          `json:"note"`
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	owner, _ := createUser(t, "owner@example.com", models.RoleAdmin, "ownerpass1")
	repo := database.NewAuditRepository()
	for _, c := range cases {
		if err := repo.Create(&models.AuditEvent{ActorKind: models.ActorToken, UserID: owner, Username: "ci", Kind: models.AuditBody,
			Action: c.Action, Metadata: string(c.Metadata)}); err != nil {
			t.Fatal(err)
		}
	}
	if err := repo.Create(&models.AuditEvent{ActorKind: models.ActorUser, UserID: owner, Username: "owner", Kind: models.AuditBody, Action: "auth.logout"}); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest("GET", "/api/v1/audit/export?period=24h&kind=body", nil)
	req.Header.Set("Authorization", auth[1])
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	rows, err := csv.NewReader(resp.Body).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	// New columns go last: scripts read the old ones by position.
	if got, want := strings.Join(rows[0], ","), "\uFEFF시각,주체 유형,사용자,종류,동작,대상,대상 ID,변경,IP,Trace ID,비고,토큰을 만든 사람"; got != want {
		t.Fatalf("header = %s\nwant     %s", got, want)
	}
	rows = rows[1:]
	slices.Reverse(rows) // newest first -> the order they were written in
	for i, c := range cases {
		if r := rows[i]; r[4] != c.Action || r[10] != c.Note || r[11] != "owner@example.com" {
			t.Errorf("%s %s: note %q, owner %q; want note %q", c.Action, c.Metadata, r[10], r[11], c.Note)
		}
	}
	if last := rows[len(rows)-1]; last[11] != "" {
		t.Errorf("a person's row names a token owner: %q", last[11])
	}
}
