package checker

import (
	"context"
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
)

// keywordReadLimit is how much of the body a keyword check reads. Health pages are small;
// reading a whole download every 30 seconds is not worth it.
const keywordReadLimit = 64 << 10

// HTTPChecker performs HTTP uptime checks
type HTTPChecker struct {
	client *http.Client
}

// NewHTTPChecker creates a new HTTP checker with SSRF protection.
// The dialer applies netguard (and its private-network opt-in) on every connection.
func NewHTTPChecker() *HTTPChecker {
	return &HTTPChecker{
		client: &http.Client{
			Transport: &http.Transport{
				TLSClientConfig: &tls.Config{
					InsecureSkipVerify: true, // Allow self-signed certs
				},
				DisableKeepAlives: true,
				DialContext:       netguard.DialContext(),
			},
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 10 {
					return fmt.Errorf("too many redirects")
				}
				return nil
			},
		},
	}
}

// Check performs an HTTP uptime check
func (c *HTTPChecker) Check(config *models.HTTPConfig) *CheckResult {
	result := &CheckResult{
		CheckedAt: time.Now(),
	}

	// Per-request timeout: the client is shared by concurrent checks.
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(config.Timeout)*time.Millisecond)
	defer cancel()

	var body io.Reader
	if config.Body != "" {
		body = strings.NewReader(config.Body)
	}
	req, err := http.NewRequestWithContext(ctx, config.Method, config.URL, body)
	if err != nil {
		result.Status = models.CheckStatusFailure
		result.ErrorMessage = fmt.Sprintf("Failed to create request: %v", err)
		return result
	}

	for key, value := range config.Headers {
		req.Header.Set(key, value)
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", "EveryUp/1.0")
	}

	startTime := time.Now()
	resp, err := c.client.Do(req)
	result.ResponseTime = int(time.Since(startTime).Milliseconds())

	if err != nil {
		result.Status = models.CheckStatusFailure
		result.ErrorMessage = fmt.Sprintf("Request failed: %v", err)
		return result
	}
	defer resp.Body.Close()

	result.StatusCode = resp.StatusCode
	result.CertExpiresAt = leafCertExpiry(resp)

	if config.ExpectedStatus > 0 && resp.StatusCode != config.ExpectedStatus {
		result.Status = models.CheckStatusFailure
		result.ErrorMessage = fmt.Sprintf("Expected status %d, got %d", config.ExpectedStatus, resp.StatusCode)
		return result
	}
	if config.ExpectedStatus == 0 && (resp.StatusCode < 200 || resp.StatusCode >= 300) {
		result.Status = models.CheckStatusFailure
		result.ErrorMessage = fmt.Sprintf("Non-2xx status: %d", resp.StatusCode)
		return result
	}

	if config.Keyword != "" {
		data, err := io.ReadAll(io.LimitReader(resp.Body, keywordReadLimit))
		if err != nil {
			result.Status = models.CheckStatusFailure
			result.ErrorMessage = fmt.Sprintf("Failed to read response body: %v", err)
			return result
		}
		if msg := keywordFailure(string(data), config); msg != "" {
			result.Status = models.CheckStatusFailure
			result.ErrorMessage = msg
			return result
		}
	}

	result.Status = models.CheckStatusSuccess
	return result
}

// keywordFailure returns the outage reason when the body breaks the keyword rule, else "".
func keywordFailure(body string, config *models.HTTPConfig) string {
	haystack, needle := body, config.Keyword
	if !config.KeywordCaseSensitive {
		haystack, needle = strings.ToLower(haystack), strings.ToLower(needle)
	}
	found := strings.Contains(haystack, needle)
	if config.KeywordMode == models.KeywordModeAbsent {
		if found {
			return fmt.Sprintf("응답에 금지 키워드 있음: %q", config.Keyword)
		}
		return ""
	}
	if !found {
		return fmt.Sprintf("응답에 키워드 없음: %q", config.Keyword)
	}
	return ""
}

// CheckResult represents the result of an uptime check
type CheckResult struct {
	Status       models.CheckStatus
	ResponseTime int // milliseconds
	StatusCode   int // HTTP status code
	ErrorMessage string
	CheckedAt    time.Time
	// CertExpiresAt is the served leaf certificate's NotAfter; nil for plain HTTP.
	CertExpiresAt *time.Time
}

// leafCertExpiry reads the certificate of the final (post-redirect) response.
// Verification is skipped for self-signed certs, but the chain is still recorded.
func leafCertExpiry(resp *http.Response) *time.Time {
	if resp.TLS == nil || len(resp.TLS.PeerCertificates) == 0 {
		return nil
	}
	t := resp.TLS.PeerCertificates[0].NotAfter
	return &t
}

// ToMetric converts CheckResult to Metric model
func (r *CheckResult) ToMetric(serviceID string) *models.Metric {
	return &models.Metric{
		ServiceID:    serviceID,
		Status:       r.Status,
		ResponseTime: r.ResponseTime,
		StatusCode:   r.StatusCode,
		ErrorMessage: r.ErrorMessage,
		CheckedAt:    r.CheckedAt,
	}
}
