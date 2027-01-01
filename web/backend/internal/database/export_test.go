// export_test.go exposes unexported functions for white-box testing.
// This file is compiled only during tests (package database, not database_test).
package database

import (
	"context"
	"time"
)

// MigrateV20ForTest re-runs migrateV20 on the already-open DB.
// Used to verify the migration is idempotent (safe to run twice).
var MigrateV20ForTest = migrateV20

// These helpers re-run the telemetry migrations.
// They add columns/indexes to tables that already exist in an upgraded
// install, so re-running them must be a no-op rather than an error.
var (
	MigrateV37ForTest = migrateV37
	MigrateV52ForTest = migrateV52
	MigrateV53ForTest = migrateV53
	MigrateV56ForTest = migrateV56
)

// MigrateV54ForTest re-runs the fingerprint backfill once its marker is cleared.
var MigrateV54ForTest = migrateV54

// CountUsageHoursForTest counts the hours of the containers.
func CountUsageHoursForTest(from, to time.Time) error {
	return countUsageHours(context.Background(), from, to, containerUsage)
}

// SetClockForTest moves the time the uptime days are read at.
func SetClockForTest(now func() time.Time) { clock = now }

// DeleteDueHistoryForTest lets a test check the query plan of the statement that really runs.
const DeleteDueHistoryForTest = deleteDueHistory
