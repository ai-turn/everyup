package database

import "time"

// thinRows keeps, of rows in time order, those that hold the lowest and the highest of each value within
// each step, and the last one. So a line over a long window has few points and loses no peak. A value is
// nil where nothing was measured. Two rows that are kept in turn are less than two steps apart when no
// row was missing between them.
func thinRows[T any](rows []T, step time.Duration, at func(*T) time.Time, values ...func(*T) *float64) []T {
	out := []T{}
	for len(rows) > 0 {
		slot, n := at(&rows[0]).Truncate(step), 1
		for n < len(rows) && at(&rows[n]).Truncate(step).Equal(slot) {
			n++
		}
		keep := make([]bool, n)
		for _, value := range values {
			low, high := -1, -1
			for i := range rows[:n] {
				v := value(&rows[i])
				if v == nil {
					continue
				}
				// Of equal ones, rather a row that another value keeps already.
				if low < 0 || *v < *value(&rows[low]) || *v == *value(&rows[low]) && keep[i] && !keep[low] {
					low = i
				}
				if high < 0 || *v > *value(&rows[high]) || *v == *value(&rows[high]) && keep[i] && !keep[high] {
					high = i
				}
			}
			if low >= 0 {
				keep[low], keep[high] = true, true
			}
		}
		keep[n-1] = keep[n-1] || n == len(rows)
		for i := range keep {
			if keep[i] {
				out = append(out, rows[i])
			}
		}
		rows = rows[n:]
	}
	return out
}
