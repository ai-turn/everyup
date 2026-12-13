package database_test

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The A안 request tab stacks 2xx·3xx·4xx·5xx bars, lists "same failure" groups and
// draws per-endpoint sparklines. All three come from the same scoped rows.
func seedOrdersApi(t *testing.T, base time.Time) *database.ApiRequestRepository {
	t.Helper()
	openTestDB(t)
	makeTestService(t, "svc-orders")
	repo := database.NewApiRequestRepository()
	mk := func(id, method, path, template string, status int, dur int, msg string, at time.Time) models.ApiRequest {
		return models.ApiRequest{
			ServiceID: "svc-orders", RequestID: id, Method: method, Path: path, PathTemplate: template,
			StatusCode: status, DurationMs: dur, IsError: status >= 500, Error: msg, CreatedAt: at,
		}
	}
	rows := []models.ApiRequest{
		// bucket 1 (base): healthy
		mk("r1", "POST", "/v1/orders", "/v1/orders", 201, 80, "", base.Add(time.Second)),
		mk("r2", "GET", "/v1/orders/1", "/v1/orders/:id", 200, 40, "", base.Add(2*time.Second)),
		mk("r3", "GET", "/v1/orders/9", "/v1/orders/:id", 404, 30, "order not found", base.Add(3*time.Second)),
		mk("r4", "GET", "/v1/orders", "/v1/orders", 302, 10, "", base.Add(4*time.Second)),
		// bucket 2 (base+5m): the dependency fails
		mk("r5", "POST", "/v1/orders", "/v1/orders", 503, 1000, "inventory.internal deadline exceeded", base.Add(5*time.Minute+time.Second)),
		mk("r6", "POST", "/v1/orders", "/v1/orders", 503, 1100, "inventory.internal deadline exceeded", base.Add(5*time.Minute+2*time.Second)),
		mk("r7", "POST", "/v1/orders/2/cancel", "/v1/orders/:id/cancel", 500, 900, "inventory.internal unavailable", base.Add(5*time.Minute+3*time.Second)),
		mk("r8", "GET", "/v1/orders/2", "/v1/orders/:id", 200, 60, "", base.Add(5*time.Minute+4*time.Second)),
	}
	if _, err := repo.CreateBatch(rows); err != nil {
		t.Fatalf("CreateBatch: %v", err)
	}
	return repo
}

func TestApiRequestRepo_RequestStats_StatusClasses(t *testing.T) {
	base := time.Now().Truncate(time.Hour)
	repo := seedOrdersApi(t, base)
	result, err := repo.RequestStats(&models.ApiRequestFilter{ServiceID: "svc-orders"}, 5)
	if err != nil {
		t.Fatalf("RequestStats: %v", err)
	}
	if len(result.Buckets) != 2 {
		t.Fatalf("buckets = %d, want 2", len(result.Buckets))
	}
	a, b := result.Buckets[0], result.Buckets[1]
	if a.Count2xx != 2 || a.Count3xx != 1 || a.Count4xx != 1 || a.Count5xx != 0 || a.ErrorCount != 0 {
		t.Errorf("bucket 1 classes = %+v, want 2xx 2, 3xx 1, 4xx 1, 5xx 0, errors 0", a)
	}
	if b.Count2xx != 1 || b.Count5xx != 3 || b.ErrorCount != 3 || b.P95 != 1100 {
		t.Errorf("bucket 2 classes = %+v, want 2xx 1, 5xx 3, errors 3, p95 1100", b)
	}

	window, err := repo.WindowStats(&models.ApiRequestFilter{ServiceID: "svc-orders", From: base.Add(5 * time.Minute)})
	if err != nil {
		t.Fatalf("WindowStats: %v", err)
	}
	if window.Count != 4 || window.Count5xx != 3 || window.ErrorCount != 3 {
		t.Errorf("window = %+v, want 4 requests, 3 5xx", window)
	}
}

func TestApiRequestRepo_ErrorGroups(t *testing.T) {
	base := time.Now().Truncate(time.Hour)
	repo := seedOrdersApi(t, base)
	result, err := repo.ErrorGroups(&models.ApiRequestFilter{ServiceID: "svc-orders"}, 5)
	if err != nil {
		t.Fatalf("ErrorGroups: %v", err)
	}
	if result.Truncated {
		t.Fatal("must not be truncated")
	}
	got := make([]string, 0, len(result.Groups))
	for _, g := range result.Groups {
		got = append(got, g.Method+" "+g.Path+" "+g.Message)
	}
	// 5xx first (most frequent first), then the 4xx group. The 302 is not a failure.
	want := []string{
		"POST /v1/orders inventory.internal deadline exceeded",
		"POST /v1/orders/:id/cancel inventory.internal unavailable",
		"GET /v1/orders/:id order not found",
	}
	if len(got) != len(want) {
		t.Fatalf("groups = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("groups = %v, want %v", got, want)
		}
	}
	first := result.Groups[0]
	if first.StatusCode != 503 || first.Count != 2 || !first.FirstAt.Equal(base.Add(5*time.Minute+time.Second)) || !first.LastAt.Equal(base.Add(5*time.Minute+2*time.Second)) {
		t.Errorf("first group = %+v", first)
	}
	if len(first.Series) != 1 || first.Series[0].Count != 2 || !first.Series[0].Time.Equal(base.Add(5*time.Minute)) {
		t.Errorf("first group series = %+v, want one bucket at base+5m with 2", first.Series)
	}
	if missing := result.Groups[2]; missing.StatusCode != 404 || missing.Count != 1 {
		t.Errorf("4xx group = %+v", missing)
	}
}

func TestApiRequestRepo_EndpointStats_Series(t *testing.T) {
	base := time.Now().Truncate(time.Hour)
	repo := seedOrdersApi(t, base)
	// Without bucketMins the table has no series (older callers keep their payload).
	plain, err := repo.EndpointStats(&models.ApiRequestFilter{ServiceID: "svc-orders"}, 0)
	if err != nil {
		t.Fatalf("EndpointStats: %v", err)
	}
	if plain.Endpoints[0].Series != nil {
		t.Errorf("series without bucketMins = %+v, want none", plain.Endpoints[0].Series)
	}
	result, err := repo.EndpointStats(&models.ApiRequestFilter{ServiceID: "svc-orders"}, 5)
	if err != nil {
		t.Fatalf("EndpointStats: %v", err)
	}
	orders := result.Endpoints[0]
	if orders.Method != "POST" || orders.Path != "/v1/orders" || orders.ErrorCount != 2 {
		t.Fatalf("problem-first row = %+v", orders)
	}
	if len(orders.Series) != 2 {
		t.Fatalf("series = %+v, want 2 buckets", orders.Series)
	}
	healthy, failing := orders.Series[0], orders.Series[1]
	if healthy.Count != 1 || healthy.ErrorCount != 0 || healthy.P95 != 80 {
		t.Errorf("healthy bucket = %+v", healthy)
	}
	if failing.Count != 2 || failing.ErrorCount != 2 || failing.P95 != 1100 {
		t.Errorf("failing bucket = %+v", failing)
	}
}
