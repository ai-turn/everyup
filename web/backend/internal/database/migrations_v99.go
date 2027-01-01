package database

import (
	"strings"

	"github.com/aiturn/everyup/internal/dbstatus"
)

// migrateV99 stores the databases that are watched and what their collectors send. Times are unix: ms in
// db_samples, seconds elsewhere. db is db_instances.num.
// Added: 2027-01-01
func migrateV99() error {
	columns := strings.Join(dbstatus.Columns[:], " REAL, ") + " REAL"
	for _, statement := range []string{
		`CREATE TABLE IF NOT EXISTS db_instances (
			num           INTEGER PRIMARY KEY,
			id            TEXT NOT NULL UNIQUE,
			server_id     TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
			kind          TEXT NOT NULL,
			name          TEXT NOT NULL,
			address       TEXT NOT NULL,
			container     TEXT NOT NULL,
			created_at    DATETIME NOT NULL,
			updated_at    DATETIME NOT NULL,
			version       TEXT NOT NULL DEFAULT '',
			sender        TEXT NOT NULL DEFAULT '', -- the connection whose key sent the last values
			last_at       INTEGER NOT NULL DEFAULT 0, -- when values arrived
			queries_at    INTEGER NOT NULL DEFAULT 0, -- when query statistics arrived
			collector_run TEXT NOT NULL DEFAULT ''  -- of those
		)`,
		`CREATE INDEX IF NOT EXISTS idx_db_instances_server ON db_instances(server_id)`,
		`CREATE TABLE IF NOT EXISTS db_samples (
			db INTEGER NOT NULL REFERENCES db_instances(num) ON DELETE CASCADE,
			at INTEGER NOT NULL,
			` + columns + `,
			PRIMARY KEY (db, at)
		) WITHOUT ROWID`,
		// The statistics of query 0 are those of all queries that were not kept one by one.
		`CREATE TABLE IF NOT EXISTS db_queries (
			id       INTEGER PRIMARY KEY,
			db       INTEGER NOT NULL REFERENCES db_instances(num) ON DELETE CASCADE,
			key      TEXT NOT NULL,
			database TEXT NOT NULL,
			text     TEXT NOT NULL,
			first_at INTEGER NOT NULL,
			seen_at  INTEGER NOT NULL,
			calls    REAL, -- the last reading, of commands that arrive as counters
			ms       REAL,
			UNIQUE (db, key, database)
		)`,
		// The same statistics twice: as they arrived, for a day, and added up over dbSlot for the rest.
		`CREATE TABLE IF NOT EXISTS db_query_stats (
			db INTEGER NOT NULL REFERENCES db_instances(num) ON DELETE CASCADE, at INTEGER NOT NULL, query INTEGER NOT NULL,
			calls INTEGER NOT NULL, ms REAL NOT NULL, examined INTEGER, returned INTEGER, bytes INTEGER,
			PRIMARY KEY (db, at, query)
		) WITHOUT ROWID`,
		`CREATE TABLE IF NOT EXISTS db_query_slots (
			db INTEGER NOT NULL REFERENCES db_instances(num) ON DELETE CASCADE, at INTEGER NOT NULL, query INTEGER NOT NULL,
			calls INTEGER NOT NULL, ms REAL NOT NULL, examined INTEGER, returned INTEGER, bytes INTEGER,
			PRIMARY KEY (db, at, query)
		) WITHOUT ROWID`,
		`CREATE TABLE IF NOT EXISTS db_blocks (
			id         INTEGER PRIMARY KEY,
			db         INTEGER NOT NULL REFERENCES db_instances(num) ON DELETE CASCADE,
			session    TEXT NOT NULL, -- the blocker's
			started_at INTEGER NOT NULL,
			last_at    INTEGER NOT NULL,
			seconds    REAL NOT NULL,
			detail     TEXT NOT NULL  -- dbstatus.Block when it was longest
		)`,
		`CREATE INDEX IF NOT EXISTS idx_db_blocks_time ON db_blocks(db, last_at)`,
	} {
		if _, err := DB.Exec(statement); err != nil {
			return err
		}
	}
	return nil
}
