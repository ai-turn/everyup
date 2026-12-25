package database

import (
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// Another process (the backup command) may hold the database for a moment: a write waits for it.
func TestWriteWaitsForAnotherProcess(t *testing.T) {
	path := filepath.Join(t.TempDir(), "busy.db")
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	defer Close()
	other, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	other.SetMaxOpenConns(1)
	if _, err := other.Exec(`BEGIN IMMEDIATE`); err != nil {
		t.Fatal(err)
	}
	released := make(chan error, 1)
	time.AfterFunc(300*time.Millisecond, func() { _, err := other.Exec(`COMMIT`); released <- err })
	if _, err := DB.Exec(`INSERT INTO app_settings (key, value) VALUES ('busy-test', '1')`); err != nil {
		t.Errorf("write while locked: %v", err)
	}
	if err := <-released; err != nil {
		t.Fatal(err)
	}
}
