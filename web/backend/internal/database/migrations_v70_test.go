package database

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// The raw error is stored beside the readable message and read back for the detail view; a rerun of
// the migration is harmless.
func TestMetricErrorDetailRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	if _, err := DB.Exec(`INSERT INTO services (id, name, type) VALUES ('mon', 'mon', 'tcp')`); err != nil {
		t.Fatal(err)
	}
	if err := migrateV70(); err != nil {
		t.Fatalf("rerun: %v", err)
	}
	repo := NewMetricRepository()
	now := time.Now()
	for _, m := range []models.Metric{
		{ServiceID: "mon", Status: models.CheckStatusFailure, ErrorMessage: "연결이 거부되었습니다", ErrorDetail: "dial tcp 10.0.0.7:443: connect: connection refused", CheckedAt: now},
		{ServiceID: "mon", Status: models.CheckStatusFailure, ErrorMessage: "HTTP 503: 서버 오류 응답입니다", CheckedAt: now.Add(-time.Minute)},
	} {
		if err := repo.Create(&m); err != nil {
			t.Fatal(err)
		}
	}
	got, err := repo.GetFailures("mon", now.Add(-time.Hour), now.Add(time.Hour), 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].ErrorDetail != "dial tcp 10.0.0.7:443: connect: connection refused" || got[1].ErrorDetail != "" {
		t.Fatalf("failures = %+v", got)
	}
}
