package handlers

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"

	"github.com/aiturn/everyup/internal/models"
)

// The one rule that reads a log's level from its line. It applies to container logs (the Docker
// Collector sends the bare line), log files, and what a systemd service prints.

var (
	ansiColorRe = regexp.MustCompile(`\x1b\[[0-9;]*m`)
	// A web server's access log: the quoted request, then the status. The second form is a request
	// line that is not HTTP ("-", a TLS handshake) after the time in brackets.
	accessLogRe = regexp.MustCompile(`"[A-Z]+ (?:[^"\\]|\\.)* HTTP/\d(?:\.\d)?" (\d{3})\b|\] "(?:[^"\\]|\\.)*" (\d{3}) (?:\d+|-)(?:\s|$)`)
	// IIS (W3C): date and time first, the fields of a request, and at least two numbers last. The
	// field after the path is the query, which can be any word.
	w3cLogRe = regexp.MustCompile(`^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d (?:\S+ ){0,5}?[A-Z]+ [/*]\S* \S+(?: \S+)*(?: \d+){2,}\s*$`)
	// Java and .NET write an exception with its package: java.lang.Exception: message.
	exceptionRe = regexp.MustCompile(`^(?:Exception|Error)(?:[:\s]|$)`)

	levelWordRe  = regexp.MustCompile(`(?i)\b(?:panic|fatal|exception|error|warning|warn|debug|trace|info|emergency|emerg|alert|critical|crit|severe|erro|err|ftl|fail|wrn|notice|note|inf|dbug|dbg|trce|vrb|verbose|information)\b`)
	levelKeyRe   = regexp.MustCompile(`(?i)(?:level|lvl|severity|priority)(?:name|text)?["']?\s*[=:]\s*["']?$`)
	facilityRe   = regexp.MustCompile(`(?:^|\W)(?:kern|user|mail|daemon|auth|authpriv|syslog|lpr|news|uucp|cron|ftp|local[0-7])\.$`)
	dottedNameRe = regexp.MustCompile(`^-[\w.-]*\.[a-z]`)
)

var wordLevels = map[string]models.LogLevel{
	"panic": models.LogLevelError, "fatal": models.LogLevelError, "exception": models.LogLevelError, "error": models.LogLevelError,
	"emergency": models.LogLevelError, "emerg": models.LogLevelError, "alert": models.LogLevelError, "critical": models.LogLevelError,
	"crit": models.LogLevelError, "severe": models.LogLevelError, "erro": models.LogLevelError, "err": models.LogLevelError,
	"ftl": models.LogLevelError, "fail": models.LogLevelError,
	"warning": models.LogLevelWarn, "warn": models.LogLevelWarn, "wrn": models.LogLevelWarn,
	"info": models.LogLevelInfo, "information": models.LogLevelInfo, "inf": models.LogLevelInfo, "notice": models.LogLevelInfo, "note": models.LogLevelInfo,
	"debug": models.LogLevelDebug, "dbug": models.LogLevelDebug, "dbg": models.LogLevelDebug,
	"trace": models.LogLevelTrace, "trce": models.LogLevelTrace, "vrb": models.LogLevelTrace, "verbose": models.LogLevelTrace,
}

// These words lead a level often enough to count anywhere in the head of a line. The others are also
// ordinary words ("alert sent", "critical section") and count only where a level is written.
var plainLevelWords = map[string]bool{
	"panic": true, "fatal": true, "exception": true, "error": true, "warning": true, "warn": true, "debug": true, "trace": true, "info": true,
}

// levelHead is how much of a line is read: the level leads it, and "error" may appear later in the text.
const levelHead = 80

func inferLogLevel(message string) models.LogLevel {
	message = strings.TrimSpace(ansiColorRe.ReplaceAllString(message, ""))
	if strings.HasPrefix(message, "{") {
		if level, ok := jsonLogLevel(message); ok {
			return level
		}
	}
	if match := accessLogRe.FindStringSubmatchIndex(message); match != nil {
		group := match[2:4]
		if group[0] < 0 {
			group = match[4:6]
		}
		if status, _ := strconv.Atoi(message[group[0]:group[1]]); isServerError(status) {
			return models.LogLevelError
		}
		// A framework may put a level of its own in front. The request, referrer and user agent say nothing.
		message = message[:match[0]]
	} else if w3cLogRe.MatchString(message) {
		return models.LogLevelInfo
	}
	for _, at := range levelWordRe.FindAllStringIndex(message, -1) {
		if at[1] > levelHead {
			break
		}
		if isLevelWord(message, at[0], at[1]) {
			return wordLevels[strings.ToLower(message[at[0]:at[1]])]
		}
	}
	return models.LogLevelInfo
}

