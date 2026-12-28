package handlers_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type incidentView struct {
	ID         string                  `json:"id"`
	Kind       string                  `json:"kind"`
	TargetName string                  `json:"targetName"`
	TargetPath string                  `json:"targetPath"`
	Rule       string                  `json:"rule"`
	Metric     string                  `json:"metric"`
	Ack        *models.Acknowledgement `json:"ack"`
}

// Viewers may acknowledge (the RoleGuard exception), the first acknowledgement wins, only its
// author or an admin may withdraw it, and a recovered outage cannot be acknowledged.
func TestIncidentAck_Permissions(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	_, kim := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	_, park := createUser(t, "park@example.com", models.RoleViewer, "viewerpass2")

	if err := database.NewServiceRepository().Create(&models.Service{
		ID: "mon-1", Name: "결제 API", Type: models.ServiceTypeHTTP, IsActive: true, Interval: 60, Timeout: 30,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatal(err)
	}
	repo := database.NewIncidentRepository()
	open := &models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, Message: "HTTP 503", StartedAt: time.Now()}
	if err := repo.Create(open); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/incidents/" + strconv.FormatInt(open.ID, 10)
	read := func(raw json.RawMessage) incidentView {
		var v incidentView
		if err := json.Unmarshal(raw, &v); err != nil {
			t.Fatal(err)
		}
		return v
	}

	// A viewer acknowledges from an alert link.
	resp, res := ts.doRequest(t, "POST", path+"/ack", map[string]string{"source": "link"}, authHeader(kim)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("viewer ack = %d %+v", resp.StatusCode, res.Error)
	}
	v := read(res.Data)
	if v.Ack == nil || v.Ack.By != "kim@example.com" || v.Ack.Source != models.AckSourceLink || v.Kind != "outage" {
		t.Fatalf("ack = %+v", v)
	}

	// A second acknowledgement keeps the first.
	_, res = ts.doRequest(t, "POST", path+"/ack", nil, authHeader(park)...)
	if v := read(res.Data); v.Ack == nil || v.Ack.By != "kim@example.com" {
		t.Fatalf("second ack replaced the first: %+v", v.Ack)
	}

	// Another viewer cannot withdraw it; its author can.
	if resp, _ := ts.doRequest(t, "DELETE", path+"/ack", nil, authHeader(park)...); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("other viewer unack = %d, want 403", resp.StatusCode)
	}
	if resp, res := ts.doRequest(t, "DELETE", path+"/ack", nil, authHeader(kim)...); resp.StatusCode != http.StatusOK || read(res.Data).Ack != nil {
		t.Fatalf("own unack = %d %s", resp.StatusCode, res.Data)
	}

	// An admin can withdraw anyone's.
	ts.doRequest(t, "POST", path+"/ack", nil, authHeader(park)...)
	if resp, res := ts.doRequest(t, "DELETE", path+"/ack", nil, authHeader(admin)...); resp.StatusCode != http.StatusOK || read(res.Data).Ack != nil {
		t.Fatalf("admin unack = %d %s", resp.StatusCode, res.Data)
	}

	// The monitor's incident list carries the id and the acknowledgement.
	ts.doRequest(t, "POST", path+"/ack", nil, authHeader(kim)...)
	_, res = ts.doRequest(t, "GET", "/api/v1/services/mon-1/incidents", nil, authHeader(park)...)
	var list []models.TimelineIncident
	_ = json.Unmarshal(res.Data, &list)
	if len(list) != 1 || list[0].ID != open.ID || list[0].Ack == nil || list[0].Ack.By != "kim@example.com" {
		t.Fatalf("incident list = %s", res.Data)
	}

	// Every acknowledgement and withdrawal is in the audit log, with who made it.
	var acks, unacks int
	database.DB.QueryRow(`SELECT COUNT(*) FROM audit_events WHERE kind = 'incident' AND action = 'incident.ack' AND username = 'kim@example.com'`).Scan(&acks)
	database.DB.QueryRow(`SELECT COUNT(*) FROM audit_events WHERE kind = 'incident' AND action = 'incident.unack'`).Scan(&unacks)
	if acks != 2 || unacks != 2 {
		t.Fatalf("audit: %d acks by kim, %d withdrawals; want 2 and 2", acks, unacks)
	}

	// A recovered outage cannot be acknowledged.
	if err := repo.Resolve("mon-1"); err != nil {
		t.Fatal(err)
	}
	ts.doRequest(t, "DELETE", path+"/ack", nil, authHeader(admin)...)
	if resp, _ := ts.doRequest(t, "POST", path+"/ack", nil, authHeader(kim)...); resp.StatusCode != http.StatusConflict {
		t.Fatalf("ack after recovery = %d, want 409", resp.StatusCode)
	}

	// Unknown and malformed IDs.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/incidents/999/ack", nil, authHeader(kim)...); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown id = %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/incidents/b-x", nil, authHeader(kim)...); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("bad id = %d", resp.StatusCode)
	}
	// Without a session nothing is acknowledged: the link needs a login.
	if resp, _ := ts.doRequest(t, "POST", path+"/ack", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("anonymous ack = %d", resp.StatusCode)
	}
}

