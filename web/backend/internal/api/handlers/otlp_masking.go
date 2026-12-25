package handlers

import (
	"strings"
)

// otelMaskedValue replaces a secret in everything received over OTLP.
const otelMaskedValue = "***"

// secretNameEndings is the one list of names whose value is a secret. A name matches when it ends in
// one of these after lowercasing and dropping separators, so db_password, clientSecret and
// x-custom-token match while tokenCount and passwordHint do not. A bare "key" or "auth" is left out on
// purpose: those also name cache keys and login types that are needed to find a cause.
var secretNameEndings = []string{
	"password", "passwd", "passphrase", "pwd", "secret", "token", "credential", "credentials",
	"authorization", "cookie",
	"apikey", "authkey", "accesskey", "secretkey", "privatekey", "signingkey", "encryptionkey",
	"masterkey", "accountkey", "subscriptionkey",
	"amzsignature", "googsignature",
}

const maxSecretName = 128

// secretName reports whether the value under this name is a secret.
func secretName(name string) bool {
	if len(name) > maxSecretName {
		name = name[len(name)-maxSecretName:]
	}
	var buf [maxSecretName]byte
	n := 0
	for i := 0; i < len(name); i++ {
		c := name[i]
		switch {
		case c == '-' || c == '_' || c == '.' || c == ' ':
			continue
		case c >= 'A' && c <= 'Z':
			c += 'a' - 'A'
		}
		buf[n] = c
		n++
	}
	folded := buf[:n]
	if string(folded) == "sig" { // the signature of an Azure SAS address
		return true
	}
	for _, ending := range secretNameEndings {
		if len(folded) >= len(ending) && string(folded[len(folded)-len(ending):]) == ending {
			return true
		}
	}
	return false
}

// maskOTelAttrs masks a parsed attribute map in place: the whole value under a secret name (headers
// included) and captured bodies. Secrets inside other strings were masked by maskSecrets when the
// strings were read.
func maskOTelAttrs(m map[string]interface{}) {
	for key, val := range m {
		if val == nil {
			continue
		}
		if _, isBool := val.(bool); isBool {
			continue
		}
		// OTel does not standardize a body attribute, but some instrumentations emit these two.
		if lk := strings.ToLower(key); lk == "http.request.body" || lk == "http.response.body" || secretName(key) {
			m[key] = otelMaskedValue
		}
	}
}

// maskSecrets masks the value of every `name=value` and `name: value` in s whose name is secret, in
// plain text, URL queries, JSON (escaped too) and SQL, and the password of a `scheme://user:password@`
// address. It reads s once, left to right: every log line goes through here.
func maskSecrets(s string) string {
	if strings.IndexByte(s, '=') < 0 && strings.IndexByte(s, ':') < 0 {
		return s
	}
	var out strings.Builder
	copied := 0
	for i := 0; i < len(s); i++ {
		if s[i] != '=' && s[i] != ':' {
			continue
		}
		from, to := i, i
		if strings.HasPrefix(s[i:], "://") {
			from, to = addressPassword(s, i+3)
		} else if name := nameBefore(s, i); name != "" && secretName(name) && name != "PWD" && name != "OLDPWD" {
			from, to = secretSpan(s, i, name)
		}
		if from == to {
			continue
		}
		out.WriteString(s[copied:from])
		out.WriteString(otelMaskedValue)
		copied, i = to, to-1
	}
	if copied == 0 {
		return s
	}
	out.WriteString(s[copied:])
	return out.String()
}

// nameBefore returns the name that ends at s[end], without the quotes or bracket around it
// (`"password":`, `\"password\":`, `user[password]=`).
func nameBefore(s string, end int) string {
	for end > 0 && s[end-1] == ' ' {
		end--
	}
	for end > 0 && strings.IndexByte("\"'`\\]", s[end-1]) >= 0 {
		end--
	}
	start := end
	for start > 0 && end-start < maxSecretName && isNameByte(s[start-1]) {
		start--
	}
	return s[start:end]
}

