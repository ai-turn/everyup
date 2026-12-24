package database

import (
	"database/sql"
	"time"
)

// ServiceHistoryRetention is fixed, not a setting: the longest window a screen shows is 90 days,
// and the rest leaves room for day boundaries and Collector time zones.
const ServiceHistoryRetention = 100 * 24 * time.Hour

// Small on purpose: with 500 rows, a commit on a busy disk held up syncs and screens for a second or
// more. With 100, the slowest 5% of syncs and overview loads took about twice as long as without the
// cleanup (under 0.6s), and those of the server screen three times as long (0.9s).
const historyDeleteBatch = 100

// deleteDueHistory seeks one service's oldest checks in idx_ash_agent_key_time. '2000-' skips
// clocks that were never set (not '2000': the column's numeric affinity would compare it as a number),
// and the datetime() round trip skips text that is not a time ('+0 days' makes it reject February 31).
const deleteDueHistory = `
DELETE FROM agent_service_history WHERE id IN (
	SELECT id FROM agent_service_history INDEXED BY idx_ash_agent_key_time
	WHERE agent_id = ? AND key = ? AND recorded_at > '2000-' AND recorded_at < ?
	  AND datetime(substr(recorded_at, 1, 19), '+0 days') = substr(recorded_at, 1, 19)
	ORDER BY recorded_at LIMIT ?)`

// DeleteServiceHistoryBefore deletes the checks recorded before cutoff, including those of removed
// services and disconnected Docker environments. It commits small batches and rests as long as each
// one took, because the only connection is shared with syncs and screens; a run that is cut short
// is finished by the next one.
func (r *AgentRepository) DeleteServiceHistoryBefore(cutoff time.Time) (int64, error) {
	// recorded_at is text in the zone the Collector reported. No zone is more than 12 hours behind
	// UTC, so text below this bound is before cutoff in every zone.
	bound := cutoff.UTC().Add(-12 * time.Hour).Format("2006-01-02 15:04:05")
	due, err := historyTargets()
	if err != nil {
		return 0, err
	}
	var deleted int64
	for len(due) > 0 {
		// Take a few of the oldest checks from many services at once: checks of one sync share
		// pages, so this rewrites far fewer pages than emptying one service at a time.
		batch := due[:min(len(due), historyDeleteBatch/5)]
		limit := int64(historyDeleteBatch / len(batch))
		again := make([][2]string, 0, len(batch))
		var removed int64
		var start time.Time
		err := Transaction(func(tx *sql.Tx) error {
			start = time.Now() // not the wait for the connection
			stmt, err := tx.Prepare(deleteDueHistory)
			if err != nil {
				return err
			}
			defer stmt.Close()
			for _, target := range batch {
				result, err := stmt.Exec(target[0], target[1], bound, limit)
				if err != nil {
					return err
				}
				n, err := result.RowsAffected()
				if err != nil {
					return err
				}
				removed += n
				if n == limit {
					again = append(again, target)
				}
			}
			return nil
		})
		if err != nil {
			return deleted, err
		}
		deleted += removed
		due = append(due[len(batch):], again...)
		time.Sleep(time.Since(start))
	}
	return deleted, nil
}

func historyTargets() ([][2]string, error) {
	targets, args := checkTargets("", "")
	rows, err := DB.Query(targets+` SELECT agent_id, key FROM k`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out [][2]string
	for rows.Next() {
		var target [2]string
		if err := rows.Scan(&target[0], &target[1]); err != nil {
			return nil, err
		}
		out = append(out, target)
	}
	return out, rows.Err()
}
