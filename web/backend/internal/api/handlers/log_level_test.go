package handlers

import (
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/models"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
)

func TestInferLogLevelByFormat(t *testing.T) {
	const e, w, i, d, tr = models.LogLevelError, models.LogLevelWarn, models.LogLevelInfo, models.LogLevelDebug, models.LogLevelTrace
	access := func(request, rest string) string {
		return `203.0.113.7 - - [26/Dec/2026:10:00:00 +0900] "` + request + `" ` + rest
	}
	for _, tc := range []struct {
		format, line string
		want         models.LogLevel
	}{
		{"nginx error", `2026/12/26 10:00:00 [emerg] 1#1: bind() to 0.0.0.0:80 failed`, e},
		{"nginx error", `2026/12/26 10:00:00 [alert] 12#12: worker process 13 exited on signal 9`, e},
		{"nginx error", `2026/12/26 10:00:00 [crit] 12#12: *1 SSL_do_handshake() failed`, e},
		{"nginx error", `2026/12/26 10:00:00 [error] 12#12: *1 open() "/srv/info.html" failed`, e},
		{"nginx error", `2026/12/26 10:00:00 [warn] 12#12: *1 an upstream response is buffered`, w},
		{"nginx error", `2026/12/26 10:00:00 [notice] 1#1: signal process started, error log reopened`, i},
		{"nginx error", `2026/12/26 10:00:00 [info] 12#12: *1 client closed connection`, i},
		{"nginx error", `2026/12/26 10:00:00 [debug] 12#12: *1 http cleanup add`, d},
		{"apache error", `[Sat Dec 26 10:00:00.123456 2026] [core:error] [pid 1:tid 2] AH00126: Invalid URI`, e},
		{"apache error", `[Sat Dec 26 10:00:00.123456 2026] [core:crit] [pid 1] AH00529: htaccess unreadable`, e},
		{"apache error", `[Sat Dec 26 10:00:00.123456 2026] [mpm_event:alert] [pid 1] no children`, e},
		{"apache error", `[Sat Dec 26 10:00:00.123456 2026] [ssl:warn] [pid 1] AH01909: bad name`, w},
		{"apache error", `[Sat Dec 26 10:00:00.123456 2026] [mpm_event:notice] [pid 1] AH00489: resuming`, i},

		{"access", access("GET /api/debug HTTP/1.1", `200 12 "-" "curl/8.0"`), i},
		{"access", access("GET /errors?page=2 HTTP/1.1", `200 12 "https://example.com/error" "trace"`), i},
		{"access", access("GET /static/error.css HTTP/2.0", `304 0 "-" "-"`), i},
		{"access", access("GET /search?level=error&q=warn HTTP/1.1", `404 12 "-" "-"`), i},
		{"access", access("GET /health HTTP/1.1", `500 12 "-" "-"`), e},
		{"access", access("POST /api/info HTTP/1.1", `503 12`), e},
		{"access", access(`GET /a\"b HTTP/1.1`, `502 12`), e},
		{"access", access("GET /not-found HTTP/1.1", `499 0`), i},
		{"access", access("-", `408 0 "-" "-"`), i},
		{"access", access(`\x16\x03\x01 error`, `400 157 "-" "-"`), i},
		{"access, long path", access("GET /"+strings.Repeat("a", 200)+" HTTP/1.1", `500 12`), e},
		{"access, virtual host", `error.example.com:443 ` + access("GET / HTTP/1.1", `200 5`), i},
		{"uvicorn", `INFO:     127.0.0.1:5000 - "GET /debug HTTP/1.1" 200 OK`, i},
		{"uvicorn", `INFO:     127.0.0.1:5000 - "GET /debug HTTP/1.1" 500 Internal Server Error`, e},
		{"django", `WARNING "GET /x HTTP/1.1" 404 179`, w},
		{"IIS", `2026-12-26 01:00:00 10.0.0.4 GET /api/debug - 80 - 10.0.0.9 Mozilla/5.0+(Windows) - 200 0 0 15`, i},
		{"IIS", `2026-12-26 01:00:00 10.0.0.4 GET /error.aspx level=error 443 - 10.0.0.9 - - 200 0 0 15`, i},
		{"IIS", `2026-12-26 01:00:00 10.0.0.4 GET /a debug 443 - 10.0.0.9 error https://x.com/ 404 0 2 15`, i},
		{"IIS", `2026-12-26 01:00:00 W3SVC1 WEB1 10.0.0.4 GET /Trace/Error.css - 443 debug.example.com 200`, i},
		{"path without a status", `GET /api/debug took 12ms`, i},
		{"path without a status", `GET C:\logs\error\app.txt`, i},
		{"file", `loaded error.css and debug-panel.min.js`, i},
		{"domain", `connected to debug.example.com, info@example.com`, i},
		{"domain", `connected to error-api.example.com:443`, i},
		{"URL", `redirect to https://example.com/?level=error&x=1`, i},
		{"level next to a path", `ERROR /api/debug failed`, e},
		{"level next to a path", `/api/debug ERROR timeout`, e},
		{"level next to a request", `2026-12-26 10:00:00 GET /orders ERROR timeout after 30 seconds`, e},

		{"syslog", `Dec 26 10:00:00 web1 kern.crit kernel: Out of memory`, e},
		{"syslog", `Dec 26 10:00:00 web1 daemon.err sshd[1]: bad`, e},
		{"syslog", `2026-12-26T10:00:00Z web1 app severity=alert disk full`, e},
		{"syslog", `2026-12-26T10:00:00Z web1 EMERG system is unusable`, e},
		{"capitals", `CRITICAL:root:out of disk`, e},
		{"capitals", `2026-12-26 10:00:00 FATAL could not start`, e},
		{"capitals", `PANIC: could not write to file`, e},
		{"java.util.logging", `SEVERE: Exception starting filter`, e},
		{"serilog", `[10:00:00 ERR] Failed`, e},
		{"serilog", `[10:00:00 WRN] Slow`, w},
		{"zerolog", "\x1b[90m10:00AM\x1b[0m \x1b[31mERR\x1b[0m failed", e},
		{".NET", `crit: Microsoft.Hosting[0]`, e},
		{".NET", `fail: Microsoft.AspNetCore.Server.Kestrel[13]`, e},
		{".NET", `dbug: Microsoft.Hosting[1]`, d},
		{"ordinary words", `alert sent to 3 people, critical section left`, i},

		{"JSON", `{"level":"error","msg":"failed"}`, e},
		{"JSON", `{"time":"2026-12-26T10:00:00Z","level":"INFO","msg":"error budget left"}`, i},
		{"JSON", `{"msg":"error budget left","level":"info"}`, i},
		{"JSON", `{"severity":"CRITICAL","message":"x"}`, e},
		{"JSON", `{"level":50,"time":1,"msg":"pino"}`, e},
		{"JSON", `{"level":30,"time":1,"msg":"error"}`, i},
		{"JSON access", `{"method":"GET","path":"/api/debug","status":200}`, i},
		{"JSON access", `{"request":"GET /info HTTP/1.1","status":"502"}`, e},
		{"JSON access", `{"level":"info","method":"GET","uri":"/x","status":500}`, e},
		{"JSON, no level", `{"msg":"error: connection refused"}`, e},
		{"JSON, cut", `{"level":"error","msg":"fai`, e},
		{"logfmt", `time="2026-12-26T10:00:00Z" level=error msg="failed"`, e},
		{"logfmt", `level=warning msg="slow" path=/api/error`, w},
		{"logfmt", `ts=1 level=info msg="no error"`, i},
		{"logfmt", `level=fatal msg=x`, e},
		{"java", `2026-12-26 10:00:00.123 DEBUG 1 --- [exec-8] o.s.jdbc.core.JdbcTemplate : SET ERROR_MESSAGE = ?`, d},
		{"java", `2026-12-26 10:00:00.123 ERROR 1 --- [main] c.e.App : failed`, e},
		{"java", `10:00:00.123 [main] WARN  com.example.App - slow`, w},
		{"java", `[10:00:00] [Server thread/ERROR]: failed`, e},
		{"java", `Exception in thread "main" java.lang.NullPointerException`, e},
		{"java", `java.lang.Exception: boom`, e},
		{"java", `Dec 26, 2026 10:00:00 AM com.example.App main INFO: started`, i},
		{"python", `2026-12-26 10:00:00,123 - app - WARNING - slow`, w},
		{"python", `2026-12-26 10:00:00,123-ERROR-failed`, e},
		{"python", `ERROR:root:failed`, e},
		{"python", `[2026-12-26 10:00:00,123: ERROR/ForkPoolWorker-1] Task failed`, e},
		{"node", `Error: connect ECONNREFUSED 127.0.0.1:5432`, e},
		{"node", "\x1b[32m[Nest] 1  - \x1b[39m12/26/2026, 10:00:00 AM \x1b[31m  ERROR\x1b[39m [App] failed", e},
		{"node", `debug: cache miss`, d},
		{"go", `2026/12/26 10:00:00 ERROR failed err=EOF`, e},
		{"go", `panic: runtime error: index out of range`, e},
		{"go", `ERRO[0000] failed`, e},
		{"go", `2026-12-26T10:00:00.000Z	debug	app/main.go:10	x`, d},
		{"php", `[2026-12-26 10:00:00] production.ERROR: failed`, e},
		{"php", `[2026-12-26T10:00:00+09:00] request.CRITICAL: Uncaught PHP Exception`, e},
		{"rust", `2026-12-26T10:00:00Z TRACE app: x`, tr},
		{"plain", `just a normal line`, i},
		{"plain", `INFO 1 --- request completed with no error`, i},
		{"level later in the line", strings.Repeat("x", 80) + ` error`, i},
	} {
		if got := inferLogLevel(tc.line); got != tc.want {
			t.Errorf("%s: %q = %q, want %q", tc.format, tc.line, got, tc.want)
		}
	}
}

func TestContainerLogLevelIsReadFromTheLine(t *testing.T) {
	record := &logspb.LogRecord{
		SeverityNumber: logspb.SeverityNumber_SEVERITY_NUMBER_INFO, SeverityText: "INFO",
		Attributes: []*commonpb.KeyValue{{Key: "everyup.target.key", Value: stringValue("shop/web")}},
		Body:       stringValue("2026/12/26 10:00:00 [crit] 1#1: failed"),
	}
	if entry, fields := logRecordToEntry(record, nil); entry.Level != models.LogLevelError || fields.severityNumber != 0 {
		t.Fatalf("level %q, severity number %d", entry.Level, fields.severityNumber)
	}
}
