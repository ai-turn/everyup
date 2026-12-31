package alerter

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Every kind of alert, as the body each channel really posts. All channels carry the same title,
// sentence, rows and links; only the markup differs.
func TestChannels_SayTheSame(t *testing.T) {
	t.Setenv("EVERYUP_PUBLIC_URL", "https://up.example.com")
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { t.Setenv("EVERYUP_PUBLIC_URL", ""); config.Load("") })

	var body map[string]interface{}
	client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		body = nil
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("ok")), Header: http.Header{}}, nil
	})}
	old := httpClient
	httpClient = client
	t.Cleanup(func() { httpClient = old })

	at := time.Date(2026, 12, 25, 11, 20, 3, 0, time.FixedZone("KST", 9*3600))
	const (
		when    = "시각: 2026-12-25 11:20:03 KST"
		history = "https://up.example.com/alerts?tab=history"
		red     = 0xef4444
		yellow  = 0xf59e0b
		green   = 0x10b981
		blue    = 0x3b82f6
	)
	rule := func(typ models.AlertRuleType, metric models.AlertMetric, op models.AlertOperator, threshold float64, duration int) string {
		return criterion(models.AlertRule{Type: typ, Metric: metric, Operator: op, Threshold: threshold, Duration: duration})
	}
	errorRate := rule("request", "error_rate", "gt", 5, 5)
	memory := rule("resource", "memory", "gt", 85, 3)
	diskHeadline, diskMessage := forecastWording(DiskForecast{Mount: "/data", Percent: 86.2, HoursLeft: 5.2, BytesPerHour: 2.4 * testGB}, false)
	diskBack, diskBackMessage := forecastWording(DiskForecast{Mount: "/data", Percent: 40}, true)
	long := strings.Repeat("가<나&", 1250) // 5,000 characters

	for _, tc := range []struct {
		name      string
		n         Notification
		emoji     string
		color     int
		title     string
		message   string // as sent; "" for a cut one
		criterion string
		link, ack string
	}{
		{"error rate", Notification{AlertType: AlertTypeApiRequest, ServiceID: "a1", ServiceName: "orders-api", ServerName: "docker-host", Severity: "critical",
			Message: requestSentence("error_rate", 12, 5*time.Minute, false), Criterion: errorRate, AckID: "b-7"},
			"🔴", red, "[심각] docker-host / orders-api", "최근 5분의 오류율이 12.0%입니다", "5% 초과", "https://up.example.com/incidents/b-7", "https://up.example.com/incidents/b-7?ack=1"},
		{"error rate recovery", Notification{AlertType: AlertTypeApiRequest, ServiceID: "a1", ServiceName: "orders-api", ServerName: "docker-host", Severity: "info", Recovered: true,
			Message: requestSentence("error_rate", 1.2, 5*time.Minute, true), Criterion: errorRate, AckID: "b-7", StartedAt: at.Add(-12 * time.Minute)},
			"✅", green, "[복구] docker-host / orders-api", "오류율이 정상으로 돌아왔습니다(1.2%)", "5% 초과\n지속 시간: 12분", "https://up.example.com/incidents/b-7", ""},
		{"error rate of a whole Collector", Notification{AlertType: AlertTypeApiRequest, ServiceName: "docker-host", ServerID: "s1", ServerName: "docker-host", Severity: "critical",
			Message: requestSentence("error_rate", 12, 5*time.Minute, false), Criterion: errorRate},
			"🔴", red, "[심각] docker-host", "최근 5분의 오류율이 12.0%입니다", "5% 초과", "https://up.example.com/servers/s1/api?at=2026-12-25T02%3A20%3A03Z", ""},
		{"latency", Notification{AlertType: AlertTypeApiRequest, ServiceName: "orders-api", Severity: "warning",
			Message: requestSentence("latency_p95", 820, 5*time.Minute, false), Criterion: rule("request", "latency_p95", "gte", 800, 5)},
			"🟡", yellow, "[경고] orders-api", "최근 5분의 응답 시간 p95가 820ms입니다", "800ms 이상", history, ""},
		{"API status", Notification{AlertType: AlertTypeApiRequest, ServiceID: "a1", ServiceName: "order_api*", ServerName: "docker_host", Severity: "critical",
			Message: apiRequestSentence("GET", "/orders", 500, 120), Criterion: rule("log", "api_status_code", "gte", 500, 1)},
			"🔴", red, "[심각] docker_host / order_api*", "GET /orders → 500(120ms)", "API 상태 코드 500 이상", history, ""},
		{"metric", Notification{AlertType: AlertTypeOtelMetric, ServiceName: "orders-api", ServerName: "docker-host", Metric: "http.server.errors", Severity: "warning",
			Message: "http.server.errors 값이 12건입니다", Criterion: "10.5건 초과"},
			"🟡", yellow, "[경고] docker-host / orders-api", "http.server.errors 값이 12건입니다", "10.5건 초과", history, ""},
		{"memory", Notification{AlertType: AlertTypeResource, HostID: "h1", HostName: "docker-host", ServerName: "docker-host", Severity: "critical",
			Message: usageSentence("memory", 91.2, false), Criterion: memory},
			"🔴", red, "[심각] docker-host", "메모리 사용률이 91.2%입니다", "3분 동안 85% 초과", "https://up.example.com/infrastructure/h1", ""},
		{"memory recovery", Notification{AlertType: AlertTypeResource, HostID: "h1", HostName: "docker-host", Severity: "info", Recovered: true,
			Message: usageSentence("memory", 72, true), Criterion: memory, AckID: "b-8", StartedAt: at.Add(-26 * time.Hour)},
			"✅", green, "[복구] docker-host", "메모리 사용률이 정상으로 돌아왔습니다(72.0%)", "3분 동안 85% 초과\n지속 시간: 1일 2시간", "https://up.example.com/incidents/b-8", ""},
		{"disk filling up", Notification{AlertType: AlertTypeResource, HostID: "h1", HostName: "docker-host", Severity: "warning", Headline: diskHeadline, Message: diskMessage,
			Criterion: rule("resource", "disk_forecast", "lte", 24, 1), AckID: "b-9"},
			"🟡", yellow, "[경고] docker-host: /data 디스크가 약 5시간 뒤 가득 찹니다", "현재 사용률은 86.2%이고, 시간당 2.4GB씩 늘고 있습니다", "가득 찰 때까지 24시간 이하",
			"https://up.example.com/incidents/b-9", "https://up.example.com/incidents/b-9?ack=1"},
		{"disk filling up recovery", Notification{AlertType: AlertTypeResource, HostID: "h1", HostName: "docker-host", Severity: "info", Recovered: true, Headline: diskBack, Message: diskBackMessage,
			Criterion: rule("resource", "disk_forecast", "lte", 24, 1), AckID: "b-9", StartedAt: at.Add(-12 * time.Minute)},
			"✅", green, "[복구] docker-host: /data 디스크가 곧 가득 찰 상태에서 벗어났습니다", "현재 사용률은 40.0%입니다", "가득 찰 때까지 24시간 이하\n지속 시간: 12분",
			"https://up.example.com/incidents/b-9", ""},
		{"no report", Notification{AlertType: AlertTypeResource, HostID: "h1", HostName: "docker-host", Severity: "critical",
			Message: noReportSentence(5, "Docker Collector", false), Criterion: rule("resource", "no_report", "gte", 1, 5)},
			"🔴", red, "[심각] docker-host", "5분째 데이터가 수신되지 않습니다(Docker Collector)", "", "https://up.example.com/infrastructure/h1", ""},
		{"container stopped", Notification{AlertType: AlertTypeEndpoint, ServiceID: "a1/web", ServiceName: "web", ServerName: "docker-host", Severity: "critical",
			Message: uptimeSentence("container_down", 1, 0, "Exited (137) 5 seconds ago"), Criterion: rule("service", "container_down", "gte", 1, 3)},
			"🔴", red, "[심각] docker-host / web", "컨테이너가 멈췄습니다: Exited (137) 5 seconds ago", "", "https://up.example.com/services/a1/web", ""},
		{"HTTP status", Notification{AlertType: AlertTypeEndpoint, ServiceID: "m1", ServiceName: "결제 API", ServerName: "prod", Severity: "critical",
			Message: uptimeSentence("http_status", 500, 500, "HTTP 500: 서버 오류 응답입니다"), Criterion: rule("service", "http_status", "gte", 400, 3), AckID: "12"},
			"🔴", red, "[심각] prod / 결제 API", "HTTP 500 응답을 받았습니다", "3회 연속 체크 실패", "https://up.example.com/uptime/m1", "https://up.example.com/incidents/12?ack=1"},
		{"monitor recovery", Notification{AlertType: AlertTypeEndpoint, ServiceID: "m1", ServiceName: "결제 API", ServerName: "prod", Severity: "info", Recovered: true,
			Message: uptimeRecoverySentence("http_status", 200, 200, ""), Criterion: rule("service", "http_status", "gte", 400, 3), AckID: "12", StartedAt: at.Add(-65 * time.Minute)},
			"✅", green, "[복구] prod / 결제 API", "정상으로 돌아왔습니다(HTTP 200)", "3회 연속 체크 실패\n지속 시간: 1시간 5분", "https://up.example.com/incidents/12", ""},
		{"container recovery", Notification{AlertType: AlertTypeEndpoint, ServiceID: "a1/web", ServiceName: "web", ServerName: "docker-host", Severity: "info", Recovered: true,
			Message: uptimeRecoverySentence("container_down", 0, 0, ""), Criterion: "3회 연속", StartedAt: at.Add(-45 * time.Second)},
			"✅", green, "[복구] docker-host / web", "컨테이너가 정상으로 돌아왔습니다", "3회 연속\n지속 시간: 45초", "https://up.example.com/services/a1/web", ""},
		{"certificate", Notification{AlertType: AlertTypeEndpoint, ServiceID: "m1", ServiceName: "결제 API", Severity: "warning",
			Message: uptimeSentence("cert_days_left", 14, 200, ""), Criterion: rule("service", "cert_days_left", "lte", 14, 1)},
			"🟡", yellow, "[경고] 결제 API", "TLS 인증서가 14일 뒤에 만료됩니다", "14일 이하", "https://up.example.com/uptime/m1", ""},
		{"acknowledged", ackNotice(Notification{AlertType: AlertTypeEndpoint, ServiceID: "m1", ServiceName: "결제 API", Severity: "critical", Criterion: "400 이상", AckID: "12"}, "박지호", "", at),
			"ℹ️", blue, "[정보] 결제 API", "박지호 님이 장애를 확인 처리했습니다", "", "https://up.example.com/uptime/m1", ""},
		{"breach acknowledged", ackNotice(Notification{AlertType: AlertTypeResource, HostID: "local", HostName: webHostName, AckID: "b-9"}, "박지호", "", at),
			"ℹ️", blue, "[정보] EveryUp 서버", "박지호 님이 장애를 확인 처리했습니다", "", "https://up.example.com/incidents/b-9", ""},
		{"error log", Notification{AlertType: AlertTypeLog, ServiceID: "a1:web", ServiceName: "web", ServerName: "docker-host", LogLevel: "error", Severity: "critical",
			Message: "<!channel> a_b *c* & done", Metadata: map[string]interface{}{"secretish": "x"}},
			"🔴", red, "[error 로그] docker-host / web", "<!channel> a_b *c* & done", "", history, ""},
		{"long warn log", Notification{AlertType: AlertTypeLog, ServiceID: "s", ServiceName: "web", LogLevel: "warn", Severity: "warning", Message: long},
			"🟡", yellow, "[warn 로그] web", "", "", history, ""},
		{"startup", Notification{AlertType: AlertTypeSystem, Severity: "info", Message: bootSentence},
			"ℹ️", blue, "[정보] EveryUp", "EveryUp이 시작됐습니다", "", history, ""},
		{"channel test", TestNotification(), "ℹ️", blue, "[EveryUp] 테스트 알림", "이 채널로 알림을 받을 수 있습니다", "", history, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.n.Time = at
			tail := "\n\n"
			if tc.criterion != "" {
				tail += "기준: " + tc.criterion + "\n"
			}
			tail += when + "\nEveryUp에서 보기: " + tc.link
			if tc.ack != "" {
				tail += "\n확인 처리: " + tc.ack
			}
			send := func(p AlertProvider) string {
				t.Helper()
				if err := p.Send(tc.n); err != nil {
					t.Fatal(err)
				}
				raw, _ := json.Marshal(body)
				return string(raw)
			}
			// check compares the plain text of a channel; a cut message ends with "…" within the limit.
			check := func(channel, got string, limit int, size func(string) int) {
				t.Helper()
				if tc.message != "" {
					if got != tc.message+tail {
						t.Errorf("%s:\n%s\nwant:\n%s", channel, got, tc.message+tail)
					}
					return
				}
				cut := strings.TrimSuffix(got, "…"+tail)
				if cut == got || !strings.HasPrefix(long, cut) || size(got) > limit || size(got) < limit-10 || !utf8.ValidString(got) {
					t.Errorf("%s: cut to %d of %d, ends %q", channel, size(got), limit, got[max(0, len(got)-200):])
				}
			}

			send(NewTelegramProvider("token", "chat"))
			text, _ := body["text"].(string)
			head := tc.emoji + " " + tc.title + "\n"
			if !strings.HasPrefix(text, head) || body["parse_mode"] != nil {
				t.Fatalf("telegram: %v", body)
			}
			check("telegram", strings.TrimPrefix(text, head), 4096-utf16Len(head), utf16Len)

			send(NewDiscordProvider("https://discord.com/api/webhooks/x"))
			embed := body["embeds"].([]interface{})[0].(map[string]interface{})
			if embed["title"] != tc.emoji+" "+tc.title || embed["color"] != float64(tc.color) {
				t.Errorf("discord: %v", embed)
			}
			check("discord", embed["description"].(string), 4096, utf16Len)

			ntfy := &NtfyProvider{cfg: models.NtfyConfig{ServerURL: "https://ntfy.example.com", Topic: "ops"}, client: client}
			send(ntfy)
			if body["title"] != tc.title || body["click"] != tc.link {
				t.Errorf("ntfy: %v", body)
			}
			check("ntfy", body["message"].(string), 4096, byteLen)

			raw := send(NewSlackProvider("https://hooks.slack.com/services/x"))
			att := body["attachments"].([]interface{})[0].(map[string]interface{})
			var sections []string
			for _, b := range att["blocks"].([]interface{}) {
				sections = append(sections, b.(map[string]interface{})["text"].(map[string]interface{})["text"].(string))
			}
			rest := strings.TrimPrefix(tail, "\n\n")
			rest = strings.Replace(rest, "EveryUp에서 보기: "+tc.link, "<"+tc.link+"|EveryUp에서 보기>", 1)
			rest = strings.Replace(rest, "확인 처리: "+tc.ack, "<"+tc.ack+"|확인 처리>", 1)
			if att["color"] != fmt.Sprintf("#%06x", tc.color) || sections[0] != tc.emoji+" *"+tc.title+"*" || sections[2] != rest {
				t.Errorf("slack: %v", raw)
			}
			if tc.message != "" && sections[1] != slackEscaper.Replace(tc.message) {
				t.Errorf("slack message: %q", sections[1])
			}
			if tc.message == "" && (utf16Len(sections[1]) > 3000 || utf16Len(sections[1]) < 2990 || !strings.HasSuffix(sections[1], "…")) {
				t.Errorf("slack: cut to %d", utf16Len(sections[1]))
			}
			if strings.Contains(sections[1], "<!channel>") {
				t.Error("slack: a log calls the whole channel")
			}

			html := htmlBody(tc.n)
			if !strings.Contains(html, "기준") == (tc.criterion != "") || !strings.Contains(html, "EveryUp에서 보기") || strings.Contains(html, "<!channel>") {
				t.Errorf("email: %s", html)
			}
			mail := plainText(tc.n, 0, nil)
			hook := buildWebhookPayload(tc.n)
			if mail != tc.n.Message+tail || hook.Message != tc.n.Message || hook.Title != tc.title {
				t.Errorf("email or webhook changed the text: %q / %q", mail, hook.Title)
			}
			if len(tc.n.Metadata) > 0 && (strings.Contains(raw+mail+text, "secretish") || hook.Metadata["secretish"] != "x") {
				t.Error("metadata belongs in the webhook only")
			}
		})
	}
}

