package database

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
)

// v62Tables are the tables that had a project_id column.
var v62Tables = []string{"agents", "services", "hosts", "servers", "observed_services"}

// setupV62 turns a freshly migrated database back into a v1.0.0 one (migrateV61 reached): the
// projects table with its rows kept, project_id on five tables with their indexes, and servers and
// observed_services with their real v1.0.0 definitions, foreign key on project_id included. Then it
// seeds a Docker server, a direct server with targets, and the rows that cascade from them.
func setupV62(t *testing.T) {
	t.Helper()
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	for _, statement := range []string{
		`PRAGMA foreign_keys = OFF`,
		`DROP TABLE observed_services`,
		`DROP TABLE servers`,
		`CREATE TABLE projects (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			created_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL
		)`,
		`CREATE UNIQUE INDEX idx_projects_name ON projects(name)`,
		`CREATE TABLE servers (
			id          TEXT PRIMARY KEY,
			name        TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
			created_at  DATETIME NOT NULL,
			updated_at  DATETIME NOT NULL
		)`,
		`CREATE UNIQUE INDEX idx_servers_name ON servers(lower(trim(name)))`,
		`CREATE TABLE observed_services (
			id         TEXT PRIMARY KEY,
			name       TEXT NOT NULL,
			project_id TEXT,
			created_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL, server_id TEXT REFERENCES servers(id),
			FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
		)`,
		`CREATE INDEX idx_observed_services_project ON observed_services(project_id)`,
		`ALTER TABLE agents ADD COLUMN project_id TEXT`,
		`ALTER TABLE services ADD COLUMN project_id TEXT`,
		`ALTER TABLE hosts ADD COLUMN project_id TEXT`,
		`CREATE INDEX idx_agents_project_id ON agents(project_id)`,
		`CREATE INDEX idx_services_project_id ON services(project_id)`,
		`CREATE INDEX idx_hosts_project ON hosts(project_id)`,
		`PRAGMA foreign_keys = ON`,

		`INSERT INTO projects (id, name, created_at, updated_at) VALUES ('P', 'Prod', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
		`INSERT INTO servers (id, name, description, created_at, updated_at) VALUES
			('srv-web', 'web', 'front door', '2026-01-01 00:00:00', '2026-01-02 00:00:00'),
			('agent_a', 'docker-host', '', '2026-01-03 00:00:00', '2026-01-03 00:00:00')`,
		v59Agent("agent_a", "docker-host", "active", "2026-01-03 00:00:00"),
		`UPDATE agents SET server_id = 'agent_a'`,
		`INSERT INTO observed_services (id, name, server_id, created_at, updated_at) VALUES
			('o1', 'orders', 'srv-web', '2026-01-04 00:00:00', '2026-01-04 00:00:00')`,
		`INSERT INTO direct_telemetry_connections (observed_service_id, api_key_hash, api_key_masked, signals, created_at, updated_at)
			VALUES ('o1', 'hash-o1', 'evup_****o1', '["traces"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
		`INSERT INTO same_host_dismissals (docker_server_id, server_id, created_at) VALUES ('agent_a', 'srv-web', CURRENT_TIMESTAMP)`,
		`INSERT INTO services (id, name, type, server_id) VALUES ('m1', 'site', 'http', 'srv-web')`,
		`INSERT INTO hosts (id, name, collector_type, server_id) VALUES ('h1', 'web-host', 'otel-collector', 'srv-web')`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			t.Fatalf("seed: %v\n%s", err, statement)
		}
	}
	for _, table := range v62Tables {
		if !v62HasProjectID(t, table) {
			t.Fatalf("fixture: %s has no project_id", table)
		}
	}
}

func v62HasProjectID(t *testing.T, table string) bool {
	t.Helper()
	var has bool
	if err := DB.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name = 'project_id')`, table).Scan(&has); err != nil {
		t.Fatal(err)
	}
	return has
}

// assertNoGroupLeftovers checks the schema has nothing of groups, foreign keys are on and none is broken.
func assertNoGroupLeftovers(t *testing.T) {
	t.Helper()
	for _, table := range v62Tables {
		if v62HasProjectID(t, table) {
			t.Errorf("%s still has project_id", table)
		}
	}
	rows, err := DB.Query(`SELECT name FROM sqlite_master WHERE name LIKE '%project%' OR sql LIKE '%project_id%' OR sql LIKE '%projects%'`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		t.Errorf("%s still mentions groups", name)
	}
	rows.Close()
	var on int
	if err := DB.QueryRow(`PRAGMA foreign_keys`).Scan(&on); err != nil || on != 1 {
		t.Errorf("foreign_keys = %d (%v), want 1", on, err)
	}
	var broken bool
	if err := DB.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)`).Scan(&broken); err != nil || broken {
		t.Errorf("foreign_key_check found rows (%v)", err)
	}
}

