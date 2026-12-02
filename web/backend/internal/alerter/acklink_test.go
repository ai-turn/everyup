package alerter

import (
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/config"
)

// The 확인하기 link points at the login-required page under EVERYUP_PUBLIC_URL and carries only
// the ID. Recoveries and alerts without an outage get none, and nothing without a public URL.
func TestAckLink(t *testing.T) {
	t.Setenv("EVERYUP_PUBLIC_URL", "https://up.example.com/")
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	n := Notification{AlertType: AlertTypeEndpoint, ServiceID: "mon-1", ServiceName: "결제 API", Message: "down", AckID: "12"}
	want := "https://up.example.com/incidents/12?ack=1"
	if got := ackLink(n); got != want {
		t.Fatalf("ackLink = %q", got)
	}
	if !strings.Contains(plainText(n, ""), "확인하기: "+want) {
		t.Fatalf("plain text lacks the link:\n%s", plainText(n, ""))
	}
	if got := withAckLink(n, func(l string) string { return "<" + l + "|확인하기>" }).Message; got != "down\n<"+want+"|확인하기>" {
		t.Fatalf("slack message = %q", got)
	}
	if p := buildWebhookPayload(n); p.AckURL != want {
		t.Fatalf("webhook ackUrl = %q", p.AckURL)
	}
	n.Recovered = true
	if ackLink(n) != "" {
		t.Fatal("recovery carries an ack link")
	}
	t.Setenv("EVERYUP_PUBLIC_URL", "")
	if _, err := config.Load(""); err != nil {
		t.Fatal(err)
	}
	n.Recovered = false
	if ackLink(n) != "" {
		t.Fatal("link without a public URL")
	}
}
