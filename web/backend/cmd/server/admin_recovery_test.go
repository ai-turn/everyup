package main

import (
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
)

// EVERYUP_ADMIN_* is read on every start. Recovering the account ends what the old password
// opened; a restart that changes nothing must not sign the admin out.
func TestAdminRecoveryEndsOldAccess(t *testing.T) {
	for _, tc := range []struct {
		name, stored string
		disabled     bool
		ends         bool
	}{
		{"new password", "oldpass1234", false, true},
		{"same password", "envpass1234", false, false},
		{"same password, disabled", "envpass1234", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := database.Connect(":memory:"); err != nil {
				t.Fatal(err)
			}
			defer database.Close()
			t.Setenv("EVERYUP_ADMIN_USERNAME", "admin")
			t.Setenv("EVERYUP_ADMIN_PASSWORD", "envpass1234")
			repo := database.NewUserRepository()
			hash, err := bcrypt.GenerateFromPassword([]byte(tc.stored), bcrypt.MinCost)
			if err != nil {
				t.Fatal(err)
			}
			before, err := repo.Create("admin", string(hash), "admin")
			if err != nil {
				t.Fatal(err)
			}
			reset, _, err := repo.CreateLink(before.ID, database.LinkReset, time.Now())
			if err != nil {
				t.Fatal(err)
			}
			invite, _, err := repo.CreateLink(before.ID, database.LinkInvite, time.Now())
			if err != nil {
				t.Fatal(err)
			}
			// Everything else recovery undoes, as before.
			if _, err := database.DB.Exec(`UPDATE users SET role = 'viewer', must_change_password = 1, failed_logins = 10, locked_until = ? WHERE id = ?`,
				time.Now().Add(time.Hour), before.ID); err != nil {
				t.Fatal(err)
			}
			if tc.disabled {
				if _, err := database.DB.Exec(`UPDATE users SET disabled_at = ? WHERE id = ?`, time.Now(), before.ID); err != nil {
					t.Fatal(err)
				}
			}

			initAdminAccount(&config.Config{})

			after, err := repo.FindByID(before.ID)
			if err != nil {
				t.Fatal(err)
			}
			if ended := after.TokenVersion != before.TokenVersion; ended != tc.ends {
				t.Errorf("sessions ended = %v, want %v", ended, tc.ends)
			}
			for purpose, token := range map[string]string{database.LinkReset: reset, database.LinkInvite: invite} {
				if _, _, err := repo.FindLink(token, purpose, time.Now()); (err != nil) != tc.ends {
					t.Errorf("%s link closed = %v, want %v", purpose, err != nil, tc.ends)
				}
			}
			if bcrypt.CompareHashAndPassword([]byte(after.PasswordHash), []byte("envpass1234")) != nil {
				t.Error("the password is not EVERYUP_ADMIN_PASSWORD")
			}
			if after.Role != "admin" || after.MustChangePassword || after.LockedUntil != nil || after.DisabledAt != nil {
				t.Errorf("not a usable admin: %+v", after)
			}
		})
	}
}
