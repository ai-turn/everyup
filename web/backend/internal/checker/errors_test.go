package checker

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

func TestDescribeError(t *testing.T) {
	opErr := func(errno syscall.Errno) error {
		return &net.OpError{Op: "dial", Net: "tcp", Err: os.NewSyscallError("connect", errno)}
	}
	cases := []struct {
		name string
		err  error
		want string
	}{
		{"refused", opErr(syscall.ECONNREFUSED), "연결이 거부되었습니다"},
		{"refused on windows", opErr(10061), "연결이 거부되었습니다"},
		{"reset", opErr(syscall.ECONNRESET), "대상 서버가 연결을 끊었습니다"},
		{"unreachable", opErr(syscall.EHOSTUNREACH), "호스트에 연결할 수 없습니다"},
		{"dns not found", fmt.Errorf("failed to resolve hostname 'nope.example': %w", &net.DNSError{Err: "no such host", Name: "nope.example", IsNotFound: true}), "nope.example의 주소를 찾지 못했습니다"},
		{"dns timeout", &net.DNSError{Err: "i/o timeout", Name: "x", IsTimeout: true}, "DNS 조회 시간이 초과되었습니다"},
		{"deadline", fmt.Errorf("Get \"https://x\": %w", context.DeadlineExceeded), "시간 초과: 3000ms 안에 응답이 없습니다"},
		{"private", fmt.Errorf("request blocked: %w", fmt.Errorf("10.0.0.1 is a %w", netguard.ErrPrivateTarget)), netguard.AllowPrivateEnv},
		{"metadata", fmt.Errorf("request blocked: %w", netguard.ErrMetadataTarget), "메타데이터 주소"},
		{"tls on plain port", tls.RecordHeaderError{Msg: "first record does not look like a TLS handshake"}, "http로 응답합니다"},
		{"tls alert", errors.New("remote error: tls: handshake failure"), "TLS 연결에 실패했습니다"},
		{"redirect loop", fmt.Errorf("Get \"x\": %w", errTooManyRedirects), "리다이렉트가 10번을 넘었습니다"},
		{"closed without reply", fmt.Errorf("Get \"x\": %w", io.EOF), "대상 서버가 응답 없이 연결을 끊었습니다"},
		{"unknown", errors.New("something odd"), "연결에 실패했습니다"},
	}
	for _, tc := range cases {
		if got := describeError(tc.err, 3*time.Second); !strings.Contains(got, tc.want) {
			t.Errorf("%s: %q, want it to contain %q", tc.name, got, tc.want)
		}
	}
}

func TestDescribeStatus(t *testing.T) {
	cases := []struct {
		code, expected int
		want           string
	}{
		{503, 0, "HTTP 503: 서버 오류 응답입니다"},
		{404, 0, "HTTP 404: 페이지를 찾을 수 없습니다"},
		{401, 0, "인증이 필요하거나 거부되었습니다"},
		{429, 0, "체크 주기를 늘려 보세요"},
		{418, 0, "HTTP 418: 요청이 거부되었습니다"},
		{304, 0, "성공(2xx) 응답이 아닙니다"},
		{200, 204, "HTTP 200: 성공 상태 코드(204)가 아닙니다"},
	}
	for _, tc := range cases {
		if got := describeStatus(tc.code, tc.expected); !strings.Contains(got, tc.want) {
			t.Errorf("%d/%d: %q, want %q", tc.code, tc.expected, got, tc.want)
		}
	}
}

// Real connections: the readable message goes in ErrorMessage, the raw error in ErrorDetail.
func TestCheckersExplainFailures(t *testing.T) {
	allowPrivate(t, true)
	closed, _ := net.Listen("tcp", "127.0.0.1:0")
	port := closed.Addr().(*net.TCPAddr).Port
	closed.Close()

	res := NewTCPChecker().Check(&models.TCPConfig{Host: "127.0.0.1", Port: port, Timeout: 2000})
	if !strings.HasPrefix(res.ErrorMessage, "연결이 거부되었습니다") || !strings.Contains(res.ErrorDetail, "127.0.0.1") {
		t.Errorf("tcp refused: message %q, detail %q", res.ErrorMessage, res.ErrorDetail)
	}

	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/down" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		time.Sleep(500 * time.Millisecond)
	}))
	defer slow.Close()
	c := NewHTTPChecker()
	if res := c.Check(&models.HTTPConfig{URL: slow.URL + "/down", Method: "GET", Timeout: 2000}); res.ErrorMessage != "HTTP 503: 서버 오류 응답입니다" || res.ErrorDetail != "" {
		t.Errorf("http 503: message %q, detail %q", res.ErrorMessage, res.ErrorDetail)
	}
	if res := c.Check(&models.HTTPConfig{URL: slow.URL, Method: "GET", Timeout: 100}); res.ErrorMessage != "시간 초과: 100ms 안에 응답이 없습니다" || !strings.Contains(res.ErrorDetail, "deadline") {
		t.Errorf("http timeout: message %q, detail %q", res.ErrorMessage, res.ErrorDetail)
	}
	if res := c.Check(&models.HTTPConfig{URL: strings.Replace(slow.URL, "http://", "https://", 1), Method: "GET", Timeout: 2000}); !strings.Contains(res.ErrorMessage, "http로 응답합니다") {
		t.Errorf("https to a plain port: message %q, detail %q", res.ErrorMessage, res.ErrorDetail)
	}
	if res := c.Check(&models.HTTPConfig{URL: fmt.Sprintf("http://127.0.0.1:%d", port), Method: "GET", Timeout: 2000}); !strings.HasPrefix(res.ErrorMessage, "연결이 거부되었습니다") {
		t.Errorf("http refused: message %q, detail %q", res.ErrorMessage, res.ErrorDetail)
	}
}