// A resource rule breach is acknowledged through its "b-" ID and links back to its host.
func TestIncidentAck_Breach(t *testing.T) {
	ts := setupTestServer(t)
	_, kim := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	rule := &models.AlertRule{ID: "r-cpu", Name: "cpu", Type: models.AlertRuleTypeResource, Metric: models.AlertMetricCPU,
		Operator: models.AlertOperatorGT, Threshold: 90, Duration: 1, Severity: models.AlertSeverityWarning, IsEnabled: true, Cooldown: 300}
	if err := database.NewAlertRuleRepository().Create(rule); err != nil {
		t.Fatal(err)
	}
	b, err := database.NewIncidentRepository().OpenBreach("r-cpu", "host-1", "web-01", "CPU 95%", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	resp, res := ts.doRequest(t, "POST", "/api/v1/incidents/b-"+strconv.FormatInt(b.ID, 10)+"/ack", nil, authHeader(kim)...)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("breach ack = %d %+v", resp.StatusCode, res.Error)
	}
	var v incidentView
	_ = json.Unmarshal(res.Data, &v)
	if v.Kind != "breach" || v.TargetPath != "/infrastructure/host-1" || v.Rule != "cpu" || v.Metric != "cpu" || v.Ack == nil {
		t.Fatalf("breach view = %+v", v)
	}
	// The same breach stays open (and acknowledged) while it keeps breaching.
	again, _ := database.NewIncidentRepository().OpenBreach("r-cpu", "host-1", "web-01", "CPU 96%", time.Now())
	if again.ID != b.ID || again.Ack == nil {
		t.Fatalf("reopened breach = %+v", again)
	}
}

