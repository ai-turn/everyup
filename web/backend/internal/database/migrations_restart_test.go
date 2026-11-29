package database

import (
	"path/filepath"
	"testing"
)

// Every start runs every migration again on the same file. v1.0.0 failed the second start in
// migrateV55; in-memory tests never start twice.
func TestSecondStartRunsMigrationsAgain(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	for start := 1; start <= 2; start++ {
		if err := Connect(path); err != nil {
			t.Fatalf("start %d: %v", start, err)
		}
		if err := Close(); err != nil {
			t.Fatal(err)
		}
	}
}
