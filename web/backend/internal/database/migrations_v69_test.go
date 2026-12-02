package database

import (
	"path/filepath"
	"testing"
)

// A fresh install seeds Korean names; an old install's English names become Korean, except a rule the
// user renamed; a rerun changes nothing.
func TestMigrateV69KoreanSeedNames(t *testing.T) {
	path := filepath.Join(t.TempDir(), "everyup.db")
	t.Cleanup(func() { Close() })
	if err := Connect(path); err != nil {
		t.Fatal(err)
	}
	name := func(id string) string {
		var got string
		if err := DB.QueryRow(`SELECT name FROM alert_rules WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	bootMessage := func() string {
		var got string
		if err := DB.QueryRow(`SELECT message FROM alert_rules WHERE id = 'system-boot'`).Scan(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	for _, r := range seedRuleNames {
		if got := name(r.id); got != r.korean {
			t.Errorf("fresh install %s: name = %q, want %q", r.id, got, r.korean)
		}
	}
	if got := bootMessage(); got != bootMessageKorean {
		t.Errorf("fresh install boot message = %q", got)
	}

	// Back to what an older release left behind; the user renamed the disk rule.
	for _, r := range seedRuleNames {
		if _, err := DB.Exec(`UPDATE alert_rules SET name = ? WHERE id = ?`, r.english, r.id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := DB.Exec(`UPDATE alert_rules SET name = '디스크 90%' WHERE id = 'preset-disk-critical'`); err != nil {
		t.Fatal(err)
	}
	if _, err := DB.Exec(`UPDATE alert_rules SET message = ? WHERE id = 'system-boot'`, bootMessageEnglish); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := migrateV69(); err != nil {
			t.Fatal(err)
		}
	}
	for _, r := range seedRuleNames {
		want := r.korean
		if r.id == "preset-disk-critical" {
			want = "디스크 90%"
		}
		if got := name(r.id); got != want {
			t.Errorf("upgrade %s: name = %q, want %q", r.id, got, want)
		}
	}
	if got := bootMessage(); got != bootMessageKorean {
		t.Errorf("upgrade boot message = %q", got)
	}
}
