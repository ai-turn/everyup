package database

import "database/sql"

// migrateV85 keeps each uptime monitor's checks as hourly counts, so the 30- and 90-day uptime still
// covers 90 days after the checks themselves are deleted (7 days by default). See repository_metric_hours.go.
//
// Every start adds the checks newer than the last one counted: all of them on the first start, none
// on a normal restart, and those an older version recorded while the installation was rolled back.
func migrateV85() error {
	if _, err := DB.Exec(`CREATE TABLE IF NOT EXISTS metric_hours (
		service_id           TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
		hour                 INTEGER NOT NULL, -- unix seconds of the hour's start in the server's zone
		checks               INTEGER NOT NULL,
		success              INTEGER NOT NULL,
		maintenance          INTEGER NOT NULL,
		maintenance_failures INTEGER NOT NULL,
		rt_count             INTEGER NOT NULL, -- successful checks with a response time
		rt_sum               INTEGER NOT NULL,
		rt_min               INTEGER,
		rt_max               INTEGER,
		last_id              INTEGER NOT NULL, -- newest metrics.id counted in
		PRIMARY KEY (service_id, hour)
	) WITHOUT ROWID`); err != nil {
		return err
	}
	return Transaction(func(tx *sql.Tx) error {
		var counted int64
		if err := tx.QueryRow(`SELECT COALESCE(MAX(last_id), 0) FROM metric_hours`).Scan(&counted); err != nil {
			return err
		}
		return addMetricHours(tx, `id > ?`, counted)
	})
}
