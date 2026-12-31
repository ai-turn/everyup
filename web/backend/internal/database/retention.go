package database

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// Deletes share the only connection with syncs and screens, so each one commits few rows and then
// rests retentionRest times as long as it took. Small on purpose: with 500 container checks, a commit
// on a busy disk held up syncs and screens for a second or more. The overview runs about a hundred
// queries that each wait their turn, so resting only as long as the delete doubled its time.
// retentionScan is how many ids one commit looks at: most batches of a table find nothing due, and
// reading rows is far cheaper than deleting them.
const (
	retentionBatch = 100
	retentionScan  = 1000
	retentionRest  = 5
)

// deletePaced repeats step in its own transaction until it reports it is done, resting in between.
// ctx is checked before every step: a run that is cut short keeps what it committed, and the next
// run finds the rest.
func deletePaced(ctx context.Context, step func(tx *sql.Tx) (deleted int64, done bool, err error)) (int64, error) {
	return pace(ctx, retentionRest, step)
}

// pace is deletePaced with another rest, in times of the work.
func pace(ctx context.Context, rest time.Duration, step func(tx *sql.Tx) (changed int64, done bool, err error)) (int64, error) {
	var total int64
	for {
		if err := ctx.Err(); err != nil {
			return total, err
		}
		var deleted int64
		var done bool
		var start time.Time
		err := Transaction(func(tx *sql.Tx) (err error) {
			start = time.Now() // not the wait for the connection
			deleted, done, err = step(tx)
			return err
		})
		if err != nil {
			return total, err
		}
		total += deleted
		if done {
			return total, nil
		}
		select {
		case <-ctx.Done():
		case <-time.After(rest * time.Since(start)):
		}
	}
}

// walkIDs calls step with successive id ranges [from, to) of table, oldest first. step returns how
// many rows it changed and the id to go on from: to, or less when the range held more than one batch.
func walkIDs(ctx context.Context, table string, step func(tx *sql.Tx, from, to int64) (changed, next int64, err error)) (int64, error) {
	var first, last sql.NullInt64
	if err := DB.QueryRowContext(ctx, fmt.Sprintf(`SELECT MIN(id), MAX(id) FROM %s`, table)).Scan(&first, &last); err != nil || !first.Valid {
		return 0, err
	}
	from := first.Int64
	return deletePaced(ctx, func(tx *sql.Tx) (changed int64, done bool, err error) {
		changed, from, err = step(tx, from, from+retentionScan)
		return changed, from > last.Int64, err
	})
}

// deleteBefore deletes the rows of table whose column is before cutoff. It walks the ids instead of
// using an index on column: ids follow arrival, so what is due sits at the start, and the walk to the
// end also finds rows that arrived late. table and column are never user input.
func deleteBefore(ctx context.Context, table, column string, cutoff time.Time) (int64, error) {
	// The due row after a full batch: the next step starts there.
	rest := fmt.Sprintf(`SELECT id FROM %s WHERE id >= ? AND id < ? AND %s < ? ORDER BY id LIMIT 1 OFFSET ?`, table, column)
	remove := fmt.Sprintf(`DELETE FROM %s WHERE id >= ? AND id < ? AND %s < ?`, table, column)
	return walkIDs(ctx, table, func(tx *sql.Tx, from, to int64) (int64, int64, error) {
		if err := tx.QueryRow(rest, from, to, cutoff, retentionBatch).Scan(&to); err != nil && err != sql.ErrNoRows {
			return 0, from, err
		}
		result, err := tx.Exec(remove, from, to, cutoff)
		if err != nil {
			return 0, from, err
		}
		n, err := result.RowsAffected()
		return n, to, err
	})
}
