// Package inventory decides what the 버전 screen makes of the lists the servers send: what a program is
// called, and which ones it shows before anyone searches.
package inventory

import (
	"regexp"
	"strings"
)

// A list line's kind. Every sender uses these words (agent/internal/inventory in the Docker Collector).
const (
	KindOS      = "os"
	KindKernel  = "kernel"
	KindProgram = "program" // named by whoever read it: an image's *_VERSION setting, a file of the program
	KindImage   = "image"   // a container's image and tag
	KindPackage = "package"
	KindUnread  = "unread" // the packages could not be read
)

// rulesVersion makes every stored list be judged again at its next report. Raise it with any change below.
const rulesVersion = "3"

// product is a program the screen shows at once: web and application servers, databases and language
// runtimes. The operating system, the kernel and what users entered are shown as well.
type product struct {
	name string
	// keys are the names senders use: an image's NGINX_VERSION arrives as "nginx".
	keys []string
	// alias is what else people search for it.
	alias string
	// packages matches the one package that carries the program, not its libraries and tools, and what
	// Windows calls it in its list of installed programs.
	packages string
}

var products = []product{
	{"nginx", []string{"nginx"}, "", `nginx`},
	{"Apache HTTP Server", []string{"httpd"}, "httpd apache2", `httpd|apache2`},
	{"Caddy", []string{"caddy"}, "", `caddy`},
	{"HAProxy", []string{"haproxy"}, "", `haproxy`},
	{"Traefik", []string{"traefik"}, "", `traefik`},
	{"Varnish", []string{"varnish"}, "", `varnish`},

	{"Tomcat", []string{"tomcat"}, "apache", `tomcat\d*|Apache Tomcat .*`},
	{"Jetty", []string{"jetty"}, "", `jetty\d*`},
	{"WildFly", []string{"wildfly"}, "jboss", `wildfly`},

	{"IIS", []string{"iis"}, "internet information services", ``},
	{"SQL Server", []string{"sqlserver"}, "mssql", ``},

	{"PostgreSQL", []string{"pg", "postgres", "postgresql"}, "postgres", `postgresql-\d+|postgresql\d*-server|PostgreSQL \d+ *`},
	{"MySQL", []string{"mysql"}, "", `mysql-server-\d[\d.]*|mysql-server|mysql-community-server|MySQL Server [\d.]+`},
	{"MariaDB", []string{"mariadb"}, "mysql", `mariadb-server(-\d[\d.]*)?|MariaDB [\d.]+ .*`},
	{"MongoDB", []string{"mongo"}, "", `mongodb-org-server|mongodb-server|MongoDB [\d.]+ .*`},
	{"Oracle Database", []string{"oracle"}, "oracle", `oracle-database-(free|xe|ee|se2)-\d+\w*`},
	{"Redis", []string{"redis"}, "", `redis|redis-server`},
	{"Valkey", []string{"valkey"}, "redis", `valkey|valkey-server`},
	{"Memcached", []string{"memcached"}, "", `memcached`},
	{"Elasticsearch", []string{"elasticsearch", "elastic"}, "", `elasticsearch`},
	{"OpenSearch", []string{"opensearch"}, "", `opensearch`},
	{"Cassandra", []string{"cassandra"}, "apache", `cassandra`},
	{"RabbitMQ", []string{"rabbitmq"}, "", `rabbitmq-server|RabbitMQ Server.*`},
	{"Kafka", []string{"kafka"}, "apache", `kafka`},

	{"Node.js", []string{"node", "nodejs"}, "nodejs", `nodejs|Node\.js`},
	{"Java", []string{"java"}, "openjdk jdk jre", `openjdk-\d+-(jre|jdk)(-headless)?|java-[\d.]+-openjdk(-headless)?|temurin-\d+-(jdk|jre)|java-[\d.]+-amazon-corretto(-headless|-devel)?|Java \d+ .*|Java.TM. .*|(Eclipse Temurin|Microsoft Build of OpenJDK|Amazon Corretto|Zulu|Liberica) .*|(OpenJDK|RedHat OpenJDK) .*`},
	{"Python", []string{"python"}, "python3", `python3|python3\.\d+|python3\d+|Python [\d.]+ .(64|32)-bit.`},
	{"PHP", []string{"php"}, "", `php\d*(\.\d+)?(-cli|-fpm)?`},
	{"Ruby", []string{"ruby"}, "", `ruby|ruby\d[\d.]*`},
	{"Go", []string{"golang", "go"}, "golang", `golang|golang-\d[\d.]*`},
	{".NET", []string{"dotnet", "aspnet"}, "dotnet asp.net core", `(dotnet|aspnetcore)-runtime-\d+\.\d+`},
	{".NET Framework", []string{"dotnet-framework"}, "dotnet", ``},
	{"Deno", []string{"deno"}, "", `deno`},
	{"Bun", []string{"bun"}, "", `bun`},
}

