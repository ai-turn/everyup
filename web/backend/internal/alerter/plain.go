package alerter

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The wording of every alert: title, sentence, rows and links. The channel files only draw it, so all
// channels say the same. Names, units and operator words are the screen's (web/frontend
// features/alerts/ruleDisplay.ts).

// ── title ────────────────────────────────────────────────────────────────

var severityLabels = map[string]string{"critical": "심각", "warning": "경고", "info": "정보"}

// tone is how a chat channel marks an alert.
type tone struct {
	emoji string
	color int // 0xRRGGBB
}

var (
	recoveredTone  = tone{"✅", 0x10b981}
	infoTone       = tone{"ℹ️", 0x3b82f6}
	severityTones  = map[string]tone{"critical": {"🔴", 0xef4444}, "warning": {"🟡", 0xf59e0b}, "info": infoTone}
	systemName     = "EveryUp"
	webHostName    = "EveryUp 서버" // its own hostname is a container ID under Docker
	testAlertTitle = "[EveryUp] 테스트 알림"
)

// webHostID is the host the Web measures itself (registered in cmd/server).
const webHostID = "local"

func toneOf(n Notification) tone {
	if n.Recovered {
		return recoveredTone
	}
	if t, ok := severityTones[n.Severity]; ok {
		return t
	}
	return infoTone
}

// notificationTarget is what the alert is about, for titles and payloads.
func notificationTarget(n Notification) (kind, id, name string) {
	switch {
	case n.Metric == string(models.AlertMetricDBAttention):
		return "database", n.ServiceID, n.ServiceName
	case n.HostID != "" || n.HostName != "":
		return "host", n.HostID, n.HostName
	case n.ServiceID != "" || n.ServiceName != "":
		return "service", n.ServiceID, n.ServiceName
	}
	return "system", "", ProductName
}

// plainTitle is a one-line subject, e.g. "[심각] docker-host / orders-api". The target reads as on the
// screens (directTargetLabel, containerLabel): its server first, unless both have the same name.
func plainTitle(n Notification) string {
	if n.AlertType == AlertTypeTest {
		return testAlertTitle
	}
	kind, _, name := notificationTarget(n)
	if kind == "system" {
		name = systemName
	} else if n.ServerName != "" && n.ServerName != name {
		name = n.ServerName + " / " + name
	}
	tag := severityLabels[n.Severity]
	switch {
	case n.Recovered:
		tag = "복구"
	case n.AlertType == AlertTypeLog && n.LogLevel != "":
		tag = strings.ToLower(n.LogLevel) + " 로그"
	case tag == "":
		tag = "알림"
	}
	title := fmt.Sprintf("[%s] %s", tag, name)
	if n.Headline != "" {
		title += ": " + n.Headline
	}
	return title
}

// ── body ─────────────────────────────────────────────────────────────────

// plainLines is the label/value rows after the sentence.
func plainLines(n Notification) [][2]string {
	var rows [][2]string
	if n.Criterion != "" {
		rows = append(rows, [2]string{"기준", n.Criterion})
	}
	if n.Recovered && !n.StartedAt.IsZero() {
		rows = append(rows, [2]string{"지속 시간", lasted(n.Time.Sub(n.StartedAt))})
	}
	return append(rows, [2]string{"시각", n.Time.In(models.KST).Format("2006-01-02 15:04:05 MST")})
}

// lasted reads as the screens do (web/frontend utils/incidentFormat.ts formatDuration): two units at most.
func lasted(d time.Duration) string {
	units := []struct {
		size time.Duration
		name string
	}{{24 * time.Hour, "일"}, {time.Hour, "시간"}, {time.Minute, "분"}, {time.Second, "초"}}
	d = max(d, 0).Round(time.Second)
	for i, u := range units[:3] {
		if d < u.size {
			continue
		}
		text := fmt.Sprintf("%d%s", d/u.size, u.name)
		if next := units[i+1]; next.size >= time.Minute && d%u.size >= next.size {
			text += fmt.Sprintf(" %d%s", d%u.size/next.size, next.name)
		}
		return text
	}
	return fmt.Sprintf("%d초", d/time.Second)
}

// plainLinks is the label/URL pairs after the rows.
func plainLinks(n Notification) [][2]string {
	var links [][2]string
	if link := targetLink(n); link != "" {
		links = append(links, [2]string{"EveryUp에서 보기", link})
	}
	if ack := ackLink(n); ack != "" {
		links = append(links, [2]string{"확인 처리", ack})
	}
	return links
}