// The comparison is for uptime outages. Without checks before the outage there is nothing to compare.
func TestIncidentCompare(t *testing.T) {
	ts := setupTestServer(t)
	_, kim := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	repo := database.NewIncidentRepository()
	outage := &models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, StartedAt: time.Now()}
	if err := database.NewServiceRepository().Create(&models.Service{ID: "mon-1", Name: "결제 API", Type: models.ServiceTypeHTTP, Interval: 60, CreatedAt: time.Now(), UpdatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if err := repo.Create(outage); err != nil {
		t.Fatal(err)
	}
	resp, res := ts.doRequest(t, "GET", "/api/v1/incidents/"+strconv.FormatInt(outage.ID, 10)+"/compare", nil, authHeader(kim)...)
	var got models.IncidentCompare
	if err := json.Unmarshal(res.Data, &got); resp.StatusCode != http.StatusOK || err != nil || got.NormalUntil != nil || got.Seconds != 0 {
		t.Fatalf("outage = %d %s %v", resp.StatusCode, res.Data, err)
	}
	b, err := repo.OpenBreach("r-cpu", "host-1", "web-01", "CPU 95%", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/incidents/b-"+strconv.FormatInt(b.ID, 10)+"/compare", nil, authHeader(kim)...); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("breach = %d", resp.StatusCode)
	}
}

// A request rule breach links to the requests of the rule's app.
func TestIncident_RequestBreachLinksToApp(t *testing.T) {
	ts := setupTestServer(t)
	_, kim := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	app := "app-1"
	rule := &models.AlertRule{ID: "r-err", Name: "errors", Type: models.AlertRuleTypeRequest, ServiceID: &app, Metric: models.AlertMetricErrorRate,
		Operator: models.AlertOperatorGT, Threshold: 5, Duration: 5, Severity: models.AlertSeverityCritical, IsEnabled: true, Cooldown: 300}
	if err := database.NewAlertRuleRepository().Create(rule); err != nil {
		t.Fatal(err)
	}
	b, err := database.NewIncidentRepository().OpenBreach("r-err", "-", "orders-api", "12%", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, res := ts.doRequest(t, "GET", "/api/v1/incidents/b-"+strconv.FormatInt(b.ID, 10), nil, authHeader(kim)...)
	var v incidentView
	_ = json.Unmarshal(res.Data, &v)
	if v.TargetPath != "/api/app-1" {
		t.Fatalf("breach view = %+v", v)
	}
}

// Repeat settings are validated: only uptime rules repeat, within range.
func TestAlertRule_RepeatValidation(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	if err := database.NewServiceRepository().Create(&models.Service{
		ID: "mon-1", Name: "api", Type: models.ServiceTypeHTTP, IsActive: true, Interval: 60, Timeout: 30,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatal(err)
	}
	base := func(extra map[string]interface{}) map[string]interface{} {
		m := map[string]interface{}{"name": "down", "type": "service", "serviceId": "mon-1", "metric": "http_status",
			"operator": "gte", "threshold": 400, "severity": "critical"}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	resp, res := ts.doRequest(t, "POST", "/api/v1/alert-rules", base(map[string]interface{}{"repeatInterval": 600}), authHeader(admin)...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create = %d %+v", resp.StatusCode, res.Error)
	}
	var created models.AlertRule
	_ = json.Unmarshal(res.Data, &created)
	if created.RepeatInterval != 600 || created.RepeatMax != models.DefaultRepeatMax {
		t.Fatalf("repeat = %d/%d", created.RepeatInterval, created.RepeatMax)
	}
	for _, bad := range []map[string]interface{}{{"repeatInterval": 30}, {"repeatInterval": 600, "repeatMax": -1}} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/alert-rules", base(bad), authHeader(admin)...); resp.StatusCode != http.StatusBadRequest {
			t.Fatalf("%v accepted: %d", bad, resp.StatusCode)
		}
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/alert-rules/"+created.ID, map[string]interface{}{"repeatMax": 0}, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("update repeatMax 0 = %d", resp.StatusCode)
	}
	cpu := map[string]interface{}{"name": "cpu", "type": "resource", "metric": "cpu", "operator": "gt", "threshold": 90, "repeatInterval": 600}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/alert-rules", cpu, authHeader(admin)...); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("resource rule with repeat accepted: %d", resp.StatusCode)
	}
}

// A write token acknowledges as "토큰 <name>" and its acknowledgement has no user, so only an
// admin withdraws it; a read token cannot acknowledge.
func TestIncidentAck_Token(t *testing.T) {
	ts := setupTestServer(t)
	admin := ts.setupAdmin(t, "admin", "testpass123")
	_, viewer := createUser(t, "kim@example.com", models.RoleViewer, "viewerpass1")
	if err := database.NewServiceRepository().Create(&models.Service{
		ID: "mon-1", Name: "api", Type: models.ServiceTypeHTTP, IsActive: true, Interval: 60, Timeout: 30,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}); err != nil {
		t.Fatal(err)
	}
	open := &models.Incident{ServiceID: "mon-1", Type: models.IncidentTypeDown, StartedAt: time.Now()}
	if err := database.NewIncidentRepository().Create(open); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/incidents/" + strconv.FormatInt(open.ID, 10) + "/ack"
	read := createAPIToken(t, ts, admin, "dashboard", models.TokenScopeRead, 30)
	write := createAPIToken(t, ts, admin, "ci-deploy", models.TokenScopeWrite, 30)

	if resp, _ := ts.doRequest(t, "POST", path, nil, authHeader(read.Secret)...); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("read token ack = %d, want 403", resp.StatusCode)
	}
	resp, res := ts.doRequest(t, "POST", path, nil, authHeader(write.Secret)...)
	var v incidentView
	_ = json.Unmarshal(res.Data, &v)
	if resp.StatusCode != http.StatusOK || v.Ack == nil || v.Ack.By != "토큰 ci-deploy" || v.Ack.ByUserID != nil {
		t.Fatalf("write token ack = %d %s", resp.StatusCode, res.Data)
	}
	if resp, _ := ts.doRequest(t, "DELETE", path, nil, authHeader(viewer)...); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("viewer withdrew a token's acknowledgement: %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "DELETE", path, nil, authHeader(admin)...); resp.StatusCode != http.StatusOK {
		t.Fatalf("admin unack = %d", resp.StatusCode)
	}
}
