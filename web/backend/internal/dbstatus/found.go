package dbstatus

import (
	"net"
	"regexp"
	"strings"
)

// SameFamily reports whether one kind can be taken for the other.
func SameFamily(a, b string) bool {
	mysql := func(kind string) bool { return kind == MySQL || kind == MariaDB }
	return a == b || mysql(a) && mysql(b)
}

// KindOfProduct is the kind of a program on the 버전 screen (inventory's names), "" for what is no database
// or none that can be watched.
func KindOfProduct(name string) string {
	switch name {
	case "Valkey":
		return Redis
	case "Oracle Database":
		return Oracle
	}
	for kind, label := range Labels {
		if label == name {
			return kind
		}
	}
	return ""
}

// images are the names of the databases' images without the registry and the owner. Tools for a database,
// such as postgres-exporter or phpmyadmin, are not in it.
var images = map[string]string{
	"mysql": MySQL, "mysql-server": MySQL, "percona": MySQL, "percona-server": MySQL,
	"mariadb": MariaDB, "mariadb-server": MariaDB,
	"postgres": PostgreSQL, "postgresql": PostgreSQL, "postgis": PostgreSQL, "timescaledb": PostgreSQL, "timescaledb-ha": PostgreSQL, "pgvector": PostgreSQL,
	"redis": Redis, "redis-stack": Redis, "redis-stack-server": Redis, "valkey": Redis,
	"mongo": MongoDB, "mongodb": MongoDB, "mongodb-community-server": MongoDB, "percona-server-mongodb": MongoDB,
	"elasticsearch": Elasticsearch,
}

var tagVersion = regexp.MustCompile(`^v?(\d+(\.\d+)*)`)

// KindOfImage reads the kind and, where the tag has one, the version from a container's image.
func KindOfImage(image string) (kind, version string) {
	image, _, _ = strings.Cut(strings.ToLower(image), "@")
	path := strings.Split(image, "/")
	name, tag, _ := strings.Cut(path[len(path)-1], ":")
	switch kind = images[name]; {
	case strings.Contains(image, "mssql/server"), name == "azure-sql-edge":
		return SQLServer, "" // the tag is the year
	case name == "oracle-free", name == "oracle-xe", strings.Contains(image, "oracle.com/database/"):
		return Oracle, ""
	}
	if match := tagVersion.FindStringSubmatch(tag); kind != "" && match != nil {
		// postgis and the like count their own versions first or put PostgreSQL's behind.
		if name == "postgres" || kind != PostgreSQL || name == "postgresql" {
			version = match[1]
		}
	}
	return kind, version
}

// SameServer reports whether an address is the collector's own server.
func SameServer(address string) bool {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		host = address
	}
	host = strings.Trim(host, "[]")
	ip := net.ParseIP(host)
	return host == "" || host == "localhost" || strings.HasPrefix(host, "/") || ip != nil && ip.IsLoopback()
}
