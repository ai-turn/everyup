# Databases

Find when a database became slow and which query caused it, on one screen. Open a server and select the **DB** tab.

You can connect MySQL, MariaDB, PostgreSQL, SQL Server and Redis that a Linux or Windows server can reach: a database installed on that
server, or one on another server or in the cloud. A [database in a container](#container) can
be connected without publishing its port.

![The DB tab. Two blocked queries and the query that blocks them are at the top, followed by charts for queries per second, average response time and connections, and the list of queries that used the most time.](/images/guide/databases-light.webp){.only-light width=969 height=1060}
![The DB tab. Two blocked queries and the query that blocks them are at the top, followed by charts for queries per second, average response time and connections, and the list of queries that used the most time.](/images/guide/databases-dark.webp){.only-dark width=969 height=1060}

## Connect a database {#connect}

The OpenTelemetry Collector on the server reads the values and sends them. Connect the server's infrastructure first ([Linux](./monitoring-setup#linux-server), [Windows](./monitoring-setup#windows-server)).
A database in a container is read by the Docker Collector, so it does not need this.

1. On the server's **DB** tab, select **DB 추가** (Add DB).
2. Choose the database. The ones found on the server come first. For **다른 서버나 클라우드의 DB** (DB on another server or in the cloud), pick the kind and enter an address such as `10.0.0.5:5432`.
3. Select **추가** (Add) and run the command shown in a terminal on the server. On Windows, open PowerShell as an administrator. It takes 10 to 20 seconds.

Within 30 seconds of the command finishing, the dialog changes to **수집 중** (Collecting). The query list for MySQL and MariaDB starts 2 to 3 minutes later.

The command creates an account that can only read status, and checks that it can connect. It does not change the database's settings or restart
it. If it cannot connect, it tells you why and changes nothing. It is safe to run again. If you closed the dialog, **연결 명령 보기** (View connect command) shows the command again.

A server can have up to 20 databases. Each one adds 4 to 13 MB to the Collector's memory use, and the first SQL Server adds 30 to 40 MB.

### Account and permissions {#account}

For a database installed on the server, the command creates the account itself. For a database on another server, for MySQL,
MariaDB and PostgreSQL on Windows, or when it cannot log in as an administrator, it prints the SQL to run and waits. Run that SQL as an administrator of the database, then continue.

| Database | Account | Permissions |
| --- | --- | --- |
| MySQL | `everyup@localhost` | `PROCESS`, `REPLICATION CLIENT`, `SELECT` on `performance_schema` |
| MariaDB | `everyup@localhost` | The same, with `SLAVE MONITOR` instead of `REPLICATION CLIENT` from 10.5 |
| PostgreSQL | `otelcol-contrib` (socket login without a password), or `everyup` if socket login is off | `pg_monitor` |
| SQL Server | `NT AUTHORITY\SYSTEM` for SQL Server on a Windows server (the Collector's Windows account, without a password) | `VIEW SERVER PERFORMANCE STATE` from 2022, `VIEW SERVER STATE` up to 2019 |
| Redis | None when Redis has no password | `+info +ping` |

- On another server, each database gets its own account name, such as `everyup_1a2b3c4d`.
- A read-only replica cannot create accounts. Run the SQL on the primary and the account reaches the replica.
- None of these accounts can read your application's tables or Redis keys. The MySQL, MariaDB and PostgreSQL accounts are limited to 20 connections at a time.

### SQL Server {#sql-server}

- **It needs TCP connections.** The Express and Developer editions are installed with TCP off. If it is off, the command shows how to turn it
  on and how to restart SQL Server, then stops without changing anything. Run those at a time when your apps can lose their connections for a
  moment, then run the connect command again.
- **If the server has more than one instance**, the command lists them and lets you choose. Add one database in EveryUp for each instance.
- An instance without a fixed port can get another port when it restarts. If values stop arriving, run the connect command again.
- For SQL Server on another server, the account logs in with a password. SQL Server must be in `SQL Server and Windows Authentication mode`.

**Azure SQL Database**: add each database separately. The command asks for the name of the database. It adds the account to the server role
`##MS_ServerStateReader##`. The maximum number of connections is not shown, because Azure does not provide it.

### Databases in containers {#container}

On a server with the Docker Collector, MySQL, MariaDB, PostgreSQL, SQL Server and Redis containers appear in the **DB 추가** list, for example
as `shop/db 컨테이너` (container). Choose one and run the command shown on the server where the container runs. The command creates the account
with the administrator password set on the container. If it cannot find one, it prints the SQL to run and waits.

- **Account**: each database gets its own name, such as `everyup_1a2b3c4d`. The permissions are those in [the table above](#account).
- **Redis**: if Redis cannot save a new account, the command creates none and uses the password of Redis. Only `INFO` and `PING` are run.
- **Network**: the Docker Collector joins the container's Docker network. It leaves when the container stops or you disconnect the database. If the container is created again under the same name, collection continues.
- **Password**: it is stored only in the Docker Collector's volume on the server.
- **Memory**: with three databases connected, the Docker Collector uses about 4 MB more.

If `docker compose down` reports that it could not remove the network, run it once more. If you use a Docker socket proxy, first choose
[how the Collector joins the network](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md#databases-in-containers).

### Settings to turn on in the database {#settings}

When a setting is off, only the values below are missing and everything else is still collected. Turning it on requires a database restart.

| Database | Setting | Missing when it is off |
| --- | --- | --- |
| PostgreSQL | `pg_stat_statements` (off by default) | Queries per second, average response time, query list |
| MariaDB | `performance_schema` (off by default) | Average response time, query list |
| MySQL | `performance_schema` (on by default) | Average response time, query list |

**PostgreSQL**: add this line to `postgresql.conf`. If the setting already has a value, append this one after a comma.

```ini
shared_preload_libraries = 'pg_stat_statements'
```

In a container, set `command: postgres -c shared_preload_libraries=pg_stat_statements` on the service in `compose.yaml`.

Restart PostgreSQL and run the command from **연결 명령 보기** once more; it creates the extension. If you created the account with SQL
yourself, also run `CREATE EXTENSION pg_stat_statements;` in the `postgres` database.

**MariaDB and MySQL**: add this to the configuration file and restart the database. You do not need to run the connect command again.

```ini
[mysqld]
performance_schema=ON
```

In a container, set `command: --performance-schema=ON` on the service in `compose.yaml`.

### What leaves the server {#data}

EveryUp never connects to the database. It receives only what the Collector on the server reads.

| Sent | Not sent |
| --- | --- |
| Numbers such as connections, response time and size | The password of the account |
| The shape of each query, with values replaced by `?` or `$1` | Values used in a query, and query results |
| For blocked queries: user name, client address and table name | Table contents |
| Names, call counts and times of Redis commands | Redis keys and values |

The password is stored only on the server that connects to the database.

For a database on another server, the Collector tries TLS first and verifies the certificate. If the server does not know the certificate
authority, the connection is encrypted without verification; if the database does not support TLS, it is not encrypted. The command tells you in
both cases. To verify the certificate, add the authority's certificate to the server and run the connect command again.

## Find what made it slow {#find}

1. Open the database that needs attention from the **DB** list on the server's overview, or from the **DB** tab.
2. On the **평균 응답 시간** (Average response time) chart, drag across the part that rose to zoom in. The dashed line is the same time last week.
3. Under **시간을 많이 쓴 쿼리** (Queries by total time), select the first query. The list is ordered by share of the time the database spent working in that period.
4. Read the full query and its trend in the expanded row. A query that reads far more than it returns also names the column to check for an index.

Select a column heading to sort by average time or by how often a query runs. The database, time range and sort order stay in the address, so you can share the link.

Records are kept as long as API requests are, [14 days by default](../reference/web). Queries per second, average response time, connections and
size stay for 13 months as hourly averages and maximums.

### Blocked queries {#blocked}

A blocked query is waiting for a lock that another session holds. While queries are blocked, the blocking session and the waiting queries are at the top of the tab.
**지금 막힌 쿼리** (Blocked now) stays there while you look at a past time.

- **커밋하지 않은 트랜잭션** (Uncommitted transaction) means the query has finished, but its lock remains because nothing was committed or rolled back.
- **세션 종료 명령 복사** (Copy command to end session) copies the SQL that ends that session. EveryUp does not run it. Ending a session rolls back its transaction.

Blocks that have cleared are under **막힌 쿼리 기록** (Blocked query history).

### Needs attention {#attention}

Any of these sets the database and its server to **확인 필요** (Needs attention).

| Shown as | Threshold |
| --- | --- |
| 접속 수 (Connections) | 80% of the limit or more |
| 막힌 쿼리 (Blocked queries) | A query has waited for more than 30 seconds |
| 복제 지연 (Replication lag) | 60 seconds or more |
| 복제가 중단됨 (Replication stopped) | The replica no longer follows the primary |
| DB에 연결할 수 없음 (Cannot connect to DB) | Other values from the server arrive, but not this database's. Check that the database is running and that its account and address have not changed. For a database in a container, the reason is shown next to it |
| 수집기가 응답하지 않음 (Collector not responding) | The Collector on the server sends nothing. Check that the server and the Collector are running |

To be alerted, turn on the **DB 확인 필요** (DB needs attention) rule under **알림 › 알림 규칙** (Alerts › Alert rules). It is off by default. [Details](./notifications#db-attention)

## Disconnect {#disconnect}

1. Expand **연결 정보** (Connection details) at the bottom of the **DB** tab and select **연결 해제** (Disconnect).
2. Run the command shown on the server. It stops collection and removes the account it created. For an account you created with SQL, it prints the SQL that removes it.
3. Select **연결 해제** in the dialog. The stored history is deleted too.

The `pg_stat_statements` extension stays in PostgreSQL. You can also rename the database under **연결 정보**. Only administrators can add, rename or disconnect a database.
