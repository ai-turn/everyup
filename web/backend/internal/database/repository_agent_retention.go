package database

import (
	"context"
	"database/sql"
	"time"
)

// ServiceHistoryRetention is fixed, not a setting: the longest window a screen shows is 90 days,
// and the rest leaves room for day boundaries and time zones.
const ServiceHistoryRetention = 100 * 24 * time.Hour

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
// services and disconnected Docker environments.
func (r *AgentRepository) DeleteServiceHistoryBefore(ctx context.Context, cutoff time.Time) (int64, error) {
	// recorded_at is text in the server's zone, or in the Collector's for checks of older versions. No zone is more than 12 hours behind
	// UTC, so text below this bound is before cutoff in every zone.
	bound := cutoff.UTC().Add(-12 * time.Hour).Format("2006-01-02 15:04:05")
	due, err := historyTargets()
	if err != nil || len(due) == 0 {
		return 0, err
	}
	return deletePaced(ctx, func(tx *sql.Tx) (removed int64, done bool, err error) {
		// Take a few of the oldest checks from many services at once: checks of one sync share
		// pages, so this rewrites far fewer pages than emptying one service at a time.
		batch := due[:min(len(due), retentionBatch/5)]
		limit := int64(retentionBatch / len(batch))
		again := make([][2]string, 0, len(batch))
		stmt, err := tx.Prepare(deleteDueHistory)
		if err != nil {
			return 0, false, err
		}
		defer stmt.Close()
		for _, target := range batch {
			result, err := stmt.Exec(target[0], target[1], bound, limit)
			if err != nil {
				return 0, false, err
			}
			n, err := result.RowsAffected()
			if err != nil {
				return 0, false, err
			}
			removed += n
			if n == limit {
				again = append(again, target)
			}
		}
		due = append(due[len(batch):], again...)
		return removed, len(due) == 0, nil
	})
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
