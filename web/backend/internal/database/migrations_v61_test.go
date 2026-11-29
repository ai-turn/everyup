package database

import (
	"database/sql"
	"testing"
)

// A database from before migrateV61: server names not unique overall. Rows are listed oldest
// first per name.
func setupV61(t *testing.T) {
	t.Helper()
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	beforeV61(t)
	server := func(id, name, createdAt string) string {
		return `INSERT INTO servers (id, name, created_at, updated_at) VALUES ('` + id + `', '` + name + `', '` + createdAt + `', '` + createdAt + `')`
	}
	for _, statement := range []string{
		// "api" three times: the oldest keeps it.
		server("api-1", "api", "2026-01-01 00:00:00"),
		// " (2)" is taken by a server named so, so the duplicates get " (3)" and " (4)".
		server("api-2", " API ", "2026-01-02 00:00:00"),
		server("api-3", "api", "2026-01-03 00:00:00"),
		server("api-taken", "api (2)", "2026-01-04 00:00:00"),
		// A unique name stays.
		server("web", "web", "2026-01-05 00:00:00"),
		server("db-1", "db", "2026-01-06 00:00:00"),
		server("db-2", "DB", "2026-01-07 00:00:00"),
	} {
		if _, err := DB.Exec(statement); err != nil {
			t.Fatalf("seed: %v\n%s", err, statement)
		}
	}
}

func v61Names(t *testing.T) map[string]string {
	t.Helper()
	rows, err := DB.Query(`SELECT id, name FROM servers`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	names := map[string]string{}
	for rows.Next() {
		var id, name string
		if err := rows.Scan(&id, &name); err != nil {
			t.Fatal(err)
		}
		names[id] = name
	}
	return names
}

func TestMigrateV61MakesServerNamesUniqueWithoutMerging(t *testing.T) {
	setupV61(t)
	if err := migrateV61(); err != nil {
		t.Fatalf("migrateV61: %v", err)
	}

	want := map[string]string{
		"api-1":     "api",
		"api-2":     "API (3)",
		"api-3":     "api (4)",
		"api-taken": "api (2)",
		"web":       "web",
		"db-1":      "db",
		"db-2":      "DB (2)",
	}
	got := v61Names(t)
	for id, name := range want {
		if got[id] != name {
			t.Errorf("server %s = %q, want %q", id, got[id], name)
		}
	}
	// None was merged away.
	if len(got) != len(want) {
		t.Errorf("servers = %v, want exactly %v", got, want)
	}

	// Names are unique overall now, ignoring case and surrounding spaces.
	repo := NewServerRepository()
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('x', ' WEB ', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`); serverNameError(err) != ErrServerNameTaken {
		t.Errorf("insert of a taken name = %v, want ErrServerNameTaken", err)
	}
	server, err := repo.GetByID("api-3")
	if err != nil || server == nil {
		t.Fatalf("GetByID: %v %v", server, err)
	}
	server.Name = "Web"
	if err := repo.Update(server); err != ErrServerNameTaken {
		t.Errorf("rename to a taken name = %v, want ErrServerNameTaken", err)
	}
}

// migrateV58, V59 and V61 run on every start. The second run changes nothing.
func TestMigrateV61IsIdempotent(t *testing.T) {
	setupV61(t)
	if err := migrateV61(); err != nil {
		t.Fatal(err)
	}
	first := v61Names(t)
	var updated sql.NullString
	if err := DB.QueryRow(`SELECT updated_at FROM servers WHERE id = 'api-3'`).Scan(&updated); err != nil {
		t.Fatal(err)
	}
	// The migrations that write server names run again in their order.
	for _, run := range []func() error{migrateV58, migrateV59, migrateV61} {
		if err := run(); err != nil {
			t.Fatalf("migrate again: %v", err)
		}
	}
	second := v61Names(t)
	for id, name := range first {
		if second[id] != name {
			t.Errorf("server %s renamed again: %q -> %q", id, name, second[id])
		}
	}
	var again sql.NullString
	if err := DB.QueryRow(`SELECT updated_at FROM servers WHERE id = 'api-3'`).Scan(&again); err != nil || again != updated {
		t.Errorf("updated_at changed on rerun: %v -> %v (%v)", updated, again, err)
	}
}

// A database without duplicates (a fresh install) is left as it is.
func TestMigrateV61KeepsUniqueServers(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('a', 'a', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), ('b', 'b', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`); err != nil {
		t.Fatal(err)
	}
	if err := migrateV61(); err != nil {
		t.Fatal(err)
	}
	if got := v61Names(t); got["a"] != "a" || got["b"] != "b" || len(got) != 2 {
		t.Errorf("servers = %v, want a and b unchanged", got)
	}
}
