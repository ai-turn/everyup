package alerter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

// slackSectionLimit is the longest text a section block takes
// (docs.slack.dev/reference/block-kit/blocks/section-block).
const slackSectionLimit = 3000

// slackEscaper covers Slack's control characters: unescaped, "<!channel>" in a log calls the whole channel.
var slackEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")

// SlackProvider sends alerts to Slack via incoming webhook
type SlackProvider struct {
	WebhookURL string
}

// NewSlackProvider creates a new Slack provider
func NewSlackProvider(webhookURL string) *SlackProvider {
	return &SlackProvider{
		WebhookURL: webhookURL,
	}
}

// Send sends a notification to Slack
func (p *SlackProvider) Send(notification Notification) error {
	payloadBytes, err := json.Marshal(slackPayload(notification))
	if err != nil {
		return fmt.Errorf("failed to marshal Slack payload: %w", err)
	}

	resp, err := httpClient.Post(p.WebhookURL, "application/json", bytes.NewBuffer(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to send Slack webhook: %w", redactURL(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Slack webhook returned status %d", resp.StatusCode)
	}

	return nil
}

func slackPayload(n Notification) map[string]interface{} {
	section := func(text string) map[string]interface{} {
		return map[string]interface{}{"type": "section", "text": map[string]interface{}{"type": "mrkdwn", "text": text}}
	}
	t := toneOf(n)
	message := clip(n.Message, slackSectionLimit, func(s string) int { return utf16Len(slackEscaper.Replace(s)) })
	var rest []string
	for _, r := range plainLines(n) {
		rest = append(rest, slackEscaper.Replace(r[0]+": "+r[1]))
	}
	for _, l := range plainLinks(n) {
		rest = append(rest, fmt.Sprintf("<%s|%s>", slackEscaper.Replace(l[1]), l[0]))
	}
	return map[string]interface{}{
		"username": ProductName,
		"attachments": []map[string]interface{}{{
			"color": fmt.Sprintf("#%06x", t.color),
			"blocks": []map[string]interface{}{
				section(fmt.Sprintf("%s *%s*", t.emoji, slackEscaper.Replace(plainTitle(n)))),
				section(slackEscaper.Replace(message)),
				section(strings.Join(rest, "\n")),
			},
		}},
	}
}
