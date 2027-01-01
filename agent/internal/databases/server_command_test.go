package databases

import (
	"encoding/json"
	"os/exec"
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v4"
)

const serverCommand = "../../../web/backend/internal/api/handlers/collector_install.sh"

// The server's own Collector and this one send the same of a database. The command that sets up the first has the
// settings and the SQL once more, in shell.
func TestSameAsServerCommand(t *testing.T) {
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh")
	}
	for _, c := range []struct {
		kind, version string
		stats         bool
	}{{mysqlKind, "8.4.0", true}, {mysqlKind, "5.7.44", true}, {mariadbKind, "11.4.2", true}, {postgresqlKind, "17.2", true}, {postgresqlKind, "17.2", false}, {redisKind, "8.0.0", true}, {sqlserverKind, "16.0.4215.2", true},
		{oracleKind, "", true}, {mongodbKind, "", true}, {elasticKind, "", true}} {
		// Everything of the file but its last lines, which run it.
		script := `eval "$(sed '/^main "\$@"/,$d' "$1")"
db=id db_kind=$2 db_version=$3 db_stats=$4 db_user=everyup db_password=secret db_host=10.0.0.5 db_port=$5 db_endpoint=10.0.0.5:$5
db_transport=tcp db_tls=off db_account=hand db_replication=receiver base_url=http://web EVERYUP_API_KEY=key others=
db_azure=false db_receiver=$db_kind db_metrics=$db_kind
case "$db_kind" in mariadb) db_receiver=mysql db_metrics=mysql ;; sqlserver) db_receiver=sql_server ;; oracle) db_receiver=oracledb db_metrics=oracledb db_endpoint=$db_endpoint/SHOP ;; elasticsearch) db_tls=unchecked ;; esac
write_db debug`
		stats := "false"
		if c.stats {
			stats = "true"
		}
		port := map[string]string{mysqlKind: "3306", mariadbKind: "3306", postgresqlKind: "5432", redisKind: "6379", sqlserverKind: "1433", oracleKind: "1521", mongodbKind: "27017", elasticKind: "9200"}[c.kind]
		out, err := exec.Command(sh, "-c", script, "sh", serverCommand, c.kind, c.version, stats, port).CombinedOutput()
		if err != nil {
			t.Fatalf("%s: %v\n%s", c.kind, err, out)
		}
		var config struct{ Receivers map[string]map[string]any }
		if err := yaml.Unmarshal(out, &config); err != nil {
			t.Fatalf("%s: %v\n%s", c.kind, err, out)
		}
		var asked []string
		for name, settings := range config.Receivers {
			if !strings.HasPrefix(name, "sql_query/") {
				mine := receiverSettings(Database{Kind: c.kind, User: "everyup", Password: "secret", Service: "SHOP"}, facts{kind: c.kind, version: c.version, stats: c.stats, encrypted: true}, "10.0.0.5", ports[c.kind])
				if c.kind == sqlserverKind || c.kind == oracleKind {
					// The command names the encryption, which only a data source can.
					for _, connection := range []string{"datasource", "server", "port", "endpoint", "service", "username", "password"} {
						delete(settings, connection)
						delete(mine, connection)
					}
				}
				if want, got := asJSON(settings), asJSON(mine); got != want {
					t.Errorf("%s receiver:\n%s\nserver command:\n%s", c.kind, got, want)
				}
				continue
			}
			for _, query := range settings["queries"].([]any) {
				query := query.(map[string]any)
				text := query["sql"].(string)
				if metrics, ok := query["metrics"].([]any); ok {
					for _, m := range metrics {
						m := m.(map[string]any)
						unit, _ := m["unit"].(string)
						text += " " + strings.Join([]string{m["value_column"].(string), m["metric_name"].(string), unit}, ":")
					}
				}
				asked = append(asked, normal(strings.ReplaceAll(text, "$$", "$")))
			}
		}
		var ours []string
		for _, m := range measures(c.kind, c.version, c.stats) {
			text := m.sql
			for _, v := range m.values {
				text += " " + v.column + ":" + v.metric + ":" + v.unit
			}
			ours = append(ours, normal(text))
		}
		if !withoutSQL(c.kind) {
			ours = append(ours, normal(blocks(c.kind, c.version)))
		}
		if !slices.Equal(ours, asked) {
			t.Errorf("%s %s asks:\n%s\nserver command:\n%s", c.kind, c.version, strings.Join(ours, "\n"), strings.Join(asked, "\n"))
		}
	}
}

func normal(text string) string { return strings.Join(strings.Fields(text), " ") }

func asJSON(v any) string {
	data, _ := json.MarshalIndent(v, "", " ")
	return string(data)
}
