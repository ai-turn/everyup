package database_test

import (
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// A Docker Collector writes alert_sent again every few minutes while a container is down. Only the first
// one of an outage is listed, however many repeats came after it. What the Collector writes about itself is
// not listed at all.
func TestAgentEvents_ListWhatHappenedToContainers(t *testing.T) {
	openTestDB(t)
	repo := database.NewAgentRepository()
	start := time.Now().UTC().Add(-24 * time.Hour).Truncate(time.Second)
	if err := repo.UpsertAgent(models.Agent{ID: "a", Name: "a", LastSeenAt: start}); err != nil {
		t.Fatal(err)
	}
	at := func(minute int) time.Time { return start.Add(time.Duration(minute) * time.Minute) }
	var events []models.AgentEvent
	add := func(minute int, key, kind string) {
		events = append(events, models.AgentEvent{Time: at(minute), Type: kind, TargetKey: key, Message: fmt.Sprintf("%s %s %d", key, kind, minute)})
	}
	check := func(minute int, healthy bool) {
		if err := repo.UpsertServices("a", at(minute), []models.AgentService{{Key: "web", Name: "web", Healthy: healthy, Seen: true}}); err != nil {
			t.Fatal(err)
		}
	}
	check(0, true)
	add(1, "web", "alert_sent")
	check(2, false)
	add(3, "db", "alert_sent") // another container's outage does not end web's
	for m := 6; m < 600; m += 5 {
		add(m, "web", "alert_sent")
	}
	add(601, "web", "recovery_sent")
	add(610, "web", "alert_sent") // down again, then removed: no recovery_sent
	add(615, "web", "alert_sent")
	check(700, true)
	add(710, "web", "alert_sent")
	add(715, "web", "alert_sent")
	add(720, "host:metrics", "alert_sent") // not an outage: it never recovers
	add(725, "host:metrics", "alert_sent")
	add(730, "web", "deploy")
	// The Collector's own records, newer than everything else. A first install writes the first three.
	for i, kind := range []string{"agent_started", "web_enrolled", "otel_config_generated", "heartbeat_started", "instrumentation_synced",
		"web_services_sync_failed", "web_services_sync_failed", "web_services_sync_failed", "telemetry_gateway_failed"} {
		add(740+i, "", kind)
	}
	add(760, "host:metrics", "host_resource_scan_failed")
	add(761, "web", "container_started")
	if err := repo.InsertEvents("a", events); err != nil {
		t.Fatal(err)
	}

	messages := func(got []models.AgentEvent, err error) (out []string) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range got {
			out = append(out, e.Message)
		}
		return out
	}
	web := []string{"web deploy 730", "web alert_sent 710", "web alert_sent 610", "web recovery_sent 601", "web alert_sent 1"}
	if got := messages(repo.GetServiceKeyEvents("a", "web", 20)); !reflect.DeepEqual(got, web) {
		t.Errorf("web = %q", got)
	}
	all := append([]string{"web deploy 730", "host:metrics alert_sent 725", "host:metrics alert_sent 720"}, "web alert_sent 710", "web alert_sent 610", "web recovery_sent 601", "db alert_sent 3", "web alert_sent 1")
	if got := messages(repo.GetEvents("a", 8)); !reflect.DeepEqual(got, all) {
		t.Errorf("all = %q", got)
	}
}

// Past the 500-row cap the newest deploys are the ones kept, still oldest first for the charts.
func TestGetDeploys_KeepsTheMostRecent(t *testing.T) {
	openTestDB(t)
	repo := database.NewAgentRepository()
	start := time.Now().Add(-24 * time.Hour).Truncate(time.Second)
	if err := repo.UpsertAgent(models.Agent{ID: "a", Name: "a", LastSeenAt: start}); err != nil {
		t.Fatal(err)
	}
	events := make([]models.AgentEvent, 502)
	for i := range events {
		events[i] = models.AgentEvent{Time: start.Add(time.Duration(i) * time.Minute), Type: "deploy", TargetKey: "web", Message: fmt.Sprint(i)}
	}
	if err := repo.InsertEvents("a", events); err != nil {
		t.Fatal(err)
	}
	got, err := repo.GetDeploys("a", "", start, start.AddDate(1, 0, 0), false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 500 || got[0].Message != "2" || got[499].Message != "501" {
		t.Fatalf("got %d deploys from %q to %q, want 500 from 2 to 501", len(got), got[0].Message, got[len(got)-1].Message)
	}
}
