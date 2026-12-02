package checker

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"syscall"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

// Messages for an environment that cannot ping at all, so the cause and the fix read without the
// raw socket error (docs/guide/uptime-monitors.md "Ping 권한" quotes them).
const (
	PingNotPermittedMessage = "Ping을 보낼 권한이 없습니다. 커널 설정 net.ipv4.ping_group_range에 컨테이너 그룹을 허용하세요"
	PingUnsupportedMessage  = "이 환경에서는 Ping을 보낼 수 없습니다. 운영체제가 권한 없는 ICMP 소켓을 지원하지 않습니다"
)

// pingUnsupported reports a socket error meaning the OS offers no unprivileged ICMP socket at all.
func pingUnsupported(err error) bool {
	var errno syscall.Errno
	if !errors.As(err, &errno) {
		return false
	}
	switch errno {
	case syscall.EPROTONOSUPPORT, syscall.ESOCKTNOSUPPORT, syscall.EAFNOSUPPORT,
		10043, 10044, 10047: // Windows WSAEPROTONOSUPPORT, WSAESOCKTNOSUPPORT, WSAEAFNOSUPPORT
		return true
	}
	return false
}

// ICMPChecker sends one echo request per check over an unprivileged ICMP socket
// ("udp4"/"udp6"), which needs no root or CAP_NET_RAW. Linux allows it for groups in
// net.ipv4.ping_group_range; Docker 20.10+ opens that range to every group in a container.
type ICMPChecker struct{}

// NewICMPChecker creates a ping checker.
func NewICMPChecker() *ICMPChecker { return &ICMPChecker{} }

// Check pings config.Host once and fails on timeout or an unreachable reply.
func (c *ICMPChecker) Check(config *models.TCPConfig) *CheckResult {
	result := &CheckResult{CheckedAt: time.Now()}
	fail := func(format string, args ...any) *CheckResult {
		result.Status = models.CheckStatusFailure
		result.ErrorMessage = fmt.Sprintf(format, args...)
		return result
	}

	timeout := time.Duration(config.Timeout) * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	ips, err := netguard.Resolve(ctx, config.Host)
	if err != nil {
		return fail("%v", err)
	}
	ip := ips[0].IP

	network, listen, proto := "udp4", "0.0.0.0", 1
	var echo icmp.Type = ipv4.ICMPTypeEcho
	if ip.To4() == nil {
		network, listen, proto, echo = "udp6", "::", 58, ipv6.ICMPTypeEchoRequest
	}
	conn, err := icmp.ListenPacket(network, listen)
	if err != nil {
		switch {
		case errors.Is(err, os.ErrPermission):
			return fail("%s", PingNotPermittedMessage)
		case pingUnsupported(err):
			return fail("%s", PingUnsupportedMessage)
		}
		return fail("Ping 소켓을 열지 못했습니다: %v", err)
	}
	defer conn.Close()

	// The kernel replaces the ID with the socket's own port on unprivileged sockets and
	// routes replies to this socket only, so the sequence number is enough to match.
	seq := int(time.Now().UnixNano() & 0xffff)
	msg, _ := (&icmp.Message{Type: echo, Body: &icmp.Echo{ID: os.Getpid() & 0xffff, Seq: seq, Data: []byte("everyup")}}).Marshal(nil)

	deadline := time.Now().Add(timeout)
	_ = conn.SetDeadline(deadline)
	start := time.Now()
	if _, err := conn.WriteTo(msg, &net.UDPAddr{IP: ip}); err != nil {
		return fail("Ping을 보내지 못했습니다: %v", err)
	}

	buf := make([]byte, 1500)
	for {
		n, _, err := conn.ReadFrom(buf)
		if err != nil {
			result.ResponseTime = int(time.Since(start).Milliseconds())
			var netErr net.Error
			if errors.As(err, &netErr) && netErr.Timeout() {
				return fail("%dms 안에 %s의 Ping 응답이 없습니다", config.Timeout, ip)
			}
			return fail("Ping 실패: %v", err)
		}
		reply, err := icmp.ParseMessage(proto, buf[:n])
		if err != nil {
			continue
		}
		// Unreachable errors arrive as a read error (EHOSTUNREACH), not as a message.
		if echoReply, ok := reply.Body.(*icmp.Echo); ok && echoReply.Seq == seq {
			result.ResponseTime = int(time.Since(start).Milliseconds())
			result.Status = models.CheckStatusSuccess
			return result
		}
	}
}
