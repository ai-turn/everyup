package handlers

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// auditCodesFile lists every action, field and fixed value the server can write to the audit log.
// This test keeps it equal to the code; auditCodes.test.ts next to it fails for any entry the screen
// would show as a code, in English or as a number without a unit. So a new field cannot ship untranslated.
const auditCodesFile = "../../../../frontend/src/features/audit/auditCodes.json"

type auditField struct {
	Kind   string   `json:"kind"` // string, number, bool, time, list or object
	Secret bool     `json:"secret,omitempty"`
	Values []string `json:"values,omitempty"`
}

type auditCodes struct {
	Actions []string              `json:"actions"`
	Reasons []string              `json:"reasons"`
	Fields  map[string]auditField `json:"fields"`
}

// What each update action compares. The scan below fails when an action is missing here.
var auditedTypes = map[string]any{
	"alert_rule.update":  models.AlertRule{},
	"channel.update":     models.NotificationChannel{},
	"monitor.update":     models.Service{},
	"server.update":      models.Server{},
	"app.update":         models.ObservedService{},
	"otel.update":        models.InfrastructureResource{},
	"maintenance.update": models.MaintenanceWindow{},
	"version.update":     models.ManualVersion{},
	"db.update":          models.DBInstance{},
	"settings.update":    map[string]any(nil), // filled in the test: reading it needs a database
}

// Actions put together from a prefix and a variable. A new prefix fails the scan.
var auditBuiltActions = map[string][]string{
	"user.link.": {"user.link." + database.LinkInvite, "user.link." + database.LinkReset},
	"auth.":      {"auth." + database.LinkInvite + ".accept", "auth." + database.LinkReset + ".accept"},
	"api.":       {}, // the catch-all in AuditWrites; the screen shows the request itself
}

// Plain string fields whose values are untyped constants, by constant name prefix.
var auditConstPrefix = map[string][]string{
	"MaintenanceRepeat":     {"repeat"},
	"KeywordMode":           {"keywordMode"},
	"InfrastructureAdapter": {"adapter"},
	"ChannelType":           {"type"},
	"Role":                  {"role"},
	"TokenScope":            {"scope"},
}