func TestSentences(t *testing.T) {
	for want, got := range map[string]string{
		"컨테이너 healthcheck에 실패했습니다: Up 5 minutes (unhealthy)": uptimeSentence("container_down", 1, 0, "Up 5 minutes (unhealthy)"),
		"컨테이너 상태가 비정상입니다: Up 5 minutes (Paused)":             uptimeSentence("container_down", 1, 0, "Up 5 minutes (Paused)"),
		"체크에 실패했습니다":                                         uptimeSentence("http_status", 999, 0, ""),
		"시간 초과: 5000ms 안에 응답이 없습니다":                          uptimeSentence("http_status", 999, 0, "시간 초과: 5000ms 안에 응답이 없습니다"),
		"응답 시간이 3200ms입니다":                                   uptimeSentence("response_time", 3200, 200, ""),
		"TLS 인증서가 오늘 만료됩니다":                                  uptimeSentence("cert_days_left", 0, 200, ""),
		"TLS 인증서가 만료됐습니다":                                    uptimeSentence("cert_days_left", -2, 200, ""),
		"정상으로 돌아왔습니다(HTTP 200)":                              uptimeRecoverySentence("http_status", 200, 200, ""),
		"정상으로 돌아왔습니다":                                        uptimeRecoverySentence("http_status", 200, 0, ""),
		"응답 시간이 정상으로 돌아왔습니다(1200ms)":                         uptimeRecoverySentence("response_time", 1200, 200, ""),
		"TLS 인증서가 갱신됐습니다(90일 남음)":                            uptimeRecoverySentence("cert_days_left", 90, 200, ""),
		"컨테이너가 정상으로 돌아왔습니다":                                  uptimeRecoverySentence("container_down", 0, 0, ""),
		"컨테이너가 정상 종료됐습니다(종료 코드 0)":                           uptimeRecoverySentence("container_down", 0, 0, "Exited (0) 5 seconds ago"),
		"데이터 수신이 재개됐습니다(Docker Collector)":                   noReportSentence(0, "Docker Collector", true),
		"응답 시간 p99가 정상으로 돌아왔습니다(410ms)":                      requestSentence("latency_p99", 410, time.Minute, true),
		"GET /orders → 500":                                  apiRequestSentence("GET", "/orders", 500, 0),
	} {
		if got != want {
			t.Errorf("%q, want %q", got, want)
		}
	}
}

