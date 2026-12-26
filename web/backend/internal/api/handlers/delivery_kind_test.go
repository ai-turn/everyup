package handlers

import (
	"testing"

	"github.com/aiturn/everyup/internal/database"
)

// The history keeps the notes of earlier versions, so the old and the new words read the same.
func TestDeliveryKind(t *testing.T) {
	for _, c := range []struct{ severity, note, want string }{
		{"critical", "최초", "alert"},
		{"critical", "반복 2/6", "repeat"},
		{"info", "최초", "alert"}, // a rule whose severity is 정보
		{"info", "반복 2/6", "repeat"},
		{"info", "확인 알림", "notice"},
		{"info", "박지호 확인으로 중지 (반복 1/6 뒤)", "notice"}, // until v1.10
		{"info", "박지호 님의 확인 처리로 반복 알림 중지 (1/6회 발송)", "notice"},
		{"info", "", "recovery"},
		{"info", "복구로 중지 (반복 2/6 뒤)", "recovery"}, // until v1.10
		{"info", "복구되어 반복 알림 중지 (2/6회 발송)", "recovery"},
	} {
		if got := deliveryKind(database.Delivery{Severity: c.severity, Note: c.note}); got != c.want {
			t.Errorf("%s %q = %s, want %s", c.severity, c.note, got, c.want)
		}
	}
	// Since v90 the kind is stored: the first alert of an info rule that does not repeat has no note to tell it by.
	if got := deliveryKind(database.Delivery{Severity: "info", Kind: "alert"}); got != "alert" {
		t.Errorf("stored kind read as %s", got)
	}
}
