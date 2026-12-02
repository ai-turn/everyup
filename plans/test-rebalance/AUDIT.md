# 테스트 피라미드 재조정: 1단계 감사

작성 2026-12-02, 기준 커밋 `70b13897`(main). 러너 나누기 PR #222가 머지된 뒤(`37b1d1a5`) 기준 수치와 CI 시간을 다시 쟀다. 2단계 진행은 맨 아래 "진행"에 적는다.

## 현재 상태

| 계층 | 개수 | 측정 |
| --- | --- | --- |
| Playwright e2e | **636개** / 72개 spec(#222 뒤, status-pages에 1개 추가) | `pnpm exec playwright test --list` |
| Vitest | **105개** / 12개 파일 | `pnpm test` |
| Go | **330개** `func Test*` / web+agent | `grep` |
| CI e2e 시간 | #222 전: **약 10분**(러너 1대). #222 뒤: 러너 4대, 샤드별 테스트 스텝 **1분 38초~2분 13초**(합계 약 7분 26초), e2e 잡 벽시계 약 2분 41초 | #222 전 run 46669169862, #222 뒤 main run 46788991175 |

e2e는 Go 백엔드를 한 번도 호출하지 않는다. 데모 빌드는 `mockRouter`가 응답하고, 그 밖의 spec은 `page.route`로 API를 가로챈다.
그래서 e2e에서 Go로 내려갈 단언은 사실상 없다. `demo-servers`의 "server writes follow the backend rules"가 검사하는 규칙(이름 중복, 인프라 하나, 합치기)은
Go가 이미 `servers_test.go`·`server_targets_test.go`(`TestServerMergeConflicts` 등)에서 검사하며, e2e 쪽은 **데모 mock이 그 규칙을 흉내 내는지**를 본다. 그래서 목적지는 Vitest다.

Vitest는 node 환경이며 jsdom이나 testing-library가 없다. 따라서 옮길 수 있는 대상은 **순수 함수**뿐이다. 컴포넌트 안에 묻힌 계산은 `.ts` 모듈로 빼낸 뒤에 옮긴다.

## 적용한 규칙

- **KEEP**: 사용자가 실제로 거치는 흐름(서버 추가와 설치, 알림 규칙·채널과 테스트 전송, 업타임 추가·상세, heartbeat, 점검 시간, 상태 페이지, 테마, 로그인), 그리고 여러 부분이 맞물려야만 드러나는 화면 전체 검사(가로 넘침, 요청 경합, 레이아웃·포커스 순서, 대비, 접근성 기본)는 e2e에 남긴다.
- **MOVE**: 계산, 형식, 검증, 매핑, 정렬·필터 규칙, 문구 변형, API payload 모양을 단언하면서 브라우저 조작이 없어도 되는 테스트는 Vitest로 옮긴다. 대체 테스트가 머지된 뒤에 e2e를 지운다.
- **MERGE**: 같은 화면에서 같은 단언을 하는 테스트, 또는 MOVE된 단위 테스트가 이미 다루는 내용을 다시 확인하는 테스트를 합치거나 지운다. 화면만 바꿔 같은 공용 동작을 반복하는 표(뷰포트 × 화면)는 뷰포트마다 한 테스트 안에서 화면을 도는 방식으로 합친다.
- KEEP으로 남긴 테스트에도 계산 단언이 섞여 있으면 그 단언은 단위 테스트로 옮기고, e2e에는 화면에 나타나는지만 남긴다(아래 표에서 "trim"으로 표시).

## 요약

| 판정 | 개수 | 비고 |
| --- | --- | --- |
| KEEP | **520** | 그중 no-overflow 102, spacing-rhythm 28, 대비 8, uptime-responsive 7, 인라인 체크 레이아웃 6은 가드라서 건드리지 않는다 |
| MOVE | **74** | 23개는 이미 `page`를 쓰지 않는 순수 함수 테스트(파일 확장자만 바꾸면 된다), 51개는 브라우저 테스트에서 함수를 추출해 옮긴다 |
| MERGE/DELETE | **41** | 중복 21, 뷰포트 × 화면 표 합치기 20 |

## spec별 판정

표기: K=KEEP, M=MOVE, G=MERGE/DELETE. 대상 열은 MOVE가 향하는 단위 테스트 모듈이다.

| spec | 수 | K | M | G | 대상 | 판정과 이유 |
| --- | --- | --- | --- | --- | --- | --- |
| alerts-channel-types | 3 | 3 | | | | 핵심 흐름(채널 추가, 테스트 전송과 추가가 같은 config를 보낸다). trim: URL·토픽·평문 비밀번호 검증 문구는 `channelSchema.test.ts`가 이미 검사하므로 e2e에서는 인라인 오류 하나만 본다 |
| alerts-rules-race | 2 | 2 | | | | 요청 경합 가드 |
| api-layouts | 1 | 1 | | | | 반응형·테마 레이아웃 가드 |
| api-requests | 12 | 11 | 1 | | `features/api-requests` 새 모듈 | M: "limited statistics do not display a partial period"(잘린 통계를 판정하는 규칙). 나머지는 실패·재시도, 키보드 조작, 새로고침 뒤 상태 유지, 늦은 응답 경합, 좁은 화면 검사라서 남긴다 |
| connection-setup | 9 | 7 | 2 | | `connectionAddress.test.ts`, `connectCopy.test.ts` | M: "connection URLs resolve…"(이미 순수 함수), "every connection dialog states its scope"(대화 상자별 문구 변형) |
| cross-screen-design | 14 | 12 | 1 | 1 | `alertTarget.test.ts` | M: 알림 대상 선택기의 묶음·정렬(`localeCompare('ko')`). G: "palette finds monitors and apps"는 navigation의 팔레트 테스트로 합친다. times(로캘 무시)는 화면 전체 검사라 남긴다 |
| demo-data | 3 | 1 | 2 | | `mocks/demoData.test.ts` | M: 텔레메트리·모니터 일관성 2개(이미 순수 함수, `mockRouter`만 호출). "visitor can explore"는 데모 흐름이라 남긴다 |
| demo-servers | 9 | 0 | 9 | | `mocks/demoServers.test.ts` | M: 9개 모두 `mockRouter`·`buildServerRows`만 호출한다. `inScenario`의 `window` 흉내는 node에서도 그대로 동작한다 |
| demo | 9 | 9 | | | | 공개 데모 스모크(로그인 없이 진입, 모바일 하단 내비, 시나리오) |
| docker-server | 6 | 6 | | | | Docker 서버 흐름 |
| feedback-states | 6 | 4 | 2 | | `utils/errors.test.ts`, 탭 제목 함수 추출 | M: "error messages never show raw text"(이미 순수 함수), "without outages the title is the location only"(제목 형식 변형). 다른 탭 제목 테스트 하나는 여러 화면을 도는 검사라 남긴다 |
| first-visit-fixes | 16 | 13 | 2 | 1 | `mocks/demoData.test.ts` | M: 데모 장애·트레이스 연결 2개(이미 순수 함수). G: 중첩 트레이스 버튼 Enter/Space 두 테스트를 하나로 합친다. 테마 8종 대비 검사는 가드라 남긴다 |
| grid-navigation | 11 | 5 | | 6 | | G: 행 여백 클릭 8개(화면 4 × 뷰포트 2)를 뷰포트마다 한 테스트로 합친다(8→2). 보조키·가운데 클릭·드래그 선택은 남긴다 |
| infrastructure | 2 | 1 | | 1 | | G: "host that has not sent metrics yet"는 servers-infrastructure의 "has not received yet"과 같은 화면·같은 단언이다 |
| legacy-routes | 31 | 19 | 7 | 5 | `serverPaths.test.ts`(`legacyAppPath`, 새 `legacyAgentPath`) | M: 옛 서버 탭 api/metrics 2개, "old api tab keeps traces view", `agents/:id/{infrastructure,logs,api,services}` 4개(쿼리·해시·탭 매핑). G: 옛 메뉴 주소 5개를 한 테스트로 합친다(5→1). "old group address… without hiding servers"는 servers-list의 같은 단언과 중복이다. 대상 조회, 404·재시도, `replace` 이동은 라우터와 데이터가 맞물려야 하므로 남긴다 |
| list-screens | 5 | 3 | 1 | 1 | 칩 개수 함수 추출 | M: 알림 이력 상태 칩 개수 규칙. G: "alert rules on mobile use the same type chips"(데스크톱 테스트와 같은 단언, 모바일 레이아웃은 no-overflow가 지킨다) |
| list-views | 14 | 6 | | 8 | | G: "defaults to grid and retains…" 10개(화면 5 × 뷰포트 2)를 뷰포트마다 한 테스트로 합친다(10→2). 한글 IME 입력은 실제 브라우저가 필요하므로 남긴다 |
| logs-states | 3 | 3 | | | | 실패와 빈 상태 구분, 키보드 조작 |
| logs | 1 | 1 | | | | 로그 흐름 |
| maintenance | 2 | 2 | | | | 핵심 흐름. trim: 주간 반복의 다음 실행 계산은 `maintenance.test.ts`에 둔다 |
| metric-series | 5 | 0 | 5 | | `metricSeries.test.ts` | M: 5개 모두 `buildMetricSeries`·`metricRates`만 호출한다(이미 순수 함수) |
| metrics-detail | 6 | 5 | 1 | | `metricSeries.test.ts` | M: "full attribute names retain separate chart lines and per-series statistics"(metric-series와 겹치는 식별 규칙 + 계열별 통계) |
| metrics-explorer | 4 | 4 | | | | URL 상태 유지, 조회 범위(12개), 작은 화면·키보드 |
| metrics-health | 4 | 2 | 1 | 1 | `useMetricHealth`에서 판정 함수 추출 | M: "a new receipt does not disguise an old measurement"(건강 판정). G: "lists the app with a flagged metric first"는 servers-apps의 "worst first"와 같은 화면·같은 단언이다(정렬 규칙은 단위 테스트로 간다) |
| metrics | 7 | 6 | 1 | | `chartTheme.test.ts` | M: 단위 환산과 눈금(이미 순수 함수) |
| navigation | 11 | 11 | | | | 사이드바·모바일 내비·팔레트. 다른 spec의 팔레트 테스트 2개를 여기로 합친다 |
| no-overflow | 102 | 102 | | | | **가드**, 건드리지 않는다 |
| overview-focus | 4 | 4 | | | | 포커스 가시성 가드 |
| overview-timeline | 5 | 5 | | | | 실패·재시도·이전 데이터 표시 |
| server-add-panel | 7 | 7 | | | | 핵심 흐름(서버 추가 + 설치) |
| server-docker-install | 4 | 4 | | | | 핵심 흐름 |
| server-docker-join | 2 | 0 | 2 | | `serverStatus.test.ts` | M: `buildServerRows` 결합 규칙(이미 순수 함수) |
| server-same-host | 4 | 4 | | | | 합치기 흐름 |
| servers-apps | 11 | 11 | | | | 앱 흐름. trim: "worst first" 정렬 규칙은 단위 테스트로 옮긴다 |
| servers-cross | 8 | 7 | | 1 | | G: "the command palette finds servers"는 navigation의 팔레트 테스트와 중복이다 |
| servers-detail | 14 | 13 | 1 | | `serverStatus.test.ts` | M: "capabilities without targets read as not connected yet"(`capabilityLabel` 문구) |
| servers-infrastructure | 10 | 7 | 3 | | `serverStatus.test.ts` | M: "status line gives the usage and its threshold"(원인 문구), 수집 상태 3개 중 2개(stopped·deactivated, 문구 변형). "not received yet"은 화면 대표로 남긴다 |
| servers-list | 11 | 8 | 1 | 2 | `serverStatus.test.ts` | M: "Docker host metrics belong to the Docker server"(결합 규칙). G: "server name opens the server address"(다른 테스트 수십 개가 같은 링크를 누른다), "connection filter splits Docker…"("status summary and connection filter narrow"와 같은 단언) |
| servers-logs | 10 | 10 | | | | 로그 앱 흐름 |
| servers-manage | 8 | 7 | 1 | | 합치기 후보 판정 함수 추출 | M: "a server with infrastructure cannot take another one"(후보 규칙). "only one … can be chosen"은 UI 선택 동작이라 남긴다 |
| servers-refresh | 28 | 24 | 1 | 3 | `serverStatus.test.ts` | M: "failing monitor could not be checked is not called healthy"(상태 합산). G: "tab row stays put at 1440px"(servers-tabs-layout과 중복), "no horizontal scroll at 320px…"(servers-tabs-layout의 320px 검사와 중복), "choosing the selected tab again"(servers-detail "reselecting a tab"과 중복). 나머지는 폴링·경합·이전 데이터 표시라 남긴다 |
| servers-status | 6 | 2 | 4 | | `serverStatus.test.ts` | M: 정상과 일시정지 우선순위, 앱 기반 기능 문구, 임계값 초과 시 확인 필요와 원인, 메트릭 이름 검색. 남기는 것: 장애마다 배너, 320px 필터 |
| servers-tabs-layout | 22 | 20 | 1 | 1 | 이동 문구 함수 | M: "moving an app with several signals says all of its data moves"(문구 변형). G: "the server log list calls its targets apps"(servers-logs가 같은 화면을 매번 확인한다) |
| servers-uptime | 19 | 19 | | | | 모니터 흐름과 경합 |
| spacing-rhythm | 28 | 28 | | | | **가드** |
| status-pages | 5 | 5 | | | | 핵심 흐름(편집 + 공개 페이지) |
| tabs | 2 | 2 | | | | 키보드 순서 |
| target-detail | 3 | 3 | | | | 화면 사이 일관성 |
| theme | 4 | 4 | | | | 핵심 흐름(테마 전환) |
| tooltips | 5 | 5 | | | | 실제 브라우저 상호작용(top layer, Escape) |
| uptime-alerts | 2 | 1 | 1 | | `useAlertThresholds`에서 필터 함수 추출 | M: 직접 연결 대상의 임계값 필터. Docker 대상(인코딩된 키 + 규칙 탭으로 넘기는 링크)은 남긴다 |
| uptime-bulk-filter | 3 | 3 | | | | 일괄 작업 흐름 |
| uptime-checks | 6 | 4 | 2 | | 임계값 필터(위와 같음), `utils/errors.test.ts` | M: "certificate days left turn to the warning color at the enabled rule threshold"(규칙 선택), "a private address refused by the server says how to allow it"(오류 코드 → 문구) |
| uptime-create | 6 | 4 | 2 | | `monitorInput.test.ts` | M: [06] 잘못된 입력 3개 중 2개(`not-a-url`, `ftp://`). 이름 빈칸 하나는 포커스·aria-invalid 연결을 보는 대표로 남긴다 |
| uptime-detail-actions | 3 | 3 | | | | 일시정지·삭제 흐름과 경합 |
| uptime-detail-data | 8 | 5 | | 3 | | G: 구역 하나의 독립 실패 4개를 한 테스트로 합친다(4→1) |
| uptime-detail-extras | 7 | 4 | 2 | 1 | `incidentFormat.test.ts`, `uptimeBuckets.test.ts` | M: 장애 지속 시간 형식, 버킷 요약(가중 평균). G: "6H switches the response chart to server buckets"는 uptime-response의 기간 테스트와 중복이다 |
| uptime-docker-list | 4 | 2 | 2 | | `uptimeState.test.ts`, `uptimeKpis.test.ts` | M: 상태 다섯 가지의 표시 라벨, 24시간 업타임·응답 형식(0%는 데이터 없음이 아니다) |
| uptime-docker | 10 | 3 | 5 | 2 | `uptimeState.test.ts`, `uptimeKpis.test.ts` | M: 정상이 아닌 상태 3개(uptime-docker-list와도 중복), 체크 가중 합계, 일별 가중과 이벤트 이름. G: 데이터 소스별 실패 3개를 하나로 합친다(3→1) |
| uptime-edit | 2 | 2 | | | | 핵심 흐름(숨긴 설정 보존) |
| uptime-heartbeat | 2 | 2 | | | | 핵심 흐름 |
| uptime-history | 3 | 1 | 2 | | 90일 띠 함수 추출 | M: America/New_York DST(날짜 계산을 시간대 인자로 검사), 기록 없음의 '-' 표시. Asia/Seoul 하나는 키보드·hover 캡션 대표로 남긴다 |
| uptime-keyboard | 3 | 3 | | | | 포커스 가두기 가드 |
| uptime-list-actions | 4 | 2 | | 2 | | G: 성공과 실패 변형을 뷰마다 한 테스트로 합친다(4→2) |
| uptime-navigation | 8 | 4 | 3 | 1 | `serverPaths.test.ts` | M: Docker 키 4개 중 3개(인코딩 규칙). `svc%2Fraw`는 깊은 새로고침 대표로 남긴다. G: "returning from a detail to the list keeps the search"는 uptime-views에 카드 보기까지 보는 상위 테스트가 있다 |
| uptime-response | 8 | 8 | | | | 차트 렌더링·hover·키보드. trim: 가중 평균·실패 수는 단위 테스트로 옮기고 e2e는 화면에 나타나는지만 본다 |
| uptime-responsive | 7 | 7 | | | | **가드** |
| uptime-search | 5 | 2 | 3 | | 검색 판정 함수 추출 | M: [02] 대소문자·공백, [03] HTTP 주소, [03] TCP 호스트·포트. 남기는 것: 결과 없음 복구와 로드 실패 구분, 빈 목록 안내 |
| uptime-status | 4 | 4 | | | | 실패·빈 상태·이전 데이터 |
| uptime-views | 3 | 3 | | | | 보기 전환 상태 유지 |
| uptime-workspace | 18 | 14 | 3 | 1 | `uptimeState.test.ts` | M: 인라인 이력의 대기·확인 불가·일시정지 3개(상태 매핑). G: "returning from a detail opened from the list keeps the search"(uptime-views와 중복). 인라인 체크 레이아웃 6개는 가드라 남긴다 |
| uptime | 1 | 1 | | | | 데모 데이터 응답 차트 스모크 |
| **합계** | **635** | **520** | **74** | **41** | | |

## 판정 근거가 애매했던 것: 로직처럼 보이지만 남긴 테스트

- **times / with an English browser**(로캘 무시): 형식 함수 자체는 단위 테스트로 검사할 수 있지만, 이 테스트가 지키는 것은 "화면의 모든 시각이 형식 함수를 거친다"는 사실이다. 그것은 화면 전체를 봐야만 확인된다.
- **uptime-response 8개**: 가중 계산은 단위 테스트로 옮기지만, 빈 구간에서 선이 끊기는지, 장애 음영, hover 툴팁은 recharts가 그린 결과다.
- **legacy-routes 19개**: 매핑은 단위 테스트로 옮기지만, 대상을 조회한 뒤 `replace`로 이동하는 동작과 404·재시도는 라우터와 API가 맞물린다.
- **feedback-states의 탭 제목 하나, uptime-create의 빈 이름 하나, uptime-history Seoul, uptime-navigation `svc%2Fraw`**: 규칙의 변형은 단위 테스트로 옮기고, 화면 연결(포커스, aria, 깊은 새로고침)을 보는 대표 하나만 남긴다.
- **테마 8종 대비(first-visit-fixes)**: `check-theme-contrast.mjs`가 토큰을 검사하지만, e2e는 렌더된 폼과 데모의 실제 색 조합을 본다. 규칙상 가드는 약하게 만들지 않는다.

## 예상 결과

| 항목 | 이전 | 이후(예상) |
| --- | --- | --- |
| e2e | 636 | **약 520**(−115, 그중 브라우저 테스트는 −92) |
| Vitest | 105 | **약 180**(순수 함수 23개는 1:1로 옮기고, 브라우저 51개에서 함수를 추출해 약 50개를 새로 만든다) |
| Go | 330 | 330(e2e가 백엔드를 호출하지 않으므로 변화 없음) |
| CI e2e 시간 | 러너 4대, 샤드 테스트 스텝 합계 약 7분 26초 | 합계 약 6분 20초(−15%). 줄어드는 92개가 브라우저 테스트 약 613개 중 15%이기 때문이다. 벽시계는 샤드당 약 1분 25초~1분 55초로 예상한다 |

시간 절감은 크지 않다. e2e 시간의 대부분은 KEEP 가드(no-overflow 102, spacing-rhythm 28 등)가 차지하고, 이 가드는 줄이지 않기 때문이다. 이번 작업으로 얻는 것은 주로 **실패 위치**다. 계산이 깨지면 브라우저 타임아웃이 아니라 단위 테스트가 0.5초 안에 실패한다.

## 2단계 PR 계획(샤딩 PR이 main에 들어간 뒤)

1. **순수 함수 spec 이동**(23개): metric-series, demo-servers, demo-data·first-visit의 순수 함수 테스트, server-docker-join, connection URL, error 문구, metric 단위. 파일을 `src/` 옆 `*.test.ts`로 옮긴다.
2. **업타임**: uptime-search·create·history·docker·docker-list·detail-extras·workspace·navigation·alerts·checks. `uptimeState`·`uptimeKpis`·`uptimeBuckets`·`monitorInput`에 테스트를 더하고, 검색 판정과 90일 띠 함수를 추출한다. 합치기(detail-data, list-actions, docker 소스 실패)도 여기서 한다.
3. **서버**: servers-status·infrastructure·list·detail·refresh·manage·tabs-layout, legacy-routes. `serverStatus.test.ts`를 새로 만들고, `legacyAgentPath`를 추출한다.
4. **목록·공통**: grid-navigation·list-views 표 합치기, list-screens, 팔레트 합치기, cross-screen, metrics-health·detail, api-requests, feedback-states 탭 제목. README의 "단위 테스트 vs e2e" 안내를 갱신한다.

옮기는 단언마다 원래 함수를 일부러 망가뜨려 새 테스트가 실패하는지 확인한다. e2e는 대체 테스트가 머지된 PR 안에서만 지운다.

## 진행(2단계)

#222 머지 뒤 감사에서 바꾼 판정:

- **uptime-docker "정상이 아닌 상태" 3개**: MOVE → DELETE. 판정 규칙은 이미 `operationalStatus.test.ts`의 `dockerUptimeState`가 검사하고, 다섯 상태의 화면 라벨은 uptime-docker-list가 한 화면에서 본다. 그래서 uptime-docker-list의 상태 라벨 테스트는 MOVE가 아니라 KEEP이다.
- **uptime-navigation Docker 키 4개**: MOVE 3 → KEEP. 키는 `encodeURIComponent` 그대로라 단위 테스트로 지킬 규칙이 없고, 실제로 지키는 것은 라우터가 `%25`·`%2F`를 두 번 풀지 않는지와 깊은 새로고침이다. 그것은 브라우저에서만 보인다.
- **매개변수로 도는 독립 실패 테스트(uptime-detail-data 구역 4개, uptime-docker 데이터 소스 3개)**: MERGE → KEEP. 같은 단언의 반복이 아니라 구역마다 다른 실패 경로이고, 한 테스트로 합치면 어느 구역이 깨졌는지 보이지 않는다. 줄어드는 시간도 브라우저 컨텍스트 몇 개뿐이다.
- **uptime-list-actions**: 성공·실패 4개 → 실패 2개. 실패 경우가 실패 뒤 다시 보내 성공하는 흐름까지 지나므로 성공 경우를 포함한다.
- **uptime-history "zero history"**, **uptime-detail-extras "outage history lists the monitor episodes"**: MOVE → KEEP. 30일 업타임 칸의 '-'는 요약의 체크 수를 보고 정하는 화면 배선이고, 진행 중 장애 행은 다른 e2e가 보지 않는다. 지속 시간 형식 자체는 이미 `incidentFormat.test.ts`가 본다.
- **uptime-workspace "returning from a detail opened from the list keeps the search"**: MERGE → KEEP. 처리되지 않은 요청이 없는지(`state.unhandled`)를 보는 유일한 테스트다. 대신 uptime-navigation의 같은 이름 테스트(이것의 부분 집합)를 지운다.
- **uptime-checks "a private address refused by the server"**: MOVE → KEEP. 문구는 `errors`가 정하지만 이 테스트가 보는 것은 오류가 URL 칸 아래로 가고 포커스·`aria-describedby`로 연결되는지다.
- **uptime-docker "daily totals … event timeline"**: MOVE → trim. 가중 계산은 `dockerUptimeFigures` 단위 테스트로 옮기고, e2e에는 이벤트 타임라인 이름만 남긴다(타임라인을 보는 e2e가 이것뿐이다).

서버 영역에서 바꾼 판정:

- **servers-refresh "failing monitor could not be checked"**: MOVE → KEEP. 판정(`stale`이면 대기, `업타임 확인 불가`)은 `buildServerRows` 단위 테스트에 더했지만, e2e가 지키는 것은 다시 불러오기가 실패한 순간 목록과 머리말이 같은 판정을 하는 흐름이다(이전 데이터 표시 가드).
- **servers-refresh "tab row stays put at 1440px"·"no horizontal scroll at 320px"**: MERGE → KEEP. 감사에서 servers-tabs-layout과 겹친다고 봤지만, 탭 줄 위치 검사는 servers-refresh에만 있고 320px 검사는 데이터(가로챈 API와 데모)가 달라 가로 넘침 가드를 줄이지 않는다.
- **servers-refresh "choosing the selected tab again"**: MERGE 대상을 바꿨다. 이것은 검색어와 보기까지 지우는지 보므로, 부분 집합인 servers-detail "reselecting a tab"을 지운다.
- **servers-detail "capabilities without targets"**, **servers-list "connection filter splits Docker"**, **servers-tabs-layout "the server log list calls its targets apps"**: KEEP. 앞의 둘은 연결 버튼 → 탭 이동 → 대화 상자 → 새로고침, 필터 → 주소 → 해제의 흐름이고, 셋째는 연결 해제 대화 상자의 문구를 보는 유일한 테스트다.
- **infrastructure "a host that has not sent metrics yet"**: servers-infrastructure의 "connecting infrastructure to an empty server"와 같은 연결 흐름이라 지운다(감사의 MERGE 그대로).

| PR | 내용 | e2e | Vitest | 상태 |
| --- | --- | --- | --- | --- |
| 1 | 순수 함수 spec 23개를 Vitest로 | 636 → 613 | 105 → 128 | #226 머지 |
| 2 | 업타임: 함수 추출(`monitorDraft`·`historyDays`·`responseSlots`·`dockerUptimeFigures`·`checkHistoryNote`·`matchesMonitorSearch`·`thresholdRules`)과 e2e 20개 정리 | 613 → 593 | 128 → 166 | #227 머지 |
| 3 | 서버: `buildServerRows` 판정·원인·정렬, `infrastructurePanelStatus`, `matchServerTargets`·`mergeRules`(추출), `legacyAgentPath`(추출)·`legacyAppPath`, `signalList` 단위 테스트와 e2e 23개 정리 | 593 → 570 | 166 → 184 | #229 머지 |
| 4 | 목록·공통: grid-navigation(8→2)·list-views(10→2) 표를 뷰포트마다 한 테스트로, list-screens 모바일 중복, 트레이스 버튼 Enter·Space 합치기. README(ko/en) 안내 갱신 | 570 → 554 | 184 | 진행 중 |

목록·공통 영역에서 바꾼 판정: 팔레트 테스트 3개(서버, 모니터·앱, 옛 메뉴)는 서로 다른 검색 출처를 보므로 합치지 않았다. 알림 대상 선택기의 묶음, 탭 제목, 잘린 통계 안내, 메트릭 계열별 통계, 메트릭 상태의 "측정 지연"은 감사에서 MOVE로 봤지만, 남은 로직이 한 줄(정렬 비교, `join`)이거나 화면 배선(공용 Select의 optgroup, 응답 플래그 → 안내, recharts 선 개수)이라 e2e에 남겼다.

## 결과

| 항목 | 이전(#222 뒤) | 이후 |
| --- | --- | --- |
| e2e | 636 | **554**(−82) |
| Vitest | 105 | **184**(+79) |
| Go | 330 | 330(e2e가 백엔드를 부르지 않아 옮길 단언이 없었다) |
| CI e2e 샤드 테스트 스텝 | 98~133초(합계 446초, main run 46788991175) | 106~131초(합계 472초, #229 run 46792023204, e2e 570개) |

감사에서 예상한 520개보다 34개 많이 남았다. 위 "진행"에 적은 대로 독립 실패 경로, 라우터 디코딩, 다시 불러오기 실패 흐름, 가로 넘침 가드, 연결 흐름은 겉보기에 로직이어도 브라우저에서만 깨지는 것이라 남겼다.

CI 시간은 측정 가능하게 줄지 않았다. 같은 코드에서도 샤드 시간이 82~160초로 흔들리고(#226·#227 run), 줄인 테스트는 대부분 1초 안팎의 짧은 테스트이며, 합친 표 테스트는 하나가 길어졌기 때문이다. 감사에서 적은 대로 이번 작업으로 얻은 것은 시간이 아니라 실패 위치다: 계산·문구·매핑이 깨지면 이제 브라우저 타임아웃이 아니라 Vitest가 1초 안에 그 함수 이름으로 실패한다.