// plainText renders sentence, rows and links as plain text. Given a limit, it shortens the sentence so
// that the whole text fits; size is how the channel counts.
func plainText(n Notification, limit int, size func(string) int) string {
	var tail strings.Builder
	for _, r := range append(plainLines(n), plainLinks(n)...) {
		fmt.Fprintf(&tail, "\n%s: %s", r[0], r[1])
	}
	message := n.Message
	if size != nil {
		message = clip(message, limit-size("\n"+tail.String()), size)
	}
	return message + "\n" + tail.String()
}

// clip cuts text that is longer than limit and ends it with "…". A log message has no length limit of
// its own, and a channel refuses a message over its limit.
func clip(text string, limit int, size func(string) int) string {
	if size(text) <= limit {
		return text
	}
	used, end := size("…"), 0
	for i, r := range text {
		if used += size(string(r)); used > limit {
			break
		}
		end = i + utf8.RuneLen(r)
	}
	return text[:min(end, len(text))] + "…"
}

// utf16Len counts as Telegram and Discord do.
func utf16Len(s string) int { return len(utf16.Encode([]rune(s))) }

func byteLen(s string) int { return len(s) }

// ── criterion ────────────────────────────────────────────────────────────

var operatorWords = map[models.AlertOperator]string{
	models.AlertOperatorGT:  "초과",
	models.AlertOperatorGTE: "이상",
	models.AlertOperatorLT:  "미만",
	models.AlertOperatorLTE: "이하",
	models.AlertOperatorEQ:  "", // "API 상태 코드 500" reads as equal
}

func operatorWord(op models.AlertOperator) string {
	if word, ok := operatorWords[op]; ok {
		return word
	}
	return operatorWords[models.AlertOperatorGT] // CompareValue judges an unknown operator so
}

// criterion is what the rule compares with: "3분 동안 85% 초과", "3회 연속 체크 실패", "5% 초과".
// Empty when the sentence already says it (no report, container down) or there is no number (log).
func criterion(rule models.AlertRule) string {
	label, unit := "", ""
	switch rule.Metric {
	case models.AlertMetricNoReport, models.AlertMetricContainerDown, models.AlertMetricLogLevel, models.AlertMetricDBAttention:
		return ""
	case models.AlertMetricCPU, models.AlertMetricMemory, models.AlertMetricDisk, models.AlertMetricErrorRate:
		unit = "%"
	case models.AlertMetricResponseTime, models.AlertMetricLatencyP95, models.AlertMetricLatencyP99:
		unit = "ms"
	case models.AlertMetricCertDaysLeft:
		unit = "일"
	case models.AlertMetricDiskForecast:
		return "가득 찰 때까지 " + strconv.FormatFloat(rule.Threshold, 'f', -1, 64) + "시간 " + operatorWord(rule.Operator)
	case models.AlertMetricApiStatus:
		label = "API 상태 코드 "
	}
	text := strings.TrimSpace(label + strconv.FormatFloat(rule.Threshold, 'f', -1, 64) + unit + " " + operatorWord(rule.Operator))
	if rule.Metric == models.AlertMetricHTTPStatus {
		text = "체크 실패" // compares nothing (service_evaluator.go)
	}
	switch {
	case rule.Type == models.AlertRuleTypeResource && rule.Duration > 0:
		return fmt.Sprintf("%d분 동안 %s", rule.Duration, text)
	case rule.Metric.IsUptime() && rule.Duration > 1:
		return fmt.Sprintf("%d회 연속 %s", rule.Duration, text)
	}
	return text
}

// ── sentences ────────────────────────────────────────────────────────────
// Used when the rule has no message of its own. They leave the target out: the title names it.

var metricLabels = map[models.AlertMetric]string{
	models.AlertMetricCPU:        "CPU",
	models.AlertMetricMemory:     "메모리",
	models.AlertMetricDisk:       "디스크",
	models.AlertMetricErrorRate:  "오류율",
	models.AlertMetricLatencyP95: "응답 시간 p95",
	models.AlertMetricLatencyP99: "응답 시간 p99",
}

const (
	testSentence = "이 채널로 알림을 받을 수 있습니다"
	bootSentence = "EveryUp이 시작됐습니다"
)

func usageSentence(metric models.AlertMetric, value float64, recovered bool) string {
	if recovered {
		return fmt.Sprintf("%s 사용률이 정상으로 돌아왔습니다(%.1f%%)", metricLabels[metric], value)
	}
	return fmt.Sprintf("%s 사용률이 %.1f%%입니다", metricLabels[metric], value)
}