var (
	productByKey   = map[string]*product{}
	packagePattern *regexp.Regexp // group i+1 is products[i]
	epoch          = regexp.MustCompile(`^\d+:`)
	plainVersion   = regexp.MustCompile(`^\d[0-9A-Za-z.+:~_-]*$`)
)

func init() {
	patterns := make([]string, len(products))
	for i := range products {
		for _, key := range products[i].keys {
			productByKey[key] = &products[i]
		}
		patterns[i] = "(" + strings.ReplaceAll(products[i].packages, "(", "(?:") + ")"
	}
	packagePattern = regexp.MustCompile("^(?:" + strings.Join(patterns, "|") + ")$")
}

func productOfPackage(name string) *product {
	match := packagePattern.FindStringSubmatchIndex(name)
	for i := range products {
		if match != nil && match[2*i+2] >= 0 {
			return &products[i]
		}
	}
	return nil
}

// Product is the program of a line on the 버전 screen, which names some by their package: "MySQL" for
// "mysql-server-8.0" and "MySQL Server 8.4". Any other name stays as it is.
func Product(name string) string {
	if p := productOfPackage(name); p != nil {
		return p.name
	}
	return name
}

func (p *product) searchTerms() string { return strings.TrimSpace(p.name + " " + p.alias) }

// programVersion takes off what images and runtimes put around the number: "v2.8.4", "go1.25.6",
// "jdk-21.0.5+11", "21.0.5+11-LTS".
func programVersion(version string) string {
	for _, prefix := range []string{"v", "V", "go", "jdk-", "jdk"} {
		if rest, ok := strings.CutPrefix(version, prefix); ok && plainVersion.MatchString(rest) {
			version = rest
			break
		}
	}
	return strings.TrimSuffix(version, "-LTS")
}

// Runtime names a language runtime from OpenTelemetry's process.runtime.* and telemetry.sdk.language. ok is
// false for what is not a runtime on a server: a browser reports its user agent.
func Runtime(name, version, language string) (string, string, bool) {
	version = programVersion(strings.TrimSpace(version))
	if !plainVersion.MatchString(version) || len(version) > maxField {
		return "", "", false
	}
	lower := strings.ToLower(name)
	key := lower
	switch {
	case language == "php": // the name is the SAPI, such as "fpm-fcgi"
		key = "php"
	case strings.HasPrefix(lower, ".net framework"):
		return ".NET Framework", version, true
	case strings.HasPrefix(lower, ".net"):
		key = "dotnet"
	case language == "java", strings.Contains(lower, "openjdk"), strings.HasPrefix(lower, "java"):
		key = "java"
	case lower == "cpython":
		key = "python"
	}
	if p := productByKey[key]; p != nil {
		return p.name, version, true
	}
	return "", "", false
}

// RuntimeTerms is what else a runtime is searched by.
func RuntimeTerms(name string) string {
	for i := range products {
		if products[i].name == name {
			return products[i].searchTerms()
		}
	}
	return name
}

// judge names the programs of one place (the server itself or one container) and marks the main ones.
func judge(items []Item) {
	type named struct {
		product *product
		version string
	}
	var shown []named
	for i := range items {
		item := &items[i]
		switch item.Kind {
		case KindOS:
			// The system a container image is built on is found by searching; only the server's own is shown.
			item.Main = item.Container == ""
			if strings.Contains(item.Name, "Windows") {
				item.Terms = "윈도우"
			}
		case KindKernel:
			item.Main, item.Terms = true, "커널"
		case KindProgram:
			p := productByKey[strings.ToLower(item.Name)]
			if p == nil {
				continue // a helper such as gosu or yarn
			}
			item.Main, item.Name, item.Terms, item.Version = true, p.name, p.searchTerms(), programVersion(item.Version)
			shown = append(shown, named{p, item.Version})
		}
	}
	programs := len(shown)
	for i := range items {
		item := &items[i]
		if item.Kind != KindPackage {
			continue
		}
		p := productOfPackage(item.Name)
		if p == nil {
			continue
		}
		item.Terms = p.searchTerms()
		// Debian's own Python inside the node image is not what the container is for.
		if item.Container != "" && programs > 0 {
			continue
		}
		known := false
		for _, s := range shown { // the same program from its files, or from a second package of it
			known = known || s.product == p && (s.version == item.Version || strings.HasPrefix(epoch.ReplaceAllString(item.Version, ""), s.version+"-"))
		}
		if !known {
			item.Main = true
			shown = append(shown, named{p, item.Version})
		}
	}
	if len(shown) > 0 {
		return
	}
	for i := range items {
		// Nothing else says what the container runs.
		items[i].Main = items[i].Main || items[i].Kind == KindImage
	}
}
