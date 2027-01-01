<p align="center">
  <img src="docs/public/images/logo.webp" alt="EveryUp" width="88">
</p>

<h1 align="center">EveryUp</h1>

<p align="center">
  업타임·로그·API 응답 시간·서버 자원을 함께 확인하고, 설정한 규칙에 따라 알림을 받는 셀프호스팅 모니터링.
</p>

<p align="center">
  <a href="https://ai-turn.github.io/everyup/"><b>문서</b></a> -
  <a href="https://ai-turn.github.io/everyup/demo/"><b>Live Demo</b></a> -
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://ai-turn.github.io/everyup/"><img src="https://img.shields.io/badge/docs-ai--turn.github.io-blue" alt="Docs"></a>
  <a href="https://ai-turn.github.io/everyup/demo/"><img src="https://img.shields.io/badge/Demo-live-brightgreen" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
  <img src="https://img.shields.io/badge/Go-1.27-00ADD8?logo=go" alt="Go 1.27">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react" alt="React 19">
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker" alt="Docker ready">
</p>

<p align="center">
  <img src="docs/public/images/everyup-main-ko.png" alt="EveryUp 대시보드" width="100%">
</p>

장애가 난 대상과 수신이 끊긴 대상을 먼저 확인하고, 반복 오류와 API 요청 추이로 원인을 찾으세요.
대시보드 서버에서 **Web**을 실행하고, 모니터링할 Linux·Windows 서버를 **서버**로 추가합니다.
Docker가 없는 서버도 [명령 하나로 연결](https://ai-turn.github.io/everyup/guide/monitoring-setup#linux-server)해 서버 자원과
[서버 로그](https://ai-turn.github.io/everyup/guide/monitoring-setup#server-logs)(로그 파일, systemd, Windows 이벤트 로그)를 수집합니다.
Docker 서버에는 Docker Collector를 설치해, 앱을 고치지 않고 컨테이너 상태·로그·API 응답 시간·트레이스를 수집합니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/images/home/figure-ko-dark.svg">
    <img src="docs/public/images/home/figure-ko-light.svg" alt="서버 한 대를 여섯 층으로 벌려 놓은 그림과 그 아래의 EveryUp 화면. 위에서부터 서버, 로그, API 요청과 트레이스, 컨테이너, DB, CPU·메모리·디스크 층이 있고, 층마다 읽은 데이터가 서버 안의 Collector에 모여 나가는 연결 하나로 EveryUp에 전달됩니다. 장애가 난 컨테이너 payment-worker, 실패한 요청 POST /api/v1/payments 503, 오류 로그 Payment gateway timeout이 빨간 선으로 이어지고, 이 선은 EveryUp 화면 맨 위의 장애 줄에서 끝납니다." width="100%">
  </picture>
</p>

[업타임 모니터](https://ai-turn.github.io/everyup/guide/uptime-monitors)는 웹 주소와 Ping 응답, SMB·원격 데스크톱·SSH 같은 포트를 확인하고,
정기 작업이 제때 실행됐는지를 하트비트로 확인합니다.
Docker 없이 systemd, Windows 서비스, IIS, PM2로 실행하는 앱도 [명령 하나로 연결](https://ai-turn.github.io/everyup/guide/monitoring-setup#connect-app)해 API 요청, 로그, 메트릭을 함께 받습니다.
[알림 채널](https://ai-turn.github.io/everyup/guide/notifications)을 하나 추가하면 서버의 데이터가 끊기거나 컨테이너에 장애가 생길 때 알림이 옵니다.
취약점 소식이 나오면 [버전](https://ai-turn.github.io/everyup/guide/versions) 화면에서 프로그램 이름을 검색해, 그 프로그램을 쓰는 서버와 컨테이너를 찾으세요.

| 구성 | 역할 | 실행 위치 |
| --- | --- | --- |
| **Web** | 대시보드, 사용자, 알림 규칙·채널, 이력 | 대시보드 서버 |
| **OpenTelemetry Collector** | 서버 자원, 서버 로그 | Docker가 없는 각 Linux·Windows 서버 |
| **Docker Collector** | Docker 컨테이너 자동 발견, 컨테이너 상태, 로그, 호스트 메트릭 | 모니터링할 각 Docker 호스트 |

## 빠른 시작

```bash
mkdir everyup && cd everyup
curl -fO https://raw.githubusercontent.com/ai-turn/everyup/main/web/docker-compose.yml
echo 'EVERYUP_PUBLIC_URL=http://<대시보드 서버 IP>:3001' > .env
echo "EVERYUP_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
chmod 600 .env
docker compose up -d
```

`<대시보드 서버 IP>`는 모니터링할 서버에서도 접속할 수 있는 실제 주소로 바꾸세요. 만들어진 암호화 키는 대시보드 서버 밖에도
저장해 둡니다. 실제 서버를 연결할 계획이라면 [처음 연결하기 전에 정할 것](https://ai-turn.github.io/everyup/guide/before-connecting)을 먼저 확인하세요.

`http://<대시보드 서버 IP>:3001`에서 첫 관리자 계정을 만든 뒤, **서버** 화면의 **서버 추가**에서
연결 방식을 선택합니다. Docker 서버는 **Docker Collector 설치**, 그 밖의 서버는 **직접 연결**입니다. 자세한 순서는
[빠른 시작 문서](https://ai-turn.github.io/everyup/guide/quickstart)를 참고하세요.

## 문서

| 문서 | 내용 |
| --- | --- |
| [소개](https://ai-turn.github.io/everyup/guide/introduction) | 핵심 기능과 수집되는 데이터 |
| [빠른 시작](https://ai-turn.github.io/everyup/guide/quickstart) | Web 실행, 업타임 모니터 추가, Docker Collector 설치 |
| [처음 연결하기 전에 정할 것](https://ai-turn.github.io/everyup/guide/before-connecting) | 암호화 키, 공개 주소와 HTTPS, 보존 기간, 백업처럼 나중에 바꾸기 어려운 항목 |
| [모니터링 설정](https://ai-turn.github.io/everyup/guide/monitoring-setup) | 수집 상태 확인, 기능 추가, 인프라를 수집할 Collector, 같은 호스트 합치기, OpenTelemetry 직접 연결 |
| [업타임 모니터](https://ai-turn.github.io/everyup/guide/uptime-monitors) | 웹 주소·포트·Ping 확인, 정기 작업의 하트비트 |
| [API 요청 자동 수집](https://ai-turn.github.io/everyup/guide/ebpf-observer) | 앱 수정 없이 API 응답 시간·트레이스 수집, 지원 조건 확인 |
| [헤더·바디 상세 수집](https://ai-turn.github.io/everyup/guide/otel-instrumentation) | OpenTelemetry로 요청/응답 헤더·바디 수집 |
| [DB](https://ai-turn.github.io/everyup/guide/databases) | MySQL·MariaDB·PostgreSQL·SQL Server·Oracle·MongoDB·Elasticsearch·Redis 연결, 느려진 원인과 막힌 쿼리 찾기 |
| [알림](https://ai-turn.github.io/everyup/guide/notifications) | Telegram / Discord / Slack / Webhook / 이메일 / ntfy 채널과 알림 규칙 |
| [점검 시간](https://ai-turn.github.io/everyup/guide/maintenance-windows) | 예정된 작업 동안 알림을 끄고 업타임에서 제외 |
| [버전](https://ai-turn.github.io/everyup/guide/versions) | 서버·컨테이너·앱에서 쓰는 프로그램의 버전 검색 |
| [사용자와 역할](https://ai-turn.github.io/everyup/guide/users-roles) · [API 토큰](https://ai-turn.github.io/everyup/guide/api-tokens) · [감사 로그](https://ai-turn.github.io/everyup/guide/audit-log) | 팀 관리 |
| [업그레이드·제거](https://ai-turn.github.io/everyup/guide/upgrade-uninstall) · [리버스 프록시](https://ai-turn.github.io/everyup/guide/reverse-proxy) · [백업·복원](https://ai-turn.github.io/everyup/guide/backup-restore) · [문제 해결](https://ai-turn.github.io/everyup/guide/troubleshooting) | 운영 |
| [Web 설정](https://ai-turn.github.io/everyup/reference/web) · [Docker Collector 설정](https://ai-turn.github.io/everyup/reference/collector) | 환경 변수·네트워킹 레퍼런스 |

## 개발

```text
web/
  backend/                 # Go API 서버, SQLite migration, OTLP ingest
  frontend/                # React 19 / Vite 대시보드
agent/                     # Docker Collector (Go)
docs/                      # 문서 사이트 (VitePress) — ai-turn.github.io/everyup
```

개발에 필요한 도구: Docker, Go 1.27, Node.js 24, pnpm.

```bash
cd web/backend && go test ./...                               # 백엔드 테스트
cd web/frontend && pnpm lint && pnpm typecheck && pnpm build && pnpm test  # 프론트엔드 (CI와 같은 순서)
cd agent && go test ./...                                     # Docker Collector 테스트
pnpm docs:dev                                                 # 문서 사이트 로컬 실행
```

`pnpm build`는 타입을 검사하지 않으므로 `typecheck`를 따로 돌립니다. UI를 바꿨다면 `web/frontend`에서
`pnpm test:e2e e2e/uptime-create.spec.ts`처럼 바꾼 화면의 spec만 실행하세요. 전체 e2e는 PR의 CI가 실행합니다. 화면 모습이 바뀌었다면 `pnpm screenshot`으로
문서와 README의 스크린샷을 다시 만듭니다.

프론트엔드 테스트는 두 가지입니다. 화면 없이 입력과 출력만으로 확인되는 규칙(검증 스키마, 저장 형태 변환,
표시 문구, 수치 계산)은 그 모듈 옆에 `*.test.ts`로 단위 테스트를 두고 `pnpm test`(Vitest, node 환경)로
실행합니다. 렌더링, 클릭, 라우팅, 레이아웃처럼 브라우저가 필요한 동작은 `e2e/`의 Playwright 테스트로 확인합니다.

나누는 기준은 "이 테스트가 실패하는 원인이 브라우저에만 있는가"입니다.

- **e2e에 둡니다**: 사용자가 실제로 거치는 흐름(서버 추가와 설치, 알림 규칙·채널과 테스트 발송, 업타임 모니터,
  점검 시간, 테마, 로그인)과 여러 부분이 맞물려야 드러나는 화면 전체 검사(가로 넘침, 요청 경합,
  이전 데이터 표시, 레이아웃·포커스 순서, 대비, 접근성 기본)입니다.
- **단위 테스트로 확인합니다**: 계산, 형식, 검증, 매핑, 정렬·필터 규칙, 문구 변형, API payload 형식입니다.
  컴포넌트 안에 묻혀 있으면 `.ts` 모듈로 빼낸 뒤 테스트합니다. 옮긴 테스트는 그 함수를 일부러 망가뜨려 실패하는지
  확인합니다.
- 규칙의 모든 경우는 단위 테스트로 확인하고, e2e는 그 규칙이 화면에 연결되는지 대표 사례 하나로만 확인합니다. 같은 화면에서
  같은 내용을 확인하는 e2e는 하나만 남깁니다.

예를 들어 업타임 모니터의 입력 검증은 `features/uptime/monitorDraft.ts`의 `validate`에 있고,
`monitorDraft.test.ts`가 잘못된 URL·포트 범위·하트비트 주기를 모두 봅니다. e2e(`uptime-create.spec.ts`)는
빈 이름 하나로 오류가 칸 아래에 나타나고 포커스와 `aria-invalid`가 그 칸으로 가는지만 확인합니다.

### CI·릴리스·데모 배포

GitHub Actions 워크플로는 세 개이고, 서로를 기다리지 않습니다.

| 워크플로 | 실행 시점 | 하는 일 |
| --- | --- | --- |
| **Verify** (`ci.yml`) | PR, main 푸시 | 바뀐 부분의 검사만 합니다. 이미지 발행이나 Pages 배포는 하지 않습니다. |
| **Release** (`release.yml`) | `v*` 태그 푸시, 수동 실행(기존 태그 지정) | 태그 커밋에서 Verify 검사를 모두 다시 돌리고, 통과하면 Docker 이미지 두 개를 발행합니다. |
| **Deploy demo** (`deploy-pages.yml`) | 수동 실행(ref 지정, 기본 main), `v*` 태그 푸시 | 그 ref로 문서와 데모를 빌드하고 데모 e2e를 통과하면 GitHub Pages에 배포합니다. |

Verify는 바뀐 파일을 보고 필요한 검사만 실행합니다(`.github/scripts/changes.mjs`). 예를 들어 `docs/`만 바꾸면 문서 빌드만
실행하고, 워크플로나 루트의 의존성 파일을 바꾸면 모두 실행합니다. 릴리스와 수동 실행도 모두 실행합니다.

main에는 Verify의 `required` 체크를 통과한 PR만 머지할 수 있습니다. `gh pr merge <번호> --auto --squash`로 예약해 두면
체크를 통과하면 자동으로 머지됩니다.

main 푸시는 같은 git 트리가 PR 실행에서 이미 e2e를 통과했으면 그 결과를 재사용하고, 그렇지 않으면
e2e를 다시 실행합니다. main에서 e2e를 강제로 다시 돌리려면 Actions의 Verify에서 **Run workflow**를
실행합니다. main에 머지해도 이미지 태그나 공개 데모는 바뀌지 않습니다.

**릴리스 만들기**: main의 릴리스할 커밋에 `vX.Y.Z` 태그를 붙여 푸시합니다
(`git tag v1.2.0 && git push origin v1.2.0`). GitHub에서 같은 이름의 태그로 Release를 만들어도
됩니다. Release 워크플로가 이미지를 발행하고, 그 태그가 최신 정식 버전이면 Deploy demo도 자동으로
데모를 그 버전으로 바꿉니다. 실패한 릴리스는 Actions → Release → **Run workflow**에 태그 이름을
넣어 다시 실행합니다.

**버전 번호 정하기**: [SemVer](https://semver.org/lang/ko/)를 따릅니다(Release 워크플로는
`vMAJOR.MINOR.PATCH[-프리릴리스]` 형식만 받습니다). PR마다 버전을 올리지 않고, 머지된 작업을 모아
한 번에 릴리스합니다.

| 올리는 자리 | 언제 | 예 |
| --- | --- | --- |
| **MAJOR** | 업그레이드할 때 운영자가 직접 해야 할 일이 있을 때(설정·DB·API·에이전트 프로토콜이 호환되지 않음). | 환경 변수 이름이 바뀌어 compose 파일을 고쳐야 하는 릴리스 |
| **MINOR** | 사용자가 알아챌 만한 기능 여러 개를 묶어 릴리스할 때 | v1.2.0: 테마 8종, Lucide 아이콘, Pretendard 폰트, 업타임 화면 개편 |
| **PATCH** | 버그 수정과 새 기능이 없는 UI 다듬기(간격, 색, 문구, 아이콘). | v1.0.1: 재시작 시 기동 실패 수정. v1.1.0의 "테마 선택 위치 이동 + 그룹 잔여 데이터 정리"도 이 규칙으로는 PATCH입니다. |

DB 마이그레이션이 들어가도 시작할 때 자동으로 끝나면 MAJOR가 아닙니다. 되돌릴 수 없는 마이그레이션이면
릴리스 노트의 "업그레이드 주의"에 적습니다.

**핫픽스**: 이미 새 MINOR가 나왔거나 main에 아직 릴리스하지 않은 기능이 쌓여 있어 main에서
PATCH를 낼 수 없으면, 해당 `X.Y` 버전의 마지막 태그에서 `release/X.Y` 브랜치를 만들고 수정을 올려 PATCH
태그(`vX.Y.Z+1`)를 붙입니다. 같은 수정은 반드시 main에도 들어가야 합니다(v1.0.1의 수정은 #189로,
v1.3.1의 수정은 #216으로 main에 먼저 들어가 있었습니다). 그 `X.Y`가 최신 정식 버전이 아니면 태그는
`latest`를 옮기지 않습니다.

**이미지 태그**: `sha-<커밋>`은 발행한 모든 커밋에 붙습니다. `X.Y.Z`는 모든 릴리스 태그에,
`X.Y`와 `latest`는 정식 버전(`v1.2.0`처럼 `-rc.1` 같은 접미사가 없는 태그)이 기존의 어떤 정식
버전보다도 새로울 때만 옮겨집니다. 따라서 `latest`는 가장 최근 정식 릴리스를 뜻하며, 옛 버전을
다시 발행하거나 프리릴리스(`v1.3.0-rc.1`)를 내도 바뀌지 않습니다.

**데모 직접 배포**: Actions → Deploy demo → **Run workflow**에서 ref(브랜치, 태그, 커밋)를
입력합니다. 비워 두면 main을 배포합니다. 수동 실행은 선택한 ref가 그대로 배포됩니다.

로컬 실행 방법은 [web/README.md](web/README.md)와 [agent/README.md](agent/README.md),
상세 수집 E2E fixture는 [e2e/monitoring-target](e2e/monitoring-target/README.ko.md)에 있습니다.