func TestOtelMetricWording(t *testing.T) {
	for _, tc := range []struct {
		unit             string
		value, threshold float64
		want             string
	}{
		{"", 12, 10, "m 값이 12입니다 / 10 초과"},
		{"{message}", 104, 100, "m 값이 104건입니다 / 100건 초과"},
		{"{connection}", 22, 20, "m 값이 22개입니다 / 20개 초과"},
		{"By", 524 << 20, 512 << 20, "m 값이 524 MiB입니다 / 512 MiB 초과"},
		{"s", 0.52, 0.5, "m 값이 520ms입니다 / 500ms 초과"},
		{"s", 1.25, 0.5, "m 값이 1.25s입니다 / 0.5s 초과"},
		{"1", 0.93, 0.9, "m 값이 93%입니다 / 90% 초과"},
		{"1", 0.0042, 0, "m 값이 0.42%입니다 / 0% 초과"},
	} {
		sentence, limit := otelMetricWording(models.AlertRule{MetricUnit: tc.unit, Threshold: tc.threshold, Operator: "gt"}, "m", tc.value)
		if got := sentence + " / " + limit; got != tc.want {
			t.Errorf("%q, want %q", got, tc.want)
		}
	}
}

// A check failure rule follows the check. When the code is no error by itself, the reason is told instead.
func TestServiceRuleEvaluator_FailureTheCodeDoesNotExplain(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	id := "m1"
	if err := database.NewAlertRuleRepository().Create(&models.AlertRule{ID: "r", Name: "r", Type: models.AlertRuleTypeService, ServiceID: &id,
		Metric: models.AlertMetricHTTPStatus, Operator: models.AlertOperatorGTE, Threshold: 400, Duration: 1,
		Severity: models.AlertSeverityCritical, IsEnabled: true, CreatedAt: time.Now(), UpdatedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	var sent []Notification
	e := NewServiceRuleEvaluator(NewManager())
	e.SetDispatch(func(n Notification, _ []string) { sent = append(sent, n) })
	for _, code := range []int{301, 500} {
		e.Evaluate(time.Now(), id, "web", code, 10, false, nil, "HTTP 301: 성공 상태 코드(200)가 아닙니다")
		e.Evaluate(time.Now(), id, "web", 200, 10, true, nil, "")
	}
	if len(sent) != 4 || sent[0].Message != "HTTP 301: 성공 상태 코드(200)가 아닙니다" || sent[0].Criterion != "체크 실패" ||
		sent[2].Message != "HTTP 500 응답을 받았습니다" || sent[2].Criterion != "체크 실패" || sent[3].Message != "정상으로 돌아왔습니다(HTTP 200)" {
		t.Fatalf("sent: %+v", sent)
	}
}

// The title names the server as the screens do, for every way an alert names its target.
func TestWithServer(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	now := time.Now()
	if _, err := database.DB.Exec(`INSERT INTO agents (id, name, last_seen_at, created_at, updated_at) VALUES ('a1', 'collector', ?, ?, ?)`, now, now, now); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('s1', 'docker-host', ?, ?)`, now, now); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE agents SET server_id = 's1' WHERE id = 'a1'`); err != nil {
		t.Fatal(err)
	}
	for want, n := range map[string]Notification{
		"[심각] docker-host / check":  {Severity: "critical", ServiceID: "a1/k", ServiceName: "check"},
		"[심각] docker-host / log":    {Severity: "critical", ServiceID: "a1:log", ServiceName: "log"},
		"[심각] docker-host / metric": {Severity: "critical", ServerKey: "a1", ServiceName: "metric"},
		"[심각] docker-host":          {Severity: "critical", HostID: "a1", HostName: "docker-host"},
		"[심각] gone":                 {Severity: "critical", ServiceID: "x", ServiceName: "gone"},
	} {
		if got := plainTitle(withServer(n)); got != want {
			t.Errorf("%q, want %q", got, want)
		}
	}
}

// The container runs in UTC; the screens show the reader's own zone.
func TestAlertTimeIsKST(t *testing.T) {
	lines := plainLines(Notification{Time: time.Date(2026, 12, 24, 17, 20, 3, 0, time.UTC)})
	if got := lines[len(lines)-1][1]; got != "2026-12-25 02:20:03 KST" {
		t.Fatalf("time = %q, want 2026-12-25 02:20:03 KST", got)
	}
}
