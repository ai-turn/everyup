package database

import "testing"

// A v1.5.0 database has status pages and maintenance_windows.show_on_status_page. migrateV76 drops
// them, keeps the maintenance windows, and a rerun (every start) is a no-op.
func TestMigrateV76DropsStatusPages(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	for _, stmt := range []string{
		`ALTER TABLE maintenance_windows ADD COLUMN show_on_status_page INTEGER NOT NULL DEFAULT 1`,
		`CREATE TABLE status_pages (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL)`,
		`CREATE TABLE status_page_entries (id INTEGER PRIMARY KEY AUTOINCREMENT,
			page_id INTEGER NOT NULL REFERENCES status_pages(id) ON DELETE CASCADE, position INTEGER NOT NULL,
			service_id TEXT REFERENCES services(id) ON DELETE CASCADE, name TEXT NOT NULL)`,
		`CREATE INDEX idx_status_page_entries_page ON status_page_entries(page_id, position)`,
		`INSERT INTO status_pages (slug, name) VALUES ('acme', 'Acme')`,
		`INSERT INTO status_page_entries (page_id, position, name) VALUES (1, 0, '결제')`,
		`INSERT INTO maintenance_windows (id, name, repeat, created_at, updated_at) VALUES ('w1', '점검', 'once', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
	} {
		if _, err := DB.Exec(stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	for run := 1; run <= 2; run++ {
		if err := migrateV76(); err != nil {
			t.Fatalf("run %d: %v", run, err)
		}
	}
	var left int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name LIKE '%status_page%'`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("status page schema left: %d %v", left, err)
	}
	if err := DB.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('maintenance_windows') WHERE name = 'show_on_status_page'`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("show_on_status_page left: %d %v", left, err)
	}
	if w, err := NewMaintenanceRepository().Get("w1"); err != nil || w == nil || w.Name != "점검" {
		t.Fatalf("maintenance window: %+v %v", w, err)
	}
}
