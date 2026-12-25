package handlers

import (
	"strings"
	"testing"
)

func TestMaskSecrets(t *testing.T) {
	for in, want := range map[string]string{
		"login password=EXAMPLE user=kim":                 "login password=*** user=kim",
		"password: hunter":                                "password: ***",
		"DB_PASSWORD=abc;x":                               "DB_PASSWORD=***;x",
		"token: abc123, retry=2":                          "token: ***, retry=2",
		"Authorization: Bearer abc.def-1 status=200":      "Authorization: Bearer *** status=200",
		"authorization: Basic dTpw":                       "authorization: Basic ***",
		"Authorization: abc123":                           "Authorization: ***",
		"Cookie: sid=1; theme=dark\nnext line":            "Cookie: ***\nnext line",
		`{"user":"kim","password":"a \"b\", c","n":1}`:    `{"user":"kim","password":"***","n":1}`,
		`{"accessToken" : "abc", "pin": 12}`:              `{"accessToken" : "***", "pin": 12}`,
		`{"password":123,"n":1}`:                          `{"password":***,"n":1}`,
		`{"token":["a","b"],"n":1}`:                       `{"token":***,"n":1}`,
		`{"payload":"{\"password\":\"abc\",\"n\":1}"}`:    `{"payload":"{\"password\":\"***\",\"n\":1}"}`,
		`{"password":"cut off`:                            `{"password":"***`,
		"GET /cb?access_token=abc&page=2":                 "GET /cb?access_token=***&page=2",
		"https://x.blob/a?sv=2024&sig=a%2Bb&se=1":         "https://x.blob/a?sv=2024&sig=***&se=1",
		"https://s3/a?X-Amz-Signature=ab12&X-Amz-Date=1":  "https://s3/a?X-Amz-Signature=***&X-Amz-Date=1",
		"user[password]=abc&user[name]=kim":               "user[password]=***&user[name]=kim",
		"UPDATE users SET password = 'abc' WHERE id = 3":  "UPDATE users SET password = '***' WHERE id = 3",
		"dial postgres://app:EXAMPLE@db:5432/shop failed": "dial postgres://app:***@db:5432/shop failed",
		"x-custom-token: abc123":                          "x-custom-token: ***",
		"비밀번호 확인 password=비밀1 끝":                          "비밀번호 확인 password=*** 끝",
	} {
		if got := maskSecrets(in); got != want {
			t.Errorf("maskSecrets(%q)\n got %q\nwant %q", in, got, want)
		}
		if again := maskSecrets(want); again != want {
			t.Errorf("masking twice changed %q to %q", want, again)
		}
	}

	// What is needed to find a cause stays.
	for _, keep := range []string{
		"cache miss key=user:42 page=2",
		"passwordHint=color tokenCount=512 total_tokens: 90",
		"invalid token: expired",
		"unexpected token: }",
		"password=null token: undefined password=",
		"SELECT * FROM users WHERE token = $1 AND password = ?",
		"PWD=/app OLDPWD=/",
		"GET https://shop.example.com:8443/orders?status=paid&sort=key 200",
		"2026-12-25T10:00:00Z level=info msg=ok auth=password",
		"password reset requested for user 7",
		"trailing token:",
	} {
		if got := maskSecrets(keep); got != keep {
			t.Errorf("maskSecrets(%q) = %q, want it unchanged", keep, got)
		}
	}
}

func TestSecretName(t *testing.T) {
	// The Node bundle's default body fields are all covered here.
	for _, name := range []string{"password", "token", "secret", "access_token", "refresh_token", "api_key",
		"http.request.header.x-custom-token", "clientSecret", "db.password", "X-Api-Key"} {
		if !secretName(name) {
			t.Errorf("%s should be secret", name)
		}
	}
	for _, name := range []string{"key", "auth", "cache.key", "gen_ai.usage.input_tokens", "token_type", "session.id", "k8s.secret.name", ""} {
		if secretName(name) {
			t.Errorf("%s should not be secret", name)
		}
	}
}

// Nothing in a message may make masking slow: it runs before the 10 KB limit is checked.
func TestMaskSecretsLongInput(t *testing.T) {
	for _, unit := range []string{"=", ":", `"`, `\`, "token=", `token:"`, "token:{", "://", "a:", " "} {
		maskSecrets(strings.Repeat(unit, 1<<20/len(unit)))
	}
}

func BenchmarkMaskSecrets(b *testing.B) {
	line := `2026-12-25T10:00:00Z level=info msg="order created" order_id=12345 user_id=42 path=/api/orders?page=2 status=201 duration=35ms trace_id=4bf92f3577b34da6a3ce929d0e0e4736`
	b.SetBytes(int64(len(line)))
	for i := 0; i < b.N; i++ {
		maskSecrets(line)
	}
}