// severityTextLevel reads a level the sender named itself, such as "Critical" or "WARN".
func severityTextLevel(text string) (models.LogLevel, bool) {
	level, ok := wordLevels[strings.ToLower(levelWordRe.FindString(text))]
	return level, ok
}

// isLevelWord reports whether message[start:end] is written as a level, and not a part of a path, a
// query, a file name or a domain.
func isLevelWord(message string, start, end int) bool {
	const delimiters = " \t\r\n\"'`,;|()[]{}<>"
	word := message[start:end]
	before := message[strings.LastIndexAny(message[:start], delimiters)+1 : start]
	after := message[end:]
	if stop := strings.IndexAny(after, delimiters); stop >= 0 {
		after = after[:stop]
	}
	capitals := word == strings.ToUpper(word)

	switch {
	case strings.ContainsAny(before, `/\`):
		// [main/ERROR] names a thread.
		if !capitals || after != "" || !strings.HasPrefix(message[end:], "]") {
			return false
		}
	case strings.ContainsAny(before, "?&@"), strings.Contains(after, "&"), strings.HasPrefix(after, "@"):
		return false
	case strings.HasPrefix(after, "/"), strings.HasPrefix(after, `\`):
		// ERROR/ForkPoolWorker-1 is Celery's process.
		if !capitals {
			return false
		}
	case len(after) > 1 && after[0] == '.' && after[1] != '.':
		return false
	case !capitals && dottedNameRe.MatchString(after):
		return false
	}
	facility := facilityRe.MatchString(message[:start])
	// production.ERROR: is a channel (Laravel, Symfony), java.lang.Exception: an exception.
	if strings.HasSuffix(before, ".") && !capitals && !facility && !exceptionRe.MatchString(message[start:]) {
		return false
	}
	if plainLevelWords[strings.ToLower(word)] || capitals || facility || levelKeyRe.MatchString(message[:start]) {
		return true
	}
	// [crit] of nginx, [core:crit] of Apache, and "crit: " that starts a line of .NET.
	bracketed := strings.HasSuffix(message[:end+len(after)], word) && strings.HasPrefix(message[end:], "]") &&
		(strings.HasSuffix(message[:start], "[") || strings.HasSuffix(before, ":"))
	return bracketed || (start == 0 && strings.HasPrefix(after, ":"))
}

var jsonLevelKeys = []string{"level", "severity", "lvl", "log.level", "levelname", "loglevel", "logLevel", "log_level", "severity_text", "severityText", "Level", "LogLevel", "@l"}

// jsonLogLevel reads a JSON line by its fields. It says nothing about a line without a level or a
// request, whose text is then read like any other.
func jsonLogLevel(message string) (models.LogLevel, bool) {
	var fields map[string]interface{}
	if json.Unmarshal([]byte(message), &fields) != nil {
		return "", false
	}
	status := 0
	for _, key := range []string{"status", "status_code", "statusCode", "http.response.status_code", "http_status", "resp_status"} {
		switch value := fields[key].(type) {
		case float64:
			status = int(value)
		case string:
			status, _ = strconv.Atoi(value)
		}
		if status != 0 {
			break
		}
	}
	request := false
	for _, key := range []string{"method", "http_method", "http.request.method", "request_method", "verb", "path", "uri", "url", "http.target", "request_uri", "request"} {
		if _, ok := fields[key].(string); ok {
			request = true
			break
		}
	}
	request = request && status >= 100 && status <= 599
	if request && isServerError(status) {
		return models.LogLevelError, true
	}
	for _, key := range jsonLevelKeys {
		switch value := fields[key].(type) {
		case string:
			if level, ok := severityTextLevel(value); ok {
				return level, true
			}
		case float64:
			// pino and bunyan: 10 trace, 20 debug, 30 info, 40 warn, 50 error, 60 fatal.
			if value >= 10 && value <= 60 {
				switch {
				case value >= 50:
					return models.LogLevelError, true
				case value >= 40:
					return models.LogLevelWarn, true
				case value >= 30:
					return models.LogLevelInfo, true
				case value >= 20:
					return models.LogLevelDebug, true
				}
				return models.LogLevelTrace, true
			}
		}
	}
	return models.LogLevelInfo, request
}
