package clientip

import (
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/valyala/fasthttp"
)

func clientIPFor(t *testing.T, peer string, headers map[string]string) string {
	t.Helper()
	app := fiber.New()
	var req fasthttp.Request
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	fctx := &fasthttp.RequestCtx{}
	fctx.Init(&req, &net.TCPAddr{IP: net.ParseIP(peer), Port: 40000}, nil)
	c := app.AcquireCtx(fctx)
	defer app.ReleaseCtx(c)
	return Of(c)
}

// Forwarding headers count only from a trusted proxy, and only the part that proxy wrote.
func TestOf(t *testing.T) {
	spoof := map[string]string{"X-Forwarded-For": "1.2.3.4", "X-Real-IP": "1.2.3.4"}
	if err := Configure("", ""); err != nil {
		t.Fatal(err)
	}
	if got := clientIPFor(t, "203.0.113.9", spoof); got != "203.0.113.9" {
		t.Fatalf("no trusted proxies: %s, want the peer", got)
	}

	if err := Configure("10.0.0.0/8, 172.18.0.2", ""); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = Configure("", "") })
	cases := []struct {
		name, peer string
		headers    map[string]string
		want       string
	}{
		{"untrusted peer sends headers", "203.0.113.9", spoof, "203.0.113.9"},
		{"trusted proxy, one hop", "172.18.0.2", map[string]string{"X-Forwarded-For": "198.51.100.7"}, "198.51.100.7"},
		// The client typed 1.2.3.4 itself; the proxy appended the address it really saw.
		{"client-written left entry is ignored", "172.18.0.2", map[string]string{"X-Forwarded-For": "1.2.3.4, 198.51.100.7"}, "198.51.100.7"},
		{"inner trusted hops are skipped", "10.0.0.5", map[string]string{"X-Forwarded-For": "1.2.3.4, 198.51.100.7, 10.0.0.9"}, "198.51.100.7"},
		{"X-Real-IP is ignored unless chosen", "172.18.0.2", map[string]string{"X-Real-IP": "1.2.3.4"}, "172.18.0.2"},
		{"garbage stops the walk", "172.18.0.2", map[string]string{"X-Forwarded-For": "198.51.100.7, <script>"}, "172.18.0.2"},
		{"IPv4-mapped peer", "::ffff:172.18.0.2", map[string]string{"X-Forwarded-For": "198.51.100.7"}, "198.51.100.7"},
	}
	for _, tc := range cases {
		if got := clientIPFor(t, tc.peer, tc.headers); got != tc.want {
			t.Errorf("%s: %s, want %s", tc.name, got, tc.want)
		}
	}

	if err := Configure("172.18.0.2", "x-real-ip"); err != nil {
		t.Fatal(err)
	}
	if got := clientIPFor(t, "172.18.0.2", map[string]string{"X-Real-IP": "198.51.100.7", "X-Forwarded-For": "1.2.3.4"}); got != "198.51.100.7" {
		t.Errorf("X-Real-IP chosen: %s", got)
	}
	if got := clientIPFor(t, "203.0.113.9", map[string]string{"X-Real-IP": "1.2.3.4"}); got != "203.0.113.9" {
		t.Errorf("X-Real-IP from untrusted peer: %s", got)
	}

	for _, bad := range [][2]string{{"not-an-ip", ""}, {"10.0.0.0/8", "Forwarded"}} {
		if err := Configure(bad[0], bad[1]); err == nil {
			t.Errorf("Configure(%q, %q) accepted", bad[0], bad[1])
		}
	}
}

// Every IP decision goes through Of: Fiber's c.IP() trusts no proxy setting of ours.
func TestNoDirectFiberIP(t *testing.T) {
	direct := regexp.MustCompile(`\b[a-z]\.IP\(\)`)
	root := filepath.Join("..", "..")
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") || filepath.Base(path) == "clientip.go" {
			return err
		}
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if direct.Match(src) {
			t.Errorf("%s calls c.IP(); use clientip.Of(c)", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
