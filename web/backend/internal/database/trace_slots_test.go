package database

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// The slowest and the failed traces of hours are those a look at every span finds, whether a slot is
// counted now or was kept, and also when a trace runs over a slot's edge or grows after it was kept.
func TestLeadingTracesOfManySpans(t *testing.T) {
	if err := Connect(filepath.Join(t.TempDir(), "v.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	repo := NewSpanRepository()
	end := time.Now().UTC().Truncate(slotLength).Add(-20 * time.Minute)
	from := end.Add(-3 * time.Hour)
	span := func(trace int, part string, after, took time.Duration, status string) models.Span {
		at := from.Add(time.Duration(trace)*500*time.Millisecond + after)
		return models.Span{ServiceID: "busy", TraceID: fmt.Sprintf("t%05d", trace), SpanID: fmt.Sprint(trace, part), Name: part, Kind: "SERVER",
			StatusCode: status, StartUnixNano: uint64(at.UnixNano()), EndUnixNano: uint64(at.Add(took).UnixNano()), CreatedAt: at}
	}
	var spans []models.Span
	for i := range 3 * 3600 * 2 {
		status := "OK"
		if i%97 == 0 {
			status = "ERROR"
		}
		spans = append(spans, span(i, "root", 0, time.Duration(1+i*7919%100000)*time.Microsecond, status))
		if i%1200 > 1190 { // the child starts in the next slot, and makes the trace a slow one
			spans = append(spans, span(i, "child", 5*time.Second, time.Duration(i)*time.Millisecond, "OK"))
		}
	}
	if _, err := repo.CreateBatch(spans); err != nil {
		t.Fatal(err)
	}

	check := func(pass string) {
		t.Helper()
		for _, f := range []models.TraceFilter{
			{SortBySlowest: true}, {SortBySlowest: true, ErrorsOnly: true}, {SortBySlowest: true, MinDurationMs: 60}, {ErrorsOnly: true},
			{ErrorsOnly: true, MinDurationMs: 60}, {},
			{SortBySlowest: true, From: from.Add(17 * time.Minute), To: end.Add(-13 * time.Minute)},
		} {
			f.ServiceID, f.Limit = "busy", 50
			if f.From.IsZero() {
				f.From, f.To = from, end
			}
			having, order := "", "MIN(start_unix_nano) DESC"
			if f.ErrorsOnly {
				having = " AND MAX(status_code = 'ERROR')"
			}
			if f.SortBySlowest {
				order = "MAX(end_unix_nano) - MIN(start_unix_nano) DESC"
			}
			var want, got []int64
			rows, err := DB.Query(`SELECT MAX(end_unix_nano) - MIN(start_unix_nano) FROM spans WHERE created_at >= ? AND created_at <= ? GROUP BY trace_id
				HAVING (MAX(end_unix_nano) - MIN(start_unix_nano)) / 1000000 >= ?`+having+` ORDER BY `+order+` LIMIT 50`, f.From, f.To, f.MinDurationMs)
			if err != nil {
				t.Fatal(err)
			}
			for rows.Next() {
				var took int64
				if err := rows.Scan(&took); err != nil {
					t.Fatal(err)
				}
				want = append(want, took/int64(time.Millisecond))
			}
			rows.Close()
			traces, err := repo.ListTraces(&f)
			if err != nil {
				t.Fatal(err)
			}
			for _, trace := range traces {
				got = append(got, int64(trace.DurationMs))
			}
			if len(want) != 50 || !slices.Equal(got, want) {
				t.Errorf("%s, %+v:\n got %v\nwant %v", pass, f, got, want)
			}
		}
	}
	check("counted")
	var kept int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM traffic_slots WHERE source = 'spans'`).Scan(&kept); err != nil || kept < 16 {
		t.Fatalf("%d slots kept, %v", kept, err)
	}
	check("kept")

	// A quick trace of a kept slot gets a span an hour later, another one a late span in its own slot.
	if _, err := repo.CreateBatch([]models.Span{span(100, "later", time.Hour, time.Minute, "ERROR"), span(5000, "late", time.Second, 2*time.Hour/3, "OK")}); err != nil {
		t.Fatal(err)
	}
	check("after late spans")
}

// jsonInto scans a JSON text.
type jsonInto struct{ to any }

func (j jsonInto) Scan(value any) error { return json.Unmarshal([]byte(value.(string)), j.to) }

// The filtered lists that take their total and page from the kept slots show the rows a plain query does.
func TestFilteredListsOfManyRows(t *testing.T) {
	end := seedTraffic(t)
	requests, logs := NewApiRequestRepository(), NewLogRepository()
	from, to := end.Add(-6*time.Hour+7*time.Minute), end.Add(-3*time.Minute)
	message := "timeout 1"
	for _, c := range []struct {
		filter models.ApiRequestFilter
		where  string
	}{
		{models.ApiRequestFilter{ErrorsOnly: true}, "is_error = 1"},
		{models.ApiRequestFilter{MinStatus: 400, MaxStatus: 499}, "status_code BETWEEN 400 AND 499"},
		{models.ApiRequestFilter{MinStatus: 404, MaxStatus: 404}, "status_code = 404"},
		{models.ApiRequestFilter{Methods: []string{"GET"}, PathTemplate: "/orders/20"}, "method = 'GET' AND path_template = '/orders/20'"},
		{models.ApiRequestFilter{Methods: []string{"GET"}, PathTemplate: "/orders/20", ErrorsOnly: true}, "method = 'GET' AND path_template = '/orders/20' AND is_error = 1"},
		{models.ApiRequestFilter{Methods: []string{"GET"}, PathTemplate: "/orders/20", MinStatus: 500, MaxStatus: 500, ErrorMessage: &message},
			"method = 'GET' AND path_template = '/orders/20' AND status_code = 500 AND error = 'timeout 1'"},
	} {
		var total int
		if err := DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE created_at >= ? AND created_at <= ? AND `+c.where, from, to).Scan(&total); err != nil || total == 0 {
			t.Fatal(total, err)
		}
		for _, offset := range []int{0, total / 2, total - 3, total + 5} {
			var want, got []int64
			if err := DB.QueryRow(`SELECT COALESCE(json_group_array(id), '[]') FROM (SELECT id FROM api_requests WHERE created_at >= ? AND created_at <= ? AND `+c.where+
				` ORDER BY created_at DESC LIMIT 20 OFFSET ?)`, from, to, offset).Scan(jsonInto{&want}); err != nil {
				t.Fatal(err)
			}
			f := c.filter
			f.ServiceID, f.From, f.To, f.Limit, f.Offset = "busy", from, to, 20, offset
			rows, n, err := requests.List(&f)
			if err != nil {
				t.Fatal(err)
			}
			for _, r := range rows {
				got = append(got, int64(r.ID))
			}
			if n != total || !slices.Equal(got, want) {
				t.Errorf("%s from %d: %d rows %v, want %d rows %v", c.where, offset, n, got, total, want)
			}
		}
	}
	var total int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM logs WHERE level = 'warn' AND created_at >= ? AND created_at <= ?`, from, to).Scan(&total); err != nil {
		t.Fatal(err)
	}
	list, n, err := logs.GetAll(models.LogFilter{ServiceID: "busy", Level: "warn", From: from, To: to, Limit: 10, Offset: total - 4})
	if err != nil || n != total || len(list) != 4 {
		t.Errorf("%d of %d warnings on the last page, want 4 of %d, %v", len(list), n, total, err)
	}
}
