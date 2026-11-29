package database

import (
	"context"
	"errors"
)

// ErrGroupsNotRemoved: the database has groups and never reached migrateV61, so it comes from a
// build before v0.9.0-legacy-ui. migrateV58, V59 and V61 no longer read groups and would join
// same-name targets of two groups; v1.0.0 converts the groups first (upgrade guide).
var ErrGroupsNotRemoved = errors.New("this database still has groups from a version before v0.9.0-legacy-ui: " +
	"start v1.0.0 on it once to convert them, then start this version (see the upgrade guide)")

// requireGroupsRemoved returns ErrGroupsNotRemoved for a database with groups that has not
// reached migrateV61 (idx_servers_name). An empty projects table is not a stop: nothing to convert.
func requireGroupsRemoved() error {
	var pending bool
	if err := DB.QueryRow(`SELECT
		EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'projects') AND
		NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_servers_name')`).Scan(&pending); err != nil || !pending {
		return err
	}
	var groups int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM projects`).Scan(&groups); err != nil {
		return err
	}
	if groups > 0 {
		return ErrGroupsNotRemoved
	}
	return nil
}

// v62Rebuilds are servers and observed_services without project_id. Both declared a foreign key
// on it, which DROP COLUMN refuses, so they are rebuilt.
type tableRebuild struct{ table, create, columns string }

var v62Rebuilds = []tableRebuild{
	{"servers", `CREATE TABLE servers_v62 (
		id          TEXT PRIMARY KEY,
		name        TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		created_at  DATETIME NOT NULL,
		updated_at  DATETIME NOT NULL
	)`, `id, name, description, created_at, updated_at`},
	{"observed_services", `CREATE TABLE observed_services_v62 (
		id         TEXT PRIMARY KEY,
		name       TEXT NOT NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		server_id  TEXT REFERENCES servers(id)
	)`, `id, name, created_at, updated_at, server_id`},
}

// migrateV62 drops what groups left (ADR 0013): the projects table and the project_id column of
// agents, services, hosts, servers and observed_services, with their indexes. v1.0.0 already
// ignored them. Safe on a database that never had them and on rerun.
func migrateV62() error {
	hasProjectID := func(table string) (bool, error) {
		var has bool
		err := DB.QueryRow(`SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name = 'project_id')`, table).Scan(&has)
		return has, err
	}
	for _, statement := range []string{
		`DROP INDEX IF EXISTS idx_projects_name`,
		`DROP INDEX IF EXISTS idx_agents_project_id`,
		`DROP INDEX IF EXISTS idx_services_project_id`,
		`DROP INDEX IF EXISTS idx_hosts_project`,
		`DROP INDEX IF EXISTS idx_observed_services_project`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	// No foreign key, index or trigger uses these columns now, so DROP COLUMN allows them.
	for _, table := range []string{"agents", "services", "hosts"} {
		has, err := hasProjectID(table)
		if err != nil {
			return err
		}
		if has {
			if _, err := DB.Exec(`ALTER TABLE ` + table + ` DROP COLUMN project_id`); err != nil {
				return err
			}
		}
	}
	var rebuild []tableRebuild
	for _, r := range v62Rebuilds {
		has, err := hasProjectID(r.table)
		if err != nil {
			return err
		}
		if has {
			rebuild = append(rebuild, r)
		}
	}
	if len(rebuild) > 0 {
		if err := rebuildWithoutForeignKeys(rebuild); err != nil {
			return err
		}
	}
	_, err := DB.Exec(`DROP TABLE IF EXISTS projects`)
	return err
}

// rebuildWithoutForeignKeys follows SQLite's procedure for schema changes ALTER TABLE cannot make
// (sqlite.org/lang_altertable.html#otheralter): with foreign keys off, create the new table, copy,
// drop the old one, rename, recreate its indexes and triggers. Foreign keys off means dropping the
// old table fires no ON DELETE on the rows that point at it (direct_telemetry_connections and
// same_host_dismissals cascade). The pragma is a no-op inside a transaction, so it is set on one
// pinned connection around it.
func rebuildWithoutForeignKeys(rebuilds []tableRebuild) error {
	ctx := context.Background()
	conn, err := DB.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, `PRAGMA foreign_keys = OFF`); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, `PRAGMA foreign_keys = ON`)

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, r := range rebuilds {
		// The project_id index is gone already; whatever else the table has comes back.
		rows, err := tx.QueryContext(ctx, `SELECT sql FROM sqlite_master
			WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL`, r.table)
		if err != nil {
			return err
		}
		var recreate []string
		for rows.Next() {
			var statement string
			if err := rows.Scan(&statement); err != nil {
				rows.Close()
				return err
			}
			recreate = append(recreate, statement)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		statements := append([]string{
			`DROP TABLE IF EXISTS ` + r.table + `_v62`,
			r.create,
			`INSERT INTO ` + r.table + `_v62 (` + r.columns + `) SELECT ` + r.columns + ` FROM ` + r.table,
			`DROP TABLE ` + r.table,
			`ALTER TABLE ` + r.table + `_v62 RENAME TO ` + r.table,
		}, recreate...)
		for _, statement := range statements {
			if _, err := tx.ExecContext(ctx, statement); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}
