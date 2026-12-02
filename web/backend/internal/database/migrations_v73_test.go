package database

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Rows written before migrateV73 (body views, PR #244's sign-in rows) get a kind and still list;
// a rerun is harmless.
func TestAuditLogUpgradeKeepsOldRows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if _, err := DB.Exec(`UPDATE audit_events SET kind = ''`); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"trace.body.view", "auth.login.failed"} {
		if _, err := DB.Exec(`INSERT INTO audit_events (user_id, username, action, trace_id, metadata, created_at, kind)
			VALUES (1, 'admin', ?, '', '', ?, '')`, action, now); err != nil {
			t.Fatal(err)
		}
	}
	if err := migrateV73(); err != nil {
		t.Fatalf("rerun: %v", err)
	}
	repo := NewAuditRepository()
	for action, kind := range map[string]string{"trace.body.view": models.AuditBody, "auth.login.failed": models.AuditAuth} {
		rows, total, err := repo.List(AuditFilter{Kind: kind, Since: now.Add(-time.Hour)})
		if err != nil || total != 1 || rows[0].Action != action || rows[0].ActorKind != models.ActorUser {
			t.Fatalf("%s: rows=%+v total=%d err=%v", action, rows, total, err)
		}
	}
}
