package alerter

import (
	"fmt"
	"strings"

	"github.com/aiturn/everyup/internal/models"
)

// Plain-text Korean wording shared by the webhook, email and ntfy channels.
// The older chat providers (Telegram, Discord, Slack) keep their own formats.

var severityLabels = map[string]string{"critical": "심각", "warning": "경고", "info": "정보"}

// notificationTarget is what the alert is about, for titles and payloads.
func notificationTarget(n Notification) (kind, id, name string) {
	switch {
	case n.HostID != "" || n.HostName != "":
		return "host", n.HostID, n.HostName
	case n.ServiceID != "" || n.ServiceName != "":
		return "service", n.ServiceID, n.ServiceName
	}
	return "system", "", ProductName
}

// plainTitle is a one-line subject, e.g. "[심각] api-server" or "[복구] api-server".
func plainTitle(n Notification) string {
	_, _, name := notificationTarget(n)
	var tag string
	switch {
	case n.AlertType == AlertTypeTest:
		return "[EveryUp] 테스트 알림"
	case n.Recovered:
		tag = "복구"
	case n.AlertType == AlertTypeLog && n.LogLevel != "":
		tag = strings.ToUpper(n.LogLevel) + " 로그"
	case severityLabels[n.Severity] != "":
		tag = severityLabels[n.Severity]
	default:
		tag = "알림"
	}
	return fmt.Sprintf("[%s] %s", tag, name)
}

// plainLines is the body as label/value rows after the message. The link is
// left out; each channel places it its own way.
func plainLines(n Notification) [][2]string {
	_, _, name := notificationTarget(n)
	rows := [][2]string{{"대상", name}}
	if n.Metric != "" {
		rows = append(rows, [2]string{"지표", n.Metric})
		if n.AlertType != AlertTypeLog && n.Metric != string(models.AlertMetricContainerDown) { // down is not a number
			rows = append(rows, [2]string{"현재 값", formatValue(n.Value)}, [2]string{"기준", formatValue(n.Threshold)})
		}
	}
	if n.LogLevel != "" {
		rows = append(rows, [2]string{"레벨", strings.ToUpper(n.LogLevel)})
	}
	return append(rows, [2]string{"시각", n.Time.Format("2006-01-02 15:04:05 MST")})
}

func formatValue(v float64) string {
	if v == float64(int64(v)) {
		return fmt.Sprintf("%d", int64(v))
	}
	return fmt.Sprintf("%.2f", v)
}

// plainText renders message, rows and link as plain text.
func plainText(n Notification, link string) string {
	var b strings.Builder
	b.WriteString(n.Message)
	b.WriteString("\n\n")
	for _, r := range plainLines(n) {
		fmt.Fprintf(&b, "%s: %s\n", r[0], r[1])
	}
	if link != "" {
		fmt.Fprintf(&b, "\nEveryUp에서 보기: %s\n", link)
	}
	if ack := ackLink(n); ack != "" {
		fmt.Fprintf(&b, "확인하기: %s\n", ack)
	}
	return b.String()
}
