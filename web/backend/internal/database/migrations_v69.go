package database

// seedRuleNames are the built-in alert rules that were first seeded with English names and the
// messages they shipped with. New installs seed the Korean text directly (migrateV14,
// seedDefaultAlertRules); migrateV69 brings older installs along.
var seedRuleNames = []struct{ id, english, korean string }{
	{"preset-cpu-critical", "High CPU Usage", "CPU 사용률 높음"},
	{"preset-mem-critical", "High Memory Usage", "메모리 사용률 높음"},
	{"preset-disk-critical", "Disk Almost Full", "디스크 공간 부족"},
	{"system-boot", "Server Boot Notification", "EveryUp 시작 알림"},
}

const (
	bootMessageEnglish = "Server has been started"
	bootMessageOld     = "EveryUp이 시작되었습니다" // until v1.7.5
	bootMessageKorean  = "EveryUp이 시작됐습니다"
)

// migrateV69 renames the seeded rules to Korean. It matches the old English text exactly, so a rule
// the user renamed (or a message they edited) stays as they left it, and a rerun matches nothing.
func migrateV69() error {
	for _, r := range seedRuleNames {
		if _, err := DB.Exec(`UPDATE alert_rules SET name = ? WHERE id = ? AND name = ?`, r.korean, r.id, r.english); err != nil {
			return err
		}
	}
	_, err := DB.Exec(`UPDATE alert_rules SET message = ? WHERE id = 'system-boot' AND message IN (?, ?)`, bootMessageKorean, bootMessageEnglish, bootMessageOld)
	return err
}
