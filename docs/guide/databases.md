# DB

DB가 언제부터 느려졌고 어느 쿼리 때문인지 한 화면에서 찾습니다. 서버를 열고 **DB** 탭을 누르세요.

Linux나 Windows 서버에서 접속할 수 있는 MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch, Redis를 연결할 수 있습니다. 서버에 직접 설치한
DB와, 그 서버에서 접속할 수 있는 다른 서버나 클라우드의 DB가 대상입니다. [컨테이너로 실행하는 DB](#container)는
포트를 밖에 열지 않았어도 연결할 수 있습니다.

![DB 탭. 탭 줄 오른쪽 끝에 기간 선택이 있습니다. 그 아래에 막힌 쿼리 2개와 막고 있는 쿼리가 보이고, 이어서 초당 쿼리, 평균 응답 시간, 접속 수 그래프와 시간을 많이 쓴 쿼리 목록이 나옵니다.](/images/guide/databases-light.webp){.only-light width=969 height=1030}
![DB 탭. 탭 줄 오른쪽 끝에 기간 선택이 있습니다. 그 아래에 막힌 쿼리 2개와 막고 있는 쿼리가 보이고, 이어서 초당 쿼리, 평균 응답 시간, 접속 수 그래프와 시간을 많이 쓴 쿼리 목록이 나옵니다.](/images/guide/databases-dark.webp){.only-dark width=969 height=1030}

## 연결하기 {#connect}

DB의 값은 서버의 OpenTelemetry Collector가 읽어서 보냅니다. 먼저 그 서버의 인프라를 연결하세요([Linux](./monitoring-setup#linux-server), [Windows](./monitoring-setup#windows-server)).
컨테이너의 DB는 Docker Collector가 읽으므로 인프라를 연결하지 않아도 됩니다.

1. 서버의 **DB** 탭에서 **DB 추가**를 누릅니다.
2. 연결할 DB를 선택합니다. 서버에서 찾은 DB가 먼저 나옵니다. **다른 서버나 클라우드의 DB**는 종류와 `10.0.0.5:5432` 같은 주소를 입력합니다.
3. **추가**를 누르고, 표시된 명령을 서버의 터미널에서 실행합니다. Windows에서는 PowerShell을 관리자 권한으로 여세요. 10~20초 걸립니다.

명령이 끝나고 30초 안에 창의 상태가 **수집 중**으로 바뀝니다. MySQL과 MariaDB의 쿼리 목록은 2~3분 뒤부터 표시됩니다.

명령은 상태만 읽는 계정을 만들고 접속을 확인합니다. DB의 설정을 바꾸거나 DB를 다시 시작하지 않습니다. 접속하지 못하면 원인을
알려 주고 아무것도 바꾸지 않습니다. 다시 실행해도 됩니다. 창을 닫았다면 **연결 명령 보기**에서 명령을 다시 볼 수 있습니다.

서버 하나에 DB를 20개까지 추가할 수 있습니다. Collector의 메모리 사용량은 DB 하나에 4~17MB 늘어납니다. SQL Server를 처음 추가할 때는 20~25MB, Oracle을 처음 추가할 때는 약 30MB 늘어납니다.

### 계정과 권한 {#account}

Linux에 설치한 MySQL, MariaDB, PostgreSQL과 Windows에 설치한 SQL Server의 계정은 명령이 직접 만듭니다. 그 밖의 DB와 다른 서버의 DB,
관리자로 자동 로그인할 수 없는 DB에서는 명령이 계정을 만드는 SQL이나 명령을 보여 주고 기다립니다. 그대로 DB에서 관리자로 실행한 뒤 계속하세요.

| DB | 만드는 계정 | 권한 |
| --- | --- | --- |
| MySQL | `everyup@localhost` | `PROCESS`, `REPLICATION CLIENT`, `performance_schema`의 `SELECT` |
| MariaDB | `everyup@localhost` | 위와 같음. 10.5부터는 `REPLICATION CLIENT` 대신 `SLAVE MONITOR` |
| PostgreSQL | `otelcol-contrib`(비밀번호 없는 소켓 로그인). 소켓 로그인을 쓰지 않으면 `everyup` | `pg_monitor` |
| SQL Server | Windows에 설치한 SQL Server는 `NT AUTHORITY\SYSTEM`(Collector의 Windows 계정, 비밀번호 없음) | 2022부터 `VIEW SERVER PERFORMANCE STATE`, 2019까지 `VIEW SERVER STATE` |
| Oracle | `EVERYUP_1A2B3C4D` | `CREATE SESSION`과 상태 뷰 21개의 `SELECT` |
| MongoDB | `everyup_1a2b3c4d`. 로그인을 쓰지 않는 MongoDB에는 만들지 않음 | `clusterMonitor` |
| Elasticsearch | `everyup_1a2b3c4d`. 보안 기능을 끈 Elasticsearch에는 만들지 않음 | 클러스터의 `monitor` |
| Redis | 비밀번호가 없는 Redis에는 만들지 않음 | `+info +ping` |

- 다른 서버의 DB에는 `everyup_1a2b3c4d`처럼 DB마다 다른 이름으로 만듭니다.
- Oracle은 앱이 접속하는 서비스 이름도 묻습니다. 데이터베이스(PDB)가 여러 개면 하나씩 추가하세요.
- 읽기 전용 복제 서버에는 계정을 만들 수 없습니다. SQL을 원본에서 실행하면 복제 서버에도 생깁니다.
- 어느 계정도 앱의 테이블, 문서, Redis의 키를 읽을 수 없습니다. MySQL, MariaDB, PostgreSQL의 계정은 동시에 20개까지만 접속할 수 있습니다.

### SQL Server {#sql-server}

- **TCP 연결이 필요합니다.** Express와 Developer 에디션은 TCP가 꺼진 채 설치됩니다. 꺼져 있으면 명령이 켜는 방법과 SQL Server를 다시
  시작하는 명령을 보여 주고, 아무것도 바꾸지 않고 멈춥니다. 앱의 연결이 잠시 끊겨도 되는 시간에 실행한 뒤 연결 명령을 다시 실행하세요.
- **한 서버에 인스턴스가 여러 개이면** 명령이 목록을 보여 주고 고르게 합니다. 인스턴스마다 DB를 하나씩 추가하세요.
- 포트를 고정하지 않은 인스턴스는 다시 시작할 때 포트가 바뀔 수 있습니다. 값이 오지 않으면 연결 명령을 다시 실행하세요.
- 다른 서버의 SQL Server에는 비밀번호로 로그인하는 계정을 만듭니다. SQL Server가 `SQL Server 및 Windows 인증 모드`여야 합니다.

**Azure SQL Database**는 데이터베이스마다 하나씩 추가합니다. 명령이 데이터베이스의 이름을 묻습니다. 계정을 서버 역할 `##MS_ServerStateReader##`에
넣으며, 최대 접속 수는 Azure가 알려 주지 않아 표시되지 않습니다.

### 컨테이너로 실행하는 DB {#container}

Docker Collector가 있는 서버에서는 MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch, Redis 컨테이너가 **DB 추가** 목록에 `shop/db 컨테이너`처럼
나옵니다. 선택한 뒤 표시된 명령을 그 컨테이너가 실행 중인 서버에서 실행하세요. 명령은 컨테이너에 설정된 관리자 비밀번호로 계정을
만듭니다. 비밀번호를 찾을 수 없으면 실행할 내용을 보여 주고 기다립니다.

- **계정**: `everyup_1a2b3c4d`처럼 DB마다 다른 이름으로 만듭니다. 권한은 [위의 표](#account)와 같습니다.
- **Redis**: Redis가 새 계정을 저장할 수 없으면 계정을 만들지 않고 Redis의 비밀번호를 사용합니다. `INFO`와 `PING`만 실행합니다.
- **Oracle**: 컨테이너에 데이터베이스(PDB)가 여러 개면 `ORACLE_DATABASE`나 `ORACLE_PDB`에 적힌 것을, 없으면 첫 번째를 읽습니다. 다른 것을 읽으려면 명령 앞에 `DB_SERVICE=이름`을 붙이세요.
- **네트워크**: Docker Collector가 그 컨테이너의 Docker 네트워크에 들어갑니다. 컨테이너가 멈추거나 연결을 해제하면 나옵니다. 컨테이너를 다시 만들어도 이름이 같으면 이어서 수집합니다.
- **비밀번호**: 서버에 있는 Docker Collector의 볼륨에만 저장됩니다.
- **메모리**: DB를 3개 연결하면 Docker Collector의 메모리 사용량이 약 4MB 늘어납니다.

`docker compose down`을 실행했을 때 네트워크를 지우지 못했다는 안내가 나오면 한 번 더 실행하세요. Docker 소켓 프록시를 사용한다면
[네트워크에 들어가는 방법](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md#databases-in-containers)을 먼저 정하세요.

### 클라우드 DB {#cloud}

클라우드의 DB는 그 DB에 접속할 수 있는 서버 한 대가 대신 읽습니다. 보통 그 DB를 쓰는 앱이 있는 서버입니다.

1. 클라우드의 방화벽이나 보안 그룹에서 그 서버가 DB의 포트에 접속할 수 있게 합니다. EveryUp의 주소는 열지 않아도 됩니다.
2. 그 서버의 **DB** 탭에서 **DB 추가**를 누르고 **다른 서버나 클라우드의 DB**에 클라우드가 알려 준 주소와 포트를 입력합니다.
3. 명령을 그 서버에서 실행합니다. 명령이 계정을 만드는 내용을 보여 주면 클라우드의 DB에 관리자로 접속해 실행한 뒤 계속합니다.

| 서비스 | 다른 점 |
| --- | --- |
| Amazon RDS MySQL, MariaDB | `performance_schema`는 파라미터 그룹에서 켜고 DB를 재부팅합니다 |
| Amazon RDS PostgreSQL | 11부터 `pg_stat_statements`가 미리 켜져 있습니다. `CREATE EXTENSION pg_stat_statements;`만 실행합니다 |
| Amazon RDS Oracle | `SYS`의 뷰에는 `GRANT`를 쓸 수 없습니다. 명령이 보여 주는 `rdsadmin.rdsadmin_util.grant_sys_object`를 실행합니다 |
| Azure Database for PostgreSQL | 서버 매개 변수 `azure.extensions`에 `pg_stat_statements`를 먼저 추가합니다 |
| Google Cloud SQL for MySQL | 메모리가 12GB보다 작으면 `performance_schema`가 꺼져 있습니다. 데이터베이스 플래그에서 켭니다 |
| Amazon ElastiCache | 명령으로 사용자를 만들 수 없습니다. AWS 콘솔에서 `+info +ping` 권한의 사용자를 만듭니다 |
| MongoDB Atlas | `mongodb+srv://` 주소 대신 `shard-00-00`이 들어간 서버 한 대의 주소와 `27017` 포트를 입력합니다. 계정은 Atlas의 **Database Access**에서 만듭니다 |

::: warning 클라우드 DB는 아직 실제로 연결해 보지 않았습니다
이 절은 각 서비스의 공식 문서를 보고 적었습니다. 안내와 다르면 [이슈](https://github.com/ai-turn/everyup/issues)로 알려 주세요.
:::

클라우드가 직접 쓰는 `rdsadmin`, `azure_maintenance`, `cloudsqladmin` 같은 데이터베이스의 쿼리는 목록에 나오지 않습니다.

### DB에서 켜야 하는 설정 {#settings}

꺼져 있으면 아래 값만 빠지고 나머지는 그대로 수집됩니다. 켜려면 DB를 다시 시작해야 합니다.

| DB | 설정 | 꺼져 있으면 빠지는 값 |
| --- | --- | --- |
| PostgreSQL | `pg_stat_statements`(기본 꺼짐) | 초당 쿼리, 평균 응답 시간, 쿼리 목록 |
| MariaDB | `performance_schema`(기본 꺼짐) | 평균 응답 시간, 쿼리 목록 |
| MySQL | `performance_schema`(기본 켜짐) | 평균 응답 시간, 쿼리 목록 |

**PostgreSQL**: `postgresql.conf`에 아래 줄을 넣습니다. 이미 다른 값이 있으면 쉼표로 이어 적으세요.

```ini
shared_preload_libraries = 'pg_stat_statements'
```

컨테이너에서는 `compose.yaml`의 서비스에 `command: postgres -c shared_preload_libraries=pg_stat_statements`를 적습니다.

PostgreSQL을 다시 시작한 뒤 **연결 명령 보기**의 명령을 한 번 더 실행하면 확장을 만듭니다. 계정을 SQL로 직접 만들었다면 `postgres`
데이터베이스에서 `CREATE EXTENSION pg_stat_statements;`도 실행하세요.

**MariaDB, MySQL**: 설정 파일에 아래 내용을 넣고 DB를 다시 시작합니다. 연결 명령은 다시 실행하지 않아도 됩니다.

```ini
[mysqld]
performance_schema=ON
```

컨테이너에서는 `compose.yaml`의 서비스에 `command: --performance-schema=ON`을 적습니다.

### 서버 밖으로 나가는 것 {#data}

EveryUp은 DB에 접속하지 않습니다. 서버의 Collector가 읽은 값만 EveryUp으로 보냅니다.

| 보내는 것 | 보내지 않는 것 |
| --- | --- |
| 접속 수, 응답 시간, 크기 같은 수치 | 계정의 비밀번호 |
| 쿼리의 모양. 값은 `?`나 `$1`로 바꿉니다 | 쿼리에 들어간 값, 쿼리의 결과, 실행 계획 |
| 막힌 쿼리의 사용자 이름, 접속한 주소, 테이블 이름 | 테이블과 문서의 내용 |
| Redis 명령과 Elasticsearch 작업의 이름, 실행 횟수, 시간 | Redis의 키와 값, Elasticsearch의 검색어와 인덱스 이름 |

비밀번호는 DB에 접속하는 서버에만 저장됩니다.

MongoDB는 느린 쿼리를 값까지 자기 로그에 적습니다. MongoDB의 로그를 수집하고 있다면 그 값이 로그에 남습니다. Docker Collector는 컨테이너의
로그를 기본으로 수집합니다.

다른 서버의 DB에는 TLS로 먼저 접속하고 인증서를 검사합니다. 서버가 모르는 인증 기관의 인증서이면 암호화만 하고, DB가 TLS를 지원하지
않으면 암호화 없이 접속합니다. 두 경우 모두 명령이 그 사실을 알려 줍니다. 인증서까지 검사하려면 인증 기관의 인증서를 서버에 등록하고
연결 명령을 다시 실행하세요.

## 느려진 원인 찾기 {#find}

1. 서버 개요의 **DB** 목록이나 **DB** 탭에서 확인이 필요한 DB를 엽니다.
2. **평균 응답 시간** 그래프에서 높아진 부분을 끌어 확대합니다. 점선은 지난주 같은 시간입니다.
3. **시간을 많이 쓴 쿼리**에서 맨 위의 쿼리를 누릅니다. 그 시간에 DB가 일한 시간을 많이 차지한 순서입니다.
4. 펼친 자리에서 쿼리 전체와 실행 추이를 봅니다. 읽은 양에 비해 결과가 적은 쿼리에는 인덱스를 확인할 열이 표시됩니다.

MongoDB의 목록에는 느린 쿼리만 나옵니다. 기본은 100ms 이상이고, MongoDB의 `slowms`를 바꾸면 기준도 바뀝니다. Elasticsearch와 Redis는
쿼리 대신 `QUERY`, `GET` 같은 작업이나 명령별로 보여 줍니다.

열 이름을 누르면 평균 시간이 긴 순서나 자주 실행된 순서로 바뀝니다. 선택한 DB와 시간, 정렬은 주소에 남으므로 그대로 전달할 수 있습니다.

기록은 API 요청과 같은 [보존 기간](../reference/web)(기본 14일) 동안 남습니다. 초당 쿼리, 평균 응답 시간, 접속 수, 크기는 1시간마다 계산한
평균과 최댓값으로 13개월까지 볼 수 있습니다.

### 막힌 쿼리 {#blocked}

다른 세션이 잡은 잠금이 풀리기를 기다리는 쿼리입니다. 지금 막혀 있으면 맨 위에 막고 있는 세션과 기다리는 쿼리가 나옵니다.
지난 시간을 보고 있어도 **지금 막힌 쿼리**는 계속 표시됩니다.

- **커밋하지 않은 트랜잭션**이면 쿼리는 끝났지만 커밋이나 롤백을 하지 않아 잠금이 남아 있다는 뜻입니다.
- **세션 종료 명령 복사**를 누르면 그 세션을 끝내는 SQL을 복사합니다. EveryUp이 실행하지는 않습니다. 끝낸 세션의 트랜잭션은 롤백됩니다.

이미 풀린 것은 **막힌 쿼리 기록**에서 확인하세요.

### 확인 필요 {#attention}

아래에 해당하면 DB와 그 서버의 상태가 **확인 필요**가 됩니다.

| 표시 | 기준 |
| --- | --- |
| 접속 수 | 한도의 80% 이상 |
| 막힌 쿼리 | 30초 넘게 기다리는 쿼리가 있음 |
| 복제 지연 | 60초 이상 |
| 복제가 중단됨 | 복제 서버가 원본을 따라가지 않음 |
| DB에 연결할 수 없음 | 서버의 다른 값은 오는데 이 DB의 값만 오지 않음. DB가 실행 중인지, 계정과 주소가 바뀌지 않았는지 확인하세요. 컨테이너의 DB는 옆에 이유도 표시합니다 |
| 수집기가 응답하지 않음 | 서버의 Collector가 아무것도 보내지 않음. 서버와 Collector가 실행 중인지 확인하세요 |

이 상태를 알림으로 받으려면 **알림 › 알림 규칙**에서 꺼져 있는 **DB 확인 필요** 규칙을 켜세요. [자세히](./notifications#db-attention)

## 연결 해제 {#disconnect}

1. **DB** 탭 아래쪽의 **연결 정보**를 펼치고 **연결 해제**를 누릅니다.
2. 표시된 명령을 서버에서 실행합니다. 수집을 멈추고, 명령이 직접 만든 계정을 지웁니다. 직접 만든 계정은 지우는 방법을 보여 줍니다.
3. 창에서 **연결 해제**를 누릅니다. 저장된 기록도 함께 삭제됩니다.

PostgreSQL의 `pg_stat_statements` 확장은 그대로 남습니다. DB의 이름도 **연결 정보**에서 바꿀 수 있습니다. 추가, 이름 변경, 연결 해제는 관리자만 할 수 있습니다.
