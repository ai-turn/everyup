package netguard

import (
	"errors"
	"net"
	"strings"
	"testing"
)

func TestAddressPolicy(t *testing.T) {
	for _, c := range []struct {
		ip                        string
		blockedStrict, blockedOpt bool
	}{
		{"8.8.8.8", false, false},
		{"127.0.0.1", true, false},
		{"192.168.1.10", true, false},
		{"10.1.2.3", true, false},
		{"fd12::1", true, false},
		{"169.254.169.254", true, true},
		{"169.254.170.2", true, true},
		{"::ffff:169.254.169.254", true, true},
		{"fd00:ec2::254", true, true},
		{"100.100.100.200", true, true},
		{"fe80::1", true, true},
	} {
		ip := net.ParseIP(c.ip)
		if got := CheckIP(ip, false) != nil; got != c.blockedStrict {
			t.Errorf("strict %s blocked=%v, want %v", c.ip, got, c.blockedStrict)
		}
		if got := CheckIP(ip, true) != nil; got != c.blockedOpt {
			t.Errorf("opt-in %s blocked=%v, want %v", c.ip, got, c.blockedOpt)
		}
	}
}

// One switch covers every caller (uptime checks, webhook, email, ntfy); metadata never opens.
func TestAllowPrivateSwitch(t *testing.T) {
	t.Cleanup(func() { AllowPrivate = false })
	AllowPrivate = false
	err := ValidateURL("http://127.0.0.1:8080/hook")
	if !errors.Is(err, ErrPrivateTarget) || !strings.Contains(err.Error(), AllowPrivateEnv) {
		t.Fatalf("loopback without the opt-in: %v", err)
	}
	AllowPrivate = true
	if err := ValidateURL("http://127.0.0.1:8080/hook"); err != nil {
		t.Fatalf("loopback with the opt-in: %v", err)
	}
	if err := ValidateHost("169.254.169.254"); !errors.Is(err, ErrMetadataTarget) {
		t.Fatalf("metadata must stay blocked: %v", err)
	}
	if _, err := DialContext()(t.Context(), "tcp", "169.254.169.254:80"); !errors.Is(err, ErrMetadataTarget) {
		t.Fatalf("dial to metadata must stay blocked: %v", err)
	}
}