// forecastWording is about a disk that is filling up. The mount is empty when the server reports one disk.
func forecastWording(f DiskForecast, recovered bool) (headline, sentence string) {
	disk := strings.TrimSpace(f.Mount + " 디스크")
	if recovered {
		return disk + "가 곧 가득 찰 상태에서 벗어났습니다", fmt.Sprintf("현재 사용률은 %.1f%%입니다", f.Percent)
	}
	return fmt.Sprintf("%s가 %s 가득 찹니다", disk, hoursAhead(f.HoursLeft)),
		fmt.Sprintf("현재 사용률은 %.1f%%이고, 시간당 %s씩 늘고 있습니다", f.Percent, formatBytes(f.BytesPerHour))
}

// hoursAhead reads as the disk card does (web/frontend utils/systemTransform.ts).
func hoursAhead(hours float64) string {
	switch {
	case hours < 1:
		return "1시간 안에"
	case hours < 48:
		return fmt.Sprintf("약 %.0f시간 뒤", hours)
	}
	return fmt.Sprintf("약 %.0f일 뒤", hours/24)
}

func formatBytes(v float64) string {
	const mb, gb = 1 << 20, 1 << 30
	if v < gb {
		return fmt.Sprintf("%.0fMB", max(1, v/mb))
	}
	return fmt.Sprintf("%.1fGB", v/gb)
}

func noReportSentence(minutes int, source string, recovered bool) string {
	if recovered {
		return fmt.Sprintf("데이터 수신이 재개됐습니다(%s)", source)
	}
	return fmt.Sprintf("%d분째 데이터가 수신되지 않습니다(%s)", minutes, source)
}

// dbSentence is why a database needs attention, in the words of its screen (web/frontend databaseValues.ts
// attentionText). It names the user of the blocking session, and never a query.
func dbSentence(reasons []models.DBAttention) string {
	parts := make([]string, len(reasons))
	for i, a := range reasons {
		lasts := lasted(time.Duration(a.Value * float64(time.Second)))
		switch a.Reason {
		case models.DBBlockedQueries:
			parts[i] = fmt.Sprintf("막힌 쿼리 %d개, %s째", a.Count, lasts)
			if a.Blocker != "" {
				parts[i] += fmt.Sprintf("(막고 있는 사용자: %s)", a.Blocker)
			}
		case models.DBTooManyConnections:
			parts[i] = fmt.Sprintf("접속 수 %.0f개(한도 %.0f개)", a.Value, a.Limit)
		case models.DBReplicationLag:
			parts[i] = "복제 지연 " + lasts
		case models.DBReplicationStopped:
			parts[i] = "복제가 중단됨"
		case models.DBUnreachable:
			parts[i] = "DB에 연결할 수 없음"
		default:
			parts[i] = a.Reason
		}
	}
	return strings.Join(parts, " · ")
}

func requestSentence(metric models.AlertMetric, value float64, window time.Duration, recovered bool) string {
	label, particle := metricLabels[metric], "가" // p95, p99
	if metric == models.AlertMetricErrorRate {
		particle = "이"
	}
	if recovered {
		return fmt.Sprintf("%s%s 정상으로 돌아왔습니다(%s)", label, particle, formatRequestValue(metric, value))
	}
	return fmt.Sprintf("최근 %.0f분의 %s%s %s입니다", window.Minutes(), label, particle, formatRequestValue(metric, value))
}

func formatRequestValue(metric models.AlertMetric, v float64) string {
	if metric == models.AlertMetricErrorRate {
		return fmt.Sprintf("%.1f%%", v)
	}
	return fmt.Sprintf("%.0fms", v)
}

func apiRequestSentence(method, path string, statusCode int, durationMs float64) string {
	text := fmt.Sprintf("%s %s → %d", method, path, statusCode)
	if durationMs <= 0 { // an access log without a duration
		return text
	}
	return fmt.Sprintf("%s(%.0fms)", text, durationMs)
}

// otelMetricWording is the sentence and the criterion of a metric rule, in the unit the metric screens
// show (chartTheme.ts metricDisplayUnit): bytes as MB, short seconds as ms, a ratio as a percentage.
func otelMetricWording(rule models.AlertRule, name string, value float64) (sentence, limit string) {
	unit, factor := metricDisplayUnit(rule.MetricUnit, max(math.Abs(value), math.Abs(rule.Threshold)))
	show := func(v float64) string { return formatValue(v*factor) + unit }
	return fmt.Sprintf("%s 값이 %s입니다", name, show(value)), strings.TrimSpace(show(rule.Threshold) + " " + operatorWord(rule.Operator))
}