func v62Counts(t *testing.T) map[string]int {
	t.Helper()
	counts := map[string]int{}
	for _, table := range append([]string{"direct_telemetry_connections", "same_host_dismissals"}, v62Tables...) {
		var n int
		if err := DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		counts[table] = n
	}
	return counts
}

func TestMigrateV62DropsGroupLeftoversOfAV1Database(t *testing.T) {
	setupV62(t)
	// v1.0.0 kept the projects rows; with migrateV61 reached they do not stop the start.
	if err := requireGroupsRemoved(); err != nil {
		t.Fatalf("requireGroupsRemoved on a v1.0.0 database: %v", err)
	}
	before := v62Counts(t)

	if err := migrateV62(); err != nil {
		t.Fatalf("migrateV62: %v", err)
	}
	assertNoGroupLeftovers(t)

	// Every row is still there, including the ones that cascade from the rebuilt tables.
	after := v62Counts(t)
	for table, n := range before {
		if after[table] != n {
			t.Errorf("%s rows %d -> %d", table, n, after[table])
		}
	}
	var name, description, createdAt, updatedAt string
	if err := DB.QueryRow(`SELECT name, description, created_at, updated_at FROM servers WHERE id = 'srv-web'`).
		Scan(&name, &description, &createdAt, &updatedAt); err != nil {
		t.Fatal(err)
	}
	if name != "web" || description != "front door" || createdAt != "2026-01-01T00:00:00Z" || updatedAt != "2026-01-02T00:00:00Z" {
		t.Errorf("server = %q %q %q %q, want the copied values", name, description, createdAt, updatedAt)
	}
	for table, id := range map[string]string{"observed_services": "o1", "services": "m1", "hosts": "h1", "agents": "agent_a"} {
		want := "srv-web"
		if table == "agents" {
			want = "agent_a"
		}
		var serverID sql.NullString
		if err := DB.QueryRow(`SELECT server_id FROM `+table+` WHERE id = ?`, id).Scan(&serverID); err != nil || serverID.String != want {
			t.Errorf("%s %s server_id = %v (%v), want %s", table, id, serverID, err, want)
		}
	}

	// The rebuilt tables keep their index and foreign keys.
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('x', ' WEB ', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`); serverNameError(err) != ErrServerNameTaken {
		t.Errorf("insert of a taken name = %v, want ErrServerNameTaken", err)
	}
	if _, err := DB.Exec(`UPDATE observed_services SET server_id = 'missing' WHERE id = 'o1'`); err == nil {
		t.Error("observed_services.server_id lost its foreign key")
	}
	if _, err := DB.Exec(`DELETE FROM observed_services WHERE id = 'o1'`); err != nil {
		t.Fatal(err)
	}
	var connections int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM direct_telemetry_connections`).Scan(&connections); err != nil || connections != 0 {
		t.Errorf("connections after deleting their app = %d (%v), want 0 (cascade)", connections, err)
	}

	// Startup runs it again: nothing changes.
	again := v62Counts(t)
	if err := migrateV62(); err != nil {
		t.Fatalf("migrateV62 second run: %v", err)
	}
	assertNoGroupLeftovers(t)
	for table, n := range again {
		if got := v62Counts(t)[table]; got != n {
			t.Errorf("rerun: %s rows %d -> %d", table, n, got)
		}
	}
}

// A fresh install never creates them, and migrateV62 has nothing to do.
func TestFreshDatabaseHasNoGroupLeftovers(t *testing.T) {
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	assertNoGroupLeftovers(t)
	if err := migrateV62(); err != nil {
		t.Fatalf("migrateV62 rerun: %v", err)
	}
	assertNoGroupLeftovers(t)
}

// A database with groups that never reached migrateV61 (a build before v0.9.0-legacy-ui) does not
// start; an empty projects table is no reason to stop.
func TestStartStopsOnGroupsBeforeV61(t *testing.T) {
	for _, tc := range []struct {
		name   string
		groups int
		want   error
	}{
		{"with groups", 1, ErrGroupsNotRemoved},
		{"empty", 0, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "everyup.db")
			raw, err := sql.Open("sqlite", path)
			if err != nil {
				t.Fatal(err)
			}
			statements := []string{`CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL,
				description TEXT NOT NULL DEFAULT '', created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)`}
			if tc.groups > 0 {
				statements = append(statements, `INSERT INTO projects (id, name, created_at, updated_at) VALUES ('P', 'Prod', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
			}
			for _, statement := range statements {
				if _, err := raw.Exec(statement); err != nil {
					t.Fatal(err)
				}
			}
			raw.Close()

			err = Connect(path)
			t.Cleanup(func() { Close() })
			if !errors.Is(err, tc.want) || (tc.want == nil && err != nil) {
				t.Fatalf("Connect = %v, want %v", err, tc.want)
			}
			if tc.want == nil {
				assertNoGroupLeftovers(t)
				var projects bool
				if err := DB.QueryRow(`SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name = 'projects')`).Scan(&projects); err != nil || projects {
					t.Errorf("projects table still there (%v)", err)
				}
			}
		})
	}
}
