package handlers_test

import (
	"encoding/json"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// "오류 묶음": the request tab lists which API failed with what message, how often
// and when, before the raw request list.
func TestDirectRequestErrorGroupsAndEndpointSeries(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, created := ts.doRequest(t, "POST", "/api/v1/observed-services", map[string]interface{}{
		"name": "orders-api", "signals": []string{"traces"},
	}, auth...)
	var service models.ObservedService
	if err := json.Unmarshal(created.Data, &service); err != nil || service.ID == "" {
		t.Fatalf("create service: %s, %v", created.Data, err)
	}
	at := time.Now().UTC().Truncate(10 * time.Minute).Add(-20 * time.Minute)
	rows := []models.ApiRequest{
		{Method: "POST", Path: "/v1/orders", PathTemplate: "/v1/orders", StatusCode: 201, DurationMs: 80},
		{Method: "POST", Path: "/v1/orders", PathTemplate: "/v1/orders", StatusCode: 503, DurationMs: 1000, IsError: true, Error: "inventory.internal deadline exceeded"},
		{Method: "POST", Path: "/v1/orders", PathTemplate: "/v1/orders", StatusCode: 503, DurationMs: 1200, IsError: true, Error: "inventory.internal deadline exceeded"},
		{Method: "GET", Path: "/v1/orders/7", PathTemplate: "/v1/orders/:id", StatusCode: 404, DurationMs: 20, Error: "order not found"},
		{Method: "GET", Path: "/v1/orders/8", PathTemplate: "/v1/orders/:id", StatusCode: 200, DurationMs: 30},
	}
	for i := range rows {
		rows[i].ServiceID, rows[i].RequestID, rows[i].CreatedAt = service.ID, strconv.Itoa(i), at.Add(time.Duration(i)*time.Minute)
	}
	if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
		t.Fatal(err)
	}
	base := "/api/v1/observed-services/" + service.ID

	_, response := ts.doRequest(t, "GET", base+"/request-errors?bucketMins=10", nil, auth...)
	var groups models.ApiRequestErrorGroups
	if err := json.Unmarshal(response.Data, &groups); err != nil {
		t.Fatal(err)
	}
	if groups.Truncated || len(groups.Groups) != 2 {
		t.Fatalf("groups = %+v", groups)
	}
	first := groups.Groups[0]
	if first.Method != "POST" || first.Path != "/v1/orders" || first.StatusCode != 503 || first.Count != 2 || first.Message != "inventory.internal deadline exceeded" {
		t.Fatalf("first group = %+v", first)
	}
	if len(first.Series) == 0 || first.FirstAt.IsZero() || !first.LastAt.After(first.FirstAt) {
		t.Fatalf("first group timing = %+v", first)
	}
	if second := groups.Groups[1]; second.StatusCode != 404 || second.Count != 1 {
		t.Fatalf("second group = %+v", second)
	}

	_, response = ts.doRequest(t, "GET", base+"/request-endpoints?bucketMins=10", nil, auth...)
	var endpoints models.ApiEndpointStats
	if err := json.Unmarshal(response.Data, &endpoints); err != nil {
		t.Fatal(err)
	}
	if len(endpoints.Endpoints) != 2 || endpoints.Endpoints[0].Path != "/v1/orders" {
		t.Fatalf("endpoints = %+v", endpoints)
	}
	if series := endpoints.Endpoints[0].Series; len(series) == 0 {
		t.Fatalf("endpoint series missing with bucketMins: %+v", endpoints.Endpoints[0])
	}
	_, response = ts.doRequest(t, "GET", base+"/request-endpoints", nil, auth...)
	var plain models.ApiEndpointStats // fresh value: Unmarshal leaves an omitted field untouched
	if err := json.Unmarshal(response.Data, &plain); err != nil {
		t.Fatal(err)
	}
	if plain.Endpoints[0].Series != nil {
		t.Fatalf("endpoint series without bucketMins: %+v", plain.Endpoints[0])
	}

	_, response = ts.doRequest(t, "GET", base+"/request-stats?bucketMins=10", nil, auth...)
	var stats models.ApiRequestStats
	if err := json.Unmarshal(response.Data, &stats); err != nil {
		t.Fatal(err)
	}
	var c2, c4, c5 int
	for _, b := range stats.Buckets {
		c2, c4, c5 = c2+b.Count2xx, c4+b.Count4xx, c5+b.Count5xx
	}
	if c2 != 2 || c4 != 1 || c5 != 2 {
		t.Fatalf("status classes over buckets = 2xx %d, 4xx %d, 5xx %d; %+v", c2, c4, c5, stats.Buckets)
	}
}
