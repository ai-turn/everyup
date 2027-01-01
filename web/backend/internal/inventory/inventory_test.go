package inventory

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func mainPrograms(t *testing.T, body string) []string {
	t.Helper()
	items, _, err := Parse([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, item := range items {
		if item.Main {
			out = append(out, strings.TrimSpace(item.Container+" "+item.Name+" "+item.Version))
		}
	}
	return out
}

func TestMainPrograms(t *testing.T) {
	for name, test := range map[string]struct {
		body string
		want []string
	}{
		"server": {
			"os\tUbuntu\t24.04.3\nkernel\tLinux kernel\t6.8.0-64-generic\npackage\tnginx\t1.24.0-2ubuntu7\n" +
				"package\tnginx-common\t1.24.0-2ubuntu7\npackage\tlibssl3t64\t3.0.13-0ubuntu3.6\topenssl\npackage\tpostgresql-16\t16.4-0ubuntu0.24.04.1\n",
			[]string{"Linux kernel 6.8.0-64-generic", "Ubuntu 24.04.3", "nginx 1.24.0-2ubuntu7", "postgresql-16 16.4-0ubuntu0.24.04.1"},
		},
		"the same program from its files and as a package": {
			"program\ttomcat\t9.0.87\npackage\ttomcat\t1:9.0.87-1.el9\npackage\ttomcat10\t10.1.16-1\n",
			[]string{"tomcat10 10.1.16-1", "Tomcat 9.0.87"},
		},
		"the program of an image, not the packages it is built on": {
			"in\tshop:web\nimage\tnode\t22\nprogram\tnode\t22.11.0\nprogram\tyarn\t1.22.22\nos\tDebian GNU/Linux\t12.8\npackage\tpython3\t3.11.2-1\n",
			[]string{"shop:web Node.js 22.11.0"},
		},
		"an image without version settings": {
			"in\tdb\nimage\tubuntu\t24.04\npackage\tredis-server\t5:7.0.15-1\nin\tmon\nimage\tgrafana/grafana\t11.2.0\nunread\tpackages\t\n",
			[]string{"db redis-server 5:7.0.15-1", "mon grafana/grafana 11.2.0"},
		},
		"a Windows server": {
			"os\tWindows Server 2022 Standard\t10.0.20348.4405\nprogram\tiis\t10.0\nprogram\tsqlserver\t16.0.4215.2\nprogram\tdotnet-framework\t4.8.04161\n" +
				"program\tnginx\t\npackage\tEclipse Temurin JDK with Hotspot 21.0.9+10 (x64)\t21.0.9.10\npackage\tPostgreSQL 17 \t17.7-1\n" +
				"package\tPython 3.13.11 (64-bit)\t3.13.11150.0\npackage\tPython 3.13.11 Core Interpreter (64-bit)\t3.13.11150.0\npackage\t7-Zip\t\n",
			[]string{"Windows Server 2022 Standard 10.0.20348.4405", "Eclipse Temurin JDK with Hotspot 21.0.9+10 (x64) 21.0.9.10", "PostgreSQL 17 17.7-1",
				"Python 3.13.11 (64-bit) 3.13.11150.0", ".NET Framework 4.8.04161", "IIS 10.0", "nginx 알 수 없음", "SQL Server 16.0.4215.2"},
		},
		"databases of a Windows server, without their tools and drivers": {
			"package\tMySQL Server 8.0\t8.0.40\npackage\tMySQL Workbench 8.0 CE\t8.0.40\npackage\tMySQL Connector/ODBC 9.1\t9.1.0\npackage\tMySQL Installer - Community\t1.6.11.0\n" +
				"package\tMariaDB 11.4 (x64)\t11.4.4.0\npackage\tMariaDB ODBC Driver 64-bit\t3.2.4\npackage\tPostgreSQL 16 \t16.6-1\npackage\tpsqlODBC_x64\t16.00.0005\npackage\tpgAdmin 4 version 8.14\t8.14\n" +
				"package\tMicrosoft SQL Server 2022 (64-bit)\t\npackage\tMicrosoft SQL Server Management Studio - 20.2\t20.2.30.0\npackage\tMicrosoft ODBC Driver 17 for SQL Server\t17.10.6.1\n" +
				"package\tMicrosoft OLE DB Driver for SQL Server\t18.7.4.0\npackage\tSQL Server 2022 Database Engine Services\t16.0.1000.6\nprogram\tsqlserver\t16.0.4215.2\n",
			[]string{"MariaDB 11.4 (x64) 11.4.4.0", "MySQL Server 8.0 8.0.40", "PostgreSQL 16 16.6-1", "SQL Server 16.0.4215.2"},
		},
		"versions written in other ways": {
			"in\ta\nprogram\tcaddy\tv2.8.4\nin\tb\nprogram\tjava\tjdk-21.0.5+11\nin\tc\nprogram\taspnet\t8.0.1\nprogram\tdotnet\t8.0.1\n",
			[]string{"a Caddy 2.8.4", "b Java 21.0.5+11", "c .NET 8.0.1", "c .NET 8.0.1"},
		},
	} {
		if got := mainPrograms(t, test.body); !slices.Equal(got, test.want) {
			t.Errorf("%s:\n got %q\nwant %q", name, got, test.want)
		}
	}
}

func TestParse(t *testing.T) {
	items, digest, err := Parse([]byte("package\tlibssl3\t3.3.5-r0\topenssl\r\nin\ta\tb\npackage\topenssl-libs\t3.5.1-4.el9\topenssl-3.5.1-4.el9.src.rpm\nfuture\tx\ty\n"))
	if err != nil || len(items) != 3 || items[0].Source != "openssl" || items[1].Source != "openssl" || items[2].Container != "b" {
		t.Fatalf("%+v %v", items, err)
	}
	if _, reordered, _ := Parse([]byte("package\tlibssl3\t3.3.5-r0\topenssl\nin\tb\npackage\topenssl-libs\t3.5.1-4.el9\topenssl\nin\ta\npackage\topenssl-libs\t3.5.1-4.el9\topenssl\n")); reordered != digest {
		t.Error("the same list in another order has another digest")
	}
	long, _, _ := Parse([]byte("package\t" + strings.Repeat("가", 1000) + "\x00\t1\n"))
	if len(long) != 1 || len(long[0].Name) > maxField {
		t.Errorf("a long name was not cut: %d bytes", len(long[0].Name))
	}
	for _, body := range []string{"nginx 1.27\n", "in\t\npackage\ta\t1\n"} {
		if _, _, err := Parse([]byte(body)); !errors.Is(err, ErrFormat) {
			t.Errorf("Parse(%q) = %v", body, err)
		}
	}
}

func TestRuntime(t *testing.T) {
	for _, test := range [][5]string{
		{"nodejs", "22.11.0", "nodejs", "Node.js", "22.11.0"},
		{"OpenJDK Runtime Environment", "21.0.5+11-LTS", "java", "Java", "21.0.5+11"},
		{"cpython", "3.12.7", "python", "Python", "3.12.7"},
		{".NET", "8.0.11", "dotnet", ".NET", "8.0.11"},
		{"go", "go1.25.6", "go", "Go", "1.25.6"},
		{"fpm-fcgi", "8.3.14", "php", "PHP", "8.3.14"},
		{"browser", "Mozilla/5.0 (Windows NT 10.0)", "webjs", "", ""},
	} {
		if name, version, _ := Runtime(test[0], test[1], test[2]); name != test[3] || version != test[4] {
			t.Errorf("Runtime(%q, %q) = %q %q", test[0], test[1], name, version)
		}
	}
}
