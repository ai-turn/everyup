# EveryUp 작업 이력

> 주요 기능 추가 / 리팩토링 / 버그 픽스 이력. 커밋 단위가 아닌 작업 단위로 기록.

---

## v1.5.0 (2026-12-02)

v1.4.0 이후 머지된 작업을 묶은 릴리스. 여럿이 함께 쓰는 기능(사용자·토큰·감사·장애 확인)이 중심이다. 자세한 기록은 아래 "자세히"에 있다.

- **사용자와 역할**: 환경 설정 › 사용자에서 계정을 초대한다(초대 링크 또는 임시 비밀번호). 역할은 관리자와 읽기 전용 둘이고 서버가 지킨다. 연속 10번 로그인에 실패하면 15분 잠긴다(#244).
- **API 토큰**: 스크립트·CI용 `eu_` 토큰을 읽기 또는 읽기·쓰기 범위와 만료를 정해 만든다. 토큰은 만든 사람의 지금 역할을 넘지 못한다(#246).
- **감사 로그와 리버스 프록시**: 누가 언제 무엇을 바꿨는지 바뀐 칸만 펼쳐 보고 CSV로 내보낸다(#247). `EVERYUP_TRUSTED_PROXIES`로 프록시 뒤의 실제 접속자 IP를 읽는다(#251).
- **장애 확인과 반복 알림**: 진행 중인 장애를 화면이나 알림의 **확인하기** 링크로 확인하면 반복 알림이 멈춘다. 업타임 규칙에 반복 알림을 켤 수 있고, 모니터 화면에 이번 장애의 기록이 시간순으로 보인다(#248, #252).
- **UX 점검 수정**: 조회에 실패한 값을 0이나 정상 대신 `확인 불가`로 보이고, API 요청은 15초에 끊어 갱신 실패를 알린다. 업타임 체크 실패 이유를 읽히는 한국어로 보이고, 화면 용어와 설명을 다듬었다(#232, #234~#238, #241~#243, #245, #250).
- **이탈 확인**: 입력하다 만 폼을 떠나면 링크·브라우저 뒤로 가기 모두에서 묻는다. 이를 위해 데이터 라우터로 옮겼다(#231).
- **수정: 겹침 순서**: 명령 팔레트가 패널 아래에, 오류 토스트가 대화 상자 뒤에 숨던 문제를 고쳤다(#240).
- **문서**: 가이드 스크린샷을 다시 만들고, 설정·상태 페이지·팀·알림 가이드에 스크린샷을 더했다. 리버스 프록시 가이드를 새로 썼다(#249, #251, #253).
- **업그레이드**: 시작할 때 migrateV71~V75가 자동으로 돌아 운영자가 할 일은 없다. 리버스 프록시 뒤에서 운영한다면 `EVERYUP_TRUSTED_PROXIES`에 프록시 주소를 적는다(없으면 모든 요청이 프록시 IP 하나로 보인다). 초대 링크와 알림의 확인 링크가 전체 주소로 나가려면 `EVERYUP_PUBLIC_URL`이 필요하다.

### 자세히

- **리버스 프록시 뒤의 접속자 IP**: `EVERYUP_TRUSTED_PROXIES`(IP·CIDR, 기본 비어 있음)에 프록시를 적으면 그 프록시에서 온 요청에 한해 `X-Forwarded-For`(또는 `EVERYUP_PROXY_HEADER=X-Real-IP`)에서 접속자 IP를 읽는다. 감사 로그의 출처, 로그인·초대 링크·상태 페이지 요청 제한, API 토큰의 마지막 사용 IP가 모두 같은 함수(`clientip.Of`)를 쓴다. 이전에는 프록시 뒤에서 모두 프록시 주소 하나로 보여, 한 사람의 로그인 실패가 모두의 로그인을 막을 수 있었다. `X-Forwarded-For`는 오른쪽부터 읽고 신뢰 프록시를 건너뛰어, 접속자가 직접 쓴 맨 왼쪽 값으로는 IP를 속일 수 없다(Fiber의 ProxyHeader는 맨 왼쪽 값을 써서 쓰지 않았다). 신뢰하지 않는 곳에서 온 헤더는 무시한다. 설정 방법은 새 가이드 [리버스 프록시](./guide/reverse-proxy.md)에 있다.
- **이번 장애의 기록과 반복이 멈춘 사유**: 진행 중인 장애가 있는 업타임 모니터 화면에 **이번 장애의 기록**이 생긴다. 장애 시작(원인), 보낸 알림(채널·규칙·실패한 채널), 반복 n회째, 누가 어디서 확인했는지, 확인 알림, 복구를 시간순으로 보인다(`GET /incidents/:id/timeline`, 발송 이력과 장애 기록에서 만든다). 알림 › 발송 이력의 비고에 반복이 멈춘 사유가 남는다: `반복 6/6, 최대 횟수 도달`, `박지호 확인으로 중지 (반복 1/6 뒤)`, `복구로 중지 (반복 2/6 뒤)`, `점검으로 중지`. 아무것도 보내지 않는 멈춤(점검 시작, 확인 알림을 끈 채 확인)은 마지막 발송의 비고에 붙는다. 시작할 때 migrateV75가 발송 이력에 대상별 인덱스를 더한다.
- **감사 로그**: 환경 설정 › 감사 로그(`/settings/audit`, 관리자 로그인만)에서 누가 언제 무엇을 바꿨는지 본다. 로그인(성공·실패·잠금·비밀번호 변경·링크 사용), 사용자, API 토큰(만들기·이름 바꾸기·폐기·만료, 폐기·만료된 토큰의 요청은 같은 토큰·IP를 1시간 한 줄로 묶음), 알림 규칙·채널(테스트 발송 포함), 모니터·서버·Docker Collector·앱 연결, 환경 설정·점검 시간·상태 페이지(공개·비공개), 캡처된 바디 열람, 장애 확인이 남는다. 목록은 시각·누가(사용자, `토큰 <이름>`, `시스템`)·무엇을·출처 IP이고, 바뀐 칸이 있는 행을 누르면 그 아래에 **바뀐 칸만** 이전·이후로 펼쳐진다. 비밀값은 `(바뀜)`으로만 남는다. 검색·누가·종류·기간(24시간·7일·30일·90일)으로 거르고, 지금 거르기 그대로 **CSV 내보내기**(UTF-8 BOM, 수식 주입 방지)를 하며 내보내기도 기록된다. 로그인 실패는 입력한 아이디를 흐린 글자로 보이고, 없는 아이디도 남긴다. 보존 기간은 환경 설정 › 데이터 수집 및 보존의 **감사 로그 보존 기간**(30·90 기본·180·365일, `EVERYUP_RETENTION_AUDITDAYS`)이고 화면에서 지우는 길은 없으며, 줄이는 것 자체가 기록된다. 이전에는 감사 기록이 바디 보존 기간(7일)을 따라 지워졌다. 기록 함수 하나를 핸들러가 부르고, JWT 그룹의 미들웨어가 기록 없이 성공한 쓰기를 요청 경로째 남겨(`변경 상세 없음`) 빠진 핸들러가 있어도 기록은 빠지지 않는다. 토큰은 요청 밖에서도 바뀌므로(만든 사람 비활성화, 만료) 토큰 저장소가 기록한다. 환경 설정의 **요청·응답 본문 열람 기록** 섹션은 이 화면의 종류 `바디 열람`으로 옮겼다. 시작할 때 migrateV73이 `audit_events`에 열을 더하고 `api_tokens.expiry_logged`를 만든다. 예전 기록은 그대로 보인다.
- **API 토큰**: 환경 설정 › API 토큰(`/settings/api-tokens`, 관리자만)에서 스크립트·CI가 쓰는 접근 토큰을 만든다. 이름·범위·만료(7일·30일·90일 기본·1년·없음)를 고르면 `eu_` + base62 40자 토큰이 **한 번만** 보이고, 바로 아래에 실제 토큰이 든 `curl` 한 줄이 있다. 결과 창은 Escape·바깥 클릭으로 닫히지 않는다. 범위는 **읽기**(GET·HEAD만)와 **읽기·쓰기**(관리자와 같음) 둘이고, 어느 범위든 `/users`·`/api-tokens`·`/audit`·`/auth`에는 `403 TOKEN_FORBIDDEN`이다. 기존 Bearer 미들웨어가 `eu_` 접두어로 분기하고 `RoleGuard`가 범위를 지킨다. 토큰은 만든 사람의 지금 역할을 넘지 못하고(강등되면 읽기만), 만든 사람을 비활성화·삭제하면 그 토큰이 모두 폐기된다(사용자 확인 창이 개수를 말한다). 계정 초기화는 토큰을 모두 지운다. 서버에는 SHA-256과 표시용 접두어만 저장하고, 마지막 사용(시각·IP)은 1분에 한 번만 쓴다. 목록은 만료 7일 전부터 남은 날을, 지나면 `만료됨`을 보이고, 만료된 토큰은 같은 설정으로 다시 만들거나 목록에서 지운다. 이름 바꾸기와 폐기도 있다. 토큰 요청의 주체는 `c.Locals("apiToken")`로 알 수 있어 기록에 `토큰 <이름>`으로 남는다. 수집용 API Key와는 용어·화면을 나눴다. 시작할 때 migrateV72가 `api_tokens`를 만든다.
- **수정: 대화 상자의 긴 한 줄**: 사용자 화면의 대화 상자(역할·링크·비밀번호)에서 줄바꿈 없는 긴 값이 창보다 넓으면 창 전체가 가로로 밀렸다(`fieldset`의 기본 최소 폭). 이제 값 칸 안에서만 가로로 스크롤한다.
- **장애 확인과 반복 알림**: 업타임 모니터의 머리말 상태 줄과 장애 이력의 **확인** 열에서 진행 중인 장애를 **확인**하면 그 자리가 `김민준이 12:41에 확인`으로 바뀌고 반복 알림이 멈춘다. 읽기 전용 계정도 확인할 수 있고(역할 미들웨어의 예외, `POST`·`DELETE /incidents/:id/ack`, 확인·해제는 감사 로그에 남는다), API 토큰이 확인하면 `토큰 <이름>`으로 남는다. 해제는 확인한 본인과 관리자만 한다. 이력에는 누가·언제·어디서(화면, 알림 링크)가 남고 확인 없이 끝난 장애는 `확인 없이 복구`로 보이며, 개요의 주의 필요 목록에는 `확인 안 됨`·`<이름> 확인`이 흐린 글자로만 보인다. 알림 메시지(Slack·Telegram·Discord·Webhook `ackUrl`·이메일·ntfy 버튼)에 **확인하기** 링크(`/incidents/<번호>?ack=1`, `EVERYUP_PUBLIC_URL` 필요)가 붙는다. 링크는 로그인이 필요하고 장애 번호만 담는다(토큰·서명 없음). 로그인 전이나 세션이 끝난 채 열면 로그인한 뒤 같은 링크로 돌아와 확인된다. 업타임 규칙에는 **반복 알림**(규칙 폼 3단계의 접힌 영역, 기본 끔, 주기 기본 10분, 최대 6회, 0이면 복구까지)이 생겨, 확인·복구·최대 횟수·규칙 끄기·알림을 끄는 점검 시간 시작 중 하나가 될 때까지 `반복 2/6, 확인 안 됨`을 앞에 붙여 같은 채널로 다시 보낸다. 확인하면 같은 채널에 `<이름>이 확인했습니다`를 한 번 보낸다(환경 설정의 **확인 알림**, 전역, 기본 켬). 인프라·API 요청 규칙의 위반도 링크로 확인할 수 있고, 확인하면 복구될 때까지 쿨다운 재발송이 멈춘다. 발송 이력에 `최초`·`반복 2/6`·`확인 알림`·`확인으로 중지` 비고가 보인다. 시작할 때 migrateV74가 `incidents`에 확인 열, `alert_rules`에 `repeat_interval`·`repeat_max`, `notification_history`에 `note`를 더하고 `alert_breaches`를 만든다.
- **수정: 로그인 뒤 돌아갈 주소**: 로그인 화면으로 보낼 때 쿼리(`?ack=1` 같은)를 버렸고, 세션이 끝나 요청이 401을 받으면 돌아갈 주소 없이 로그인 화면으로 보냈다. 이제 두 경우 모두 로그인한 뒤 원래 주소로 돌아간다(앱 안의 경로만 받는다).
- **수정: 업타임 규칙 알림이 장애보다 먼저 평가되던 순서**: 체크 결과를 기록할 때 알림 규칙을 장애 열기·닫기보다 먼저 평가해, 장애를 연 바로 그 체크의 알림이 그 장애를 알 수 없었다. 이제 장애를 먼저 열고 닫은 뒤 규칙을 평가한다.
- **사용자와 역할**: 환경 설정 › 사용자(`/settings/users`)에서 함께 쓸 계정을 초대한다. 역할은 **관리자**와 **읽기 전용** 둘이다. 읽기 전용은 모든 화면을 보고 캡처된 바디를 열람(기록됨)하지만 추가·수정·삭제와 설정 변경, 사용자 관리는 못 한다. 역할은 서버가 지킨다: JWT 그룹 전체에 미들웨어 하나(`RoleGuard`)가 읽기 전용의 쓰기 요청을 `403 READ_ONLY`로 막고, 예외는 자기 비밀번호 변경과 장애 확인(예약)뿐이다. JWT 검증이 요청마다 사용자 행을 읽어 역할 변경·비활성화·삭제·재설정이 다음 요청부터 바로 적용된다. 초대는 밀기 패널(`/settings/users/new`)에서 **초대 링크**(72시간·1회, 받은 사람이 `/invite/…`에서 이름과 비밀번호를 정함) 또는 **임시 비밀번호**(첫 로그인 때 변경 강제)로 하고, 메일은 보내지 않는다. 링크 앞부분은 `EVERYUP_PUBLIC_URL`을 쓰고, 없으면 경로만 보이며 경고한다. 행 메뉴로 역할 바꾸기, 비밀번호 재설정 링크(24시간·1회, 쓰면 그 사용자의 기존 로그인이 모두 끊김), 비활성화, 삭제(행은 남기는 soft delete)를 한다. 마지막 활성 관리자는 강등·비활성화·삭제할 수 없고, 자기 계정은 역할·상태를 바꿀 수 없다. 환경 설정 홈에 사용자 요약 줄과 **비밀번호 변경**(다른 기기에서 로그아웃 선택)이 생기고, 사이드바 계정 줄이 역할을 보인다. 같은 계정으로 10번 연달아 틀리면 15분 잠긴다(감사 기록 `auth.login.failed`·`auth.login.locked`). 링크 토큰은 32바이트 난수이고 서버에는 SHA-256만 저장한다. 읽기 전용 화면은 목록의 추가 버튼과 행 메뉴를 숨기고, 상세 머리말의 주 조작만 꺼진 채 이유 툴팁을 단다. 시작할 때 migrateV71이 `users`에 열을 더하고 `user_links`를 만든다. 기존 관리자와 세션, 첫 설정은 그대로다.
- **입력하다 만 폼을 떠나기 전에 묻는다**: 서버 추가, 알림 규칙, 알림 채널, 점검 시간, 상태 페이지 편집기에서 입력을 남긴 채 다른 화면으로 가면 `입력한 내용을 버릴까요?`(`계속 입력` / `버리고 이동`)로 묻는다. 링크뿐 아니라 이제 **브라우저 뒤로 가기**도 막고, 새로 고침·탭 닫기는 브라우저의 확인 창이 막는다. 손대지 않은 폼, 처음 값으로 되돌린 폼, 저장을 마친 폼은 묻지 않는다. 상태 페이지 편집기는 자동 저장 전·저장 중·저장 실패 동안만 묻는다. 이를 위해 앱의 라우터를 데이터 라우터(`createBrowserRouter`)로 옮겼고, 주소와 화면 동작은 그대로다.
- **수정: 겹침 순서**: 알림 규칙 패널을 연 채 명령 팔레트를 열면 팔레트가 패널 아래에 그려져 마우스로 고를 수 없었다. 대화 상자에서 저장에 실패하면 오류 토스트가 대화 상자 배경 뒤에 숨었다. 패널·팔레트·목록·툴팁·토스트의 순서를 이름 붙인 한 곳(`--z-index-*`)으로 정해 팔레트는 패널 위, 토스트는 맨 위에 온다.

---

## v1.4.0 (2026-12-02)

v1.3.0 이후 머지된 작업을 묶은 릴리스. 자세한 기록은 아래 "자세히"에 있다.

- **점검 시간**: 서버나 업타임 모니터에 한 번짜리 또는 매주 반복하는 점검을 정한다. 점검 중의 체크는 업타임 계산에서 빠지고, 그동안 알림을 끌 수 있다(#217).
- **공개 상태 페이지와 배지**: 고른 업타임 모니터를 로그인 없는 `/status/<주소>`로 공개한다. 실시간 미리보기가 붙은 편집기, 상태·업타임 SVG 배지를 더했고, 점검 시간도 공개 페이지에 보인다(#218).
- **서버 추가 밀기 패널**: `서버 추가`가 별도 페이지 대신 목록 옆 패널로 열리고, 설치 명령과 연결 확인까지 그 안에서 끝난다. `/servers/new` 링크는 그대로 동작한다(#219).
- **수정**: 업타임 90일 막대가 늘 비어 있던 문제(#216, v1.3.1에도 포함). Ping 모니터가 서버 화면과 명령 팔레트에서 빠지던 문제(#218).
- **데모**: GitHub Pages 데모에서 상태 페이지(`/status/demo`)가 404이던 문제를 고쳤다. 편집기의 **열기**와 배지 링크도 이제 열린다(#223).
- **업그레이드**: 시작할 때 migrateV67(`maintenance_windows`, `metrics.maintenance_id`)과 migrateV68(`status_pages`, `status_page_entries`)이 자동으로 돈다. 운영자가 할 일은 없다.

### 자세히

- **서버 추가를 목록 옆의 밀기 패널로 옮겼다**: `서버 추가`가 별도 페이지(`/servers/new`)와 가운데 설치 대화 상자 대신, 서버 목록 오른쪽에 560px 패널로 열리고 목록을 그만큼 밀어 줄인다(lg 이상, 220ms). 이름·설명·연결 방식을 정하고 Docker Collector 설치를 고르면 수집 범위도 같은 폼에서 고른 뒤, 설치 명령(복사)과 자동 연결 확인이 같은 패널 안에서 이어지고, 연결되면 `서버 보기`로 끝난다. 새 서버는 만드는 순간 옆 목록에 대기 상태로 나타나고(필터에 걸려도 보인다) 연결되면 목록이 다시 불러와 바뀐다. 패널이 열린 동안에도 목록을 스크롤하고 거를 수 있다. Escape(포커스가 패널 안에 있을 때)·닫기·취소로 닫으면 포커스가 `서버 추가` 버튼으로 돌아간다. 입력을 남긴 채 다른 화면으로 가려 하면 버릴지 묻는다. `/servers/new`는 패널이 열린 목록이라 북마크와 옛 링크가 그대로 동작한다. lg 미만은 전면 시트다. 알림 규칙 추가는 그대로 스크림 위 패널이다.
- **점검 시간**: 환경 설정 › 점검 시간(`/settings/maintenance`)에서 서버나 업타임 모니터에 한 번짜리 또는 매주 반복하는 점검을 정한다. 서버를 고르면 그 서버의 모니터 전부(나중에 추가된 것도)가 대상이다. 점검 중인 모니터는 `점검 중`(대기 모양)으로 보이고 서버 상태도 대기로 센다. `점검 중 알림 끄기`(기본 켬)면 알림 규칙이 그 체크를 보지 않아, 점검 중의 장애도 그 "복구"도 알리지 않는다. 점검 중에는 장애가 열리지 않는다. 점검 중의 체크는 24시간·30일 업타임, 90일 띠, 서버 업타임의 분자·분모에서 모두 빠지고, 90일 띠·24시간 띠에는 회색 빗금으로, 장애 이력에는 점검 행으로 남는다. 모니터 상세 머리말에 회차·이름·`알림 꺼짐`이 보인다. 상태 페이지용으로 공개 가능한 값(이름·시각·표시 이름)만 돌려주는 `MaintenanceRepository.PublicForMonitors`를 두었다. 시작할 때 migrateV67이 `maintenance_windows` 표와 `metrics.maintenance_id` 열을 더하므로 운영자가 할 일은 없다.
- **공개 상태 페이지와 배지**: 환경 설정 › 상태 페이지에서 업타임 모니터 가운데 고른 것을 정한 이름으로 공개한다. 공개 주소 `/status/<주소>`는 로그인 없이 열리고, 요약 띠·진행 중 장애·모니터마다 90일 업타임 %와 90일 띠(휴대폰에서는 45일)·최근 30일 장애·"Powered by EveryUp" 푸터를 보이며 60초마다 새로 고친다. 앱과 따로 빌드한 작은 번들(`status.html`)이라 방문자는 앱 코드를 받지 않는다. 편집기는 왼쪽 폼과 오른쪽 실시간 미리보기이고 바꾸는 즉시 저장한다: 이름, 주소, 로고, 테마(방문자 기기 설정·라이트·다크), 공개 모니터와 표시 이름·순서(끌기 또는 방향키), 선택인 구역 제목, 업타임 %·최근 장애·응답 시간 그래프(기본 꺼짐)·시간대, 공개 스위치. 페이지가 하나면 목록 없이 바로 편집기가 열린다. 배지는 `/status/<주소>/badge/<모니터>/status.svg`와 `uptime.svg`(24시간)이고, shields 평면 모양에 상태 모양을 넣으며 라벨은 한국어가 기본(`?lang=en`, `?label=`)이다. 편집기에서 Markdown·HTML·URL을 복사한다. 점검 시간과 이어져, 점검 중인 모니터는 `점검 중`(요약 띠도 장애가 없으면 `점검 중`)이고, 점검 중 체크는 공개 페이지의 업타임에서도 빠지며 90일 띠에 빗금으로 보이고, 상태 페이지에 표시하기로 한 점검은 `예정된 점검`에 진행 중·다음 회차가 하나씩 나온다. 공개 응답에는 표시 이름과 계산한 값만 나가고 모니터 ID·이름·주소·오류 문구는 나가지 않는다. 비공개 페이지는 페이지·배지 모두 404이고, 공개 요청은 IP마다 분당 120회로 제한한다. 시작할 때 migrateV68이 `status_pages`·`status_page_entries`를 만들므로 운영자가 할 일은 없다.
- **수정: Ping 모니터가 서버 화면과 명령 팔레트에서 빠지던 문제**: 업타임 모니터 목록 요청이 `type=http,tcp,push`만 물어 ICMP 모니터를 받지 못했다.

---

## v1.3.1 (2026-12-01)

v1.3.0의 패치 릴리스. `release/1.3`에 90일 업타임 막대 수정(#216) 하나만 담았다. main의 새 기능(상태 페이지·배지·점검 시간)은 들어 있지 않다.

- **수정: 업타임 모니터의 90일 막대가 늘 비어 있던 문제**: 하루 단위 집계가 SQLite `DATE(checked_at)`를 썼는데, 저장된 시간 문자열(`2026-12-01 22:00:12 +0900 KST`)은 이 함수가 읽지 못해 NULL이 되어 모든 날이 빠졌다. 모니터 페이지의 90일 막대와 "지난 90일" 업타임이 기록 없음으로 보였다. 이제 저장된 시각을 시간 단위로 묶은 뒤 서버 시간대의 날짜로 모은다. 마이그레이션은 없고, 이미 쌓인 기록도 업그레이드 직후 막대에 보인다.

---

## v1.3.0 (2026-12-01)

v1.2.0 이후 머지된 작업을 묶은 릴리스. 자세한 기록은 아래 "자세히"에 있다.

- **알림 채널**: Webhook·이메일(SMTP)·ntfy를 더해 여섯 유형이 됐다(#210). 사용자가 고른 주소도 내부 주소 차단을 거치고, Telegram 오류 문구에 Bot Token이 남던 문제를 고쳤다.
- **업타임 검사 보강**: 인증서 만료 알림, 키워드 검사, Ping(ICMP), 헤더 암호화, `EVERYUP_ALLOW_PRIVATE_NETWORKS`로 여는 내부 주소(#212).
- **하트비트 모니터**: 백업·cron 같은 정기 작업이 `/api/v1/push/<토큰>`을 부르게 해서 감시한다(#213).
- **알림 규칙 쿨다운**: 폼과 API가 1~86400초만 받고, 0으로 저장된 인프라·요청 규칙은 300초로 바꾼다(#214, #215).
- **컨트롤 모양**: 주 버튼을 테마 강조색으로, 입력·검색·선택 상자를 한 모양과 후광 포커스로 맞췄다(#207).
- **수정**: 업타임 HTTP 검사의 타임아웃 경합, 일시정지·이동이 헤더·본문을 지우던 문제, 화면 밖으로 열리던 선택 상자 목록(#212). HTTP 상태가 없는 실패의 알림 문구(#213).
- **내부 정리**: 알림 규칙 폼을 단계별로 나누고, 규칙 수정에서 늦게 온 응답이 덮어쓰던 경합을 고쳤다(#208, #209). 프론트엔드 단위 테스트용 Vitest를 더했다(#211).
- **업그레이드**: migrateV64~V66이 시작할 때 자동으로 돈다. 운영자가 할 일은 없다.

### 자세히

- **알림 채널 Webhook·이메일(SMTP)·ntfy를 더했다**: 채널 추가에서 여섯 유형(Telegram·Discord·Slack·Webhook·이메일·ntfy) 중 하나를 고르면 그 유형에 필요한 칸만 보인다. Webhook은 버전이 붙은 JSON(`version: 1`, 문서의 "보내는 JSON")을 POST하고 비밀 헤더를 하나 붙일 수 있다. 이메일은 STARTTLS·TLS·암호화 안 함 중 하나로 텍스트 + HTML 메일을 보내며, 암호화 없이는 비밀번호를 받지 않는다. ntfy는 심각도를 우선순위(심각 5·경고 4·그 밖 3)로 옮긴다. 세 유형 모두 테스트 전송·복구 알림·발송 이력·채널 통계가 기존 채널과 같고, 비밀값(URL·헤더 값·비밀번호·토큰)은 가려 저장한다. `EVERYUP_PUBLIC_URL`을 정했으면 알림에 EveryUp의 대상 화면 링크가 붙는다. 마이그레이션은 없다.
- **보안**: 사용자가 고른 주소(Webhook URL, ntfy 서버, SMTP 서버)는 업타임 모니터와 같은 내부 주소 차단을 거친다. 이 검사를 `internal/netguard`로 옮겨 알림 쪽에서도 쓴다. Telegram 발송이 실패하면 오류 문구에 Bot Token이 든 URL이 그대로 들어가 로그와 발송 이력에 남던 문제를 고쳤고, Telegram·Discord·Slack 요청에도 10초 제한을 걸었다(이전에는 제한이 없었다).
- **업타임 검사 보강**: 업타임 모니터가 할 수 있는 검사를 넓혔다. 기존 설치에서 새로 울리는 알림은 없고, 운영자가 할 일도 없다(migrateV64가 시작할 때 열과 꺼진 규칙을 더한다).
  - **인증서 만료 알림**: 업타임 알림 지표 `cert_days_left`(인증서 남은 기간, 일)를 더했다. 꺼진 기본 규칙 "인증서 만료 14일 이내"(모든 HTTPS 모니터, 14일 이하)를 한 번만 심는다. 지운 규칙은 다시 생기지 않는다(`app_settings` 표식). 모니터 페이지는 `D-N` 대신 `N일 남음`으로 보이고, 남은 날은 알림과 같은 내림 계산이며, 켜진 인증서 규칙의 기준 이하면 주의 색이다.
  - **키워드 검사**: HTTP 응답 앞 64KB에 문자열이 있어야/없어야 성공(대소문자 구분은 선택). 어긋나면 장애 이력에 `응답에 키워드 없음: "ok"`처럼 이유를 남긴다. 추가·수정 폼의 접힌 **고급**에 키워드·메서드·헤더·본문을 두고, 접혀 있어도 바꾼 설정을 요약해 보인다.
  - **헤더 보안**: 모니터 헤더는 알림 채널처럼 암호화해 저장하고, 이름에 auth·token·secret·key·cookie·password가 든 헤더 값은 API 응답에서 `***`로 가린다. `***`를 그대로 돌려보내면 저장된 값을 유지한다.
  - **내부 주소 opt-in(관리자 스위치 하나)**: `EVERYUP_ALLOW_PRIVATE_NETWORKS=true`이면 업타임 모니터(HTTP·TCP·Ping)와 알림 채널(Webhook·이메일·ntfy)이 localhost·사설망 주소를 쓸 수 있다. 사내 SMTP 릴레이나 LAN의 ntfy도 이 스위치로 연다. 링크 로컬과 클라우드 메타데이터(169.254.0.0/16, fe80::/10, fd00:ec2::254, 100.100.100.200)는 켜도 항상 막는다. 정책은 `internal/netguard` 한 곳에 있고, 막히면 업타임 폼의 주소 칸과 채널 폼이 켜는 방법을 알려 준다(`PRIVATE_TARGET_BLOCKED`·`METADATA_TARGET_BLOCKED`). Telegram·Discord·Slack은 원래대로 공식 도메인만 받는다.
  - **Ping(ICMP)**: 선언만 있던 `icmp` 유형을 구현했다. root가 필요 없는 ICMP 소켓을 쓰며, 배포 이미지(alpine, uid 1000)에서 Docker 기본 설정으로 동작함을 확인했다.
- **수정: 업타임 HTTP 검사의 타임아웃 경합**: 여러 모니터가 공유하는 HTTP 클라이언트의 `Timeout`을 검사마다 바꾸고 있었다. 요청마다 context 타임아웃을 쓴다. 저장된 요청 본문도 이제 실제로 보낸다(전에는 무시했다).
- **수정: 일시정지·이동이 숨은 설정을 지우던 문제**: 일시정지·재개·다른 서버로 옮기기가 PUT에 헤더·본문을 넣지 않아 지웠다. 이제 함께 보낸다.
- **수정: 선택 상자 목록이 화면 밖으로 열리던 문제**: 공용 `Select`가 아래 공간이 모자라면 위로 열고, 목록 높이를 남은 공간에 맞춘다.
- **하트비트 모니터(작업 신호)**: 백업·cron 같은 정기 작업이 끝날 때 `GET|POST /api/v1/push/<토큰>`을 부르게 해서 감시한다. 업타임 모니터 추가의 체크 방식에 **하트비트**가 생겼고, 작업 주기(30초~31일)와 유예 시간을 받는다. 마지막 신호 + 주기 + 유예가 지나면 실패를 기록하고 바로 장애를 연다(연속 실패 기준 1). `/fail`이나 `?status=fail`은 작업이 보고한 실패, `?msg=`는 짧은 메시지다. 결과는 일반 업타임 기록이라 24시간·30일 업타임, 90일 막대, 장애 이력, 기존 업타임 알림 규칙이 그대로 쓰인다. 모니터 페이지에 신호 주소(복사)·curl·crontab 예시·마지막 신호와 다음 예정 시각이 있고, 주소는 다시 만들 수 있다. 토큰은 주소당 분당 30회로 제한하고, 접근 로그에는 `/push/***`로 가린다. 시작할 때 migrateV65가 `services`에 `push_token`·`grace_period`·`last_push_at` 열을 더하므로 운영자가 할 일은 없다.
- **수정**: TCP 연결 실패나 놓친 하트비트처럼 HTTP 상태가 없는 실패의 알림이 `HTTP 999 response on …`, 복구가 `HTTP response recovered to 200`으로 나가던 것을 `… is down: the check failed without an HTTP response` / `… is up again`으로 바꿨다.
- **수정: 알림 규칙 쿨다운 0**: 인프라·API 요청 규칙은 쿨다운을 읽으므로 0이면 매 평가마다 다시 보냈다. 규칙 폼은 1~86400초만 받고, API는 범위를 벗어나면 400 `INVALID_COOLDOWN`을 돌려준다(새 규칙에서 생략한 0은 전처럼 300초). 업타임·로그·메트릭 규칙은 쿨다운 대신 중복 제거를 써서 0을 그대로 받는다. 이미 0 이하로 저장된 인프라·요청 규칙은 시작할 때 migrateV66이 300초로 바꾼다.
- **주 버튼을 테마 강조색으로 바꿨다**: 검은 채움(다크 테마에서는 흰 채움)이던 primary 버튼을 `accent` 채움에 `accent-text` 글자로 바꿨다. 탭 밑줄·포커스·현재 위치와 같은 색이라 강조가 한 갈래로 모인다. hover·누름 색은 강조색을 글자색 쪽으로 섞은 `accent-hover`·`accent-active`다. `ButtonLink`, 복사 버튼(`COPY_ACTION_PRIMARY`), 404 화면의 손으로 만든 버튼도 함께 바꿨다. 8개 테마 모두 세 상태에서 글자 대비 4.5:1 이상이라 테마 값은 고치지 않았다.
- **입력·검색·선택 상자의 모양을 하나로 맞췄다**: 검색창만 흰 바탕이고 입력·선택 상자는 회색 바탕이던 것을 `surface` 바탕 하나로 맞췄다. 경계는 쉴 때 옅은 `border-strong`, 마우스를 올리면 `control-border`다. 포커스는 2px 띄운 외곽선(이중 테두리처럼 보였다) 대신 `focus` 경계와 3px 후광(테마마다 새 `ring` 토큰)으로 표시한다. 검증 실패·주의 칸은 경계와 후광이 빨강·앰버로 바뀌고, 이제 `Select`도 `aria-invalid`를 받으면 붉은 경계가 된다. 모양은 `index.css`의 `field` 유틸리티 한 곳에 있고, 알림 규칙 폼의 손으로 만든 textarea 두 곳은 `Textarea`로 바꿨다.
- **접근성 예외**: 쉴 때 입력 경계는 표면 위 3:1(WCAG 1.4.11)에 못 미친다(라이트 1.48:1). 소유자가 받아들인 예외이고, hover·포커스 경계는 3:1 이상이다. 근거는 `web/frontend/DESIGN.md` §6 "필드 모양"에 있다.
- **검사**: `pnpm lint`의 대비 검사가 주 버튼 hover·누름 색과 입력의 포커스 경계를 재고, 한 테마에서 토큰이 빠지면 실패한다. 디자인 규칙 검사는 손으로 쓴 필드 경계(`border-control`)와 무채색 주 버튼(`bg-text … text-bg`)을 잡는다.

---

## v1.2.0 (2026-11-29)

v1.1.0 이후 머지된 작업을 묶은 릴리스. 자세한 기록은 아래 날짜별 항목에 있다.

- **폰트**: UI 본문을 Pretendard Variable로 교체(#191). mono는 Geist Mono 유지.
- **아이콘**: Material 아이콘을 Lucide로 교체(#192, #194).
- **테마**: Dracula · Tokyo Night · Gruvbox Dark · Solarized Light를 더해 8종(#196). 글자 대비 검사를 `pnpm lint`에 붙이고 사이드바·입력 바탕·배지 위까지 넓혔다(#198).
- **기본 테마의 면·경계 구분**: 라이트는 사이드바를 회색으로 물리고, 다크는 surface·border를 한 단 밝혔다(#197).
- **업타임**: 대상 상세에서 업타임 수치와 90일 막대를 한 블록으로 묶었다(#193).
- **스크롤바**: 탭 줄·표·고정 높이 페이지에서 의도하지 않은 스크롤바를 없애고, lint와 e2e 넘침 검사(0px)를 더했다(#200).
- **사이드바 간격**: 항목 높이 36px, 항목 사이 4px, 블록 사이 16px(#199).
- **수정**: 로그인 화면에서 초기 설정 상태 조회가 실패하면 스피너가 끝나지 않던 문제(#201). 이제 연결 오류와 로그인 폼을 보여 준다.
- **내부 정리**: 프론트엔드의 `features/healthcheck`를 `docker`·`uptime`으로 나누고 `infra`를 `infrastructure`에 합쳤다(#202). 화면은 바뀌지 않는다.
- **헬스체크 → 업타임 이름 통일(백엔드·에이전트)**: 알림 발송 이력에 저장되는 유형 값 `healthcheck`를 `uptime`으로 바꿨다. 시작할 때 migrateV63이 기존 행을 자동으로 바꾸므로 운영자가 할 일은 없다. 옛 값은 읽기·필터·통계에서 계속 `uptime`으로 취급한다. `HealthCheckKpiSummary` 등 Go 이름과 에이전트의 `healthCheckTargets`도 업타임으로 바꿨다(#205).

---

## [2026-11-29] 스크롤바가 기본으로 생기지 않게: 탭 줄·표·고정 높이 페이지

서버 목록의 상태 탭 줄 오른쪽 끝에 작은 세로 스크롤바가 생겼고, 알림 규칙 표는 1280px 화면에서 가로로 스크롤되며 `작업` 열이 잘렸다. 두 버그 모두 화면 하나가 아니라 공용 블록의 기본값 때문이었다. 탭 줄은 `overflow-x-auto`만 지정해 세로축도 `auto`가 되었고, 밑줄의 1px(`-mb-px`)이 세로 스크롤바로 나타났다. 손으로 만든 표 세 개는 `min-w-[1180px]` 같은 고정 최소 폭에 가로 스크롤을 기본으로 깔고 있었다. 기본값을 바꾸고, 다시 생기지 않게 검사 두 가지를 더했다.

### 주요 변경
- `scroll-strip` 유틸리티: 한 줄 조작 줄은 가로로만 밀고 세로는 자르며, 스크롤바 막대를 숨기고 넘친 쪽 가장자리를 흐린다. 포커스 링이 들어갈 안쪽 4px도 확보한다. 공용 `Tabs`와 `FilterChips variant="tabs"`에 적용했다.
- 표의 열 역할과 우선순위: 고정 열(`w-*`)과 글자 열(폭 없음, 잘리면 툴팁)로 나누고, 목록 컨테이너 폭이 좁아지면 낮은 우선순위의 열이 숨는다(`ResourceColumn.hideBelow`, 손으로 만든 표는 `HIDE_BELOW`). 숨긴 값은 첫 열 아래 줄로 접는다(`FOLD_ABOVE`). `ResourceTable`이 `@container`를 스스로 가진다.
- 알림 규칙·채널·발송 이력 표에서 고정 최소 폭, 가로 스크롤, `sticky` 작업 열을 걷어 냈다. 업타임 장애 이력 표의 `min-w-2xl`도 걷어 냈다(휴대폰에서 밀렸다).
- 뷰포트 기준(`sm:`/`md:`/`lg:table-cell`)으로 열을 숨기던 표(API 요청·Endpoint·트레이스·컨테이너·로그 서비스·서버의 앱)를 목록 컨테이너 기준으로 옮겼다. 사이드바가 열리면 같은 뷰포트에서도 목록이 240px 좁기 때문이다.
- Docker 서버 개요의 컨테이너 요약: 이름 열의 고정 폭 때문에 390px에서 9px 넘쳤다. 이제 이름 열은 이미지 열이 보일 때만 폭을 고정한다.
- 채널 추가 화면: 데스크톱의 `calc(100dvh-7.25rem)` 고정 높이와 폼 안의 둘째 세로 스크롤을 없앴다. 제출 바는 본문 바닥에 `sticky`로 붙는다(모바일과 같은 방식).
- 가로로 넘칠 수 없는 코드 블록(`whitespace-pre-wrap break-all`)의 `overflow-x-auto`를 지웠고, 정말 넓은 블록(설정·명령·API Key·통계 표)에만 `data-scroll-x`를 달았다. 쓰는 곳이 없던 `SegmentedControl`의 `scroll` 옵션도 지웠다.
- 검사: `pnpm lint`는 `data-scroll-x` 없는 가로 스크롤과 `<table>`의 `min-w-*`를 잡는다. e2e `no-overflow.spec.ts`는 주요 화면 21곳을 1280·1440·768·390px에서 열어, 표시 없이 스크롤되는 요소가 있거나 문서가 가로로 넘치면 실패한다(허용치 0px).

규칙은 `web/frontend/DESIGN.md` §3.9(넘침)와 §4.5(열 역할과 우선순위)에 있다.

---

## [2026-11-29] 사이드바 메뉴의 세로 간격 넓힘

사이드바 메뉴 항목이 위아래로 1px만 떨어져 있어 한 덩어리로 보였다. 참고 제품(Vercel, Better Stack, Hyperping, Coolify, Beszel)의 32~36px 줄 · 항목 사이 2~4px · 그룹 앞 16~24px에 맞췄다.

### 주요 변경
- 항목 줄 높이 34px → 36px(`h-9`, 로고 줄과 같다).
- 항목 사이 1px(`gap-px`) → 4px. 새 간격 토큰 `--spacing-nav`(`gap-nav`)다.
- 로고 → 데모 → 검색 → 메뉴 → 계정 블록 사이 12px(블록마다 `mb-3`) → 16px(`aside`의 `gap-heading`).
- 1280×768에서도 사이드바에 스크롤이 생기지 않는다. 항목이 늘면 메뉴 영역만 스크롤한다.

규칙은 `web/frontend/DESIGN.md` §3.4 "사이드바의 세로 리듬"에 있다.

---

## [2026-11-29] 글자 대비를 사이드바·입력 바탕·배지 위에서도 검사

테마 대비 검사(`scripts/check-theme-contrast.mjs`)는 글자를 `bg`·`surface` 위에서만 쟀다. 그래서 사이드바(`bg-subtle`), 입력 바탕과 hover 행(`surface-hover`), 옅은 바탕 배지(`crit-bg` 등) 위의 글자가 4.5:1에 못 미쳐도 통과했다. 검사를 이 면들까지 넓히자 8개 테마 중 6개에서 52건이 걸렸고, 글자 역할 토큰만 최소로 보정해 모두 맞췄다.

### 주요 변경
- 검사 대상: 글자 역할은 `bg`·`bg-subtle`·`surface`·`surface-hover` 위, `accent`는 `bg`·`bg-subtle`·`surface` 위, 배지는 반투명 바탕을 `bg`·`bg-subtle`·`surface`에 합성해 잰다.
- 라이트: `crit-text` `#c43333` → `#c13232`, `attn-text` `#8f6210` → `#8d6110`, `ok-text` `#197a4b` → `#19794b`(사이드바 장애 수 배지).
- Latte: `text-faint` `#63667d` → `#606279`, `crit-text` `#d20f39` → `#c00e34`, `attn-text` `#8f5a0e` → `#8b580e`, `ok-text` `#2d7a1f` → `#2a711d`, `accent` `#8839ef` → `#7b34d8`.
- Dracula: `text-faint` `#8592b8` → `#94a0c1`, `crit-text` `#ff5555` → `#ff7575`.
- Tokyo Night: `text-faint` `#7c83a8` → `#8e94b4`.
- Gruvbox Dark: `text-faint` `#a89984` → `#aea08c`, `crit-text` `#fb5844` → `#fc7b6b`, `accent`·`focus` `#83a598` → `#88a99c`.
- Solarized Light: `text-muted` `#586e75` → `#4f646b`, `text-faint` `#5e737a` → `#566a71`, `crit-text` `#d3302d` → `#b82a27`, `attn-text` `#8c6a00` → `#7b5d00`, `ok-text` `#207c75` → `#1c6c66`, `accent`·`focus` `#2074af` → `#1c669a`.
- 다크·Mocha는 바뀐 값이 없다. 채움 토큰(`crit`·`attn`·`ok`)과 차트 색은 그대로다. `accent`는 사이드바 현재 위치의 글자라 보정 대상에 넣었다.

규칙은 `web/frontend/DESIGN.md` §1.3에 있다.

---

## [2026-11-29] 라이트·다크 테마의 면·경계 구분을 한 단 강화

기본 테마 두 개는 영역이 거의 갈리지 않았다. 라이트는 페이지·카드·사이드바가 모두 `#ffffff`였고, 다크는 `border`(`#1f1f23`)가 바탕과 거의 같았다. 무채색(zinc) 성격은 그대로 두고 한 단만 진하게 했다.

### 주요 변경
- 라이트: 사이드바(`bg-subtle`)만 `#f7f7f8`로 물러나고 페이지·카드는 흰색으로 둔다. 회색 바탕에 흰 카드를 띄우면 모든 블록이 카드처럼 보이므로 택하지 않았다. `border` `#e8e8eb` → `#e4e4e7`, `border-strong`·`uptime-no-data` `#d6d6dc` → `#d4d4d8`, `surface-hover` `#f4f4f6` → `#f1f1f3`.
- 다크: `bg-subtle` `#0d0d0f` → `#0f0f11`, `surface` `#111113` → `#141416`, `surface-hover` `#18181b` → `#1c1c20`, `border` `#1f1f23` → `#27272a`, `border-strong`·`uptime-no-data` `#2b2b31` → `#34343a`.
- 라이트의 상태 글자색을 회색 사이드바·hover 바탕에서도 4.5:1이 되게 한 단 더 어둡게 했다. 흰 바탕만 맞춘 `attn-text` `#9c6b14`·`ok-text` `#1d8554`와 원래 `crit-text` `#cf3a3a`는 그 바탕에서 모자란다. 각각 `#8f6210`·`#197a4b`·`#c43333`(hover 바탕 위 4.7:1 이상). 채움 토큰은 그대로다.
- 다크의 `control-border` `#66666f` → `#6a6a73`. 입력 바탕(`surface-hover`)이 밝아져 2.99:1로 3:1 아래가 됐다.

값과 이유는 `web/frontend/DESIGN.md` §1.2·§1.3에 있다.

---

## [2026-11-29] 테마 4종 추가: Dracula · Tokyo Night · Gruvbox Dark · Solarized Light

환경 설정의 테마를 4종에서 8종(어두운 테마 5, 밝은 테마 3)으로 늘렸다. 값은 각 프로젝트의 공식 팔레트이고, 공식 색을 어느 토큰에 대응시켰는지는 `tokens.css`의 블록 주석에 적었다.

### 주요 변경
- `tokens.css`에 `dracula`·`tokyo-night`·`gruvbox-dark`·`solarized-light` 블록을 더했다. 컴포넌트는 바뀌지 않았다(의미 토큰만 쓴다).
- 대비 검사 `scripts/check-theme-contrast.mjs`를 `pnpm lint`에 붙였다. 모든 테마에서 글자 역할 4.5:1, 입력 경계 3:1, 상태 채움·강조색끼리 OKLab 거리를 보고, 테마 목록 네 곳(`tokens.css`·`themes.ts`·`theme-init.js`·`index.css`의 `@variant dark`)이 같은지도 본다.
- 공식 값이 4.5:1에 못 미치는 글자 역할은 보정했다(테마별 값은 `DESIGN.md` §1.3). Solarized Light의 정상 색은 green이 yellow와 구분되지 않아 cyan을 쓴다.
- 검사가 기존 라이트 테마의 `attn-text`(4.4:1)·`ok-text`(4.1:1) 미달을 찾아 `#9c6b14`·`#1d8554`로 어둡게 고쳤다. 채움 색은 그대로다.
- 테마 선택 견본에 상태색 점 셋을 더했다. 어두운 테마끼리 바탕만으로는 구분이 어려웠다.
- e2e 테마 테스트는 `THEMES` 목록을 그대로 돈다(테마를 더해도 테스트를 고칠 필요가 없다).

스크린샷: `plans/themes-four/screenshots/`.

---

## [2026-11-29] 아이콘을 Lucide로 교체

웹 화면의 아이콘을 Material 채움 아이콘에서 [Lucide](https://lucide.dev) 선 아이콘(`lucide-react`)으로 바꿨다. G안 디자인의 후속 작업이다.

### 주요 변경
- `MaterialIcon`(문자열 이름 → `materialIconPaths.ts`의 SVG 116개를 `dangerouslySetInnerHTML`로 주입)을 삭제했다. 이름을 틀리면 빌드는 통과하고 화면에 `?`가 나왔다. 이제 아이콘은 컴포넌트를 직접 import하므로 타입 검사가 막고, 쓰는 아이콘만 번들에 들어간다.
- 기본값은 `main.tsx`의 `LucideProvider` 한 곳이다: 16px, 선 1.75. 크기는 16px(표·버튼·글자 옆)과 20px(내비게이션·머리) 두 단계이고, 빈 상태만 24px다.
- 제목·숫자 옆의 장식 아이콘(개요 요약 띠, 트레이스 패널 절 제목, 폼 패널 제목, 모바일 알림 탭, Docker 설치 안내 카드, 404)을 뺐다.
- 로그인 로고를 `IconHealthCheck`(옛 `헬스체크` 이름)에서 Lucide `Activity`로 바꾸고 `SidebarIcons.tsx`를 지웠다. 쓰이지 않던 `src/assets/react.svg`도 지웠다.
- 아이콘에 채움 토큰(`text-attn`·`text-crit`)을 쓰던 네 곳을 글자색 토큰(`*-text`)으로 고쳤다.
- 번들(일반 빌드 JS 합계): 1,445 KB → 1,435 KB, gzip 446 KB → 444 KB. 진입 청크 399 KB → 377 KB.

규칙은 `web/frontend/DESIGN.md` §4.1 "아이콘"에 있다.

---

## [2026-11-29] UI 폰트를 Pretendard Variable로 교체 (G안 후속)

앱과 docs의 본문 폰트를 Geist Variable(라틴·숫자) + Spoqa Han Sans Neo(한글)에서 **Pretendard Variable 한 벌**로 바꿨다.

### 주요 변경
- `--font-sans`(앱)·`--vp-font-family-base`(docs): `'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`
- 자체 호스팅 유지(외부 CDN 없음): `pretendard` 패키지의 동적 서브셋 CSS(woff2 92조각, `unicode-range`)라 화면에 나온 글자가 든 조각만 받는다. 개요 화면 기준 폰트 전송량 약 574KB(Spoqa 3벌 + Geist 라틴) → 약 203KB
- 가변 폰트라 제목 600을 한글도 그대로 그린다(이전에는 Spoqa에 600이 없어 700으로 떨어졌다)
- mono는 그대로(앱 Geist Mono, docs JetBrains Mono), 한글 폴백만 Pretendard로 바꿨다
- Pretendard 숫자는 비례폭이 기본이라, 매초 바뀌는 `마지막 확인 N초 전`과 개요 최근 장애의 경과 시간에 `tabular-nums`를 걸었다
- 의존성 제거: `spoqa-han-sans`(앱·docs), `@fontsource-variable/geist`(앱)

---

## [2026-04-17~18] API 요청 모니터링

로그 서비스 상세 페이지에 **"Requests" 탭** 추가. 개별 API 요청/응답을 수집·조회하는 인스펙터.

### 주요 변경
- `POST /api/v1/ingest/requests` — 전용 rate limiter + 1 MiB body limit (로그 ingest와 독립)
- `api_requests` 테이블 신설 (migrateV20): method, path, headers, body, status, duration, request_id 저장
- 서비스별 캡처 설정: mode(disabled/errors_only/sampled/all), 샘플링률, 본문 크기 캡, 마스킹 리스트
- 기본값: sampled@10%, 에러(5xx) 항상 캡처, 본문 8KiB 캡, 14일 보존
- 서버사이드 마스킹: `authorization`, `cookie` 등 헤더 + `password`, `token` 등 바디 필드
- 경로 정규화: `/users/42` → `/users/:id` (UUID, 숫자, 16자 이상 hex 자동 치환)

### 새 파일
**Backend:** `models/api_request.go`, `database/repository_api_request.go`, `handlers/api_request_ingest.go`, `handlers/api_capture_config.go`, `handlers/path_normalizer.go`, `handlers/mask.go`, `handlers/capture_decision.go`, `middleware/api_request_rate_limiter.go`

**Frontend:** `features/api-requests/` (RequestsTable, RequestFilters, RequestDetailDrawer, RequestsTab, ApiCaptureSettings, useApiRequests hook)

### 설계 결정
- 로그 ingest(`/ingest/logs`)와 요청 ingest(`/ingest/requests`)를 별도 그룹으로 분리 — payload 크기 특성 차이(버스트 방어)
- 비동기 버퍼는 v2로 유보: p95 > 200ms 또는 서비스당 > 200 rps 도달 시 도입

---

## [2026-03-16] 백엔드 통합 테스트 추가

`backend/internal/api/handlers/integration_test.go` 신설.

- In-memory SQLite + 실제 Fiber 라우트/미들웨어 — 모킹 없는 end-to-end 테스트
- `setupTestServer(t)` 헬퍼: DB → Crypto/JWT → Fiber + Hub + Scheduler + CollectorManager + AlertManager → SetupRoutes → t.Cleanup 자동 정리
- **커버리지 (18개 → 이후 30개로 확장):** Auth(8), Service CRUD+검증(4), Host 예약ID(1), Health(1), Notification CRUD(2), Log Ingest API key(3), Alert Rule CRUD(1)

---

## [2026-03-01] 인증 시스템 리팩토링

GitHub OAuth 제거 → **로컬 계정 기반 인증**으로 전환.

- `GET /auth/setup/status` → 최초 실행 여부 확인 (public)
- `POST /auth/setup` → 최초 관리자 계정 생성 (이후 403 차단)
- `POST /auth/login` → bcrypt 검증 + JWT httpOnly 쿠키
- JWT secret / AES-256-GCM 암호화 키 → `app_settings` 테이블에 자동 생성·저장 (migrateV16)
- `users` 테이블 추가 (migrateV18): `id, username, password_hash, role, created_at`
- 보안 헤더 추가, 에러 메시지 sanitization

---

## [2026-02-18] 알림 시스템 동시성 버그 수정

`alerter/` 패키지 race condition 및 구조 개선.

- `SaveState()` race fix: mutex 하에서 스냅샷 후 DB I/O
- `evaluateRule()`: `defer` 대신 명시적 `Unlock` (goroutine 분기 전)
- 재시도 sleep → `select { case <-time.After: case <-ctx.Done(): }` (context-aware)
- `Manager.Shutdown()`: ctx/cancel 필드 추가 → 앱 종료 시 in-flight 재시도 취소
- `Notification.RuleID` 추가 → `notification_history` 테이블에 rule_id 저장
- Frontend: NotificationHistoryTab 필터에 "endpoint" 타입 추가

---

## [2026-02-14] Repository 모노리스 분리

`repository.go` (1,386줄 단일 파일) → **도메인별 파일 12개**로 분리.

```
database/
├── sqlite.go                      # DB 연결, 마이그레이션, Transaction()
├── repository_service.go
├── repository_metric.go
├── repository_log.go
├── repository_incident.go
├── repository_notification.go
├── repository_host.go
├── repository_system_metric.go
├── repository_alert_rule.go
└── repository_api_request.go      # 2026-04-17 추가
```

SQLite 단일 커넥션 데드락 버그도 함께 수정: `rows.Next()` 루프 내부 중첩 쿼리 → rows 닫은 후 별도 루프로 변경.

---

## [2026-02-10] SSH 원격 호스트 모니터링

로컬 호스트 외에 SSH로 연결된 원격 서버 리소스 수집.

- `SSHCollector`: `/proc` 파싱 (stat, meminfo, diskstats, net/dev) + 커넥션 풀링(keep-alive)
- `Host` 모델: SSHUser, SSHPort, SSHAuthType(password/key/key_file), SSHKey, SSHPassword, LastError 필드 추가 (migrateV4)
- `MaskSecrets()`: API 응답에서 SSH 비밀번호/키 자동 마스킹
- `POST /hosts/test-connection`: SSH 연결 사전 테스트
- config: `system.ssh.*` (connectionTimeout, commandTimeout, maxReconnectAttempts, keepAliveInterval)

---

## [2026-02-08~09] 리소스 모니터링 (로컬)

서버 CPU·메모리·디스크·네트워크 실시간 수집 및 시각화.

- `LocalCollector`: gopsutil 기반 수집
- `CollectorManager`: 수집 스케줄링, 버퍼링, WebSocket 브로드캐스트
- Frontend: ResourceGauges (RadialGauge), ResourceTrends (SparklineChart), ProcessTable
- `MonitoringPage`: resourceId URL 파라미터 → useHost(hostId) 훅

---

## [초기] 프로젝트 기반 구축

- **백엔드**: Go (Fiber v2) + SQLite (modernc.org, CGO-free) + WebSocket Hub + Viper 설정
- **프론트엔드**: React 19 + Vite + TypeScript + Tailwind v4, Pretendard Variable 폰트 자체 호스팅
- **인증**: JWT HMAC-SHA256 (7일) + httpOnly 쿠키
- **알림**: Webhook / Slack / 이메일 채널, 규칙 기반 평가
- **로그**: log-agent (Fluent Bit 기반) → `/ingest/logs` API key 수집
- **헬스체크**: HTTP / TCP / ICMP 서비스 모니터링
- **데모 모드**: GitHub Pages 배포용 mock 라우터, VITE_USE_MOCK=true
- **Docker**: 멀티아치(amd64/arm64) 이미지, GitHub Actions CI/CD