// Things that happen are counted as 건, things that are there as 개.
var eventCounts = regexp.MustCompile(`^\{(request|message|job|command|event|error|call|operation|record|packet|span|log|task|retry|batch)s?\}$`)

func metricDisplayUnit(unit string, largest float64) (string, float64) {
	switch {
	case unit == "By" || unit == "By/s":
		factor, names := 1.0, []string{"B", "KB", "MB", "GB", "TB"}
		for len(names) > 1 && math.Round(largest*factor) >= 1024 {
			factor, names = factor/1024, names[1:]
		}
		return " " + names[0] + strings.TrimPrefix(unit, "By"), factor
	case unit == "s" && largest < 1:
		return "ms", 1000
	case unit == "ms" && largest >= 1000:
		return "s", 0.001
	case unit == "1" && largest <= 1:
		return "%", 100
	case unit == "1" || unit == "":
		return "", 1
	case eventCounts.MatchString(unit):
		return "건", 1
	case strings.HasPrefix(unit, "{"):
		return "개", 1
	case unit == "%" || unit == "s" || unit == "ms":
		return unit, 1
	}
	return " " + unit, 1
}

func formatValue(v float64) string {
	switch {
	case v == float64(int64(v)):
		return fmt.Sprintf("%d", int64(v))
	case v > -1 && v < 1:
		return fmt.Sprintf("%.3g", v)
	}
	return fmt.Sprintf("%.2f", v)
}

// uptimeSentence is about one failing check. An error status says what went wrong by itself; a check can
// also fail with another code (a redirect, a missing keyword) or without one (TCP, a missed heartbeat, a
// timeout), and then the reason does.
func uptimeSentence(metric models.AlertMetric, value float64, statusCode int, reason string) string {
	switch metric {
	case models.AlertMetricContainerDown:
		if strings.HasPrefix(reason, database.RestartLoopText) {
			return reason
		}
		text := "컨테이너 상태가 비정상입니다"
		if strings.HasPrefix(reason, "Exited") || strings.HasPrefix(reason, "Dead") {
			text = "컨테이너가 멈췄습니다"
		} else if strings.HasSuffix(reason, "(unhealthy)") {
			text = "컨테이너 healthcheck에 실패했습니다"
		}
		if reason == "" {
			return text
		}
		return text + ": " + reason
	case models.AlertMetricResponseTime:
		return fmt.Sprintf("응답 시간이 %.0fms입니다", value)
	case models.AlertMetricCertDaysLeft:
		switch {
		case value < 0:
			return "TLS 인증서가 만료됐습니다"
		case value == 0:
			return "TLS 인증서가 오늘 만료됩니다"
		}
		return fmt.Sprintf("TLS 인증서가 %.0f일 뒤에 만료됩니다", value)
	}
	switch {
	case statusCode >= 400:
		return fmt.Sprintf("HTTP %d 응답을 받았습니다", statusCode)
	case reason != "":
		return reason
	}
	return "체크에 실패했습니다"
}

func uptimeRecoverySentence(metric models.AlertMetric, value float64, statusCode int, reason string) string {
	switch metric {
	case models.AlertMetricContainerDown:
		if models.ExitedNormally(reason) { // the outage is over, but the container is not running
			return "컨테이너가 정상 종료됐습니다(종료 코드 0)"
		}
		return "컨테이너가 정상으로 돌아왔습니다"
	case models.AlertMetricResponseTime:
		return fmt.Sprintf("응답 시간이 정상으로 돌아왔습니다(%.0fms)", value)
	case models.AlertMetricCertDaysLeft:
		return fmt.Sprintf("TLS 인증서가 갱신됐습니다(%.0f일 남음)", value)
	}
	if statusCode == 0 {
		return "정상으로 돌아왔습니다"
	}
	return fmt.Sprintf("정상으로 돌아왔습니다(HTTP %d)", statusCode)
}

// TestNotification is what the channel form's test sends.
func TestNotification() Notification {
	return Notification{
		AlertType:   AlertTypeTest,
		ServiceID:   "test",
		ServiceName: "Notification Test",
		Message:     testSentence,
		Time:        time.Now(),
	}
}