func isNameByte(c byte) bool {
	return c == '_' || c == '-' || c == '.' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

// addressPassword finds the password in the address whose host part starts at s[start].
func addressPassword(s string, start int) (int, int) {
	end := len(s)
	if n := strings.IndexAny(s[start:], "/?# \t\r\n\"'<>\\"); n >= 0 {
		end = start + n
	}
	at := strings.LastIndexByte(s[start:end], '@')
	colon := strings.IndexByte(s[start:end], ':')
	if at < 0 || colon < 0 || colon > at {
		return start, start
	}
	return start + colon + 1, start + at
}

// secretSpan finds the value that follows the separator at s[sep], or an empty range when there is
// nothing to hide.
func secretSpan(s string, sep int, name string) (int, int) {
	start := sep + 1
	for start < len(s) && (s[start] == '=' || s[start] == '>') { // `:=`, `==`, `=>`
		start++
	}
	for start < len(s) && (s[start] == ' ' || s[start] == '\t') {
		start++
	}
	if start == len(s) {
		return start, start
	}

	// Quoted: up to the same quote, escaped as deep as the opening one.
	quote := start
	for quote < len(s) && s[quote] == '\\' {
		quote++
	}
	if quote < len(s) && (s[quote] == '"' || s[quote] == '\'' || s[quote] == '`') {
		return quote + 1, closingQuote(s, quote+1, s[quote], quote-start)
	}
	if s[start] == '[' || s[start] == '{' {
		return start, closingBracket(s, start)
	}

	lower := strings.ToLower(name)
	if strings.HasSuffix(lower, "cookie") { // `a=1; b=2` up to the end of the line or its quote
		return start, wordEnd(s, start, "\r\n\"'")
	}
	const ends = " \t\r\n\"'`,;&<>()[]{}\\"
	end := wordEnd(s, start, ends)
	word := s[start:end]
	if strings.HasSuffix(lower, "authorization") {
		if strings.EqualFold(word, "digest") || strings.EqualFold(word, "aws4-hmac-sha256") {
			return start, wordEnd(s, start, "\r\n\"'")
		}
		if end < len(s) && s[end] == ' ' && len(word) <= 10 { // `Bearer abc`
			if next := wordEnd(s, end+1, ends); next > end+1 && isScheme(word) {
				return end + 1, next
			}
		}
	}
	switch strings.ToLower(word) {
	case "null", "nil", "none", "undefined", "true", "false", "?": // says whether there was a value
		return start, start
	}
	if len(word) > 1 && word[0] == '$' && word[1] >= '0' && word[1] <= '9' { // SQL placeholder
		return start, start
	}
	// "invalid token: expired" states a cause. A short lowercase word after `token:` is prose, but a
	// password can be one.
	if s[sep] == ':' && !passwordName(lower) && len(word) < 16 && strings.Trim(word, "abcdefghijklmnopqrstuvwxyz") == "" {
		return start, start
	}
	return start, end
}

func passwordName(lower string) bool {
	return strings.Contains(lower, "pass") || strings.HasSuffix(lower, "pwd") || strings.HasSuffix(lower, "secret")
}

func isScheme(word string) bool {
	switch strings.ToLower(word) {
	case "bearer", "basic", "token", "apikey", "negotiate", "key":
		return true
	}
	return false
}

// wordEnd returns where the first of ends is after start, or the end of s.
func wordEnd(s string, start int, ends string) int {
	if n := strings.IndexAny(s[start:], ends); n >= 0 {
		return start + n
	}
	return len(s)
}

// closingQuote returns where the value that starts at s[i] ends: at quote with depth backslashes
// before it. A cut-off text has no closing quote and is masked to its end.
func closingQuote(s string, i int, quote byte, depth int) int {
	slashes := 0
	for ; i < len(s); i++ {
		switch {
		case s[i] == '\\':
			slashes++
			continue
		case s[i] == quote && slashes <= depth:
			return i - slashes
		}
		slashes = 0
	}
	return len(s)
}

// closingBracket returns the index after the bracket that closes the one at s[i], or the end of s.
func closingBracket(s string, i int) int {
	depth := 0
	for ; i < len(s); i++ {
		switch s[i] {
		case '[', '{':
			depth++
		case ']', '}':
			if depth--; depth == 0 {
				return i + 1
			}
		}
	}
	return len(s)
}
