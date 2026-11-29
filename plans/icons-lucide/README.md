# 아이콘 교체: Material → Lucide (2026-11-29)

규칙은 `web/frontend/DESIGN.md` §4.1 "아이콘"에 있다. 이 문서는 교체할 때의 대응표와 전후 스크린샷이다.

## 스크린샷

`screenshots/<화면>-<light|dark>-<desktop|mobile>.webp`: 왼쪽이 변경 전(main, Material), 오른쪽이 변경 후(Lucide)다. 데스크톱 1440×900, 모바일 390×844(2배율로 찍어 1배로 줄임). 두 빌드 모두 Pretendard 글꼴(#191 이후)이라 아이콘만 다르다.

| 화면 | 경로 |
|---|---|
| 개요 | `overview-*` |
| 서버 목록 | `servers-*` |
| 서버 상세 | `server-detail-*` |
| 알림(규칙) | `alerts-*` |
| 알림 채널 | `alerts-channels-*` |
| 환경 설정 | `settings-*` |
| 로그인 | `login-*` |

## 선 굵기

16px에서 1.5와 1.75를 비교했다. 1.5는 1배율 화면에서 실제 선이 1px이라 흐린 색(`text-text-muted`) 아이콘이 번져 다크 테마에서 잘 보이지 않았다. 1.75를 쓴다.

## 대응표

"뺌"은 그 자리에서 아이콘을 지웠다는 뜻이다(글자가 이미 말하는 장식). 같은 Material 이름이라도 다른 자리에서는 남아 있다.

| Material | Lucide | 처리 |
|---|---|---|
| `close` | `X` | 유지 |
| `add` | `Plus` | 유지 |
| `add_circle` | `CirclePlus` | 유지(빈 상태) |
| `delete_outline` | `Trash2` | 유지 |
| `edit` | `Pencil` | 유지 |
| `send` | `Send` | 유지 |
| `search` | `Search` | 유지 |
| `search_off` | `SearchX` | 유지(빈 상태) |
| `refresh`, `autorenew` | `RefreshCw` | 유지 |
| `sync`, `progress_activity` (회전) | `LoaderCircle` | 유지 |
| `sync_problem` | `RefreshCwOff` | 유지 |
| `notifications` | `Bell` | 유지. 알림 폼 패널 제목·모바일 알림 탭에서는 뺌 |
| `notifications_off` | `BellOff` | 유지 |
| `error`, `error_outline` | `CircleAlert` | 유지 |
| `priority_high` | (글자 `!`) | 설정 단계 원 안의 표시 |
| `warning` | `TriangleAlert` | 유지. 개요 요약 띠 칸 제목에서는 뺌 |
| `info` | `Info` | 유지 |
| `help`, `help_outline` | `CircleHelp` | 유지 |
| `check` | `Check` | 유지 |
| `check_circle` | `CircleCheck` | 유지 |
| `lightbulb` | `Lightbulb` | 유지 |
| `lock` | `Lock` | 유지 |
| `key` | `KeyRound` | 유지 |
| `verified_user`, `policy` | `ShieldCheck` | 유지 |
| `block` | `Ban` | 유지 |
| `chevron_left` / `chevron_right` | `ChevronLeft` / `ChevronRight` | 유지 |
| `expand_more` / `expand_less` | `ChevronDown` / `ChevronUp` | 유지 |
| `arrow_back` / `arrow_forward` | `ArrowLeft` / `ArrowRight` | 유지 |
| `open_in_new` | `ExternalLink` | 유지 |
| `more_vert` | `EllipsisVertical` | 유지 |
| `apps` (모바일 더보기) | `Ellipsis` | 유지 |
| `dashboard` | `LayoutDashboard` | 유지 |
| `home` | `House` | 유지 |
| `settings` | `Settings` | 유지 |
| `tune` | `SlidersHorizontal` | 유지 |
| `filter_alt` | `Funnel` | 유지 |
| `view_list` / `grid_view` | `List` / `LayoutGrid` | 유지 |
| `download` | `Download` | 유지 |
| `push_pin` | `Pin` | 유지 |
| `play_arrow` / `pause` | `Play` / `Pause` | 유지 |
| `wifi_off` | `WifiOff` | 유지 |
| `inbox` | `Inbox` | 유지 |
| `timer` | `Timer` | 유지 |
| `terminal` | `Terminal` | 유지 |
| `content_copy` | `Copy` | 유지 |
| `dns` (서버) | `Server` | 유지. 개요 요약 띠에서는 뺌 |
| `deployed_code`, `inventory_2` (컨테이너) | `Container` | 유지 |
| `hub` (직접 연결 앱) | `AppWindow` | 유지 |
| `monitor_heart` (업타임) | `Activity` | 유지. 개요 요약 띠에서는 뺌 |
| `article` (로그) | `ScrollText` | 유지. 개요 요약 띠·트레이스 패널 절 제목에서는 뺌 |
| `http`, `api`, `speed` (API 요청) | `Globe` | 유지. 트레이스 패널 절 제목(`api`)에서는 뺌 |
| `monitoring`, `show_chart` (메트릭) | `ChartLine` | 유지 |
| `memory` (인프라) | `Cpu` | 유지 |
| `timeline` (트레이스) | `ChartGantt` | 유지. 트레이스 패널 제목 옆에서는 뺌 |
| `integration_instructions` | `CodeXml` | 유지 |
| `sensors` | `Radar` | 유지(개요 빈 상태). Docker 설치 안내 카드에서는 뺌 |
| `rule` | `ListChecks` | 유지. 폼 패널 제목·모바일 탭·설치 안내 카드에서는 뺌 |
| `history` | `History` | 유지. 모바일 탭에서는 뺌 |
| `account_tree`, `list_alt`, `data_object` | — | 뺌(트레이스 패널 절 제목 장식) |
| `backup` | — | 뺌(설치 안내 카드 장식) |
| `sentiment_dissatisfied` | — | 뺌(404 장식) |
| `IconHealthCheck` (자체 SVG, 로그인 로고) | `Activity` | 교체, `SidebarIcons.tsx` 삭제 |
| Telegram·Discord·Slack (자체 SVG) | — | 유지(Lucide에 브랜드 로고가 없다), 기본 16px로 맞춤 |
