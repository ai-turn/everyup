package database

import "strings"

// migrateV93 adds the CPU and memory limits set on a container. 0 is no limit, also from a Docker
// Collector that does not send them.
// Added: 2027-01-01
func migrateV93() error {
	for _, statement := range []string{
		`ALTER TABLE agent_services ADD COLUMN cpu_limit REAL NOT NULL DEFAULT 0`,
		`ALTER TABLE agent_services ADD COLUMN memory_limit INTEGER NOT NULL DEFAULT 0`,
	} {
		if _, err := DB.Exec(statement); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			return err
		}
	}
	return nil
}