func TestAuditCodesMatchTheCode(t *testing.T) {
	if err := database.Connect(":memory:"); err != nil { // settingsData reads one value from it
		t.Fatal(err)
	}
	auditedTypes["settings.update"] = flatSettings(settingsData(&config.Config{}))
	auditedTypes["settings.update"].(map[string]any)[auditChangedRules] = 0
	got := scanAuditCodes(t)
	want, err := json.MarshalIndent(got, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if os.Getenv("UPDATE_AUDIT_CODES") != "" {
		if err := os.WriteFile(auditCodesFile, append(want, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	raw, err := os.ReadFile(auditCodesFile)
	if err != nil {
		t.Fatal(err)
	}
	var have auditCodes
	if err := json.Unmarshal(raw, &have); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(have, got) {
		t.Errorf("the audit log can now record something auditCodes.json does not list.\n"+
			"Run UPDATE_AUDIT_CODES=1 go test ./internal/api/handlers/ -run TestAuditCodes, then translate what "+
			"auditCodes.test.ts reports in web/frontend/src/features/audit/auditDisplay.ts.\nfrom the code: %s", want)
	}
}

func scanAuditCodes(t *testing.T) auditCodes {
	t.Helper()
	actions, reasons := map[string]bool{}, map[string]bool{}
	fields := map[string]auditField{}
	constants := map[string][]string{} // constant type or name prefix -> values
	add := func(name, kind string, values ...string) {
		f := fields[name]
		if f.Kind == "" {
			f.Kind = kind
		}
		f.Secret = isSecretField(name)
		if !f.Secret {
			f.Values = append(f.Values, values...)
		}
		fields[name] = f
	}

	dotted := regexp.MustCompile(`^[a-z_]+(\.[a-z_]+)+$`)
	prefix := regexp.MustCompile(`^[a-z_]+(\.[a-z_]+)*\.$`)
	reason := regexp.MustCompile(`(?:"reason": |\breason :?= )"([a-z_]+)"`)
	recorders := []string{"recordAudit", "recordAuditUpdate", "RecordAudit", "record", "recordAuth", "recordToken"}
	err := filepath.WalkDir("../..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, src, 0)
		if err != nil {
			return err
		}
		for _, decl := range file.Decls {
			if g, ok := decl.(*ast.GenDecl); ok && g.Tok == token.CONST {
				for _, spec := range g.Specs {
					collectConst(spec.(*ast.ValueSpec), constants)
				}
			}
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			records := false
			literals := []string{}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.CallExpr:
					name := callName(n)
					records = records || slices.Contains(recorders, name) || name == "Record"
					if name == "auditDiff" && fn.Name.Name != "recordAuditUpdate" && fn.Name.Name != "recordMonitorUpdate" {
						t.Errorf("%s: %s calls auditDiff itself; use recordAuditUpdate or add its type here", path, fn.Name.Name)
					}
					if name == "recordAuditUpdate" {
						if action := stringOf(n.Args[2]); auditedTypes[action] == nil {
							t.Errorf("%s: add the type recordAuditUpdate(%q) compares to auditedTypes", path, action)
						}
					}
				case *ast.CompositeLit:
					field, after := "", ""
					for _, el := range n.Elts {
						kv, ok := el.(*ast.KeyValueExpr)
						if !ok {
							continue
						}
						switch key, _ := kv.Key.(*ast.Ident); {
						case key == nil:
						case key.Name == "Action":
							records = true
						case key.Name == "Field":
							field = stringOf(kv.Value)
						case key.Name == "Before" || key.Name == "After":
							after = stringOf(kv.Value)
						}
					}
					if field != "" {
						var values []string
						if after != "" {
							values = []string{after}
						}
						add(field, "string", values...)
					}
				case *ast.BasicLit:
					literals = append(literals, stringOf(n))
				}
				return true
			})
			if !records {
				continue
			}
			for _, s := range literals {
				if prefix.MatchString(s) {
					built, ok := auditBuiltActions[s]
					if !ok {
						t.Errorf("%s: %s builds an action from %q; list the results in auditBuiltActions", path, fn.Name.Name, s)
					}
					for _, action := range built {
						actions[action] = true
					}
				}
				if dotted.MatchString(s) {
					actions[s] = true
				}
			}
			for _, m := range reason.FindAllStringSubmatch(string(src), -1) {
				reasons[m[1]] = true
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, action := range constants["auditAction"] {
		actions[action] = true
	}
	for _, typ := range auditedTypes {
		if m, ok := typ.(map[string]any); ok {
			for k, v := range m {
				add(k, auditKindOf(reflect.TypeOf(v)))
			}
			continue
		}
		rt := reflect.TypeOf(typ)
		for i := range rt.NumField() {
			f := rt.Field(i)
			name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			if name == "" || name == "-" || auditIgnored[name] || strings.HasPrefix(name, "last") {
				continue
			}
			elem := f.Type
			for elem.Kind() == reflect.Pointer || elem.Kind() == reflect.Slice {
				elem = elem.Elem()
			}
			add(name, auditKindOf(f.Type), constants[elem.Name()]...)
		}
	}
	for prefix, names := range auditConstPrefix {
		if len(constants[prefix]) == 0 {
			t.Errorf("no constants start with %s", prefix)
		}
		for _, name := range names {
			add(name, "string", constants[prefix]...)
		}
	}
	// The export records its own filters under computed names (Export in audit.go).
	for _, name := range []string{"kind", "actor", "q"} {
		add(name, "string")
	}
	for name, f := range fields {
		slices.Sort(f.Values)
		f.Values = slices.Compact(f.Values)
		fields[name] = f
	}
	return auditCodes{Actions: sortedKeys(actions), Reasons: sortedKeys(reasons), Fields: fields}
}

func collectConst(spec *ast.ValueSpec, out map[string][]string) {
	for i, name := range spec.Names {
		if i >= len(spec.Values) {
			continue
		}
		value := stringOf(spec.Values[i])
		if value == "" {
			continue
		}
		if typ, ok := spec.Type.(*ast.Ident); ok {
			out[typ.Name] = append(out[typ.Name], value)
			continue
		}
		if strings.HasPrefix(name.Name, "auditAction") {
			out["auditAction"] = append(out["auditAction"], value)
		}
		for prefix := range auditConstPrefix {
			if strings.HasPrefix(name.Name, prefix) {
				out[prefix] = append(out[prefix], value)
			}
		}
	}
}

func callName(call *ast.CallExpr) string {
	switch fn := call.Fun.(type) {
	case *ast.Ident:
		return fn.Name
	case *ast.SelectorExpr:
		return fn.Sel.Name
	}
	return ""
}

func stringOf(e ast.Expr) string {
	if lit, ok := e.(*ast.BasicLit); ok && lit.Kind == token.STRING {
		s, _ := strconv.Unquote(lit.Value)
		return s
	}
	return ""
}

func auditKindOf(t reflect.Type) string {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	switch {
	case t == reflect.TypeFor[time.Time]():
		return "time"
	case t.Kind() == reflect.String:
		return "string"
	case t.Kind() == reflect.Bool:
		return "bool"
	case t.Kind() == reflect.Slice:
		return "list"
	case t.Kind() == reflect.Map || t.Kind() == reflect.Struct:
		return "object"
	}
	return "number"
}

func sortedKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}
