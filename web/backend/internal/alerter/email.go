package alerter

import (
	"bytes"
	"context"
	"crypto/tls"
	"fmt"
	"html"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// smtpTimeout bounds one whole SMTP conversation. Each send already runs in its
// own goroutine (Manager.sendToChannel), so a slow server delays only its mail.
const smtpTimeout = 20 * time.Second

// EmailProvider sends a plain-text + HTML mail over SMTP through the SSRF guard.
type EmailProvider struct {
	cfg  models.EmailConfig
	from *mail.Address
	to   []*mail.Address
	dial func(ctx context.Context, network, addr string) (net.Conn, error) // netguard; tests swap it
}

// NewEmailProvider validates the config and builds the provider.
func NewEmailProvider(cfg models.EmailConfig) (*EmailProvider, error) {
	cfg.Host = strings.TrimSpace(cfg.Host)
	if cfg.Host == "" {
		return nil, fmt.Errorf("SMTP host is required")
	}
	switch cfg.Security {
	case "":
		cfg.Security = models.SMTPSecurityStartTLS
	case models.SMTPSecurityStartTLS, models.SMTPSecurityTLS, models.SMTPSecurityNone:
	default:
		return nil, fmt.Errorf("SMTP security must be starttls, tls or none")
	}
	if cfg.Port == 0 {
		cfg.Port = 587
		if cfg.Security == models.SMTPSecurityTLS {
			cfg.Port = 465
		}
	}
	if cfg.Port < 1 || cfg.Port > 65535 {
		return nil, fmt.Errorf("SMTP port must be 1-65535")
	}
	if cfg.Password != "" && cfg.Security == models.SMTPSecurityNone {
		return nil, fmt.Errorf("a password needs STARTTLS or TLS; it would be sent in clear text")
	}
	from, err := mail.ParseAddress(strings.TrimSpace(cfg.From))
	if err != nil {
		return nil, fmt.Errorf("invalid sender address")
	}
	var to []*mail.Address
	for _, raw := range cfg.To {
		if raw = strings.TrimSpace(raw); raw == "" {
			continue
		}
		addr, err := mail.ParseAddress(raw)
		if err != nil {
			return nil, fmt.Errorf("invalid recipient address: %s", raw)
		}
		to = append(to, addr)
	}
	if len(to) == 0 {
		return nil, fmt.Errorf("at least one recipient is required")
	}
	if err := netguard.ValidateHost(cfg.Host); err != nil {
		return nil, err
	}
	return &EmailProvider{cfg: cfg, from: from, to: to, dial: netguard.DialContext()}, nil
}

// Send delivers one mail to every recipient.
func (p *EmailProvider) Send(n Notification) error {
	msg, err := p.buildMessage(n)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), smtpTimeout)
	defer cancel()
	addr := net.JoinHostPort(p.cfg.Host, strconv.Itoa(p.cfg.Port))
	conn, err := p.dial(ctx, "tcp", addr)
	if err != nil {
		return fmt.Errorf("failed to connect to SMTP server: %w", err)
	}
	_ = conn.SetDeadline(time.Now().Add(smtpTimeout))
	tlsConfig := &tls.Config{ServerName: p.cfg.Host}
	if p.cfg.Security == models.SMTPSecurityTLS {
		conn = tls.Client(conn, tlsConfig)
	}
	c, err := smtp.NewClient(conn, p.cfg.Host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("SMTP handshake failed: %w", err)
	}
	defer c.Close()

	if p.cfg.Security == models.SMTPSecurityStartTLS {
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return fmt.Errorf("SMTP server does not offer STARTTLS; choose TLS or none")
		}
		if err := c.StartTLS(tlsConfig); err != nil {
			return fmt.Errorf("STARTTLS failed: %w", err)
		}
	}
	if p.cfg.Username != "" {
		if err := c.Auth(smtp.PlainAuth("", p.cfg.Username, p.cfg.Password, p.cfg.Host)); err != nil {
			return fmt.Errorf("SMTP authentication failed: %w", err)
		}
	}
	if err := c.Mail(p.from.Address); err != nil {
		return fmt.Errorf("SMTP MAIL FROM rejected: %w", err)
	}
	for _, a := range p.to {
		if err := c.Rcpt(a.Address); err != nil {
			return fmt.Errorf("SMTP recipient %s rejected: %w", a.Address, err)
		}
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("SMTP DATA failed: %w", err)
	}
	if _, err := w.Write(msg); err != nil {
		return fmt.Errorf("failed to write mail: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("SMTP server rejected the mail: %w", err)
	}
	return c.Quit()
}

// buildMessage renders a multipart/alternative mail (text + HTML).
func (p *EmailProvider) buildMessage(n Notification) ([]byte, error) {
	link := targetLink(n)
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for _, part := range []struct{ ctype, content string }{
		{"text/plain; charset=UTF-8", plainText(n, link)},
		{"text/html; charset=UTF-8", htmlBody(n, link)},
	} {
		w, err := mw.CreatePart(textproto.MIMEHeader{
			"Content-Type":              {part.ctype},
			"Content-Transfer-Encoding": {"quoted-printable"},
		})
		if err != nil {
			return nil, err
		}
		qp := quotedprintable.NewWriter(w)
		if _, err := qp.Write([]byte(part.content)); err != nil {
			return nil, err
		}
		qp.Close()
	}
	mw.Close()

	to := make([]string, len(p.to))
	for i, a := range p.to {
		to[i] = a.String()
	}
	var msg bytes.Buffer
	// Q-encoding also encodes CR/LF, so a target name cannot inject headers.
	fmt.Fprintf(&msg, "From: %s\r\n", p.from.String())
	fmt.Fprintf(&msg, "To: %s\r\n", strings.Join(to, ", "))
	fmt.Fprintf(&msg, "Subject: %s\r\n", mime.QEncoding.Encode("UTF-8", plainTitle(n)))
	fmt.Fprintf(&msg, "Date: %s\r\n", time.Now().Format(time.RFC1123Z))
	msg.WriteString("MIME-Version: 1.0\r\n")
	fmt.Fprintf(&msg, "Content-Type: multipart/alternative; boundary=%q\r\n\r\n", mw.Boundary())
	msg.Write(body.Bytes())
	return msg.Bytes(), nil
}

// htmlBody is a deliberately plain HTML version: inline styles only, no images.
func htmlBody(n Notification, link string) string {
	var b strings.Builder
	b.WriteString(`<div style="font-family:sans-serif;font-size:14px;line-height:1.5;color:#1f2328">`)
	fmt.Fprintf(&b, `<p style="font-size:16px;font-weight:600;margin:0 0 8px">%s</p>`, html.EscapeString(plainTitle(n)))
	fmt.Fprintf(&b, `<p style="margin:0 0 16px">%s</p>`, html.EscapeString(n.Message))
	b.WriteString(`<table style="border-collapse:collapse">`)
	for _, r := range plainLines(n) {
		fmt.Fprintf(&b, `<tr><td style="padding:2px 16px 2px 0;color:#59636e">%s</td><td>%s</td></tr>`,
			html.EscapeString(r[0]), html.EscapeString(r[1]))
	}
	b.WriteString(`</table>`)
	if link != "" {
		fmt.Fprintf(&b, `<p style="margin:16px 0 0"><a href="%s">EveryUp에서 보기</a></p>`, html.EscapeString(link))
	}
	if ack := ackLink(n); ack != "" {
		fmt.Fprintf(&b, `<p style="margin:8px 0 0"><a href="%s">확인하기</a></p>`, html.EscapeString(ack))
	}
	b.WriteString(`</div>`)
	return b.String()
}
