package alerter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
)

// Embed limits (docs.discord.com/developers/resources/message, "Embed Limits").
const (
	discordTitleLimit       = 256
	discordDescriptionLimit = 4096
)

// DiscordProvider sends alerts to Discord via webhook
type DiscordProvider struct {
	WebhookURL string
}

// NewDiscordProvider creates a new Discord provider
func NewDiscordProvider(webhookURL string) *DiscordProvider {
	return &DiscordProvider{
		WebhookURL: webhookURL,
	}
}

// Send sends a notification to Discord
func (p *DiscordProvider) Send(n Notification) error {
	t := toneOf(n)
	payload, err := json.Marshal(map[string]interface{}{
		"username": ProductName,
		"embeds": []map[string]interface{}{{
			"title":       clip(t.emoji+" "+plainTitle(n), discordTitleLimit, utf16Len),
			"description": plainText(n, discordDescriptionLimit, utf16Len),
			"color":       t.color,
		}},
	})
	if err != nil {
		return fmt.Errorf("failed to marshal Discord payload: %w", err)
	}

	resp, err := httpClient.Post(p.WebhookURL, "application/json", bytes.NewBuffer(payload))
	if err != nil {
		return fmt.Errorf("failed to send Discord webhook: %w", redactURL(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusNoContent && resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Discord webhook returned status %d", resp.StatusCode)
	}

	return nil
}
