# Databases

Find when a database became slow and which query caused it, on one screen. Open a server and select the **DB** tab.

You can connect MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch and Redis that a Linux or Windows server can reach: a database installed on that
server, or one on another server or in the cloud. A [database in a container](#container) can
be connected without publishing its port.

![The DB tab. The period choice is at the right end of the tab row. Below it are two blocked queries and the query that blocks them, followed by charts for queries per second, average response time and connections, and the list of queries that used the most time.](/images/guide/databases-light.webp){.only-light width=969 height=1030}
![The DB tab. The period choice is at the right end of the tab row. Below it are two blocked queries and the query that blocks them, followed by charts for queries per second, average response time and connections, and the list of queries that used the most time.](/images/guide/databases-dark.webp){.only-dark width=969 height=1030}

## Connect a database {#connect}

The OpenTelemetry Collector on the server reads the values and sends them. Connect the server's infrastructure first ([Linux](./monitoring-setup#linux-server), [Windows](./monitoring-setup#windows-server)).
A database in a container is read by the Docker Collector, so it does not need this.

1. On the server's **DB** tab, select **DB 추가** (Add DB).
2. Choose the database. The ones found on the server come first. For **다른 서버나 클라우드의 DB** (DB on another server or in the cloud), pick the kind and enter an address such as `10.0.0.5:5432`.
3. Select **추가** (Add) and run the command shown in a terminal on the server. On Windows, open PowerShell as an administrator. It takes 10 to 20 seconds.

Within 30 seconds of the command finishing, the dialog changes to **수집 중** (Collecting). The query list for MySQL and MariaDB starts 2 to 3 minutes later.

The command creates an account that can only read status, and checks that it can connect. It does not change the database's settings or restart
it. If it cannot connect, it tells you why and changes nothing. It is safe to run again. If you closed the dialog, **연결 명령 보기** (View connect command) shows the command again.

A server can have up to 20 databases. Each one adds 4 to 17 MB to the Collector's memory use. The first SQL Server adds 20 to 25 MB, and the first Oracle about 30 MB.

### Account and permissions {#account}

The command creates the account itself for MySQL, MariaDB and PostgreSQL installed on Linux, and for SQL Server installed on Windows.
For any other database, for one on another server, or when it cannot log in as an administrator, it prints the SQL or command that creates the account and waits. Run that as an administrator of the database, then continue.

| Database | Account | Permissions |
| --- | --- | --- |
| MySQL | `everyup@localhost` | `PROCESS`, `REPLICATION CLIENT`, `SELECT` on `performance_schema` |
| MariaDB | `everyup@localhost` | The same, with `SLAVE MONITOR` instead of `REPLICATION CLIENT` from 10.5 |
| PostgreSQL | `otelcol-contrib` (socket login without a password), or `everyup` if socket login is off | `pg_monitor` |
| SQL Server | `NT AUTHORITY\SYSTEM` for SQL Server on a Windows server (the Collector's Windows account, without a password) | `VIEW SERVER PERFORMANCE STATE` from 2022, `VIEW SERVER STATE` up to 2019 |
| Oracle | `EVERYUP_1A2B3C4D` | `CREATE SESSION` and `SELECT` on 21 status views |
| MongoDB | `everyup_1a2b3c4d`, or none when MongoDB does not use logins | `clusterMonitor` |
| Elasticsearch | `everyup_1a2b3c4d`, or none when its security features are off | `monitor` on the cluster |
| Redis | None when Redis has no password | `+info +ping` |

- On another server, each database gets its own account name, such as `everyup_1a2b3c4d`.
- For Oracle, the command also asks for the service name that your apps connect to. If there are several databases (PDBs), add each one separately.
- A read-only replica cannot create accounts. Run the SQL on the primary and the account reaches the replica.
- None of these accounts can read your application's tables, documents or Redis keys. The MySQL, MariaDB and PostgreSQL accounts are limited to 20 connections at a time.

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

On a server with the Docker Collector, MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch and Redis containers appear in the **DB 추가** list, for example
as `shop/db 컨테이너` (container). Choose one and run the command shown on the server where the container runs. The command creates the account
with the administrator password set on the container. If it cannot find one, it prints what to run and waits.

- **Account**: each database gets its own name, such as `everyup_1a2b3c4d`. The permissions are those in [the table above](#account).
- **Redis**: if Redis cannot save a new account, the command creates none and uses the password of Redis. Only `INFO` and `PING` are run.
- **Oracle**: if the container has several databases (PDBs), the one in `ORACLE_DATABASE` or `ORACLE_PDB` is read, or else the first one. To read another, put `DB_SERVICE=name` in front of the command.
- **Network**: the Docker Collector joins the container's Docker network. It leaves when the container stops or you disconnect the database. If the container is created again under the same name, collection continues.
- **Password**: it is stored only in the Docker Collector's volume on the server.
- **Memory**: with three databases connected, the Docker Collector uses about 4 MB more.

If `docker compose down` reports that it could not remove the network, run it once more. If you use a Docker socket proxy, first choose
[how the Collector joins the network](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md#databases-in-containers).

### Cloud databases {#cloud}

One server that can connect to the cloud database reads it. That is usually the server of the application that uses the database.

1. In the cloud's firewall or security group, allow that server to connect to the database's port. EveryUp's own address does not need access.
2. On that server's **DB** tab, select **DB 추가** and enter the address and port given by the cloud under **다른 서버나 클라우드의 DB** (DB on another server or in the cloud).
3. Run the command on that server. When it prints how to create the account, run that in the cloud database as its administrator, then continue.

| Service | What is different |
| --- | --- |
| Amazon RDS for MySQL, MariaDB | Turn on `performance_schema` in the parameter group and reboot the database |
| Amazon RDS for PostgreSQL | `pg_stat_statements` is preloaded from version 11. Only run `CREATE EXTENSION pg_stat_statements;` |
| Amazon RDS for Oracle | `GRANT` does not work on views of `SYS`. Run the `rdsadmin.rdsadmin_util.grant_sys_object` calls that the command prints |
| Azure Database for PostgreSQL | First add `pg_stat_statements` to the server parameter `azure.extensions` |
| Google Cloud SQL for MySQL | `performance_schema` is off on instances with less than 12 GB of memory. Turn it on with a database flag |
| Amazon ElastiCache | Users cannot be created with a command. Create one with `+info +ping` in the AWS console |
| MongoDB Atlas | Instead of the `mongodb+srv://` address, enter the address of one server, which contains `shard-00-00`, with port `27017`. Create the account under **Database Access** in Atlas |

::: warning Cloud databases have not been tried for real yet
This section was written from the documentation of each service. If something is different, please open an [issue](https://github.com/ai-turn/everyup/issues).
:::

Queries on the databases that the cloud uses itself, such as `rdsadmin`, `azure_maintenance` and `cloudsqladmin`, are not listed.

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
| The shape of each query, with values replaced by `?` or `$1` | Values used in a query, query results and execution plans |
| For blocked queries: user name, client address and table name | Contents of tables and documents |
| Names, call counts and times of Redis commands and Elasticsearch operations | Redis keys and values, Elasticsearch search terms and index names |

The password is stored only on the server that connects to the database.

MongoDB writes slow queries to its own log with their values. If you collect MongoDB's log, the values are in that log. The Docker Collector
collects container logs by default.

For a database on another server, the Collector tries TLS first and verifies the certificate. If the server does not know the certificate
authority, the connection is encrypted without verification; if the database does not support TLS, it is not encrypted. The command tells you in
both cases. To verify the certificate, add the authority's certificate to the server and run the connect command again.

## Find what made it slow {#find}

1. Open the database that needs attention from the **DB** list on the server's overview, or from the **DB** tab.
2. On the **평균 응답 시간** (Average response time) chart, drag across the part that rose to zoom in. The dashed line is the same time last week.
3. Under **시간을 많이 쓴 쿼리** (Queries by total time), select the first query. The list is ordered by share of the time the database spent working in that period.
4. Read the full query and its trend in the expanded row. A query that reads far more than it returns also names the column to check for an index.

For MongoDB, the list has only slow queries: 100 ms or more by default, or the `slowms` set in MongoDB. Elasticsearch and Redis are listed by
operation or command, such as `QUERY` and `GET`, instead of by query.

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
2. Run the command shown on the server. It stops collection and removes the account it created. For an account you created yourself, it prints how to remove it.
3. Select **연결 해제** in the dialog. The stored history is deleted too.

The `pg_stat_statements` extension stays in PostgreSQL. You can also rename the database under **연결 정보**. Only administrators can add, rename or disconnect a database.
