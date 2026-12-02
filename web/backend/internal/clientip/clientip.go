// Package clientip is the one place that decides a request's client IP. Audit log rows, sign-in
// rate limits and lockouts, and API token "last used" all read it from here; a test fails if code
// calls Fiber's c.IP() directly.
//
// Behind a reverse proxy the TCP peer is the proxy. Forwarding headers are believed only when the
// peer is in EVERYUP_TRUSTED_PROXIES (empty by default: nothing is trusted, headers are ignored).
// Fiber's own ProxyHeader is not used: for X-Forwarded-For it returns the leftmost address, which
// the client writes itself, so a client behind a trusted proxy could still pick its IP. Here the
// list is read from the right, where each proxy appends what it saw, and trusted hops are skipped.
package clientip

import (
	"fmt"
	"net/netip"
	"strings"

	"github.com/gofiber/fiber/v2"
)

var (
	trusted []netip.Prefix
	header  = fiber.HeaderXForwardedFor
)

// Configure sets the trusted proxies (comma-separated IPs or CIDRs) and the header they set
// (X-Forwarded-For by default, or X-Real-IP). Call once at start, before serving.
func Configure(proxies, proxyHeader string) error {
	var list []netip.Prefix
	for _, raw := range strings.Split(proxies, ",") {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		p, err := netip.ParsePrefix(raw)
		if err != nil {
			addr, aerr := netip.ParseAddr(raw)
			if aerr != nil {
				return fmt.Errorf("EVERYUP_TRUSTED_PROXIES: %q is not an IP or CIDR", raw)
			}
			p = netip.PrefixFrom(addr, addr.BitLen())
		}
		list = append(list, p.Masked())
	}
	switch h := strings.TrimSpace(proxyHeader); {
	case h == "" || strings.EqualFold(h, fiber.HeaderXForwardedFor):
		header = fiber.HeaderXForwardedFor
	case strings.EqualFold(h, "X-Real-IP"):
		header = "X-Real-IP"
	default:
		return fmt.Errorf("EVERYUP_PROXY_HEADER must be X-Forwarded-For or X-Real-IP, got %q", h)
	}
	trusted = list
	return nil
}

func isTrusted(a netip.Addr) bool {
	a = a.Unmap()
	for _, p := range trusted {
		if p.Contains(a) {
			return true
		}
	}
	return false
}

// Of returns the client IP of the request.
func Of(c *fiber.Ctx) string {
	peer, ok := netip.AddrFromSlice(c.Context().RemoteIP())
	if !ok {
		return c.Context().RemoteIP().String()
	}
	peer = peer.Unmap()
	if !isTrusted(peer) {
		return peer.String()
	}
	parts := strings.Split(c.Get(header), ",")
	for i := len(parts) - 1; i >= 0; i-- {
		a, err := netip.ParseAddr(strings.TrimSpace(parts[i]))
		if err != nil {
			break // a garbled entry: stop at the last address we could trust
		}
		peer = a.Unmap()
		if !isTrusted(peer) {
			return peer.String()
		}
	}
	return peer.String()
}
