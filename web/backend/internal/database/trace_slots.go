package database

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// maxTraces is the longest trace list a caller may ask for.
const maxTraces = 200

// traceMark is a trace as far as one stretch of time holds it.
type traceMark struct {
	ID          string
	Start, Took int64 // unix ns, ns
	Failed      bool
	Spread      bool // the app has spans of it outside the stretch too: Start, Took and Failed are not the whole trace's
}

// tracePiece is the traces of a stretch of time that may lead a list: the slowest, the slowest and the
// newest failed ones, maxTraces of each, and every trace that is spread over more than the stretch.
//
// So a list over many stretches is among their marks. A trace that lies in one stretch is measured there.
// One that does not is marked by the stretch its last span arrived in, since that one is counted again then.
type tracePiece struct{ Traces []traceMark }

// countTraces is the countFunc of spans. where must end with the stretch's two bounds, as walkTraffic writes them.
func countTraces(scope trafficScope) countFunc[tracePiece] {
	return func(ctx context.Context, where string, args []any, _ bool) (piece tracePiece, count, idSum int64, err error) {
		app, appArgs := scope.where()
		from, to := args[len(args)-2].(time.Time), args[len(args)-1].(time.Time)
		outside := "EXISTS (SELECT 1 FROM spans INDEXED BY idx_spans_trace WHERE trace_id = t.id AND start_unix_nano "
		all := slices.Concat([]any{from.UnixNano()}, appArgs, []any{to.UnixNano()}, appArgs, args)
		rows, err := Reader.QueryContext(ctx, `SELECT id, start, took, failed, spans, ids,
			`+outside+`< ? AND `+app+`) OR `+outside+`>= ? AND `+app+`)
			FROM (SELECT trace_id AS id, MIN(start_unix_nano) AS start, MAX(end_unix_nano) - MIN(start_unix_nano) AS took,
				MAX(status_code = 'ERROR') AS failed, COUNT(*) AS spans, SUM(id) AS ids
				FROM spans WHERE `+where+` GROUP BY trace_id) t`, all...)
		if err != nil {
			return piece, 0, 0, err
		}
		defer rows.Close()
		var traces, failed []traceMark
		for rows.Next() {
			var t traceMark
			var spans, ids int64
			if err := rows.Scan(&t.ID, &t.Start, &t.Took, &t.Failed, &spans, &ids, &t.Spread); err != nil {
				return piece, 0, 0, err
			}
			count += spans
			idSum += ids
			if t.Spread {
				piece.Traces = append(piece.Traces, t)
				continue
			}
			traces = append(traces, t)
			if t.Failed {
				failed = append(failed, t)
			}
		}
		if err := rows.Err(); err != nil {
			return piece, 0, 0, err
		}
		seen := map[string]bool{}
		add := func(marks []traceMark) {
			for _, t := range marks[:min(maxTraces, len(marks))] {
				if !seen[t.ID] {
					seen[t.ID] = true
					piece.Traces = append(piece.Traces, t)
				}
			}
		}
		slices.SortFunc(traces, slowerTrace)
		add(traces)
		slices.SortFunc(failed, slowerTrace)
		add(failed)
		slices.SortFunc(failed, newerTrace)
		add(failed)
		return piece, count, idSum, nil
	}
}

func slowerTrace(a, b traceMark) int { return cmp.Compare(b.Took, a.Took) }
func newerTrace(a, b traceMark) int  { return cmp.Compare(b.Start, a.Start) }

// leadingTraces returns, as a JSON array, the ids among which the filter's first n traces are.
func leadingTraces(scope trafficScope, f *models.TraceFilter, n int) (string, error) {
	var marks []traceMark
	spread := map[string]bool{}
	if err := walkTraffic([]trafficScope{scope}, f.From, f.To, time.Hour, countTraces(scope), func(_ time.Time, pieces []counted[tracePiece]) {
		for _, p := range pieces {
			for _, t := range p.piece.Traces {
				if t.Spread {
					spread[t.ID] = true
				} else if t.Failed || !f.ErrorsOnly {
					marks = append(marks, t)
				}
			}
		}
	}); err != nil {
		return "", err
	}
	first := newerTrace
	if f.SortBySlowest {
		first = slowerTrace
	}
	marks = slices.DeleteFunc(marks, func(t traceMark) bool { return spread[t.ID] }) // measured in part
	slices.SortFunc(marks, first)
	ids := []string{}
	for _, t := range marks[:min(n, len(marks))] {
		ids = append(ids, t.ID)
	}
	for id := range spread {
		ids = append(ids, id)
	}
	encoded, err := json.Marshal(ids)
	return string(encoded), err
}
