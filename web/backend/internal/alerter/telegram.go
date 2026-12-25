package alerter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// telegramTextLimit is the longest text sendMessage takes (core.telegram.org/bots/api#sendmessage).
const telegramTextLimit = 4096

// TelegramProvider sends alerts to Telegram via Bot API
type TelegramProvider struct {
	BotToken string
	ChatID   string
}

// NewTelegramProvider creates a new Telegram provider
func NewTelegramProvider(botToken, chatID string) *TelegramProvider {
	return &TelegramProvider{
		BotToken: botToken,
		ChatID:   chatID,
	}
}

// Send sends a notification to Telegram as unformatted text: names and logs are full of "_" and "*",
// which its Markdown refuses when unpaired.
func (p *TelegramProvider) Send(n Notification) error {
	title := toneOf(n).emoji + " " + plainTitle(n) + "\n"
	payloadBytes, err := json.Marshal(map[string]interface{}{
		"chat_id":              p.ChatID,
		"text":                 title + plainText(n, telegramTextLimit-utf16Len(title), utf16Len),
		"link_preview_options": map[string]interface{}{"is_disabled": true},
	})
	if err != nil {
		return fmt.Errorf("failed to marshal Telegram payload: %w", err)
	}

	url := fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", p.BotToken)
	resp, err := httpClient.Post(url, "application/json", bytes.NewBuffer(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to send Telegram message: %w", redactURL(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		bodyText := strings.TrimSpace(string(body))
		if bodyText == "" {
			return fmt.Errorf("Telegram API returned status %d", resp.StatusCode)
		}
		return fmt.Errorf("Telegram API returned status %d: %s", resp.StatusCode, bodyText)
	}

	return nil
}
