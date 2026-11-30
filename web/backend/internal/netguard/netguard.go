// Package netguard keeps outbound connections the server makes on a user's
// behalf (uptime checks, notification channels) away from loopback, private,
// link-local and cloud-metadata addresses (SSRF). It is a leaf package so both
// checker and alerter can use it; checker imports alerter, so the guard cannot
// live in checker.
package netguard

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// AllowPrivate lets uptime checks and notification channels (webhook, email, ntfy) reach
// loopback and private networks. Set once at startup from AllowPrivateEnv. Link-local and
// cloud metadata addresses stay blocked whatever it says.
var AllowPrivate bool

// AllowPrivateEnv is the environment variable that turns AllowPrivate on.
const AllowPrivateEnv = "EVERYUP_ALLOW_PRIVATE_NETWORKS"

// ErrPrivateTarget marks a target refused only because it is private; the opt-in would allow it.
var ErrPrivateTarget = errors.New("private address")

// ErrMetadataTarget marks a link-local or cloud metadata address, blocked whatever the opt-in.
var ErrMetadataTarget = errors.New("link-local or cloud metadata address")

// alwaysBlockedRanges stay blocked even with the opt-in: link-local (169.254.169.254 and
// 169.254.170.2 serve cloud credentials) and the other clouds' metadata addresses.
var alwaysBlockedRanges = parseCIDRs(
	"169.254.0.0/16",     // IPv4 link-local: AWS/GCP/Azure/OCI/DO metadata, ECS task credentials
	"fe80::/10",          // IPv6 link-local
	"fd00:ec2::254/128",  // AWS IMDS over IPv6
	"100.100.100.200/32", // Alibaba Cloud metadata
)

// privateIPRanges are blocked unless the admin opted in.
var privateIPRanges = parseCIDRs(
	"127.0.0.0/8",     // IPv4 loopback
	"10.0.0.0/8",      // RFC 1918 Class A
	"172.16.0.0/12",   // RFC 1918 Class B
	"192.168.0.0/16",  // RFC 1918 Class C
	"0.0.0.0/8",       // "This" network
	"100.64.0.0/10",   // Carrier-grade NAT (RFC 6598)
	"192.0.0.0/24",    // IETF protocol assignments
	"192.0.2.0/24",    // TEST-NET-1
	"198.51.100.0/24", // TEST-NET-2
	"203.0.113.0/24",  // TEST-NET-3
	"::1/128",         // IPv6 loopback
	"fc00::/7",        // IPv6 unique local
)

func parseCIDRs(cidrs ...string) []*net.IPNet {
	nets := make([]*net.IPNet, 0, len(cidrs))
	for _, cidr := range cidrs {
		_, network, err := net.ParseCIDR(cidr)
		if err != nil {
			panic(err)
		}
		nets = append(nets, network)
	}
	return nets
}

func inRanges(ip net.IP, ranges []*net.IPNet) bool {
	for _, network := range ranges {
		if network.Contains(ip) {
			return true
		}
	}
	return false
}

// IsPrivateIP reports whether ip is blocked under the strict policy (no opt-in).
func IsPrivateIP(ip net.IP) bool { return CheckIP(ip, false) != nil }

// CheckIP returns nil when the address may be dialled. A private address wraps
// ErrPrivateTarget so callers can tell the user about the opt-in.
func CheckIP(ip net.IP, allowPrivate bool) error {
	if inRanges(ip, alwaysBlockedRanges) {
		return fmt.Errorf("%s is a %w and is always blocked", ip, ErrMetadataTarget)
	}
	if !allowPrivate && inRanges(ip, privateIPRanges) {
		return fmt.Errorf("%s is a %w (set %s=true to allow)", ip, ErrPrivateTarget, AllowPrivateEnv)
	}
	return nil
}

// ValidateURL checks that a URL is http(s) and resolves only to allowed addresses.
func ValidateURL(rawURL string) error {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return fmt.Errorf("invalid URL: %w", err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("URL scheme '%s' is not allowed (only http/https)", parsed.Scheme)
	}
	hostname := parsed.Hostname()
	if hostname == "" {
		return fmt.Errorf("URL must have a hostname")
	}
	return ValidateHost(hostname)
}

// ValidateHost resolves a network target and rejects blocked addresses.
func ValidateHost(hostname string) error {
	hostname = strings.TrimSpace(hostname)
	if hostname == "" {
		return fmt.Errorf("host is required")
	}
	_, err := Resolve(context.Background(), hostname)
	return err
}

// Resolve resolves host and fails if any address is blocked, so a name with one public
// and one private record cannot be used to reach the private one.
func Resolve(ctx context.Context, host string) ([]net.IPAddr, error) {
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve hostname '%s': %w", host, err)
	}
	if len(ips) == 0 {
		return nil, fmt.Errorf("no IP addresses found for %s", host)
	}
	allowPrivate := AllowPrivate
	for _, ip := range ips {
		if err := CheckIP(ip.IP, allowPrivate); err != nil {
			return nil, fmt.Errorf("request blocked: %w", err)
		}
	}
	return ips, nil
}

// DialContext returns a DialContext that checks the resolved IP at dial time (DNS
// rebinding) and connects to that exact IP.
func DialContext() func(ctx context.Context, network, addr string) (net.Conn, error) {
	dialer := &net.Dialer{}
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, fmt.Errorf("invalid address: %w", err)
		}
		ips, err := Resolve(ctx, host)
		if err != nil {
			return nil, err
		}
		return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].IP.String(), port))
	}
}

// HTTPClient returns a client whose every connection, redirects included, goes
// through DialContext. No proxy: a proxy would make the guarded dial target the
// proxy instead of the real host.
func HTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout:   timeout,
		Transport: &http.Transport{DialContext: DialContext()},
	}
}
