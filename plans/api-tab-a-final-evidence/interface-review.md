# API 요청 탭 A안 점검

2026-12-13. PR [#322](https://github.com/ai-turn/everyup/pull/322)의 구현과 후속 수정을 함께 점검했다. `.claude/skills/interface-review/SKILL.md`와 연결된 일곱 `better-*` 스킬을 읽고 적용했다. React 19·Recharts·Tailwind 4와 `DESIGN.md`의 공용 컴포넌트·토큰을 기준으로 삼았다.

| Field | Value |
| --- | --- |
| Target | branch `api-tab-mockup`, PR #322 |
| Base ref | `origin/main`, `e2d58c94f95179dd98fbfef236e346beafaa3a5a` |
| Head ref | `71688c10` + 후속 작업 트리 수정, 커밋 전 직접 점검 |
| Commits | 기존 1개 커밋, 소스·문서·테스트 20개 파일 수정 및 새 테스트·집계 모듈 3개 |
| Files in scope | 추적 중인 변경 36개 + 새 소스·테스트 3개 |
| Excluded | 기존 `pnpm-lock.yaml` 변경, 생성된 dist·테스트 결과, PNG 바이너리 |
| Surfaces expanded | `ServerAppTab`, `ServerAppPage`, `ServerContainerPage`, `InfraGauges`, `InfraTrends` |

확장한 다섯 소비자는 서버 API 탭·앱·컨테이너의 공용 요청 패널과 Sparkline·ChartCard의 외부 소비자다. ChartCard의 나머지 약 20개 소비자는 기본값이 유지되는 소스만 확인하고 별도 화면 점검은 하지 않았다.

| Domain | Evidence inspected | Result |
| --- | --- | --- |
| Accessibility | 요청·오류 표의 네이티브 버튼, `aria-pressed`, 구간 차트 방향키·Enter, 이름표 링크 포커스·Enter, 공용 포커스 CSS, 이름·제목 e2e | Clear. 스크린 리더 실제 낭독은 Not verified |
| Layout | 1440·1920·390px 장애 화면, 모바일 차트·표·요청 스크롤 캡처, 320px 넘침 및 탭 간격 e2e | Clear |
| Writing | API 지표만 있는 상태 줄, 직접 장애 이름표·툴팁, 필터 칩, 오류·빈 상태·재시도, DESIGN.md 대조 | Clear |
| Typography | 경로 잘림 회귀, 긴 경로의 포커스 툴팁, mono·tabular-nums, `withUnit`의 단위 줄바꿈 방지 | Clear |
| Colors | 8개 테마 대비 검사, 라이트·다크의 렌더링된 장애 이름표 색 합성 계산 | Clear. 이름표 대비 각각 5.23:1·5.20:1 |
| UI | 공용 ChartCard·Button·Tooltip·StatusShape, 오류 선택 밑줄, 라이트·다크의 정렬·간격 | Clear |
| Motion | 두 차트의 `isAnimationActive={false}`, 공용 색 전환·reduced-motion CSS | Clear. 새 이동 애니메이션 없음 |

No actionable interface findings in this change.

삭제된 지표 타일의 `aria-pressed`·outline과 상태 분포 필터의 `role=group`은 없어진 조작에 속한다. 요청·p95는 동시에 보이고, 정확한 오류 묶음과 Endpoint 버튼이 필터를 제공한다. 차트의 `role=group`, 방향키와 라이브 값 읽기는 유지했고 Enter 구간 선택을 더했다. 요청 결과 영역의 이름은 보이는 제목과 함께 `전체 요청`으로 변경했다.

점검 중 수정한 문제는 최근 10분 p95를 버킷 최댓값으로 표시하던 집계, 차트 기간에 따라 바뀌던 비교 기준, 같은 코드의 다른 메시지가 함께 선택되던 필터, 모바일 첫 화면에서 차트가 밀리던 배치, p95 단위가 두 줄로 갈라지던 눈금이다. 오류 표의 OTel 오류가 4xx 건수로 집계되던 문구도 구별했다.

## 검증

- 프런트엔드 `pnpm typecheck`, 변경 파일 ESLint, `node scripts/check-design-rules.mjs`, `node scripts/check-theme-contrast.mjs` 통과.
- `pnpm exec vitest run src/features/api-requests src/services/mockRouter.test.ts src/mocks/demoServers.test.ts`: 27개 통과. 전체 구간 p95·지난주 같은 10분·실패 처리·메시지 키·앱/에이전트 쿼리 직렬화·데모 필터를 검증했다.
- 백엔드 `go test ./internal/api/handlers -run 'TestErrorGroupMessageFilterForDirectAndAgent|TestDirectRequestErrorGroupsAndEndpointSeries|TestDirectRequestEndpointsSummaryAndEndpointFilter' -count=1` 통과. 두 연결의 메시지·빈 메시지와 OTel 오류를 성공 요청과 구별했다.
- demo·e2e-api 빌드 통과. `E2E_DEMO_PORT=4273 E2E_API_PORT=4274 pnpm exec playwright test api-requests.spec.ts servers-tabs-layout.spec.ts api-layouts.spec.ts --workers=4`: 35개 통과. 전체 e2e는 CI에 맡겼다.
- 기간 불변 검증을 추가한 상태 줄 e2e 1개도 통과했다. 1·24·6시간을 바꿀 때 상태 줄은 같은 최근 통계를 유지하며 비교 조회를 다시 만들지 않는다.
- Orca 브라우저 데모에서 같은 `POST /v1/orders · 503`의 `deadline exceeded`는 23건, `connection refused`는 10건으로 각각 단독 선택됐다. 다시 누르면 선택 0개·전체 584건으로 돌아왔다.
- 장애 이름표 hover·포커스에서 `Checkout API 응답 없음 · 시작 시각`을 확인했고 Enter로 `/servers/server_mock_edge_host_01/monitors/uptime_mock_checkout`에 도착했다.
- 390px에서 페이지와 main의 가로 넘침 없음. 단위는 숫자와 같은 줄에 남는다. 모바일은 차트까지 스크롤한 캡처로 p95·오류 표·전체 요청도 직접 확인했다.
- 실제 스크린 리더, 별도 RTL 언어, 실제 수집 서버는 Not verified. 데이터 연결 검증은 로컬 핸들러 테스트와 데모로 제한했다.
- 첫 후속 CI에서 `demoData.test.ts`가 전체 통계와 첫 1,000건만 비교해 실패했다. 지난주 비교 데이터로 전체가 1,000건을 넘는 경우도 모든 페이지를 읽도록 고쳤다. `pnpm exec vitest run src/mocks/demoData.test.ts src/mocks/demoServers.test.ts src/services/mockRouter.test.ts src/features/api-requests`는 32개 통과했다.
- `npx --yes react-doctor@latest --scope changed --base 71688c10bc3b64ddbb146635bc929a0c3f46c71d --blocking warning --no-score --no-supply-chain --no-parallel --verbose --yes`: 16개 변경 파일에서 문제 없음. 커밋 훅의 구형 `--fail-on` 옵션 경고와 실제 진단 결과를 구분했다.
- 두 번째 CI는 e2e 간격 검사에서 모바일 8px 머리 간격을 여전히 `heading`(16px)으로 표시한 메타데이터를 찾았다. 공용 ChartCard에 기본 `label`·`sm` 이상 `heading` 표지를 붙이고 측정기가 반응형 표지를 읽도록 고쳤다. 화면별 예외나 허용 오차를 추가하지 않았고 실제 배치와 스크린샷은 바뀌지 않는다. 수정 후 typecheck·변경 파일 ESLint·demo 빌드와 `playwright test spacing-rhythm.spec.ts --grep 'app requests keeps'`의 1440·390px 두 검사가 통과했다.

## 스크린샷

`http://127.0.0.1:5186/servers/server_mock_edge_host_01/api?app=observed_mock_orders`, 장애 있음. 아래 파일은 이 문서와 같은 디렉터리다.

| 폭 | 라이트 | 다크 |
| --- | --- | --- |
| 1440×1000 | [첫 화면](api-attention-1440-light.png) | [첫 화면](api-attention-1440-dark.png) |
| 1920×1000 | [첫 화면](api-attention-1920-light.png) | [첫 화면](api-attention-1920-dark.png) |
| 390×844, touch | [첫 화면](api-attention-390-light.png) | [첫 화면](api-attention-390-dark.png) |
| 390, 차트·p95 | [차트](api-attention-390-light-chart.png) | [차트](api-attention-390-dark-chart.png) |
| 390, 오류 묶음 | [표](api-attention-390-light-tables.png) | [표](api-attention-390-dark-tables.png) |
| 390, 전체 요청 | [요청](api-attention-390-light-results.png) | [요청](api-attention-390-dark-results.png) |

## Verdict

Approve — 위 coverage에서 확인한 범위. 버전 변경과 공개 데모 배포는 하지 않았다.
