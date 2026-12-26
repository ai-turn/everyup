package checker

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"syscall"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// failWith marks the result failed with a readable message and keeps the raw error as its detail,
// which the UI shows only on demand (tooltip). Outage titles and alerts carry the message alone.
func (r *CheckResult) failWith(message string, err error) *CheckResult {
	r.Status = models.CheckStatusFailure
	r.ErrorMessage = message
	if err != nil {
		r.ErrorDetail = err.Error()
	}
	return r
}

// errnoIn reports whether err wraps one of codes. Windows reports socket errors as WSA codes, which
// the syscall constants do not cover, so callers list those numbers too.
func errnoIn(err error, codes ...syscall.Errno) bool {
	var errno syscall.Errno
	if !errors.As(err, &errno) {
		return false
	}
	for _, code := range codes {
		if errno == code {
			return true
		}
	}
	return false
}

// describeError turns a connection error into the cause a user can act on, with a hint where one
// helps. timeout is the monitor's own limit, named in the timeout message.
func describeError(err error, timeout time.Duration) string {
	var dnsErr *net.DNSError
	var headerErr tls.RecordHeaderError
	var certErr *tls.CertificateVerificationError
	var unknownAuthority x509.UnknownAuthorityError
	var hostnameErr x509.HostnameError
	var netErr net.Error
	switch {
	case errors.Is(err, netguard.ErrMetadataTarget):
		return "링크 로컬·클라우드 메타데이터 주소는 체크할 수 없습니다"
	case errors.Is(err, netguard.ErrPrivateTarget):
		return fmt.Sprintf("내부 주소라서 체크하지 않았습니다. EveryUp 서버에서 docker-compose.yml과 같은 폴더의 .env에 %s=true를 추가하고 docker compose up -d를 실행하세요", netguard.AllowPrivateEnv)
	case errors.As(err, &dnsErr):
		if dnsErr.IsTimeout {
			return "DNS 조회 시간이 초과되었습니다. DNS 서버 상태를 확인하세요"
		}
		return fmt.Sprintf("%s의 주소를 찾지 못했습니다. EveryUp 컨테이너에서 찾을 수 있는 이름인지 확인하세요", dnsErr.Name)
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()):
		return fmt.Sprintf("시간 초과: %dms 안에 응답이 없습니다", timeout.Milliseconds())
	case errnoIn(err, syscall.ECONNREFUSED, 10061): // 10061: Windows WSAECONNREFUSED
		return "연결이 거부되었습니다. 포트가 열려 있고 서비스가 실행 중인지 확인하세요"
	case errnoIn(err, syscall.ECONNRESET, syscall.ECONNABORTED, 10053, 10054): // WSAECONNABORTED, WSAECONNRESET
		return "대상 서버가 연결을 끊었습니다"
	case errnoIn(err, syscall.EHOSTUNREACH, syscall.ENETUNREACH, 10051, 10065): // WSAENETUNREACH, WSAEHOSTUNREACH
		return "호스트에 연결할 수 없습니다. 네트워크 경로와 방화벽을 확인하세요"
	case errors.As(err, &headerErr), strings.Contains(err.Error(), "server gave HTTP response to HTTPS client"):
		return "TLS 연결에 실패했습니다. 이 포트는 https가 아니라 http로 응답합니다. 주소를 http://로 바꿔 보세요"
	case errors.As(err, &certErr), errors.As(err, &unknownAuthority), errors.As(err, &hostnameErr):
		return "TLS 인증서 검증에 실패했습니다"
	case strings.Contains(err.Error(), "tls:"):
		return "TLS 연결에 실패했습니다. 주소의 http/https와 포트를 확인하세요"
	case errors.Is(err, errTooManyRedirects):
		return "리다이렉트가 10번을 넘었습니다. 주소가 리다이렉트를 반복하는지 확인하세요"
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return "대상 서버가 응답 없이 연결을 끊었습니다"
	}
	return "연결에 실패했습니다"
}

// errTooManyRedirects stops a redirect loop; describeError names it.
var errTooManyRedirects = errors.New("too many redirects")

// describeStatus explains an unexpected HTTP status. The code leads the message because outage titles
// show the message alone.
func describeStatus(code, expected int) string {
	if expected > 0 {
		return fmt.Sprintf("HTTP %d: 성공 상태 코드(%d)가 아닙니다", code, expected)
	}
	switch {
	case code == http.StatusNotFound:
		return "HTTP 404: 페이지를 찾을 수 없습니다. 주소 경로를 확인하세요"
	case code == http.StatusUnauthorized || code == http.StatusForbidden:
		return fmt.Sprintf("HTTP %d: 인증이 필요하거나 거부되었습니다. 요청 헤더를 확인하세요", code)
	case code == http.StatusTooManyRequests:
		return "HTTP 429: 요청이 너무 많아 거부되었습니다. 체크 주기를 늘려 보세요"
	case code >= 500:
		return fmt.Sprintf("HTTP %d: 서버 오류 응답입니다", code)
	case code >= 400:
		return fmt.Sprintf("HTTP %d: 요청이 거부되었습니다", code)
	}
	return fmt.Sprintf("HTTP %d: 성공(2xx) 응답이 아닙니다", code)
}
