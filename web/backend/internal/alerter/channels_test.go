package alerter

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

var testAlert = Notification{
	RuleID: "r1", AlertType: AlertTypeEndpoint, ServiceID: "svc-1", ServiceName: "api-server",
	Metric: "response_time", Value: 1520, Threshold: 1000, Severity: "critical",
	Message: "Response time 1520ms on api-server", Time: time.Date(2026, 11, 30, 9, 0, 0, 0, time.UTC),
}

// User-chosen hosts go through the SSRF guard; httptest listens on loopback, so
// the providers must refuse it. The tests below build the provider directly.
func TestNewProvider_RefusesPrivateTargets(t *testing.T) {
	for typ, cfg := range map[string]string{
		ChannelTypeWebhook: `{"url":"http://127.0.0.1:9/hook"}`,
		ChannelTypeNtfy:    `{"serverUrl":"http://10.0.0.1","topic":"ops"}`,
		ChannelTypeEmail:   `{"host":"127.0.0.1","port":25,"security":"none","from":"a@b.c","to":["d@e.f"]}`,
	} {
		if _, err := NewProvider(typ, cfg); err == nil {
			t.Errorf("%s: private target accepted", typ)
		}
	}
}

func TestNewProvider_Validation(t *testing.T) {
	bad := map[string]string{
		"webhook without url":      `{"type":"webhook"}`,
		"webhook header injection": `{"url":"https://1.1.1.1/h","headerName":"X-Key","headerValue":"a\r\nX-Evil: 1"}`,
		"ntfy bad topic":           `{"topic":"has space"}`,
		"email password in clear":  `{"host":"1.1.1.1","security":"none","username":"u","password":"p","from":"a@b.c","to":["d@e.f"]}`,
		"email no recipient":       `{"host":"1.1.1.1","from":"a@b.c","to":[" "]}`,
		"email bad sender":         `{"host":"1.1.1.1","from":"nope","to":["d@e.f"]}`,
	}
	for name, cfg := range bad {
		typ := strings.Fields(name)[0]
		if _, err := NewProvider(typ, cfg); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestWebhookProvider_SendsStablePayload(t *testing.T) {
	var got WebhookPayload
	var header string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header = r.Header.Get("X-Key")
		json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()

	p := &WebhookProvider{cfg: models.WebhookConfig{URL: srv.URL, HeaderName: "X-Key", HeaderValue: "s3cret"}, client: srv.Client()}
	if err := p.Send(testAlert); err != nil {
		t.Fatal(err)
	}
	if header != "s3cret" || got.Version != 1 || got.Event != "alert" || got.Status != "firing" ||
		got.Severity != "critical" || got.Target.Type != "service" || got.Target.ID != "svc-1" ||
		got.Value == nil || *got.Value != 1520 || got.Title != "[심각] api-server" {
		t.Fatalf("payload = %+v, header %q", got, header)
	}

	recovered := testAlert
	recovered.Recovered, recovered.Severity, recovered.StartedAt = true, "info", testAlert.Time.Add(-time.Minute)
	p.Send(recovered)
	if got.StartedAt == nil || !got.StartedAt.Equal(recovered.StartedAt) || got.Status != "resolved" || got.Title != "[복구] api-server" {
		t.Fatalf("recovery payload = %+v", got)
	}

	srv.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(500) })
	if err := p.Send(testAlert); err == nil || strings.Contains(err.Error(), srv.URL) {
		t.Fatalf("5xx error = %v (must fail without echoing the URL)", err)
	}
}

func TestNtfyProvider_PriorityAndAuth(t *testing.T) {
	var got map[string]interface{}
	var auth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		json.NewDecoder(r.Body).Decode(&got)
	}))
	defer srv.Close()

	p := &NtfyProvider{cfg: models.NtfyConfig{ServerURL: srv.URL, Topic: "ops", Token: "tk_1"}, client: srv.Client()}
	if err := p.Send(testAlert); err != nil {
		t.Fatal(err)
	}
	if auth != "Bearer tk_1" || got["topic"] != "ops" || got["priority"] != float64(5) || got["title"] != "[심각] api-server" {
		t.Fatalf("ntfy message = %v, auth %q", got, auth)
	}
}

// fakeSMTP answers just enough SMTP for one plain (no TLS) delivery and returns the DATA.
func fakeSMTP(t *testing.T) (addr string, data <-chan string) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	out := make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		ln.Close()
		if err != nil {
			return
		}
		defer conn.Close()
		r := bufio.NewReader(conn)
		io.WriteString(conn, "220 fake\r\n")
		var body strings.Builder
		inData := false
		for {
			line, err := r.ReadString('\n')
			if err != nil {
				return
			}
			if inData {
				if line == ".\r\n" {
					inData = false
					out <- body.String()
					io.WriteString(conn, "250 ok\r\n")
				} else {
					body.WriteString(line)
				}
				continue
			}
			switch cmd := strings.ToUpper(strings.Fields(line)[0]); cmd {
			case "DATA":
				inData = true
				io.WriteString(conn, "354 go\r\n")
			case "QUIT":
				io.WriteString(conn, "221 bye\r\n")
				return
			default:
				io.WriteString(conn, "250 ok\r\n")
			}
		}
	}()
	return ln.Addr().String(), out
}

func TestEmailProvider_SendsMultipartKoreanMail(t *testing.T) {
	addr, data := fakeSMTP(t)
	host, port, _ := net.SplitHostPort(addr)
	p, err := NewEmailProvider(models.EmailConfig{Host: "1.1.1.1", Security: "none", From: "EveryUp <alerts@example.com>", To: []string{"ops@example.com", "dev@example.com"}})
	if err != nil {
		t.Fatal(err)
	}
	p.cfg.Host = host
	p.cfg.Port, _ = strconv.Atoi(port)
	p.dial = (&net.Dialer{}).DialContext

	if err := p.Send(testAlert); err != nil {
		t.Fatal(err)
	}
	msg := <-data
	for _, want := range []string{"Subject: =?UTF-8?q?", "multipart/alternative", "text/plain; charset=UTF-8", "text/html; charset=UTF-8", "To: <ops@example.com>, <dev@example.com>"} {
		if !strings.Contains(msg, want) {
			t.Errorf("mail lacks %q:\n%s", want, msg)
		}
	}
}
