package models

import (
	"encoding/json"
	"strings"
)

// sensitiveHeaderWords mark a request header whose value is a credential. Its value is
// masked in every API response, like a notification channel's secret.
var sensitiveHeaderWords = []string{"auth", "token", "secret", "key", "cookie", "password"}

// MaskedHeaderValue replaces a credential header's value in API responses. Sending it back
// on update keeps the stored value.
const MaskedHeaderValue = "***"

// IsSensitiveHeader reports whether a header's value should never leave the server.
func IsSensitiveHeader(name string) bool {
	lower := strings.ToLower(name)
	for _, word := range sensitiveHeaderWords {
		if strings.Contains(lower, word) {
			return true
		}
	}
	return false
}

// MarshalJSON masks credential header values so no handler can return them by accident.
func (s Service) MarshalJSON() ([]byte, error) {
	type plain Service
	p := plain(s)
	if len(s.Headers) > 0 {
		p.Headers = make(map[string]string, len(s.Headers))
		for name, value := range s.Headers {
			if IsSensitiveHeader(name) && value != "" {
				value = MaskedHeaderValue
			}
			p.Headers[name] = value
		}
	}
	return json.Marshal(p)
}

// KeepStoredHeaders restores credential values the client sent back masked: the edit form
// never sees them, so saving without retyping must not overwrite them.
func (s *Service) KeepStoredHeaders(stored map[string]string) {
	for name, value := range s.Headers {
		if value != MaskedHeaderValue {
			continue
		}
		if old, ok := stored[name]; ok {
			s.Headers[name] = old
		} else {
			delete(s.Headers, name)
		}
	}
}
