---
version: alpha
name: EveryUp
description: 개발자용 모니터링 대시보드. 테마 8종(라이트·다크·Catppuccin Latte·Catppuccin Mocha·Dracula·Tokyo Night·Gruvbox Dark·Solarized Light)이 같은 의미 토큰을 쓴다. 면은 바탕·카드·올라온 면·떠 있는 면의 네 단이고, 강조색은 주 버튼·켜진 컨트롤·포커스·차트의 첫 선에만, 빨강·노랑·초록은 상태에만 싣는다.
colors:
  bg: "#ffffff"
  bg-subtle: "#f7f7f8"
  surface: "#ffffff"
  surface-hover: "#f1f1f3"
  border: "#e4e4e7"
  border-strong: "#d4d4d8"
  control-border: "#8a8a94"
  text: "#18181b"
  text-muted: "#4f4f58"
  text-faint: "#6a6a74"
  accent: "#1f5ce4"
  accent-text: "#ffffff"
  focus: "#1f5ce4"
  crit: "#cf3a3a"
  crit-text: "#bd2d2e"
  attn: "#a06e14"
  attn-text: "#855900"
  ok: "#1f8f5a"
  ok-text: "#137548"
  wait: "#70707a"
  fill-neutral: "#6a6a74"
  chart-1: "#1f5ce4"
  chart-2: "#1f8f5a"
  chart-3: "#a06e14"
  chart-4: "#6a6a74"
  chart-5: "#1d7fa3"
  uptime-ok: "#1f8f5a"
  uptime-fail: "#cf3a3a"
  uptime-no-data: "#dfdfe3"
typography:
  page-title:
    fontFamily: "Pretendard Variable"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 36px
  section-title:
    fontFamily: "Pretendard Variable"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  card-title:
    fontFamily: "Pretendard Variable"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
  body:
    fontFamily: "Pretendard Variable"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  label:
    fontFamily: "Pretendard Variable"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
  control:
    fontFamily: "Pretendard Variable"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  label-sm:
    fontFamily: "Pretendard Variable"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  caption:
    fontFamily: "Pretendard Variable"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  caption-stack:
    fontFamily: "Pretendard Variable"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
  kpi:
    fontFamily: "Pretendard Variable"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 36px
  stat:
    fontFamily: "Pretendard Variable"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 28px
  code:
    fontFamily: "Geist Mono Variable"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
rounded:
  xs: 2px
  sm: 4px
  md: 6px
  lg: 8px
  control: 10px
  card: 16px
  full: 9999px
spacing:
  intra: 4px
  label: 8px
  heading: 16px
  item: 20px
  group: 24px
  section: 32px
  pair: 6px
  inline: 8px
  lead: 12px
  tile: 16px
  nav: 4px
  card-padding: 20px
  panel-padding: 20px
  modal-padding: 24px
---

# EveryUp 프론트엔드 디자인 시스템

React 19 · Tailwind v4 · Recharts 3. 이 문서가 **디자인 규약의 SSOT**다.
값의 실제 정의는 [`src/tokens.css`](src/tokens.css)(색)·[`src/index.css`](src/index.css)(유틸리티)와 각 컴포넌트 파일에 있고, 이 문서는 **무엇을 언제 쓰는가**를 정한다.

맨 위 frontmatter는 토큰의 **기계 판독용 사본**이다([DESIGN.md 형식](https://github.com/google-labs-code/design.md)). 라이트 테마 값이며, 값을 바꿀 때 `tokens.css`와 함께 고친다 — 둘이 어긋나도 자동으로 잡히지 않는다. impeccable `detect`(`web/frontend`에서 실행해야 이 파일을 찾는다)가 이 값을 허용 목록으로 읽는데, **잡는 범위가 좁다** — `text-[Npx]` 임의 크기, CSS 선언·`style={{}}`의 색·radius·폰트만 본다. `bg-[#hex]`·`rounded-[10px]` 같은 Tailwind 임의값과 Tailwind 기본 팔레트·`dark:` 변형(§1.7)은 보지 않는다 — 그쪽은 `pnpm lint`가 센다(§10).

관련 문서: [`src/components/charts/chartTheme.ts`](src/components/charts/chartTheme.ts)(차트 스펙 코드)

---

## 0. 개요

개발자가 쓰는 모니터링 대시보드다. 화면이 답할 첫 질문은 **"지금 이상이 있는가"**이고, 나머지 설계는 그 답을 빨리 찾게 하는 쪽으로 정했다. 시각 언어는 2026-12-22에 오너가 고른 **Linear 스타일**이다(시안: 개요 차콜 시안). 2026-11-29 G안의 토큰·글꼴·상태 문법은 그대로 두고, 면의 깊이·반경·위계·배치·색의 양을 바꿨다. 시안의 차콜 색 값은 가져오지 않았다: 여덟 테마가 자기 색을 그대로 쓰고, 새 면은 그 토큰에서 계산한다(§1.8).

- **면은 네 단이다.** 바탕(사이드바·본문) → 카드 → 올라온 면(선택된 메뉴·세그먼트, 보조 버튼) → 떠 있는 면(메뉴·대화 상자). 단 사이는 옅은 테두리, 위쪽 밝은 선, 아주 약한 명암으로 가르고 유리 효과·색 번짐은 쓰지 않는다(§1.8, §3.5).
- **카드는 그 자체가 읽을거리인 묶음에만.** 요약 수치, 주요 차트, 업타임 묶음이 카드다. 표와 목록은 카드 없이 선으로만 나누고, 카드 안에 카드를 넣지 않는다(§3.1).
- **위는 가볍게, 자세한 것은 눌러서.** 목록과 개요는 상태 모양 · 이름 · 짧은 원인 · 숫자만 보인다. 속성 목록·설정·이력은 상세 화면이나 접힌 영역에 있다.
- **업타임은 늘 보인다.** 서버 목록과 개요에는 24시간 체크 띠(`UptimeStrip`)가, 서버 상세 개요에는 90일 업타임(대표, 24시간은 보조 줄)과 90일 띠가 카드 하나에 있다(§4.5, §4.7, §4.8).
- **설명 문장을 두지 않는다.** 제목은 명사(`살펴볼 서버`, `최근 장애`), 메타는 짧은 값(`24시간 · 11개`)이다. 질문형 제목·부제·캡션 문장을 쓰지 않는다(확인 대화 상자의 제목 `~할까요?`만 예외다, §7). 안내 문장은 빈 상태, 연결 안내, 파괴 확인처럼 다음 행동이나 결과를 말해야 하는 자리에만 남긴다.
- **강조색은 네 자리에만.** 주 버튼, 켜진 컨트롤(토글·체크박스·라디오), 포커스 링, 차트의 첫 선이다. 선택된 메뉴·탭·칸은 강조색이 아니라 한 단 올라온 중립 면이나 글자색 밑줄로 말한다. 빨강·노랑·초록은 상태에만 쓴다(§1.4, §5.3).
- **그래프마다 첫 선이 강조색이다.** 둘째 선은 회색 점선, 셋째부터는 중립색 단계다. 더 굵은 선과 번짐은 화면의 주인공 차트 하나에만 쓴다. 선 끝에 이름을 직접 붙인다(§1.6, §4.2).
- **상태는 색과 모양 둘로.** 장애 네모, 확인 필요 세모, 정상 동그라미, 대기 점선 동그라미(§5.1).
- **데이터를 정직하게 그린다** (§4.2). 수집 공백은 공백으로, 모름은 `-`로, 조회 실패는 `확인 불가`로, 연결하지 않은 것은 빈 칸과 행의 한 줄로 보여 준다(§2.8).
- **한 역할에 컴포넌트 하나.** 버튼은 `Button`, 상태는 `StatusLight`·`StatusShape`, 목록은 `ResourceTable`, 차트 틀은 `ChartCard`, 체크 띠는 `UptimeStrip`이다.
- **넉넉하되 누르기 쉽게.** 데스크톱이 먼저다. 한 줄 행은 44px, 카드 안쪽은 20px라 고밀도 화면이 되지 않는다. 본문은 13px이지만 터치 화면의 컨트롤은 44px를 지킨다(§4.1). 글자만 있는 링크·버튼(로그인 화면의 `로그인 화면으로 가기`, `로그아웃` 등)도 `sm` 미만에서 `max-sm:min-h-11`로 누르는 높이가 44px다.
- **한국어 UI, 용어는 개발자의 말로** (§9.15). 업계가 영어로 부르는 말은 영어 그대로 쓴다. 그룹은 없다(ADR 0013).

---

## 1. 색

### 1.1 토큰 규약 — 테마는 토큰이 바꾼다

색 값은 [`src/tokens.css`](src/tokens.css) 한 파일에만 있다(2026-11-28, G안). 테마는 여덟 개(어두운 테마 다섯, 밝은 테마 셋)이고 `<html data-theme="…">`가 고른다: `dark`, `light`, `latte`, `mocha`, `dracula`, `tokyo-night`, `gruvbox-dark`, `solarized-light`. 토큰 이름은 테마와 무관하고, 테마는 그 이름에 값을 연결하는 표의 열 하나다. 새 테마는 `tokens.css`에 `[data-theme]` 블록 하나, `contexts/themes.ts`의 `THEMES`와 `public/theme-init.js`의 목록에 한 줄씩 더하고, 어두운 테마(`color-scheme: dark`)면 `index.css`의 `@variant dark` 목록에도 더한다. 네 목록이 어긋나거나 대비 규칙(§1.3)을 어기면 `pnpm lint`(`scripts/check-theme-contrast.mjs`)가 실패한다.

`index.css`는 Tailwind 기본 팔레트를 지우고(`--color-*: initial`) 색 유틸리티를 토큰에만 연결한다(`@theme inline`). 그래서 `bg-sky-500`·`text-white` 같은 클래스는 아무것도 만들지 않고, `pnpm lint`가 막는다. `dark:` 변형도 쓰지 않는다(외부 서비스를 흉내 내는 채널 미리보기만 예외).

```tsx
// ✅ 한 클래스가 네 테마를 다 덮는다
<p className="text-text-muted">

// ❌ 기본 팔레트·hex·dark: 짝
<p className="text-slate-500 dark:text-slate-400">
```

인라인 스타일·SVG 속성은 `var(--토큰)`을 쓴다(`stroke="var(--chart-1)"`). `var()`는 그 자리에서 풀리므로 테마가 바뀌어도 다시 그릴 필요가 없다.

**선택과 저장.** 환경 설정 `내 계정`의 `테마` 줄을 펼쳐 라디오 그룹에서 고른다(§3.12). 바탕과 강조색을 담은 작은 견본과 이름을 한 칩에 두고, 칩은 최소 176px의 같은 폭 격자다(내 계정 카드 안에서는 한 열). 고르면 `localStorage.theme`에 남고, 고른 적이 없으면 OS의 라이트/다크를 따라간다(OS 설정이 바뀌면 같이 바뀐다). 첫 선택지 `시스템 설정`(견본은 라이트·다크 반반)이 저장한 값을 지워 이 처음 상태로 돌린다(2026-12-05, 그전에는 한 번 고르면 돌아갈 길이 없었다). 고른 칩은 색만으로 말하지 않는다: 다른 선택 칸과 같은 `SELECTED_CELL`(올라온 면 + 안쪽 1px `control-border`, §4.1) + 라벨 옆 `Check`(`text-text`)이고, 강제 색상에서는 테두리와 체크가 `Highlight`다(2026-12-22, 그전에는 `border-accent` + 안쪽 강조 선이었다. 선택은 강조색으로 칠하지 않는다, §1.4). 견본의 테두리는 `border-strong`이다(어두운 테마 넷에서 `border`가 `surface-hover`와 같아 가장자리가 사라졌다). 테마를 바꿀 때 `body`의 0.3초 색 전환은 두지 않는다: 요소마다 따로 물들어 번져 보였다. 첫 페인트 전에 `public/theme-init.js`가 `data-theme`를 붙인다.

### 1.2 토큰 표

라이트·다크 값만 적는다. 나머지 여섯 테마는 각 프로젝트의 공식 팔레트(Catppuccin, Dracula 스펙, folke/tokyonight.nvim night, morhetz/gruvbox medium, altercation/solarized)이고, 공식 색을 어느 토큰에 대응시켰는지는 `tokens.css`의 블록 주석에 있다.

| 토큰 | 클래스 | 역할 | 라이트 | 다크 |
|---|---|---|---|---|
| bg | `bg-bg` | 페이지 바탕 | `#ffffff` | `#0a0a0b` |
| bg-subtle | `bg-bg-subtle` | 사이드바처럼 한 단 물러난 바탕 | `#f7f7f8` | `#0f0f11` |
| surface | `bg-surface` | 입력 바탕. 라이트 계열에서는 카드·올라온 면·떠 있는 면의 채움이기도 하다(§1.8) | `#ffffff` | `#141416` |
| surface-hover | `bg-surface-hover` | hover 채움, 옅은 안쪽 채움, 선택된 세그먼트 | `#f1f1f3` | `#1c1c20` |
| border | `border-border` | 헤어라인, 행 구분선(누름 채움은 `surface-active`) | `#e4e4e7` | `#27272a` |
| border-strong | `border-border-strong` | 알약, 짧은 막대의 트랙, 비활성 `Toggle`의 트랙 | `#d4d4d8` | `#34343a` |
| text | `text-text` | 제목·본문 | `#18181b` | `#ededef` |
| text-muted | `text-text-muted` | 보조 글, 읽는 설명문 | `#4f4f58` | `#a3a3ab` |
| text-faint | `text-text-faint` | 메타·축·placeholder, 비활성 컨트롤의 글자·아이콘 | `#6a6a74` | `#8b8b94` |
| accent | `bg-accent` · `text-accent` | 주 버튼, 켜진 토글·체크박스·라디오, 차트의 첫 선과 그 아래 채움, 로그 레벨 info(§1.4) | `#1f5ce4` | `#6b9dfb` |
| accent-bg | `bg-accent-bg` | 화면 코드에서는 쓰지 않는다. 선택·현재 위치의 바탕으로 쓰지 않는다(2026-12-22) | accent 10% | accent 12% |
| accent-text | `text-accent-text` | accent 채움 위 글자 | `#ffffff` | `#0a0a0b` |
| focus | `outline-focus` | 포커스 링 | `#1f5ce4` | `#6b9dfb` |
| crit · crit-text · crit-bg · crit-border | | 장애: 채움·글자·옅은 바탕·경계 | `#cf3a3a` · 글자 `#bd2d2e` | `#ef6461` |
| crit-hover · crit-active | `bg-crit-hover` · `bg-crit-active` | 파괴 확정 버튼의 hover·누름. `crit`를 `text` 쪽으로 12%·22% 섞은 불투명 색 | | |
| surface-active | `bg-surface-active` | 중립 누름 채움: `secondary` 버튼, `Pagination`, `SegmentedControl` 칸, `OverflowMenu` 항목, `ListRow`, 사이드바·더보기 링크, 개요 행, 헤더 아이콘 링크. 값은 `border`와 같지만 경계선 토큰을 채움으로 빌려 쓰지 않게 이름을 따로 둔다 | `border` | `border` |
| attn · attn-text · attn-bg | | 확인 필요 | `#a06e14` · 글자 `#855900` | `#d6a243` |
| ok · ok-text · ok-bg | | 정상 | `#1f8f5a` · 글자 `#137548` | `#3fb57a` |
| wait | `bg-wait` | 대기·일시 중지·모름, 사용자가 멈춘 대상의 채움 | `#70707a` | `#80808a` |
| fill-neutral | `bg-fill-neutral` | 상태를 말하지 않는 채움: 기준 안의 사용률 막대(§5.3, 2026-12-20). 값은 `text-faint`와 같지만 글자 토큰을 채움으로 빌려 쓰지 않게 이름을 따로 둔다. 트랙 `border-strong` 위 3:1 | `#6a6a74` | `#8b8b94` |
| chart-1 ~ chart-5 | `var(--chart-N)` | 차트 시리즈(§1.6) | | |
| incident-band | `bg-incident-band` | 차트의 장애 구간 띠(안의 이름표 `crit-text` 4.5:1, 띠는 카드 위 1.15:1) | crit 14% | crit 18% |
| uptime-ok · uptime-fail · uptime-no-data | | 업타임 체크 막대 | ok · crit · `#dfdfe3` | ok · crit · `#34343a` |

시안 밖의 보조 토큰은 셋이다. `control-border`(유틸리티 이름은 `control`, `border-control`)는 입력·선택 상자에 마우스를 올렸을 때의 경계로, 표면 위 3:1(WCAG 1.4.11)을 지킨다(라이트 `#8a8a94`, 다크 `#6a6a73`). 고른 칩·쪽 번호·눌린 버튼의 안쪽 1px 선(`SELECTED_CELL`)도 이 토큰이고, 트랙 안의 선택 칸은 `prefers-contrast: more`에서만 이 선이다(§4.1). 쉴 때 경계는 `border-strong`이다(§6 필드 모양). `prefers-contrast: more`에서는 쉴 때 경계도 `control-border`다. `ring`은 포커스된 입력의 3px 후광으로, 테마의 `focus` 색을 밝은 테마 20%·어두운 테마 24%로 깐다. `scrim`은 모달 뒤를 어둡게 하는 막이다(`useOverlay`).

주 버튼의 hover·누름 색 `accent-hover`·`accent-active`는 테마 표에 없고 `index.css` `@theme`이 `accent`를 `text` 쪽으로 12%·22% 섞어 만든다(`color-mix(in srgb, …)`). 라이트에서는 어두워지고 다크에서는 밝아져서, 어느 테마에서나 `accent-text`와의 대비가 쉴 때보다 커진다.

면의 단(바탕 → 카드 → 올라온 면 → 떠 있는 면)과 그 값을 만드는 규칙은 §1.8이다. 라이트 계열은 바탕과 카드가 같은 색이라 테두리와 그림자로, 어두운 계열은 명도 단계로 깊이를 낸다.

2026-11-29에 경계를 한 단 진하게 했다. 그 전에는 라이트의 페이지·카드·사이드바가 모두 `#ffffff`, 다크의 `border`가 `#1f1f23`이어서 영역이 거의 갈리지 않았다. 라이트의 상태 글자색과 다크의 `control-border`는 새 바탕에 맞춰 함께 보정했다(§1.3 보정 표). 채움 토큰(`ok`·`attn`·`crit`)은 그대로다.

### 1.3 글자 3단 위계

`text` > `text-muted` > `text-faint`. 모든 테마에서 글자가 놓이는 모든 면(아래 대비 규칙) 위 4.5:1 이상이다.

**대비 규칙** (`scripts/check-theme-contrast.mjs`, `pnpm lint`): 글자 역할은 글자가 실제로 놓이는 면 위에서 4.5:1이다. `text`·`text-muted`·`text-faint`·`crit-text`·`attn-text`·`ok-text`는 `bg`·`bg-subtle`(사이드바)·`surface`·`surface-hover`(hover 행·선택 목록) 위, `accent`는 `bg`·`bg-subtle`·`surface` 위에서 잰다. 옅은 바탕 배지(`bg-crit-bg text-crit-text`, `bg-accent-bg text-accent` 등)는 반투명 바탕을 `bg`·`bg-subtle`·`surface`·`surface-hover`(hover 행 안의 배지) 위에 합성해서 잰다. 합성할 때 알파는 브라우저처럼 8비트(`round(a×255)/255`)로 자르고, 비율은 반올림이 불리한 쪽으로 떨어진 값으로 판정한다(4.46을 4.5로 올려 통과시키지 않는다). `accent` 글자는 hover 바탕 위에 두지 않는다: hover 행 안에 강조색 배지를 두지 않는다. 예외는 로그 행의 `info` 레벨 토큰(mono 12px)이다: 펼칠 수 있는 로그 행은 hover 채움 위에 놓인다. 검사기가 `accent`/`surface-hover` 4.5:1도 잰다(2026-12-22 진단 D2, 그때 실측 최저 Latte 4.77). 그 밖에 `accent-text`는 주 버튼의 세 상태 `accent`·`accent-hover`·`accent-active` 위 4.5:1, 파괴 버튼의 `bg`는 `crit`·`crit-hover`·`crit-active` 위 4.5:1, 입력의 hover 경계 `control-border`와 포커스 경계 `focus`는 `bg`·`surface` 위 3:1이다. 입력이 쉴 때의 경계 `border-strong`은 재지 않는다(§6 필드 모양의 예외). `control-border`는 `bg-subtle`·`card`·`raised` 위에서도 3:1이고, 트랙(`sunken`) 위 3:1은 고대비 규칙에서 잰다(§4.1 `SELECTED_CELL`). **상태 채움** `crit`·`attn`·`ok`·`wait`·`uptime-ok`·`uptime-fail`은 글자 없이 혼자 상태를 말하는 그래픽(`StatusShape`, 업타임 띠)이라 `bg`·`bg-subtle`·`surface`·`surface-hover` 네 면 위 3:1이다. 중립 채움 `fill-neutral`도 같은 네 면 위 3:1이고, 평소 테마에서는 막대 트랙 `border-strong` 위 3:1이다(고대비에서는 트랙이 `control-border`로 진해져 어떤 중간색도 트랙과 3:1이 되지 않는다. 트랙과 막대가 각각 바탕 위 3:1이다). `surface-hover`는 hover 행이기도 하지만 설정 가이드 카드, 범례 칩, 막대 트랙, 점검 칸처럼 늘 깔린 바탕이기도 하다. 업타임 띠의 정상·일부 실패(`attn`)·실패 칸은 `uptime-no-data` 칸과도 3:1이다(2026-12-05 — 전에는 채움끼리의 거리만 재서 Latte·Solarized Light·Tokyo Night의 상태 모양과 모든 테마의 데이터 없음 칸이 3:1에 못 미쳤다). 차트 시리즈 `chart-1`~`chart-5`도 같은 네 면 위 3:1이다. **틴트 위 글자**는 실제로 겹치는 쌍만 여러 겹 합성해 잰다. 강조 틴트 위: 사이드바 현재 위치 줄(`accent-bg`/`bg`·`bg-subtle`) 위 장애 수 `crit-text`, 명령 팔레트 선택 줄(`accent-bg`/`surface`) 위 `text`·`text-muted`·`text-faint`, 설정 가이드 번호(`accent-bg`/`surface-hover`) 위 `text`. Tailwind 알파 바탕 위: 파괴 보조 버튼 누름(`crit/15`/`bg`·`surface`) 위 `crit-text`, 설정 가이드 카드(`surface-hover` 위의 `wait/10`·`attn/15`·`attn/5`) 위 `text-muted`·`attn-text`. 옅은 틴트를 다른 틴트 위에 겹치는 새 조합은 피하고, 꼭 필요하면 이 목록과 검사기에 더한다. 라이트 블록에 있는 토큰이 다른 테마에 빠지면 실패한다. 상태 채움 `crit`·`attn`·`ok`와 `accent`는 서로 OKLab 거리 0.1 이상 떨어져야 한다(StatusShape가 모양으로도 구분하지만 색만 보는 자리도 있다). 같은 차트에 나란히 그리는 채움(로그 레벨 막대의 `chart-4`·`wait` 등)도 서로 0.1 이상이다.

새 면(`card`·`raised`·`float`)의 대비는 §1.8이다.

**위계와 면.** 글자 세 단(`text`·`text-muted`·`text-faint`)은 OKLCH 명도로 0.03 이상씩 떨어진다: 4.5:1만 재면 Latte·Solarized Light에서 muted와 faint가 같은 색이 되었다. `surface-hover`는 `bg-subtle`(사이드바)·`border`(행 경계)와 대비 1.04:1 이상 떨어진다: 같거나 너무 가까우면 사이드바에서 hover가 보이지 않거나 hover한 행의 경계가 사라진다.

**고대비.** `prefers-contrast: more`에서는 글자·경계 토큰만 테마마다 올리고 색(강조·상태·차트)은 그대로 둔다(`tokens.css` 끝의 `@media (prefers-contrast: more)` 블록). `text-muted`는 놓이는 모든 면 위 7:1이고 `text-faint`는 `text-muted`와 같다(고대비에서는 글자 위계가 두 단이다). `border-strong`은 `control-border` 값이라 입력의 쉴 때 경계가 3:1이 되고, `border`는 `bg`·`surface` 위 3:1이다. 검사기가 평소 규칙과 고대비 규칙을 함께 잰다. 테마마다 이 블록이 있어야 하고, 없으면 `pnpm lint`가 실패한다: 새 테마를 더할 때 §1.1의 네 목록과 함께 이 블록도 더한다.

공식 값이 모자라면 글자는 4.5:1, 상태 채움은 3:1이 되게 그 역할만 보정한다. 색상(hue)은 두고 OKLCH 명도만 옮겨 테마의 성격을 지킨다. `accent`는 로그 레벨 info의 글자(`text-accent`)이기도 해서 보정 대상이고, 이때 차트 색(`chart-1`)은 공식 값으로 둔다. 보정한 값:

| 테마 | 보정 |
|---|---|
| 라이트 | `attn-text` `#855900`(시안 `#a06e14` 4.4:1), `ok-text` `#137548`(시안 `#1f8f5a` 4.1:1), `crit-text` `#bd2d2e`(시안 `#cf3a3a`). hover 행 안의 옅은 배지(`crit-bg`/`surface-hover`)와 파괴 보조 버튼 누름(`crit/15`) 위에서도 4.5:1이 되는 값이다. `uptime-no-data` `#dfdfe3`(시안 `#d4d4d8`이 정상 칸과 2.8:1) `accent` `#1f5ce4`(2026-12-03 보라에서 파랑으로 바꿀 때 승인 시안 `#2563eb`가 사이드바 현재 위치 `accent-bg`/`bg-subtle` 위 4.21:1이라 OKLCH 명도만 0.02 낮췄다. 4.60:1) |
| 다크 | `text-faint` `#8b8b94`(시안 `#8a8a93`이 명령 팔레트 선택 줄 위 4.5:1에 못 미쳤다). `control-border` `#6a6a73`(`#66666f`는 hover 바탕 `surface-hover` `#1c1c20` 위 2.99:1). `chart-5` `#40b7cc`(원래 `#4fb3d9`가 파랑 `chart-1` `#6b9dfb`와 OKLab 거리 0.090이라 청록 쪽으로 15° 돌렸다. chart-1과 0.117, chart-2와 0.118) |
| Latte | `text` `#3d4059`·`text-muted` `#52556c`(공식 text `#4c4f69`·subtext1 `#5c5f77`이 `text-faint`와 명도 0.01 차라 세 단이 갈리지 않았다), `text-faint` `#606279`, `attn-text` `#7f4d00`, `ok-text` `#236b16`, `crit-text` `#b8002d`(red `#d20f39`, 사이드바 현재 위치 줄 위 장애 수), `accent` `#7b34d8`(mauve `#8839ef`가 사이드바 현재 위치에서 3.9:1). mantle(사이드바)·crust(hover) 위에서 잰 값이다. `chart-1`은 mauve 그대로다. 상태 채움은 mantle·crust 위 3:1로 명도만 낮췄다: `ok`·`uptime-ok` `#208500`(green `#40a02b` 2.8:1), `attn` `#bb6c00`(yellow `#df8e1d` 2.2:1), `wait`·`chart-4`는 overlay0 대신 overlay2를 조금 어둡게 한 `#7b7e92`. 차트 green·peach·sapphire는 바탕 위 2.5~3.0:1이라 명도만 낮췄다(`chart-2` `#309218`, `chart-3` `#e34a00`, `chart-5` `#0087c5`). `uptime-no-data`는 surface0 `#ccd0da`를 밝힌 `#dce0ea`다: 일부 실패 칸과 3:1이 되려면 칸 색을 크게 어둡게 해야 해서 빈 칸 쪽을 옮겼다. `control-border` `#737689`(overlay2를 한 단 어둡게) |
| Mocha | `surface-hover` `#2c2d3e`(surface0 `#313244`가 `border`와 같아 hover한 행의 경계가 사라졌다. border와 surface 사이로 낮췄다) |
| Dracula | Comment `#6272a4`가 3.0:1이라 `text-faint` `#98a4c5`(Comment를 밝힘, hover 바탕과 명령 팔레트 선택 줄 위 4.5:1), `text-muted` `#b1b9d2`(Comment와 Foreground 사이), `control-border` `#7382ae`(Comment가 hover 바탕 위 2.5:1), `crit-text` `#ff8080`(Red `#ff5555`가 hover 바탕·배지 위 3.8:1, 채움은 Red), `wait` `#6a7aad`(Comment가 hover 바탕 위 2.5:1), `surface-hover` `#303240`(BGLight가 `border`와 같았다). `chart-4` `#8592b8`(Comment를 밝힘), `uptime-no-data` `#414457`(Current Line `#44475a`가 실패 칸과 2.9:1) |
| Tokyo Night | `text-faint` `#9096b6`(hover 바탕 bg_highlight 위 4.5:1, dark5 `#737aa2` 4.1:1, comment `#565f89` 2.8:1). `wait` `#67709b`(comment를 hover 바탕 위 3:1까지 밝힘, 점검 칸 빗금이 그 위에 놓인다), `surface-hover` `#242839`(bg_highlight가 `border`와 같았다) |
| Gruvbox Dark | bright red `#fb4934`가 4.3:1이라 `crit`·`crit-text` `#fb5844`(파괴 버튼이 채움과 글자를 같은 쌍으로 쓴다). hover 바탕과 배지 위에서는 더 모자라 `crit-text` `#ff8272`, `surface-hover` `#363332`(bg1이 `border`와 같았다), `text-faint` `#b2a48f`(fg4 `#a89984`), `accent`·`focus` `#8daea1`(bright blue `#83a598`). `uptime-no-data` `#49423e`(bg2 `#504945`가 실패 칸과 2.8:1) |
| Solarized Light | `text`는 base01 대신 base02 `#073642`(base01·base00이 모두 4.5:1 언저리라 세 단 위계가 생기지 않는다). `text-muted` `#465b61`(base01 `#586e75`가 base2 위 4.4:1이고, `text-faint`와 명도 0.03 이상 떨어지게), `text-faint` `#566a71`(base00 4.1:1), `accent`·`focus` `#1b6599`(blue 3.4:1, 사이드바 현재 위치 위 4.5:1), `attn-text` `#7b5d00`(yellow 3.0:1), `ok-text` `#1c6c66`, `crit` `#d3302d`(red 4.3:1), `crit-text` `#b82a27`. 글자 값은 base2(사이드바)·hover 바탕과 옅은 배지 위에서 잰 값이다. `surface-hover`는 base2면 사이드바에서 hover가 보이지 않아 base3 쪽으로 밝힌 `#f5efdc`다. 정상은 green 대신 **cyan**이다: green `#859900`은 올리브색이라 yellow와 OKLab 거리 0.08로 구분되지 않는다. 상태 채움은 base2 위 3:1로 명도만 낮췄다: `ok`·`uptime-ok` `#00857d`(cyan `#2aa198` 2.6:1), `attn` `#a87d00`(yellow 2.6:1), `wait`·`chart-4` `#798686`(base1 `#93a1a1` 2.2:1). 차트 green·cyan은 바탕 위 2.6~3.0:1이라 명도만 낮췄다(`chart-2` `#7b8e00`, `chart-5` `#13958c`). `uptime-no-data`는 `#e8e7d9`(정상·실패·일부 실패 칸과 3:1) |

Dracula는 선명한 공식 색을 상태·차트에만 싣고, 표면은 공식 배경 단계 중 어두운 쪽(BGDark·BGDarker)을 쓴다. 읽는 문장에는 `text-faint`를 쓰지 않는다. `text-faint`는 시각·개수·축처럼 훑는 값 전용이다.

### 1.4 강조 · 상태

**강조색은 하나(accent)이고 네 자리에만 쓴다** (2026-12-22, Linear 개정).

| 자리 | 모양 |
|---|---|
| 주 버튼 | `bg-accent text-accent-text`, hover `accent-hover`·누름 `accent-active`. 한 화면에 하나 |
| 켜진 컨트롤 | 토글 켜짐 트랙(`bg-accent`, 정상 초록과 겹치지 않게), 체크박스·라디오(`accent-accent`) |
| 포커스 링 | `focus`(대부분 테마에서 `accent`와 같은 값) |
| 차트의 첫 선과 그 아래 채움 | 그래프마다 하나(§1.6). 표 안의 작은 선은 회색이다 |

**선택은 강조색이 아니다.** 사이드바 현재 위치, 선택된 세그먼트·페이지 번호·필터 칩·고르는 카드, 명령 팔레트의 선택 줄은 한 단 올라온 중립 면(`SELECTED_CELL`, §1.8·§4.1)이고, 선택된 탭은 2px `text` 밑줄이다. 2026-12-22까지는 사이드바 현재 위치(`bg-accent-bg text-accent` + 1px 강조 윤곽선), 탭 밑줄, 고른 카드 테두리, 팔레트 선택 줄이 모두 강조색이라 주 버튼과 주인공 선이 한 화면의 여러 파랑 사이에 묻혔다.

**예외는 데이터 분류 하나다.** 로그 레벨 `info`의 글자(`text-accent`)와 옅은 채움 막대는 §1.5의 레벨 문법(2026-12-10·12-11 오너 결정)을 따라 `chart-1`이다. 이 막대가 있는 차트에는 강조색 선을 두지 않는다. 요청 `2xx` 막대는 `chart-1`이 아니라 `fill-neutral`이다(2026-12-22): 같은 카드의 p95가 강조색 선이라 파란 막대가 그 선과 경쟁했다(§4.14). 텍스트 링크는 색이 아니라 밑줄(`link-underline`)로 드러낸다.

주 버튼은 2026-11-29 G안에서 무채색(`bg-text text-bg`)이었다가 2026-11-30에 강조색으로 바꿨다(소유자 선택, 입력·버튼 시안 B). 강조색 포커스 옆에 검은(다크에서는 흰) 덩어리 버튼이 있으면 강조가 두 갈래로 갈렸고, 다크 테마에서는 흰 버튼이 화면에서 가장 밝은 면이 되었다. 강조색은 테마마다 바뀐다(Tokyo Night는 파랑, Gruvbox는 청록). 무채색 채움 버튼을 손으로 만들면 `pnpm lint`가 잡는다.

**상태색은 글자와 채움이 다른 토큰이다**([ADR 0010](../../docs/adr/0010-status-color-roles-and-floating-surfaces.md)).

| 역할 | 장애 | 확인 필요 | 정상 | 대기 |
|---|---|---|---|---|
| 글자·아이콘 (4.5:1) | `text-crit-text` | `text-attn-text` | `text-ok-text` | `text-text-faint` |
| 점·막대·게이지·선 (3:1) | `bg-crit` | `bg-attn` | `bg-ok` | `bg-wait` |
| 옅은 바탕 | `bg-crit-bg` | `bg-attn-bg` | `bg-ok-bg` | `bg-surface-hover` |
| 경계 | `border-crit-border` | | | |

글자 토큰을 채움에 쓰지 않는다(`bg-crit-text`, `bg-text-faint`). `pnpm lint`가 상태 글자 토큰 셋과 `bg-text-muted`·`bg-text-faint`를 막는다. 파괴 확정 버튼은 `bg-crit text-bg`이고 hover는 `bg-crit-hover`, 누름은 `bg-crit-active`다. 둘 다 `color-mix`로 섞은 불투명 토큰이고(반투명 `bg-crit/90`은 글자 대비를 떨어뜨린다) 모든 테마에서 4.5:1이다(§1.3).

**장애가 아닌 것은 빨강으로 칠하지 않는다.** 비활성 계정, 만료된 토큰, 사용자가 멈춘 앱, 대기 중인 발송은 장애가 아니다. 글자는 `text-text-muted`(대기는 `text-text-faint`)이고, 멈춘 앱의 모양은 대기(점선 동그라미)다. 곧 만료되는 것만 `attn-text`다. 예외는 만료되어 사용자가 지금 할 일이 남은 것이다: Docker 설치의 일회용 연결 코드가 만료되면 `새 코드 받기`를 안내하는 문장이 `attn-text`다(§9.17). 컨테이너 카드의 HTTP 상태 코드도 컨테이너의 건강 색을 따르지 않고 중립 글자(`text-text`)다.

### 1.5 로그 레벨

[`logLevelStyle.ts`](src/features/logs/logLevelStyle.ts)의 `LEVEL_TEXT`(행 글자)·`LEVEL_BASE`와 [`levelMarks.tsx`](src/components/charts/levelMarks.tsx)의 `LEVEL_MARK`(막대·범례 표지)가 SSOT다. 알림 severity(`SEVERITY_TONE`)는 심각 `crit`, 경고 `attn`이고 정보는 중립(`surface-hover` 바탕 + `text-muted`, 점은 `fill-neutral`)이다: 규칙의 정보 임계선과 같고, 강조색은 §1.4의 자리에만 쓴다(2026-12-22, §1.4에 따름. 그전 `accent-bg` + `accent`). 메시지는 error·warn에 본문색, info·debug·trace에 보조색을 쓴다(`MESSAGE_TEXT`). 같은 초의 같은 레벨·메시지가 연속되면 한 행에 `×N`을 쓴다. 펼친 행 안에서 각 로그의 트레이스와 속성을 순서대로 볼 수 있다. 출처가 다르면 별도 행이다. 차트·건수·페이지는 원본 로그를 센다. 로그 레벨 필터는 중립 `SegmentedControl`이다. `LEVEL_CHIP`은 없앴다: 트레이스·요청의 `오류만`은 `Button secondary` + `aria-pressed` 토글이다(§4.1 눌린 버튼).

**레벨 표지**(2026-12-10 소유자 승인, info는 2026-12-11 변경): 레벨을 색만으로 가르지 않는다(WCAG 1.4.1). 오류는 **진한 채움**, 경고는 **테두리**(속 빔, 1px), info는 **옅은 채움**(같은 색 35% + 윗변 1px 원색), debug·trace는 **빗금**(4px 주기 1.5px 줄 + 윗변 1px)이다. info는 평소 로그의 대부분이라 조용해야 한다: 빗금이면 가장 큰 막대가 가장 시끄러웠다. 옅은 채움·진한 채움·테두리는 색 없이도 명도와 모양으로 갈리고, 빗금 방향이 debug `\`, trace `|`로 달라 색이 모두 같아지는 강제 색상 모드에서도 갈린다. 옅은 몸통은 바탕 위 3:1이 되지 않는다(3:1이면 옅지 않다): 바탕과의 경계는 원색 윗변이 3:1을 맡고(차트 색·상태 채움의 3:1 규칙), 몸통은 바탕 네 면 위 1.4:1 이상, 오류의 진한 채움과 2:1 이상이다(`TINT_ALPHA`를 검사기가 읽어 `chart-1`·`fill-neutral` 틴트를 잰다, §1.3). 로그 레벨을 그리는 모든 그림이 이 정의를 쓴다: 로그 발생량 히스토그램(`ServiceLogsTab`, 서버 로그 탭), 카드·표의 오류·경고 추이(`LogServiceOverview`, `/logs`), 개요의 시간별 오류 막대. 요청 상태도 같은 문법이다: 요청 추이의 쌓은 막대와 범례, 오류 유형·Endpoint 표의 추이 칸(`TrendCells`)이 5xx(채움)·4xx(테두리)·2xx(옅은 채움, `fill-neutral`)·3xx·기타(빗금, `wait`)다. 2xx는 평소 요청이라 초록도 파랑도 아닌 중립색이다(2026-12-22, 그전 2026-12-20에는 `chart-1`): 유채색이면 정상 트래픽이 화면에서 가장 넓은 유채색 면이 되어 5xx·4xx가 덜 튀고, 파랑은 아래 단의 p95 주인공 선과 경쟁했다. 초록은 업타임·상태 모양처럼 판정이 있는 자리에만 남는다. 그리는 쪽은 recharts 막대 `levelBarShape`(+ 차트 안 `levelPatterns`), HTML 칸 `LevelBlock`, SVG 좌표 `levelRect`다. **범례는 막대와 같은 모양**이다: `ChartStats`의 `mark` 견본, 카드의 `error`·`warn` 라벨과 표 머리, 상태 코드 글자 앞의 견본. 쌓인 칸은 칸마다 윗변 1px을 비워 맞닿는 자리에 바탕이 보인다(예전의 `surface` 색 테두리는 경고의 테두리와 겹친다). 2px 아래로 짧은 칸은 모양이 서지 않아 채움으로 그린다. 강제 색상 모드에서는 표지가 직접 칠한다(`forced-color-adjust: none`): 오류·경고는 상태 채움처럼 원래 색, 옅은 채움·빗금은 `CanvasText`다. 트레이스의 span 막대(오류 `crit`)와 업타임 띠(높이로 상태를 말한다)는 이 문법 밖이다: span은 같은 줄의 `ERROR` 글자가 상태를 말한다.

누적 막대는 오류가 바닥에 온다(요청 추이는 5xx). 바닥의 오류는 공통 기준선에서 높이를 비교하고 다른 레벨의 추이는 레벨 필터로 떼어 본다.

카드 추이 막대는 막대 사이와 쌓인 두 막대 사이에 1px 틈이 있다. 시간대별 툴팁은 없고, 그림(`role="img"`)의 이름이 24시간 오류·경고 합계와 가장 많은 시간대·건수를 말한다. 로그 히스토그램에서 고른 구간은 다른 막대를 흐리게 하지 않고 `ReferenceArea`(`text` 8% 채움 + 1px `control-border` 선, 2026-12-22 그전 강조색)로 감싼다: 0.35로 흐린 막대는 3:1 아래로 떨어졌다.

| 레벨 | 글자 | 막대 색 | 막대 모양 |
|---|---|---|---|
| error | `text-crit-text` | crit | 채움 |
| warn | `text-attn-text` | attn | 테두리 |
| info | `text-accent` | chart-1 | 옅은 채움 |
| debug | `text-text-muted` | chart-4 | 빗금 `\` |
| trace | `text-text-faint` | chart-5 | 빗금 `\|` |

debug와 trace 막대는 나란히 놓이므로 서로 갈리는 색이어야 한다(§1.3). Latte·Gruvbox·Solarized는 `chart-4`와 `wait`이 같은 값이라 trace를 `wait` 대신 `chart-5`로 그린다.

로그 행의 레벨은 채움 없는 mono 소문자다(`LEVEL_BASE`). **레벨 이름은 어디서나 영어 `error`·`warn`·`info`·`debug`·`trace`다**(2026-12-20 소유자 결정): 로그 행, 레벨 필터, 로그 요약의 카드 라벨과 표 머리(mono 소문자 + 견본), 알림 규칙의 조건(`error 로그`, `warn 이상`)·레벨 선택지·미리보기 문장(`ruleDisplay.ts`의 `LOG_LEVEL_NAMES` 하나, 저장 값은 숫자 그대로)이 같은 이름이다. 그전에는 표 머리·카드만 `오류`·`경고`라 한 화면에서 같은 레벨을 두 이름으로 불렀다. 레벨이 아니라 일을 말하는 문장(`오류 로그`, `오류율`, `자주 발생한 오류·경고`, `오류·경고 없음`)은 한국어로 둔다.

**로그 행은 한 컴포넌트다** (`LogLine`, 2026-12-18 데스크톱 점검 묶음 R). 서버 개요의 최근 오류 로그, 컨테이너 개요의 최근 로그, 로그 탭이 같은 행이다: 시각(mono 12, 오늘 것만 있으면 64px `w-16`, 날짜가 붙는 것이 하나라도 있으면 128px) · 레벨(mono 12/500, 48px) · 출처(앱·컨테이너 이름 13px `text-muted`, 서버 개요와 서버 로그 탭의 전체만) · 메시지(mono 13). 목록 틀(`LOG_LIST`, `LOG_ROW`)은 위 선과 행 사이 선, 행 높이 40px이고 가로 안쪽은 표의 칸처럼 16px이다(`row-inset`, 구분선과 hover 채움이 같은 x에서 끝난다, §4.5). 개요의 메시지는 말줄임 한 줄, 로그 탭은 줄을 바꿔 다 보인다(`wrap`). 놓인 자리가 32rem(`@lg`) 미만이면 메시지가 다음 줄 전체 폭이다. 로그 탭의 펼친 내용(값, 표, 원본 JSON)은 메시지 열에서 시작하고(`LOG_DETAIL_INDENT` 136px, 날짜가 붙으면 `LOG_DETAIL_INDENT_DATED` 200px: 시각 + 12 + 레벨 48 + 12. 칸 폭과 같은 파일 `LogLine.tsx`에 둔다), 펼칠 것이 없는 행도 줄 끝 조작 자리(32px)를 비워 둔다. 이전에는 개요가 12px mono·64px 시각·12px 들여쓰기, 로그 탭이 sans 시각 112px·14px 메시지라 같은 로그가 탭을 옮기면 다른 표처럼 보였다.

**로그 탭의 행은 어느 요청의 로그인지 보인다** (`LogRow`, 2026-12-31 소유자 결정). 메시지와 `×N` 오른쪽의 224px 칸에 Endpoint(mono 12, 넘치면 말줄임 + 힌트) · 상태 코드(`statusClass`) · 트레이스 아이콘이 행마다 같은 x에 선다. 트레이스가 있으면 칸 전체가 트레이스를 여는 버튼이고, 없으면 누를 수 없는 글자다. 트레이스만 있으면 `트레이스`, 반복된 로그의 Endpoint가 서로 다르면 `Endpoint 2개`다. 그 쪽의 로그에 요청도 트레이스도 없으면 칸을 두지 않는다. 목록이 48rem(`@3xl`)보다 좁으면 메시지 아래로 내려간다. 서버 개요와 컨테이너 개요의 로그에는 이 칸이 없다.

**펼친 로그는 같은 값을 한 번만 보인다** (`LogDetails`, 값을 고르는 규칙은 `logFields.ts`). 위에서 아래로 다음 순서다.

- **값**: 이름(12px `text-muted`) 아래에 값(mono 13)을 둔 묶음을 가로로 놓고, 모자라면 줄을 바꾼다. `Endpoint` · `경로`(Endpoint와 다를 때) · `상태 코드` · `서버 주소` · `오류 유형` · `오류 메시지`(로그 메시지에 없을 때) · 나머지 속성(원래 이름, mono) 순서다. 연결된 요청의 값이 먼저이고, 그와 다른 속성은 원래 이름으로 따로 보인다. 로그 속성에서 온 값은 누르면 그 값으로 거른다. 평소에는 글자이고 hover·포커스에서 밑줄이 생기고 힌트가 아래로 열린다(위로 열면 메시지를 가린다). 끌어서 복사할 수 있도록 `<button>`이 아니라 `role="button"`인 글자다. 펼친 동안 행의 요청 칸은 `트레이스`만 남긴다.
- **코드 상자**: 스택 트레이스와 여러 줄인 값. 12줄까지 보이고 `모두 보기 (100줄)`로 펼친다. 상자 안에 스크롤을 두지 않는다.
- **로그마다 다른 값**: 반복된 로그에서 하나라도 다른 값과 트레이스만 표로 보인다. 열은 시각(밀리초까지) · 다른 값(넷까지) · 트레이스이고, Endpoint가 서로 다르면 Endpoint와 경로 대신 `요청` 한 열에 메서드와 실제 경로(`GET /checkout/cart/8016`)를 쓴다. Endpoint가 같고 경로만 다르면 `Endpoint`는 위에, `경로`는 표에 둔다. 모양은 펼친 요청(`GroupRequests`, §4.2)과 같다. 5줄까지 보이고 `모두 보기 (23개)`로 펼친다. 다른 것이 없으면 표가 없다.
- **원본 JSON** 하나: 내용이 모두 같으면 한 건, 다르면 시각을 붙인 배열이다. 앱의 모든 로그에서 같은 값(Resource, `service.*`, `deployment.*`, `telemetry.*`, `everyup.*`, `log.source`)은 여기에만 있다.

### 1.6 차트 시리즈 — 첫 선은 강조색, 나머지는 중립 (2027-01-01)

**축이 있는 그래프와 카드 속 추이는 첫 선이 강조색이고 그 아래를 옅게 채운다.** 첫 선은 그 그래프가 답하는 값이다: p95, 평균, 네트워크 수신, 메트릭의 첫 시리즈. 격자로 놓인 화면(인프라 2×2, 메트릭 보드)에서도 카드마다 같다. **표 안의 작은 선은 회색이다**: 줄마다 파란 선이 있으면 노란색으로 알리는 줄이 묻힌다. 기준을 넘은 구간은 선만 기준선의 상태색으로 바뀌고 채움은 그대로다(§4.2).

**주인공 차트는 화면마다 많아야 하나다.** 개요는 지금 가장 나쁜 대상의 응답 시간(§4.8), 업타임 모니터 상세는 체크 응답 시간의 평균, API 요청 탭은 응답 시간 단의 p95다. 다른 그래프와 색은 같고, 선이 2px이며 어두운 테마에서 번짐이 있다.

| 순서 | 선 | 색 | 굵기·모양 |
|---|---|---|---|
| 첫 선 | 그래프가 답하는 값 | `accent` | 1.5px 실선, 아래 채움(`accent` 26% → 0). 주인공 차트만 2px과 번짐(§4.2 "주인공 선의 번짐") |
| 1단 | 둘째 선(p50, 송신, 비교할 첫 대상) | `text-faint` | 1.5px 파선(`6 3`) |
| 2단 | 셋째 선 | `text-muted` | 1.5px 실선 |
| 3단부터 | 넷째 선 | `text-faint` | 1.5px 실선 |
| 지난주 | 지난주 같은 시간 | `text-faint` | 1.5px 짧은 점선(`2 3`) |
| 나머지 묶음 | 넷째부터 | `text-faint` 50% | 1px, 이름표 `그 밖 N개` 하나 |

모든 선은 선 끝에 이름을 직접 붙인다(§4.2 선 끝 이름표). 중립 단계는 명도만 다르므로 색으로만 가르지 않는다: 선 모양과 이름표가 함께 가른다. 첫 선의 이름표만 `text`·500이고 나머지는 `text-muted`·500이다. 1단~3단 색은 모든 테마의 카드 위 3:1 이상이다(§1.8 검증표).

**시리즈가 넷보다 많은 화면.** 큰 메트릭 그래프의 시리즈가 넷을 넘으면 `seriesStyle`이 2단 색에 선 모양(`2 2`, `8 3 2 3`)을 더해 가른다. `crit`·`attn`·`ok`는 시리즈에 쓰지 않는다: 상태로 읽힌다.

격자는 `var(--border)`(55%), 축 글자는 `var(--text-muted)`, 오류·경고 막대는 `var(--crit)`·`var(--attn)`이다. **임계선의 색은 규칙의 심각도를 따른다**: critical은 `crit`, warning은 `attn`, 그 밖(정보·심각도 없음)은 중립 `text-muted`다. 경고 규칙을 빨강으로 그리지 않는다. 색은 `chartMarks`의 `ruleColor` 하나가 정하고 호출부는 색을 넘기지 않는다. 배포선은 `text-muted` 1.5px 실선이고, 고른 구간(`ReferenceArea`)은 `text` 8% 채움 + 1px `control-border` 선이다: 둘 다 강조색이 아니다.

**트레이스의 span 종류**(SERVER, CLIENT…)는 색 없는 글자(`SPAN_KIND_TEXT` = `type-caption text-text-muted`)다. 처리 과정의 막대는 **실패가 시작된 span만** `bg-crit`이고 나머지는 모두 `bg-fill-neutral`이다: 안쪽 호출 때문에 오류가 된 바깥 span도 중립색이다. 종류마다 색을 달지 않고, 강조색도 쓰지 않는다. 패널의 구성은 §7 "트레이스 패널"이다.

팔레트를 상태색과 떼어 내는 일은 따로 정한다(§10).

### 1.7 원시 색이 허용되는 곳

`tokens.css`와, 서드파티 화면을 재현하는 `ChannelPreview`뿐이다. 그 밖의 hex·`rgb()`·`hsl()`·`oklch()`(css 파일 포함)와 Tailwind 기본 팔레트 클래스는 `pnpm lint`가 막는다. 채널 종류 고르기 같은 선택 표시는 브랜드 색이 아니라 다른 선택과 같은 `SELECTED_CELL`이다(§4.1). 브랜드 색 테두리는 3:1에 못 미치고, Slack의 분홍은 장애 빨강과 닮았다.

### 1.8 깊이 — 면의 네 단과 파생 토큰 (2026-12-22)

**면은 네 단이다.** 단마다 쓰는 자리가 정해져 있고, 같은 단끼리는 겹치지 않는다(카드 안에 카드가 없다).

| 단 | 토큰(유틸리티) | 쓰는 자리 |
|---|---|---|
| 0 바탕 | `bg`(본문), `bg-subtle`(사이드바) | 본문, 사이드바, 표·목록·설정처럼 카드 없이 놓이는 모든 것 |
| 1 카드 | `card` + `edge` + `highlight` + `shadow-card` | 요약 수치, 주요 차트, 업타임 묶음, 카드 보기의 항목, 장애 배너(§3.1) |
| 2 올라온 면 | `raised` + `edge` + `highlight` + `shadow-raised` | 사이드바 현재 위치, 선택된 세그먼트·페이지·칩·고르는 카드(`SELECTED_CELL`), 보조 버튼, 키 표시 |
| 3 떠 있는 면 | `float` + `edge` + `shadow-float` | 메뉴, `Select` 목록, 툴팁, 토스트, 대화 상자, 명령 팔레트, 오버레이 패널 |
| 눌린 바탕 | `sunken` | 세그먼트 트랙, 카드·떠 있는 면 안의 코드 블록·서브블록·안내 상자·복사할 값(`surface-sunken`), 진행 막대의 트랙 |

**값은 테마 토큰에서 계산한다.** 테마마다 새 색을 정하지 않는다. `tokens.css`에 어두운 계열(`color-scheme: dark`)과 밝은 계열의 두 묶음만 두고, 테마 블록의 `bg`·`text`·`surface`·`border`·`scrim`을 `color-mix(in oklab, …)`로 섞는다. 새 테마는 이 규칙을 그대로 물려받는다.

| 토큰 | 어두운 테마(다크·Mocha·Dracula·Tokyo Night·Gruvbox Dark) | 밝은 테마(라이트·Latte·Solarized Light) |
|---|---|---|
| `card` | `bg`에 `text` 5% | `surface`(= `bg`) |
| `card-top` (카드 위쪽 끝색, 아주 약한 명암) | `bg`에 `text` 7%. 카드는 `card-top` → `card` 세로 그라데이션 | `card`와 같다(명암 없음) |
| `raised` · `raised-top` | `bg`에 `text` 8% · 10% | `surface` |
| `float` | `bg`에 `text` 7% | `surface` |
| `sunken` | `bg` | `surface-hover` |
| `edge` (면의 1px 테두리) | `text` 9% 투명 | `border` |
| `highlight` (위쪽 밝은 선, 안쪽 1px) | `text` 6% 투명 | 없음(`transparent`) |
| `hover-fill` (카드·사이드바 위 hover) | `text` 7% 투명 | `surface-hover` |
| `press-fill` (`hover-fill`의 누름) | `text` 12% 투명 | `border` |
| `shadow-card` | `0 1px 3px` `scrim` | `0 1px 2px` `text` 6% |
| `shadow-raised` | `0 1px 2px` `scrim` | `0 1px 2px` `text` 10% |
| `shadow-float` | `0 0 0 1px` `edge`, `0 12px 32px` `scrim` | `0 0 0 1px` `edge`, `0 8px 24px` `text` 12% |

**유틸리티**(`index.css`, 2026-12-22 구현). 면 하나를 한 번에 그리는 것은 `surface-card`(카드: 위→아래 명암 + `shadow-card` + 반경 16px + 강제 색상 외곽선), `surface-raised`(올라온 면: 명암 + `shadow-raised`, 반경은 자리가 정한다), `surface-float`(떠 있는 면: `float` + `shadow-float` + 강제 색상 외곽선), `surface-sunken`(눌린 상자: `sunken` + 안쪽 1px `edge` + 반경 10px)이다. 떠 있는 면 안의 상자를 `surface-hover`로 칠하지 않는다: 다크·Mocha에서 `float`와 명도가 거의 같아 상자가 사라진다. hover도 `hover-fill`이다. 단색만 필요하면 `bg-card`·`bg-raised`·`bg-float`·`bg-sunken`, 카드·사이드바 위 hover는 `hover:bg-hover-fill`이다. `shadow-card`·`shadow-raised`는 안쪽 1px `edge` + 안쪽 위쪽 1px `highlight` + 바깥 그림자(`tokens.css`의 `--card-drop`·`--raised-drop`)를, `shadow-float`는 바깥 1px `edge` + `--float-drop`을 한 값으로 묶는다. 반경은 `rounded-card`(16)·`rounded-control`(10)이다. 옛 카드가 쓰는 `rounded-xl`은 화면을 옮길 때까지 8px로 남긴다.

- **카드는 바탕보다 밝다.** 그래서 `surface`가 아니라 `bg`에서 계산한다: Mocha·Tokyo Night·Gruvbox Dark는 `surface`가 `bg`보다 어둡다(공식 팔레트의 mantle). `surface`는 입력 바탕으로 남아, 카드 위의 입력은 한 단 눌려 보인다.
- **라이트 계열은 명암이 아니라 선과 그림자로 깊이를 낸다.** 바탕과 카드가 같은 색(`bg` = `surface`)이고 흰색은 더 밝아질 수 없다. 카드는 `border` 테두리와 2px 안의 옅은 그림자로, 올라온 면은 회색 바탕(`bg-subtle`·`sunken`) 위의 흰 면 + 테두리 + 그림자로 선다. 위쪽 밝은 선과 그라데이션은 없다: 흰 면 위에서는 보이지 않거나 얼룩이 된다.
- **유리 효과와 색 번짐은 없다.** `backdrop-filter`(blur 포함), 반투명 면, 유채색 그림자, 면의 색 테두리 빛을 쓰지 않는다. 대화 상자 뒤 스크림도 blur 없이 `scrim`만이다. 예외는 차트 주인공 선의 번짐 하나다(§4.2).
- **올라온 면은 hover와 모양으로 갈린다.** 다크·Mocha처럼 `raised`와 `surface-hover`의 명도가 거의 같은 테마가 있어(1.01:1), 선택은 채움만이 아니라 `edge` + `highlight` + 그림자, 글자색 한 단(`text-muted` → `text`)으로 말한다. 트랙이 없는 선택(`SELECTED_CELL`)은 `edge` 대신 3:1 선(`control-border`)을 쓴다(§4.1).

**새 면 위 대비** (2026-12-22, 시안 복사본으로 8개 테마를 계산). 글자 역할은 `card`·`card-top`·`raised`·`float` 위에서도 4.5:1이다. 구현 때 `check-theme-contrast.mjs`가 이 네 면을 대비 규칙(§1.3)의 면 목록에 더한다. 가장 낮은 값:

| 테마 | 카드/바탕 | `text-faint` 최저 | `crit-text` 최저 | `accent` 최저 |
|---|---|---|---|---|
| 다크 | 1.06 | 5.04 | 5.41 | 6.36 |
| 라이트 | 1.00(선·그림자) | 5.35 | 5.87 | 5.66 |
| Latte | 1.00(선·그림자) | 5.27 | 6.04 | 5.59 |
| Mocha | 1.09 | 5.98 | 5.75 | 6.56 |
| Dracula | 1.11 | 4.91 | 5.08 | 5.12 |
| Tokyo Night | 1.08 | 4.77 | 5.37 | 5.64 |
| Gruvbox Dark | 1.10 | 4.58 | 4.79 | 4.58 |
| Solarized Light | 1.00(선·그림자) | 5.27 | 5.73 | 5.78 |

올라온 면은 `raised`(8%)에서 `raised-top`(10%)으로 밝아진다. 처음 정한 10%·13%는 구현 때 `raised-top` 위까지 재니 Gruvbox Dark의 `text-faint`·`accent`가 4.25, Dracula·Tokyo Night의 `text-faint`가 4.49·4.44라 한 단 낮췄다(2026-12-22). 표는 `check-theme-contrast.mjs`가 재는 값이다. 상태 채움·`chart-1`·`fill-neutral`·`text-muted`·`text-faint`·`control-border`는 `card` 위 3:1 이상이다(차트 1~3단 선의 근거).

---

## 2. 타이포그래피

### 2.1 폰트

- **본문** Pretendard Variable → `--font-sans` (2026-11-29, 이전 Geist Variable + Spoqa Han Sans Neo). 한 벌이 한글·라틴·숫자를 모두 그린다. self-hosted다(`pretendard` 패키지의 동적 서브셋 CSS; CSP `font-src 'self' data:`, 외부 CDN 없음). 동적 서브셋은 글자 범위를 92조각(`unicode-range`, 조각당 8~45KB)으로 나눠 화면에 나온 글자가 든 조각만 받는다 — 개요 화면은 8조각 약 200KB다(이전 Spoqa 정적 3벌 545KB + Geist). 폴백은 `Pretendard`(로컬 정적판) → `-apple-system`·`BlinkMacSystemFont`·`system-ui` → `Apple SD Gothic Neo`·`Malgun Gothic` 순이다
- **굵기는 400/500/600 세 단계다(§2.4).** 가변 폰트라 600을 한글·라틴 모두 그대로 그린다(Spoqa 시절에는 한글 600이 700으로 떨어졌다). 400 아래(Light·Thin)는 쓰지 않는다. Pretendard 한글은 같은 굵기에서 Spoqa보다 가늘고 글자폭이 좁다 — 굵기 토큰은 그대로 두었다
- **숫자는 본문 폰트 + `tabular-nums`다.** Pretendard 숫자는 기본이 비례폭이다(24px에서 `1111` 42px, `8888` 58px). KPI·표·시간·매초 바뀌는 값(`마지막 갱신 N초 전`)처럼 자리 이동이 없어야 하는 곳은 `tabular-nums`(또는 `type-kpi`·`type-stat`)를 건다. 문장 안의 숫자(`모니터 8개`)는 비례폭 그대로 둔다
- **`font-mono`는 기계 문자열에만** — 코드·설정 블록(`<pre>`, YAML·명령어), 로그 메시지 본문·스택 트레이스, API Key·trace ID·span 이름, URL·경로·HTTP method+path, 이미지명·메트릭명, 로그 속성의 이름과 값, 로그 레벨 토큰(§1.5). 기준은 **"들여쓰기·줄 맞춤이 의미이거나, `l`/`I`/`1`·`O`/`0`을 가려 읽어야 하는가"**다. 폰트는 Geist Mono Variable(self-hosted)이다 — 로그·트레이스처럼 오래 읽는 화면이 OS와 무관하게 같은 모양이어야 해서 OS 고정폭 대신 웹폰트를 쓴다. 브라우저는 `font-mono` 글자가 화면에 있을 때만 파일을 받으므로 숫자를 뺀 뒤로는 개요·목록에서 내려받지 않는다. `<kbd>`·`<code>`·`<pre>`는 브라우저 기본값이 mono라는 점에 주의 — 단축키 표시(`Ctrl K`)는 UI 라벨이므로 `font-sans`를 건다(사이드바 `<kbd>` 하나 때문에 모든 페이지가 이 폰트를 받고 있었다). 한글 글리프가 없어 폴백 2순위가 Pretendard다 — 한글이 섞인 줄은 폭이 정확히 맞지 않는다(한글 줄 맞춤이 필요해지면 D2Coding 서브셋을 검토)
- **mono는 값에만 건다 — 라벨·분류명·제품명은 본문 폰트다.** `Docker Collector`·`Collector`·`OpenTelemetry Collector`·`Bot Token`·`Telegram`처럼 우리가 UI에 써 넣은 말은 mono가 아니다. 컨테이너(`<table>`, 메타 줄)에 `font-mono`를 걸면 라벨까지 같이 딸려오니, 해당 값 셀에 직접 건다. 값 하나를 여러 성격이 공유하는 prop(`detail={{label, value}}`)은 특히 주의 — 한쪽이 코드면 다른 쪽은 아닐 확률이 높다

### 2.2 역할별 타이포그래피

크기·행간·굵기는 `index.css`의 역할 유틸리티를 쓴다. 색·여백·정렬은 호출부가 정한다.

**본문 크기는 13px이다**(2026-11-29, G안). `index.css`가 `--text-sm`을 13px(줄 20px)로 다시 정의하므로 `type-body`·`type-label`·`type-control`과 `text-sm`을 쓰는 버튼·입력이 모두 13px이다.

**행간은 단위 없는 비율이 아니라 rem 값이다.** 13px에 1.5를 곱하면 19.5px라 줄 상자가 반 픽셀에 걸린다. 그래서 역할마다 정수 픽셀이 되는 rem을 정했다. 크기와 행간이 함께 rem이라 글자를 키워도 비율이 같다. 크기만 바꾸는 요소는 행간도 역할로 함께 바꾼다.

| 역할 | 클래스 | 크기 / 행간 | 굵기 |
|---|---|---|---|
| 페이지 제목 | `type-page-title` | 28 / 36px | 500, 자간 -0.02em (2026-12-22, 그전 24/600) |
| 섹션 제목, 대화 상자·패널 제목 | `type-section-title` | 16 / 24px | 600 |
| 카드 머리(수치·차트·업타임 카드의 이름), 카드 안 하위 제목 | `type-card-title` | 13 / 20px | 500, 색은 `text-muted` (2026-12-22, 그전 16/500) |
| 본문·설명·도움말 | `type-body` | 13 / 20px | 400 |
| 버튼·폼 라벨·조밀한 항목 제목 | `type-label` | 13 / 20px | 500 |
| 컨트롤·조밀한 행 안의 글(입력·선택 상자의 값, 표 칸, 메뉴·목록 항목) | `type-control` | 13 / 20px | 정하지 않음(400, 컨트롤이 500을 주면 그대로) |
| 표 헤더·배지·작은 버튼·키 표시 | `type-label-sm` | 12 / 16px | 500 |
| 메타·시간·짧은 보조 값(한 줄) | `type-caption` | 12 / 16px | 400 |
| 쌓이거나 감기는 12px 줄(두 줄 목록의 둘째 줄, 표 칸의 보조 줄, 두 줄 이상 감길 수 있는 12px 글) | `type-caption-stack` | 12 / 18px | 400 |
| 수치 카드·주인공 차트의 대표 수치 | `type-kpi` | 28 / 36px | 500, 자간 -0.01em, 고정폭 숫자 (2026-12-22, 그전 24/32) |
| 목록 카드 안의 작은 통계 | `type-stat` | 18 / 28px | 500, 고정폭 숫자 |

페이지 헤더는 [PageHeader](src/components/common/PageHeader.tsx)를 쓴다. **본문 1단계 섹션은 [Section](src/components/common/Section.tsx) 하나다** (2026-11-20 `SectionHeader`, 2026-11-21 `Section`으로 바뀜 — 제목 → 내용 간격(2026-12-18부터 12px `title`, §3.7)을 머리의 아래 여백이 아니라 섹션이 갖는다): 제목은 언제나 `type-section-title`(16px 600)이고, 개수·기간 같은 메타는 제목과 같은 기준선(`items-baseline`)에, 보기 전환·버튼은 제목 줄과 세로 가운데에 둔다. 설명은 둘째 줄이라 조작의 위치를 끌어내리지 않는다. 이전에는 h2 29곳이 16px, 10곳이 20px이라 같은 화면 안에서도 섞였고(로그, Docker 환경 상세), 메타가 제목 기준선에서 2~5px, 조작이 제목 중심에서 6~12px 어긋났다. 카드 머리와 카드 안의 하위 제목은 `type-card-title`(13px 500 `text-muted`)이다: 카드는 이름이 아니라 그 아래 큰 수치나 차트가 읽을거리라, 이름은 작고 흐리게 두고 값을 크게 둔다(Linear 시안). **섹션 제목은 그 안의 제목보다 작지 않다** — 섹션 16/600 > 카드 머리 13/500이다. 2026-12-05까지 섹션 제목이 14px라 h2 `인프라`가 그 아래 h3 `CPU`(16px)보다 작아 무엇이 무엇을 담는지 거꾸로 읽혔다. 화면마다 고치지 않고 두 역할의 관계로 정한다. 대화 상자·패널의 제목은 `type-section-title`이고 확인 대화 상자(`ConfirmDialog`)도 같다. 404 숫자만 별도 크기를 허용한다. 로고 워드마크는 `type-section-title`이다([BrandMark](src/components/layout/BrandMark.tsx)). 그 밖에 18px 이상 원시 크기(`text-lg`~)는 `pnpm lint`가 센다.

**숫자는 두 역할뿐이다** (2026-11-14). 대표 수치(KPI 카드, 업타임 상태 요약, 요청 추이 타일, 인프라 게이지, 응답 시간)는 `type-kpi`, 목록 카드 안에 나란히 놓인 작은 통계(API·로그·메트릭·인프라 카드)는 `type-stat`이다. 둘 다 500이고 고정폭 숫자를 역할이 건다. 이전에는 숫자가 11곳에서 16·18·20·24·30px, 400·500·700의 일곱 조합으로 갈려 있었다(같은 업타임 상세 안에서 24px/500과 30px/700). 400은 24px에서 가늘게 보이고 700은 페이지 제목과 겨룬다. 숫자 색은 상태가 있을 때만 싣는다(§4.1 KPI 설명문과 같은 규칙).

**수치 타일은 `Stat` 하나가 그린다** (2026-12-18, 2026-12-22 개정). 라벨 13/500(`type-card-title text-text-muted`) → 값 4px, 값 28/500(`type-kpi`) → 보조 줄 4px(`type-caption-stack text-text-faint`)이다. 수치 카드면 카드 안쪽 20px이다(§3.7). 단위는 길이로 두 단계다: 두 글자 이하(`%`, `건`, `회`, `ms`, `일`)는 숫자에 붙여 16/400(`text-base text-text-faint`), 그보다 긴 단위(`MB/s`, `일 남음`)는 12/400(`type-caption text-text-faint`)이다. 수치 카드에는 그림(막대·스파크라인)을 넣지 않는다(2026-12-22, 진단 F3). 예외는 둘이다: 업타임 띠, 그리고 서버 개요의 지표 카드(`MetricCards`, §4.7)에는 그 카드의 값이 최근 6시간 동안 어떻게 움직였는지 보이는 선 하나를 둔다(축·눈금·툴팁·최대값·장애 표시 없음)(2026-12-25). 간격은 아래 **숫자와 단위**의 규칙 하나를 따른다: `%`·한글 단위는 붙이고(`8일 남음`) 영문 단위는 길이와 상관없이 4px 띄운다(`87 ms`, `3.20 MB/s`). 분모(`6 / 13대`의 `/ 13대`)도 짧은 단위와 같은 16/400이다. 이전에는 같은 `%`가 개요 18/500, 서버 개요 12/400, 인프라 게이지 13/400이었고 서버 개요 칸은 안쪽이 가로 18·세로 14px였다. 업타임 모니터의 `99.95%`는 단위까지 24px였다.

**같은 값은 화면마다 같은 소수 자리다.** 사용률(CPU·메모리·디스크)은 소수 첫째 자리(`67.4%`), 업타임은 둘째 자리(`99.80%`), 처리량은 `formatThroughput`(MB/s 둘째 자리, KB/s 정수)이다. 업타임과 응답률은 둘째 자리 아래를 버려 쓰고, 실패가 있으면 `100.00%`가 되지 않는다(`uptimeFigure`). 오류가 있으면 오류율을 0으로 쓰지 않고 `0.1% 미만`으로 쓴다(`errorRateFigure`). 서버 개요가 CPU를 `67%`, 인프라 탭이 `67.4%`로 보여 다른 값처럼 읽혔다.

**제목은 두 단계다**: 독립 섹션(표·목록·이력처럼 그 자체로 읽는 구역: `장애 이력`, `오류 유형`, `Endpoint`, `전체 요청`)과 대화 상자 제목은 16/600 `type-section-title`, 카드 머리는 13/500 `type-card-title`이다. HTML 단계(h2·h3)는 문서 구조를 따르지만, 앞 형제보다 낮은 단계의 제목을 더 굵게 그리지 않는다. 2026-12-18까지 모니터 상세의 `장애 이력`(h3 16/500)이 `이번 장애의 기록`(h2 16/600)과 같은 급의 구역인데 한 단계 낮게 보였고, API 요청 탭의 `오류 유형`·`Endpoint`·`전체 요청`이 차트 제목과 같은 16/500이라 차트와 표가 한 급으로 읽혔다.

**역할 유틸리티와 같은 모양을 손으로 조합하지 않는다.** `text-sm font-medium`은 `type-label`, `text-xs font-medium`은 `type-label-sm`이다. 역할 위에 굵기를 덧씌우지 않는다(`type-body font-medium` → `type-label`). 둘 다 `pnpm lint`가 막는다. 여러 줄이 될 수 있는 문단(`<p>`)은 `type-body`다. 13px에 행간 20px(약 1.54)이라 한국어 산문이 읽기 편하다. 역할 없는 `text-xs`·`text-sm`·`text-base`와 `leading-*` 직접 지정도 `pnpm lint`가 막는다(§3.7 S6·S7).

크기 토큰은 `text-xs`(12), `text-sm`(13, 행간 20), `text-base`(16), `text-lg`(18), `text-xl`(20), `text-2xl`(24), `text-3xl`(30)이다. `text-[Npx]`로 임의 크기를 추가하지 않는다. 역할 유틸리티 위에 다른 크기·굵기·행간을 중복 지정하지 않는다.

**한국어 줄바꿈은 어절 단위다.** `body`에 `word-break: keep-all` + `overflow-wrap: anywhere`가 걸려 있다(2026-10-11) — 개별 요소에 `break-keep`을 다시 걸지 않는다. `break-all`은 기계 문자열(코드 블록·키·ID·경로)에만 건다. 사람이 읽는 글과 이름에 걸면 keep-all을 덮어 음절 사이에서 끊는다(`마이그레이│션`). 라벨의 대문자·자간은 §2.5를 따른다. 줄을 나누는 모양은 base 층이 정한다: `h1`~`h4`는 `text-wrap-style: balance`, `p`·`li`·`dd`·`figcaption`은 `pretty`다(320px에서 설명이 한 어절만 남은 마지막 줄로 끝났다). 줄을 바꿀지 말지(`text-wrap-mode`)는 건드리지 않으므로 `truncate`·`whitespace-nowrap`이 그대로 이긴다.

**12px는 배지·시간·차트 눈금·조밀한 데이터용이다.** 설명문·경고문·설정 도움말은 `type-body`를 사용한다. 같은 13px라도 제목은 500, 본문은 400으로 구분할 수 있다. 설명을 작게 줄여 제목과 구분하지 않는다. 로그 테이블·코드 블록은 12px를 유지할 수 있다.

### 2.3 제목과 강조

페이지 제목 28px·500, 섹션 제목 16px·600, 카드 머리 13px·500(`text-muted`), 조밀한 항목명 13px·500이다. 페이지 제목은 크기로, 섹션 제목은 굵기로, 카드 머리는 작고 흐린 글자로 위계를 준다(§2.2). HTML 헤딩 레벨은 문서 구조를 따르고, 시각적 등급은 역할을 따른다. 본문 전체를 굵게 만들거나 모든 값을 강조하지 않는다. 색만으로 상태를 전달하지 않는다.

### 2.4 굵기 — 400 / 500 / 600 (2026-12-22)

| 유틸리티 | 실제 굵기 | 용도 |
|---|---|---|
| `font-normal` | 400 | 본문·메타·일반 데이터, 수치의 짧은 단위 |
| `font-medium` | 500 | 버튼·라벨·항목명·배지, 페이지 제목, 대표 수치, 카드 머리 |
| `type-section-title` 안 | 600 | 섹션·대화 상자 제목, 로고 상호 |

세 단계뿐이다. 700은 쓰지 않는다: 쓰는 곳이 없었고(진단 D3), 문서에 남아 있으면 새 화면이 꺼내 쓴다. 페이지 제목은 28px라 500으로도 섹션 제목보다 무겁다. Pretendard는 가변 폰트라 600을 한글·라틴 모두 그대로 그린다. 600은 역할 유틸리티 안에만 있다(제목 위계를 역할이 정하게 하려는 규칙이다). 클래스로 `font-semibold`·`font-bold`·`font-extrabold`·Light를 쓰지 않는다(`pnpm lint`, `font-bold`는 구현 때 더한다).

### 2.5 대문자와 문장부호 (2026-10-27)

[Hallmark](https://github.com/Nutlope/hallmark)의 sloplint가 "기계가 조판한 티"로 잡는 규칙을 그대로 따른다. 결정과 예외의 근거는 [ADR 0009](../../docs/adr/0009-hallmark-label-and-punctuation-rules.md)에 있다. 이전에는 영문 라벨의 대문자·자간과 ` · ` 메타 줄을 허용하거나 규정했다.

- **대문자로 바꾸거나 자간을 벌리지 않는다.** 라벨·캡션·표 헤더·태그·칩·배지에 `uppercase`와 `tracking-wide` 이상을 쓰지 않는다. 영문도 같다(`API Key`, `Live Demo`). 대문자는 글자 자체가 대문자인 곳에만 남는다: 약어(`CPU`·`HTTP`·`TCP`), HTTP method(`GET`), 이니셜, 브랜드 표기(`Telegram`이지 `TELEGRAM`이 아니다). 로그 레벨·심각도처럼 서버 값을 보여 주는 토큰은 값 그대로 소문자다(`error`, `critical`)
- **한 줄에 띄어 쓴 가운뎃점(` · `)은 하나까지다.** 캡션이나 바이라인의 `A · B`는 된다. 사실이 셋 이상이면 열로 나눈다(`flex flex-wrap gap-x-3` 안의 `<span>`들). 같은 종류의 목록은 `, `로 잇는다(`errors.join(', ')`). `DetailMeta` status에는 `·` span을 넣지 않는다 — 행의 `gap-x-3`이 이미 구분한다. 붙여 쓴 한국어 열거 부호(`오류·경고`, `CPU·메모리·디스크`)는 맞춤법이지 구분자가 아니므로 그대로 쓴다
- **가운뎃점은 줄 끝이나 줄 머리에 홀로 남지 않는다** (2026-12-08). 글 안의 ` · `는 `utils/wordBreaks`의 `DOT`(양옆이 줄바꿈 없는 공백)로 잇는다: 줄은 점이 아닌 다른 낱말 사이에서 바뀐다. 좁은 칸의 짧은 사실은 `DotBreaks`로 쓴다: 조각끼리 줄이 나뉘고 그 자리의 점은 보이지 않는다(알림 규칙의 조건 `메모리 80% 초과` / `5분 지속`). 한 조각이 칸보다 길 때만 그 안에서 나뉜다. 숫자와 단위처럼 떨어지면 읽기 어려운 짝(`한 번`, 날짜의 `3월 7일`)도 줄바꿈 없는 공백(`\u00a0`)으로 묶는다. 문단의 `text-wrap: pretty`는 마지막 줄의 한 어절만 막는다
- **UI 문구에 줄표(`—`·`–`)를 쓰지 않는다.** 절은 콜론·쉼표·마침표·괄호로 잇는다(`진행 중 장애: payment-api`). 범위는 `~`다(`1~20`, `13:00 ~ 13:20`). **값이 없음(모름)은 `-`**다(§2.8). 코드 주석, mock 로그 메시지, 코드로 보여 주는 셸 예시는 UI 문구가 아니다
- **말줄임표는 `…` 한 글자다.** `로딩 중...`처럼 마침표 셋을 쓰지 않는다
- **마침표**(2026-12-27): 두 문장 이상이면 끝에도 찍는다. 한 문장인 토스트, 입력 칸 도움말, 빈 상태에는 찍지 않는다. 확인 창 본문은 한 문장이어도 찍는다. 인용은 `'…'`로 쓴다
- **화면과 문서에는 머리말, 띠, 연결 줄 같은 디자인 문서의 말을 쓰지 않는다** (2026-12-27)
- **푸터에 상투 문구를 두지 않는다.** `© 2026 EveryUp`까지만 쓰고 `All rights reserved`는 뺀다

`uppercase`·`tracking-wide(r|st)`·문자열 안의 `...`는 `pnpm lint`가 센다(§10). 가운뎃점과 줄표는 문맥으로 판단하므로 sloplint와 리뷰가 본다: `node ../../.claude/skills/hallmark/scripts/sloplint.mjs src --scope app --genre modern-minimal`(`web/frontend`에서). hallmark 스킬은 저장소에 없어 로컬에 설치한 곳에서만 돈다.

값과 기준은 괄호로 붙이고(`메모리 72.8%(기준 70%)`), 이상 항목 여럿은 `, `로 잇는다.

### 2.6 시각 표기 (2026-11-19)

**화면의 시각은 `ko-KR` 24시간제로 고정한다.** 브라우저 로캘을 따르면 한 화면에 `오전 05:21`과 `05:21 AM`, `Nov 17`이 섞였다(서버 화면 점검). 시간대는 브라우저를 따른다. 이전에는 차트 축(§4.2 `formatTimeTick`)에만 적힌 규칙이었다.

표기는 [`utils/incidentFormat.ts`](src/utils/incidentFormat.ts)의 함수로 만든다. 호출부에서 `toLocaleString` 옵션을 다시 조합하지 않는다.

| 함수 | 모양 | 자리 |
|---|---|---|
| `formatClock` | `05:21`, 초까지 `05:21:53` | 갱신 시각(`RefreshStatus`), 알림 채널의 시험 시각 |
| `formatDate` | `12월 5일` | 시각이 없는 날짜(90일 띠의 날, 고른 날짜). `YYYY-MM-DD` 키는 지역 자정으로 읽는다 |
| `formatAgo` | `8초 전`, `3분 전`, `2시간 전`, `4일 전` | 갱신 시각·마지막 수신·마지막 로그인(`RefreshStatus`, `TelemetryReceiptStatus`, `userDisplay`) |
| `formatIncidentTime` | 오늘이면 `05:21`, 그 전이면 `11월 17일` | 목록의 장애·이력 시각. 폭이 일정하다 |
| `formatTableTime` | 목록에 오늘 아닌 행이 있으면 `오늘 20:16`·`11월 12일 14:02`, 없으면 `20:16` | 표의 시각 칸(모니터 상세 이력). 한 칸에 시각과 날짜가 섞이지 않는다 |
| `formatDateTime` | 오늘이면 `05:21:53`, 그 전이면 `11월 17일 05:21:53` | 마지막 수집처럼 한 번 보이는 시각 |
| `formatDateTimeRange` | 같은 날 `11월 17일 05:21 ~ 06:21`, 날짜가 다르면 `11월 17일 23:55 ~ 11월 18일 00:05` | 차트 조회 범위와 선택한 구간. 체크 응답 시간의 조회 범위는 초와 시간대도 표시 |
| `formatFullDateTime` | `2026. 11. 19. 05:21:53` | 툴팁, 감사 기록 |
| `formatLongDate`, `formatLongDateTime` | `2027년 3월 25일`, `2026년 12월 30일 13:35` | 토큰과 링크의 만료. 문장에서 말하는 앞날의 시각이라 초를 쓰지 않는다 |

길이는 `formatDuration`이 만든다: 단위는 두 단계까지 쓰고 나머지가 0이면 붙이지 않는다(`2시간 0분` → `2시간`, `3일 0시간` → `3일`). 저장된 값(체크 주기, 유예 시간, 쿨다운, 수집 주기, 규칙의 지속 시간)은 `{ exact: true }`로 0이 아닌 단위를 모두 쓴다(90초 → `1분 30초`, 90분 → `1시간 30분`): 두 단계에서 자르면 저장한 값과 달라진다. 화면이 길이를 따로 만들지 않는다(2026-12-25: 함수가 여섯 벌이라 감사 로그 한 화면에 `90초`와 `1분 30초`가 함께 보였다). 밀리초(트레이스)는 `formatMs`다.

**숫자와 단위는 앱 전체에서 규칙 하나다** (2026-12-18). `%`와 한글 단위(`건`, `개`, `회`, `일 남음`, `건/s`)는 숫자에 붙이고(`72.8%`, `584건`), 영문 단위는 띄운다(`120 ms`, `3.2 MB/s`, `512 MB`). 판정은 `unitAttaches`(`utils/incidentFormat.ts`) 하나다. 글자로 이을 때는 `withUnit`이 줄이 갈리지 않는 공백을 넣고, 단위를 다른 크기로 따로 그릴 때는(`Stat`, 차트의 `ChartStats`·`ChartTooltip`·`ChartStatsLegend`, 메트릭 카드 머리) `unitGap`이 4px(`ml-1`)를 준다. 차트의 범례와 선 위 이름표(`경고 알림 > 512 MB`, `22:23 640 MB`), 업타임 목록의 응답 시간, 알림 규칙의 조건, 트레이스 시간, 컨테이너 응답 시간도 같은 함수를 쓴다. 이전에는 차트 머리가 `584 건`, 수치 타일이 `87ms`, 이름표가 `0.33건/s`와 `기준 512MB`처럼 자리마다 달랐다. 용량은 `formatGigabytes`가 1024 GB부터 TB로 바꾸고(`2.0 TB`), 코어 수는 `formatCores`(`코어 8개`), 용량 줄은 `formatCapacity`(`27.1 GB / 32.0 GB`)가 만든다(`utils/systemTransform.ts`).

서버 화면과 그 탭 안에서 그려지는 컴포넌트(로그·트레이스·API 요청 행, `TracePanel`, 요청 추이, 응답 시간 카드), 컨테이너 페이지의 같은 탭, 개요, 직접 연결 패널(`DirectConnectionMeta`)이 이 함수를 쓴다. 2026-11-19 최종 수정 전에는 트레이스 목록이 12시간제(`오후 03:21:53`), `TracePanel`이 `en-US`였고 몇 곳이 옵션을 직접 조합했다. 로그 행은 오늘이 아니면 `11월 17일 05:21:53`이다(이전 `11. 17. 05:21:53`).

**`toLocale*`가 남은 곳**(2026-11-19, `git grep -n "toLocale" -- web/frontend/src` 기준). 화면의 시각을 새로 만들 때 이 목록에 더하지 않는다.

| 위치 | 까닭 |
|---|---|
| `components/charts/chartTheme.ts`의 `formatTimeTick`·`formatTimeLabel` | 차트 축과 차트 툴팁 제목. `ko-KR`, `hourCycle: 'h23'`이라 규칙과 같다(§4.2) |
| `utils/incidentFormat.ts` | 공용 함수 자체 |
| `UptimeMonitorDetail`·`features/uptime/historyDays.ts`의 `toLocaleDateString('sv-SE')` | 화면 표기가 아니라 날짜 키(`YYYY-MM-DD`) |
| `ResponseTimeCard`·`features/maintenance/maintenanceText.ts`의 `Intl.DateTimeFormat` | 시간대 이름만 얻는다 |
| `ChannelPreview`의 메시지 미리보기 2곳 | 외부 서비스(Telegram 등) 화면을 재현한다. `hourCycle`이 없어 12시간제(`오후 03:21`)로 나오며, 이 규칙 밖이다 |
| 숫자의 `toLocaleString()` | 시각이 아니다(천 단위 구분) |

### 2.7 용어 (2026-12-02, UX 점검 결정 · 2026-12-07 보강)

같은 뜻은 모든 화면에서 같은 단어로 쓴다. 점검에서 한 화면 안에 `에러만` 칩과 `오류 1`이 같이 있었고, 컨테이너의 `Uptime`은 제품의 업타임과 다른 뜻이었다.

| 쓴다 | 쓰지 않는다 | 비고 |
|---|---|---|
| 오류 (`오류 로그`, `오류율`, `오류만`) | 에러 | 로그 레벨 원문(`error`, `ERROR`)은 데이터라 그대로 둔다 |
| 업타임 | 가용률, 헬스체크 | 모니터가 정상으로 응답한 비율과 그 기능의 이름 |
| 응답 시간 | 지연 시간 | `p95`처럼 백분위를 붙여도 같다(`응답 시간 p95`). 업타임 체크의 지연은 `체크 응답 시간`(카드 제목)·`체크 응답 42 ms`(머리말 줄)이고, 실제 요청의 지연은 `p95`다(2026-12-20: 컨테이너 한 화면에서 체크 `30 ms`와 요청 `p95 504 ms`가 같은 `응답 시간`이었다) |
| 체크 주기 | 확인 주기, Interval, 수집 간격, `N초마다`만 단독으로 | 업타임 모니터가 체크하는 간격. 환경 설정의 `EveryUp이 설치된 서버의 CPU·메모리 수집 주기`는 다른 값이다 |
| 실행 시간 | Uptime | 컨테이너가 켜져 있던 시간. `Runtime`·`Image`처럼 기술 이름인 속성은 영어로 둔다 |
| 방식 (`웹 주소 (HTTP)`, `포트`, `Ping`, `하트비트`) | Protocol, TCP, ICMP | 모니터의 확인 방식. 규격 이름이 아니라 하는 일로 부른다(`MONITOR_TYPE_LABEL`). 추가 목록에서는 `포트 (SMB, 원격 데스크톱, SSH, DB)`처럼 예를 붙이고, 확인 대상은 아는 포트면 이름을 붙여 `10.0.0.5:445 (SMB)`다(`monitorAddress`) |
| 살펴볼 서버 | 주의 필요 | 개요의 섹션 이름. 상태 단어(`확인 필요`)와 겹치지 않게 상태가 아닌 이름을 쓰고, 대기 서버는 넣지 않는다(§4.8) |
| 확인 대기 | 장애 (첫 신호 전) | 새 하트비트 모니터는 첫 신호를 받기 전까지 확인 대기이고, 장애는 첫 신호 이후부터 센다 |
| 업타임 · 90일 (열·칸 이름) | 90d 업타임 | 기간은 이름 뒤에 ` · `로 붙인다(서버 목록·개요의 열, 업타임 탭의 열과 카드, 서버 개요의 업타임 카드, `평균 응답 · 24시간`, `최근 체크 · 10회`). 대표 업타임은 90일이고 24시간은 툴팁이 아니라 값 아래 보이는 보조 줄 `24시간 99.55%`다(2026-12-19, 2026-12-20 툴팁 제거). 모양은 `formatUptimePair(90일, 24시간)`(`features/uptime/monitorKind.ts`) 하나다. 모니터·서버 개요의 업타임 카드(`uptimeStat`)는 `업타임 · 90일` 하나가 큰 수치이고 보조 줄이 `30일 99.98% · 24시간 99.55%`다. **띠와 숫자의 기간이 다르면 열 머리가 각각의 기간을 말한다**: `24시간` 띠 열 + `업타임 · 90일` 숫자 열(서버 목록), 개요의 업타임 모니터 카드는 머리의 `90일` + 띠 아래 축 `24시간 전`·`지금`(§4.8, 2026-12-22 `UptimePeriodHead` 삭제). 툴팁으로 설명하지 않는다(2026-12-20) |
| 응답률 (`응답률 · 90일`, `컨테이너 응답률 · 90일`) | 업타임 (Docker 컨테이너 체크의 값으로), `지난 90일 · 99.87%` 캡션 | Docker Collector가 보는 컨테이너 상태 체크의 정상 비율. 업타임 모니터의 업타임과 다른 값이라 이름이 다르다. 서버 개요와 컨테이너 탭은 서버의 컨테이너 전체라 `컨테이너 응답률`, 컨테이너 페이지는 `응답률`이고 모양은 업타임 카드(`UptimeOverview`)와 같다 |
| 수신 / 송신 | In / Out, 받기 / 보내기 | 네트워크 값. KPI 칸과 차트 선 이름표가 같은 말을 쓴다 |
| 진행 중 / 복구 | 진행중, 해소, 해결, 해결됨 | 장애 이력의 끝 표시(개요의 최근 장애, 컨테이너 탭의 장애 이력). `복구 알림`, `확인 처리 없이 복구`와 같은 말이다 |
| 진행 중 장애 | 활성 장애 | `활성`은 active를 옮긴 말이다 |
| 체크 (업타임 검사 한 번), 실패한 체크 | 확인 (검사 한 번의 뜻), 단발 실패 | 체크 띠, 최근 체크. 응답 시간 카드, 장애 이력, 필터 칸이 같은 `실패한 체크`를 쓴다. `확인`은 확인 처리, 확인 필요, 확인 대기, 확인 불가, 모니터의 `마지막 확인`에만 쓴다 |
| 체크 실패 (알림 규칙의 지표) | HTTP 상태 | 업타임 체크가 실패했는지만 본다. 상태 코드를 비교하지 않으므로 연산자와 임계값이 없다. 저장값은 `http_status` 그대로다. 실패한 기록 하나를 가리킬 때는 `실패한 체크`다(2026-12-27) |
| 확인 처리 (장애를 맡는 버튼·링크), 확인 처리 취소 | 장애 확인, 확인하기, 확인 해제, 확인 (단독 버튼) | `확인 필요`·`확인 대기`와 갈리도록 맡는 일에는 `처리`를 붙인다(2026-12-27) |
| 담당자, 담당자 없음 | 맡은 사람 | 장애를 확인 처리한 사람 |
| 확인 불가 (상태·수치·탭 칸의 조회 실패) | 불러오지 못함 | 섹션 자리의 문장은 `{대상}을 불러오지 못했습니다`다(§2.8) |
| 마지막 갱신, 갱신 실패, 자동 갱신 | 마지막 확인 (갱신 상태에서) | 화면 데이터를 다시 받은 시각(`RefreshStatus`). 업타임 모니터 메타의 `마지막 확인`(마지막 체크 시각)은 다른 값이라 그대로 둔다 |
| 마지막 수신, 수신 대기 | 마지막 수집, 데이터 대기 중, 아직 없음, 첫 요청 대기 | 앱·Collector가 보낸 데이터를 받은 시각과 아직 받지 못한 상태. `수집`은 EveryUp이 직접 가져오는 것(`EveryUp이 설치된 서버의 CPU·메모리 수집 주기`, `수집 중`)에 쓴다 |
| 수신 끊김 | 보고 끊김, 보고 없음, 수집 중단, 수집 지연, 데이터 확인 필요 | 받던 데이터가 오지 않는 상태(확인 필요). 한 번도 받지 못했으면 `수신 대기`다. 기본 알림 규칙의 이름은 `서버 데이터 수신 끊김`이다(2026-12-27) |
| 24시간 수신 없음 | 수신 끊김 (로그 요약에서) | 로그가 24시간 오지 않은 앱. 중립색이다(앱은 조용해도 정상이다, §5.4). `수신 끊김`(확인 필요)은 인프라 Collector·텔레메트리 수신이 끊긴 경우에만 쓴다 |
| 연결 중지됨 (상태), 연결 중지 (버튼) | 중지됨, 연결 비활성화됨 | 사용자가 멈춘 앱·연결. 장애가 아니라 대기 모양에 muted 글자다(§1.4) |
| 일부 실패 N일, 절반 이상 실패 N일 | 전체 실패 N일 | 90일 띠의 날. 업타임 50% 미만인 날을 센다 |
| `{대상} 추가` (만드는 버튼과 그 창의 제목·제출) | 만들기, 생성, `새 {대상}` | `다시 만들기`(재발급)는 다른 동작이라 둔다 |
| 수정 | 편집 | |
| 성공 상태 코드 | 기대 상태 코드 | 웹 주소 모니터가 정상으로 보는 응답 코드 |
| 하트비트 URL | 신호 주소 | 작업이 호출하는 주소. 하트비트가 보내는 `신호`는 그대로 쓴다 |
| 메트릭 (메트릭 탭) | 지표 | 알림 규칙 폼에서 규칙의 값을 고르는 칸만 `지표`다(메트릭 규칙은 `메트릭 이름`). `호스트 지표`는 기능이면 `인프라`, 값이면 `호스트 메트릭`이다 |
| 기준 초과, 복구 | 임계값 초과, 회복 | 칸 이름 `임계값`은 그대로 둔다 |
| 정상 (알림 규칙의 상태) | 조용함 | 발동 중·정상·꺼짐 |
| Docker Collector 연결 해제 | Docker Collector 비활성화 | 메뉴, 확인 창, 토스트, 감사 로그, 문서가 같다 |
| 권한 (API 토큰) | 범위 | Docker Collector의 `수집 범위`는 다른 개념이라 둔다 |
| 바디 (요청·응답의 내용) | 본문 | 로그의 본문은 둔다 |
| healthcheck (`healthcheck 실패`) | 상태 확인, 헬스체크 | Docker의 `HEALTHCHECK` |
| 재시작 | 다시 켜기 | 앱을 다시 켜는 일 |
| 켜짐 / 꺼짐, 켜기 / 끄기 | 활성 / 비활성, 활성화 / 비활성화 | 알림 규칙·채널·기능의 스위치. 사용자 계정의 `비활성화`(로그인을 막는 일)는 다른 개념이라 둔다 |
| 직접 입력 (버전 화면의 버튼, `수집` 열의 값) / 자동 | 수동 등록, 버전 추가 | 버전은 대부분 자동으로 수집하므로 만드는 버튼이 `{대상} 추가`가 아니라 어떻게 들어오는 값인지 말한다 |
| 쓰는 곳 | 위치, 사용처 | 프로그램을 쓰는 서버·컨테이너·앱(버전 화면) |
| 일시정지 / 재개 | 일시 중지, 다시 시작 | 업타임 모니터. 앱 재시작 안내와 컨테이너의 `재시작 N회`는 다른 개념이다 |
| 선택하세요 | 고르세요 | 선택 상자, `선택한` 같은 말과 맞춘다 |
| -하세요 | -해 주세요 | 안내 문장의 끝. 한 화면에서 섞지 않는다 |
| Webhook | 웹후크 | 기술 이름은 영어로 둔다 |
| API 요청 | HTTP 요청 | 기능과 데이터의 이름 |
| DB | 데이터베이스 (연결한 대상으로) | 연결한 DB 하나. `데이터베이스`는 그 안의 `shop` 같은 이름에만 쓴다 |
| 막힌 쿼리, 막고 있음, 대기 중 | 블로킹, 락 경합 | 잠금이 풀리기를 기다리는 쿼리와 그 잠금을 잡은 세션 |
| 한도 (`접속 수 85개(한도 100개)`) | 최대 | 넘을 수 없는 값. 그래프의 `최대`(가장 높았던 값)와 섞이지 않는다 |
| 오류 유형, 전체 요청 | 오류 묶음, 요청 결과, 오류 그룹 | API 요청 탭의 두 목록(§4.2 요청 화면). 유형 하나는 같은 Endpoint가 같은 상태 코드·메시지로 실패한 요청들이다 |
| 평소보다 높음, 평소 수준 | 비정상, 정상, 오류율 높음 (API 요청의 판정으로) | API 요청 띠의 판정. 지난주 같은 시간과 견준 말이라 상태 단어가 아니다(§5.4 수집 문구). 오류율이 기준(20%)을 넘은 것은 판정 글이 아니라 상태 `▲ 확인 필요`다(§5.2, 2026-12-20). 그 까닭의 이름은 `오류율 기준 초과`다(§5.4) |
| 발송 (`발송 이력`, `최근 발송`, `발송 28건`) | 전송 | 알림을 보내는 일의 명사 |
| 표 (목록 보기) | 그리드 | 보기 전환의 이름(`표`·`카드`, 묶음 `보기 방식`)과 표의 이름(`{대상} 표`) |
| 다시 설치 | 재설치 | Docker Collector |
| Docker 소켓 | Docker socket | |
| OpenTelemetry (화면 문구) | OTel, OTLP 메트릭 | 코드와 설정 파일 이름은 그대로 둔다 |
| 수집 범위 | 수집 프로필 | Docker Collector가 모으는 기능의 묶음 |
| 확인 중 | 진단 중 | 설정 가이드의 단계 |
| 인프라 | 호스트 메트릭 | 설정 가이드의 기능 이름 |
| 상태 코드 | 상태코드 | |
| API Key 재발급 | 키 재발급, 설정 다시 받기 | 수집 키는 늘 `API Key`다(§4.11). Bot Token·Webhook URL을 `API Key`라 부르지 않는다. 같은 재발급을 다른 이름으로 부르지 않는다: 앱의 수신 대기 빈 상태, 인프라 빈 상태, 연결 정보, 확인 창의 버튼이 모두 `API Key 재발급`이다(2026-12-08 소유자 결정) |
| Ping | PING | 모니터 방식 이름 |
| 필터 해제 | 필터 초기화, 거르기 풀기 | 걸러서 비었을 때 검색어와 필터를 함께 지우는 버튼. 화면 문구에 `거르기`를 쓰지 않는다. 필터 묶음의 `aria-label`도 `상태 필터`·`유형 필터`·`연결 방식 필터`다(2026-12-05) |
| EveryUp 서버, EveryUp 데이터베이스 | 서버 오류 (EveryUp 자신의 실패) | 이 앱에서 `서버`는 사용자가 모니터링하는 서버다. EveryUp 자신이 실패하면 주어를 밝힌다(`utils/errors.ts`) |
| 초기 설정 | 처음 설정, 최초 설정 | 관리자 계정을 만드는 첫 화면(감사 로그 `auth.setup`). OpenTelemetry 안내의 `이미 사용 중 / 처음 설정`은 사용 경험을 묻는 다른 뜻이라 둔다 |
| 모든 계정 삭제 | 계정 초기화, 초기 설정으로 돌아가기 | 섹션·창의 제목, 버튼, 감사 로그의 동작 이름. 서버와 데이터는 남으므로 `초기화`라고 하지 않는다. 성공 토스트는 `모든 계정을 삭제했습니다. 관리자 계정을 새로 만드세요.` |
| 로그인 ID | 사용자 이름, 아이디 (EveryUp 계정의 뜻일 때) | 로그인 칸의 라벨과 자리 표시(`예: admin 또는 이메일`), 검증(`로그인 ID를 입력하세요`), `INVALID_CREDENTIALS`, 계정 복구 안내, 초대 패널의 도움말(`로그인 ID로 씁니다. 메일은 보내지 않습니다.`), 감사 로그가 같은 말을 쓴다. 알림 채널 SMTP의 `사용자 이름`은 메일 서버의 계정이라 그대로 둔다 |
| 표시 이름 | 이름 (초대 수락 화면의 칸) | 다른 사용자에게 보이는 이름이다. 로그인 ID와 다른 값이다 |
| 로그아웃 (`모든 기기에서 로그아웃`, 체크 상자는 `다른 모든 기기에서 로그아웃`) | 모든 곳에서 로그아웃, 로그인이 끊깁니다, 세션 종료 | 세션을 끊는 일이다. 계정의 `비활성화`(로그인을 막는 일)와 다르다 |

상태 단어(`장애`, `확인 필요`, `대기`, `정상`)는 §5.1의 네 가지뿐이다. 차트 기준선도 `주의`·`위험`이 아니라 이 단어를 쓴다. 사용률 단계는 70% `확인 필요` 하나이고 `위험` 단계는 없다(§5.4).

`채널`(알림을 보내는 곳)과 `연결`(데이터가 들어오게 하는 일, §9.17)은 서로 다른 개념이라 바꿔 쓰지 않는다.

### 2.8 값이 없을 때 (2026-12-02)

값이 없는 까닭에 따라 표시가 다르다. 셋을 한 모양으로 뭉치지 않는다.

| 까닭 | 표시 | 예 |
|---|---|---|
| 연결했지만 값이 아직 없거나 모른다 | `-` 하나. 줄표(`—`)·`N/A`·`없음`을 쓰지 않는다. 표와 KPI의 `-`에는 뜻을 준다: 공용 `NoValue reason`이 보이는 사람에게는 툴팁(`데이터 없음` 등), 화면 낭독기에는 `aria-hidden`인 `-` 대신 같은 뜻의 `sr-only` 글을 준다. 기본은 Tab 지점이라 키보드·터치로도 까닭을 열고, 링크·카드·버튼 안이면 `focusable={false}`다. 값이 '없음'으로 정해진 것(만료 없음)은 `없음`이다 | 응답 시간 `-`, 30일 업타임 `-` |
| 조회가 실패했다 | `확인 불가`(상태·수치·탭 칸 자리) 또는 `불러오지 못했습니다` + `다시 시도`(섹션 자리, `LoadErrorBanner`. 조사 을/를은 `objectParticle`이 대상 이름의 끝소리로 고르고, 실패한 출처가 여럿이면 `, `로 잇는다). `-`를 쓰지 않는다. **0, `없음`, 빈 상태, 정상으로 보이지 않는다**. 모달 대화 상자가 열려 있을 때의 실패는 창 안의 `role="alert"` 문단이다(§7 토스트) | 서버 상세 탭의 `확인 불가`, 설정의 점검 시간 줄 |
| 그 기능을 연결하지 않았다 | 칸을 비우고 행마다 한 번만 말한다(`인프라 미연결`, 이름 아래 줄). 칸마다 `연결 전`을 반복하지 않는다. 탭은 보조 문구 `연결 전`(§4.6) | 업타임만 쓰는 서버의 CPU·메모리·디스크 칸 |

0은 측정한 값이 0일 때만 쓴다. 조회 실패 뒤의 0은 "문제없음"으로 읽혀 모니터링 도구가 모르는 상태를 정상으로 말하게 된다(UX 점검 H1, H5, M14).

**조건을 바꾸거나 다시 불러오는 동안에는 이전 자료를 남긴다** (2026-12-31, `useHeldQuery`). 요청 추이, 오류 유형, Endpoint, 전체 요청, 로그 발생량, 로그 목록이 같은 방식이다.

- 누른 조작(기간, 레벨, 쪽)은 바로 바뀌고, 자료는 **그 자료의 기간 이름·축·단위와 함께** 흐리게 남는다(`staleClass`: `opacity-60`, 200ms 뒤부터라 응답이 바로 오면 깜박이지 않는다). 새 자료가 오면 이름, 숫자, 축이 한꺼번에 바뀐다. 이름은 고른 조건이 아니라 받은 자료가 정한다: 24시간의 584건을 `최근 1시간 요청 584건`이라고 말했다.
- 같은 조건을 다시 불러오다 실패하면 보던 값을 남기고 그 자리에서 `최신 …을 불러오지 못했습니다`라고 말한다. 새 조건의 자료를 받지 못하면 이전 조건의 자료를 지우고 실패만 보인다. 실패한 채 자동 갱신하는 동안에도 안내의 높이는 그대로다.
- 앱이나 컨테이너가 바뀌면 이전 자료를 남기지 않는다.

---

## 3. 레이아웃

### 3.1 카드와 선 (2026-12-22, Linear 개정)

**카드는 묶음 자체가 하나의 읽을거리일 때만 쓴다. 나머지는 바탕 위에 두고 선과 간격으로 나눈다.** 카드는 §1.8의 1단(`card` + `edge` + `highlight` + `shadow-card`, 반경 16px, 안쪽 20px)이다.

| 대상 | 규칙 |
|---|---|
| 요약 수치 | 수치 하나가 카드 하나다(`StatCard`). 카드 사이 16px(`gap-tile`). 넓은 화면 4열, `md` 2열. 2026-12-22까지는 테두리 하나를 세로선으로 나눈 요약 띠였다 |
| 주요 차트 | `ChartCard`. 화면의 주인공 차트, 인프라 2×2, 메트릭 보드의 각 차트, 요청 추이 |
| 업타임 묶음 | 업타임 모니터 목록 카드(개요), 업타임 카드(`UptimeOverview`: 90일 수치 + 띠), 장애 카드(`IncidentCard`), 응답 시간 카드. 장애 이력 표는 카드 밖 바탕 위다(§4.14) |
| 카드 보기의 항목 | 카드 보기를 고른 목록의 항목 하나(`.card-interactive`) |
| 장애 배너 | 카드 면 + 앞의 장애 모양 + `crit-text` 제목. 붉은 바탕·붉은 테두리 상자는 쓰지 않는다(2026-12-22, 그전 `crit-bg` + `crit-border`) |
| 페이지 섹션 | 카드로 감싸지 않는다. `Section`(16px 600 제목 + 흐린 메타 + 오른쪽 조작, 제목 → 내용 12px) 사이는 `gap-section`(32px)이고 선은 긋지 않는다. 맨 위의 제목 없는 '지금 상태' 덩어리 뒤는 40px(`gap-summary`, §3.7)이다. 알림 폼처럼 한 기둥에 단계를 잇는 폼만 `section-stack`(32px + 선 + 32px)이다 |
| 표·목록 | 카드 없이 바탕 위에 둔다. `ResourceTable`: 흐린 12px 열 이름, 행마다 위 1px `border`, 표 맨 아래 선 하나, 한 줄 행 44px. hover 채움(`surface-hover`, 네모)은 행이 이동할 때만이다. 두 줄 목록(`ListRow`)도 같은 선으로 나눈다 |
| 머리말·탭 | 제목 줄 아래 선이 없다. 탭 줄은 아래 1px `border` 하나에 선택 탭만 2px `text` 밑줄 |
| 정의 목록(`DetailMeta`) | 행마다 선을 긋지 않는다. 대상 상세에서는 접혀 있다(§4.7) |
| 입력 컨트롤 | `field` 유틸리티: 바탕 `surface`, 쉴 때 `border-strong`(`prefers-contrast: more`에서는 `control-border`), hover `control-border`, 포커스 `focus` + 후광, 반경 10px(§6 필드 모양) |
| 코드·명령 블록 | 테두리 없이 `bg-sunken`, 반경 10px(카드 안이면 안쪽 반경 규칙, §3.2) |

**카드 안에 카드를 넣지 않는다.** 카드 안에서 묶음이 더 필요하면 테두리 없는 `bg-sunken` 서브블록이거나 선 하나다. 카드 안의 표는 카드 틀 없이 선만 있다. 표·목록을 카드로 감싸지 않는다: 행 사이 선과 카드 테두리가 겹쳐 상자 속 상자가 된다.

**모든 것을 카드로 만들지 않는다.** 한 화면의 카드는 맨 위 '지금 상태' 덩어리와 주요 차트까지다. 그 아래 목록·이력·설정은 바탕 위의 섹션이다. 카드가 화면의 대부분을 덮으면 카드가 구분의 뜻을 잃는다.

### 3.2 반경 (2026-12-22)

| 값 | 유틸리티 | 용도 |
|----|----|------|
| 16px | `rounded-card` | 카드, 대화 상자, 명령 팔레트 |
| 10px | `rounded-control` | 버튼, 입력, 선택 상자, 세그먼트 트랙, 사이드바 항목, 검색 버튼, 메뉴·`Select` 목록, 토스트, 코드 블록, 고르는 카드 |
| 8px | `rounded-lg` | 10px 트랙 안 2px 여백의 선택 칸(세그먼트 칸), 16px 틀 안 8px 여백의 줄(명령 팔레트 결과 줄), 툴팁 |
| 6px | `rounded-md` | 10px 메뉴 안 4px 여백의 항목(`OverflowMenu` 항목, `Select` 옵션), 키 표시, 두 줄 목록의 hover |
| 4px | `rounded-sm` | 배지 |
| 2px | `rounded-xs` | 업타임 띠의 칸 |
| 원 | `rounded-full` | 필터 칩, 아바타, 상태 점, 토글 |

**안쪽 반경 = 바깥 반경 − 그 사이 간격.** 겹친 모서리가 나란해진다. 간격이 바깥 반경보다 크면(카드 안쪽 20px) 안쪽 요소는 자기 단의 반경을 쓴다(카드 안의 버튼은 10px). 밀기 패널과 사이드바처럼 화면 가장자리에 붙는 면은 반경이 없다. `rounded-2xl` 같은 크기 이름은 쓰지 않고 위 이름만 쓴다(`pnpm lint`). 2026-12-22까지는 상자·버튼·입력이 모두 8px였다.

### 3.3 본문 그리드

`MainLayout` 본문 래퍼: `p-4 sm:px-6 sm:py-6 lg:px-8 lg:pt-1 lg:pb-10 page-stack page-frame mx-auto`. 위 여백은 4px이라 제목이 상단 띠(64px) 바로 아래에서 시작하고, 모든 화면이 이 값을 쓴다(2026-12-22 승인 시안. 그전 28px). 최대 폭 **1160px** 가운데 정렬이고 본문·상단·하단이 같은 `page-frame`을 쓴다. **본문의 왼쪽 끝과 오른쪽 끝, 좌우 여백은 모든 메뉴가 같다** (2026-12-24 소유자 요청): 메뉴를 옮겨도 경로·제목·본문·주 버튼의 자리가 움직이지 않고, 한쪽으로 쏠리거나 혼자 좁은 화면이 없다. 화면마다 다른 틀 폭을 만들지 않는다. 표는 열이 많든 적든 틀이 아니라 열 폭으로 조정한다(남는 폭은 짧은 열이 `@4xl:w-*`로 나눠 갖는다). 입력 칸처럼 좁은 것이 맞는 내용은 그 칸의 폭만 제한하고, 제목·주 버튼·구분선은 틀의 양 끝에 둔다. 밀기 패널이 열린 동안만 오른쪽 끝이 줄어든다(§7). 2026-12-22까지는 설정 하위 화면이 960px, 서버 목록이 1536px이라 제목이 옆으로 움직였고, 2026-12-23에는 왼쪽만 맞춰 1920에서 서버 목록의 여백이 왼쪽 273px·오른쪽 32px, 설정 홈은 560px이었다. e2e `no-overflow`가 1440·1920에서 양 끝과 여백을 잰다. 메트릭 카드가 두 장 이하면 넓은 폭에서도 2열을 상한으로 둔다. 상단 줄(`AppHeader`)도 선만 전체 폭이고 내용은 같은 틀(`mx-auto page-frame px-8`)이라 경로가 본문 h1과, 오른쪽 끝이 머리말 주 버튼과 같은 세로선에 선다. 본문 스크롤 영역의 `[scrollbar-gutter:stable]`도 똑같이 걸어 스크롤 막대 폭만큼 어긋나지 않게 한다(2026-12-05, 그전에는 폭 제한이 없어 1920px에서 경로와 h1이 257px 떨어졌다). 환경 설정 홈도 같은 틀이고, 배치와 줄의 규칙은 §3.12가 정한다. 제목은 `및`이 아니라 `과`·`와`로 잇는다. 모든 계정 삭제 확인 창은 `삭제`를 직접 입력해야 `모든 계정 삭제`가 켜진다(모든 계정을 지우고 되돌릴 수 없는 작업이라 버튼 한 번으로 끝내지 않는다).

**짝이 벌어지지 않게 (2026-12-18, 2026-12-24 고침)** — 이름과 그 값·조작이 짝인 줄은 조작을 줄의 오른쪽 끝으로 밀지 않는다. 짧은 이름 옆의 스위치가 수백 px 떨어져, 행을 따라가려면 화면을 가로질러야 했다. 화면을 좁히는 대신 열을 맞춘다. **예외는 줄 전체가 한 버튼인 값 줄이다**(환경 설정 첫 화면, §3.12): hover와 포커스가 이름과 값을 한 줄로 묶고, 줄 폭은 본문 틀이 아니라 704px 열이다.

### 3.4 내비게이션 셸

- `lg` 이상: 좌측 `Sidebar`(로고 → 검색 → 메뉴 → 서버 상태 → 데모 상자(데모 모드만) → 계정) + 상단 `AppHeader`(경로 + 오른쪽 자리. 종은 2026-12-19에 지웠다: 사이드바 `알림`과 같은 목적지). `Header`는 `lg:hidden`으로 모바일 전용 (2026-11-29, G안)
- `lg` 미만: `Header`(로고 + 검색만) + `BottomNavMobile`. 알림·환경 설정은 하단 내비(`알림`, `더보기`)가 맡는다 — 768~1023px의 `Header`에 종·톱니가 더 있어 같은 목적지가 위아래 두 번 나왔다(2026-12-05 삭제).
- **제품 표기는 [`BrandMark`](src/components/layout/BrandMark.tsx) 하나다**(28×24px 마스코트 + 8px + `type-section-title` 16/600 상호, 색은 `text`). 크기는 이 컴포넌트에만 적는다. 그림 파일(`logo.webp`)은 투명한 여백 없이 잘라 두어 적은 크기가 곧 보이는 크기다(2026-12-23, 소유자 피드백 "마스코트가 너무 작다". 그전에는 24px 상자의 1/3이 여백이라 그림이 16px로 보였다). 문서 사이트 머리말(`docs/public/images/logo-mark.webp`)도 같은 그림, 같은 크기다. 사이드바, 모바일 `Header`, 로그인 카드(`AuthCard`)가 같은 것을 쓴다. 상호는 누를 수 있는 것이 아니라 강조색을 칠하지 않는다(§1.4). 2026-12-05 전에는 모바일 헤더가 48px 로고 + 18px 700 상호로 따로 그렸다.
- **화면이 바뀌면 포커스는 본문 스크롤 영역**(`<main id="main-content" tabIndex={-1}>`, 링 없음, 스킵 링크의 대상과 같다)으로 간다(`MainLayout`). 사이드바 링크에 남으면 낭독기는 화면이 바뀐 것을 모르고 키보드는 본문까지 다시 Tab을 눌러야 했다. 화면이 이미 포커스를 둔 곳(본문 안의 탭, 밀기 패널의 첫 칸, 대화 상자)은 건드리지 않는다. 새 화면은 본문 스크롤을 맨 위에서 열고(주소에 `#id`가 있으면 그 요소에서), 뒤로·앞으로 가기는 그 화면의 스크롤 위치를 되살린다. 데이터가 늦게 와도 5초 동안 그 위치를 지키고, 그사이 사용자가 스크롤하거나 누르거나 키를 치면 바로 놓는다. 서버 상세의 탭 전환과 `/new` 패널은 같은 화면으로 보아 위치를 그대로 둔다. 같은 화면에서 포커스를 둔 요소가 사라지면 포커스는 새 탭 본문(`role="tabpanel"`, 없으면 본문)으로, 표의 행을 지웠으면 그 자리에 온 행의 첫 조작으로 간다(`ResourceTable`). `더 보기`·`모두 보기`로 펼친 목록은 `useKeptState`가 뒤로 가기에서 펼친 채 되살린다. 나머지 화면 파일은 첫 화면이 온 뒤 한가할 때 미리 받는다(`lazyWithRetry`): 처음 여는 메뉴도 누르자마자 열린다. 본문 스크롤에 `scroll-smooth`를 걸지 않는다. 하단바 겹침은 `pb-safe-bottom` 유틸리티가 처리
- **안전 영역은 `index.css` 유틸리티로만 준다**: `safe-sheet`(위·좌우 `env(safe-area-inset-*)`, 셸 `MainLayout`과 전면 시트), `pb-safe-<n>`(바닥 여백 n + 홈 표시줄, 패널 바닥 줄 `pb-safe-3`, 하단 내비 `pb-safe-1`), 본문 스크롤 바닥의 `pb-safe-bottom`(lg 미만 5rem + 홈 표시줄), 좌우 여백과 노치 중 큰 쪽인 `px-safe-<n>`, 하단 내비 위에 붙는 것의 높이 `--bottom-nav`(64px + 홈 표시줄). 데스크톱에서는 0이다. style 객체나 임의값으로 `env()`를 쓰지 않는다
- 뒤로가기 버튼은 **데스크톱에 두지 않는다** — 사이드바가 상시 내비이고, `AppHeader`의 첫 크럼이 목록 링크다(예외는 아래 "목록으로" 버튼 규칙)
- **사이드바 활성 항목은 브레드크럼의 첫 크럼과 같다** — 담김 관계를 따른다. 서버 상세(`/servers/…`)는 어떤 탭을 보고 있든 `서버`가, 컨테이너 페이지(`/servers/…/containers/…`)도 서버 안이라 `서버`가 활성이다(2026-11-22, Docker 환경은 서버다 — [ADR 0012](../../docs/adr/0012-servers-include-docker-hosts.md)). 탭은 위치가 아니다(아래 "탭은 크럼이 아니다")

**사이드바 구성** (2026-11-18, [ADR 0011](../../docs/adr/0011-servers-own-directly-configured-targets.md)) — 기능별 메뉴(업타임, 로그, 인프라, API 요청, 메트릭)를 없애고 서버를 중심에 두었다. 그 기능들은 서버 상세의 탭이다(§4.6). 2026-11-22([ADR 0012](../../docs/adr/0012-servers-include-docker-hosts.md))부터 `Docker 환경` 메뉴도 없다: Docker Collector로 연결한 호스트는 같은 ID의 서버이고 서버 목록에 함께 있다. 옛 주소(`/environments`, `/agents`, `/agents/:id`, `/agents/:id/:tab`)는 쿼리·해시를 가지고 서버 목록·서버 화면으로 간다(`LegacyEnvironmentsRedirect`, `LegacyEnvironmentRedirect`).

```
EveryUp                          ← 로고 줄
[ 검색            Ctrl K ]
──────────────────────────
메뉴                              ← 묶음 이름(12px text-faint)
개요
서버                        13
알림
버전
환경 설정                    ›   (환경 설정 밖에서는 접혀 있다. › 를 누르거나 환경 설정에 들어가면 펼쳐지고 ⌄ 가 된다)
  │ 점검 시간
  │ 사용자      (관리자만)
  │ API 토큰    (관리자만)
  │ 감사 로그   (관리자만)
──────────────────────────
서버 상태
■ 장애                       2   ← 누르면 /servers?status=error
▲ 확인 필요                  3
● 정상                       6
◌ 대기                       2
──────────────────────────
(데모 상자)
(계정)
```

**사이드바의 모양** (2026-12-22, Linear 개정. 그전 G안 2026-11-29). 바탕은 `bg-bg-subtle` + 오른쪽 1px `border`, 폭 264px(`w-66`, 그전 232px). 블록(로고·검색 / 메뉴 / 서버 상태 / 데모 / 계정)은 블록 사이 1px `border` 가로선으로 나누고, 블록 안쪽은 위아래 16px·좌우 12px이다. 블록 안 묶음 이름(`메뉴`, `서버 상태`)은 12/16 `type-caption text-text-faint`, 이름 → 첫 항목 8px(`label`)이다.

- **항목**: `NavItem` 하나가 그린다. 높이 36px, 반경 10px(`rounded-control`), 좌우 10px, 20px 칸 가운데의 18px 아이콘 → 글자 8px(`gap-2`, 계정 이름과 같은 50px 세로선), 글자 13/20 500 `text-text-muted`. 오른쪽 끝 값(서버 수, 상태별 수)은 12px `text-text-faint tabular-nums`다. hover는 `hover-fill`(§1.8)이다.
- **현재 위치**는 올라온 면이다: `raised` 위→아래 그라데이션(`raised-top` → `raised`) + 안쪽 1px `edge` + 위쪽 `highlight` + `shadow-raised`, 글자 `text-text`, `aria-current="page"`. 강조색을 쓰지 않는다(§1.4, 그전 `bg-accent-bg text-accent` + 1px 강조 윤곽선). 포커스 중에는 포커스 링이 더해지고, 강제 색상 모드에서는 `Highlight` 1px 윤곽선이다.
- **서버 상태 묶음** (2026-12-22, 시안). 장애·확인 필요·정상·대기 네 줄이고, 각 줄은 상태 모양(10px `StatusShape`) + 상태 단어 + 서버 수다. 누르면 그 상태로 거른 서버 목록(`/servers?status=`)으로 가고 현재 위치 표시는 하지 않는다(위치는 `서버`가 말한다). 0대인 상태도 줄을 지킨다(줄 수가 바뀌면 사이드바가 흔들린다): 0이면 모양은 대기 색이 아니라 자기 모양 그대로이고 숫자 `0`이다. 수를 아직 모르면 숫자 자리를 비우고, 조회에 실패하면 숫자 대신 `-`(`NoValue reason="확인 불가"`)다. 값은 서버 목록의 상태 탭과 같은 출처다: 서버 데이터를 읽는 화면(개요, 서버 목록·상세, 앱, 모니터)의 `useServers`가 자기 행의 상태를 알리고 사이드바는 `useServerStates`로 그것을 센다. 그래서 새로고침한 목록과 늘 같은 수이고 요청이 겹치지 않으며, 그 화면의 자동 갱신을 끄면 사이드바도 멈춘다. 그 밖의 화면(알림, 환경 설정, 전체 로그, 컨테이너)에서만 사이드바가 30초마다 직접 조회한다(`lg` 이상). **일부 목록만 불러오지 못하면** 마지막으로 확인한 수를 두고 `서버 상태` 제목 오른쪽에 `일부 확인 불가`(`type-caption text-text-muted`)를 붙인다(2026-12-31): 장애인 컨테이너를 못 읽은 것이 장애가 줄어든 것처럼 보였다. 확인한 적이 없으면 아는 서버만 세고 같은 표시를 붙인다.
- **개요의 장애 수 배지는 없다**: 서버 상태 묶음의 `장애 N`이 같은 값을 늘 보인다(2026-12-22, 그전에는 개요 항목 오른쪽의 장애 모양 + 숫자). 브라우저 탭 제목의 `(N) 장애`는 그대로다.
- **서버 수**: `서버` 항목 오른쪽의 서버 전체 수(서버 목록의 상태 탭 `전체 13`과 같은 값). 2026-12-05에는 "사이드바가 따로 셀 방법이 없어" 달지 않았지만, 서버 상태 묶음이 같은 조회를 쓰므로 단다.
- **검색 버튼**: 높이 36px, 반경 10px, 바탕 `card` + 안쪽 1px `edge`, 글자 `검색`(`text-text-muted`) + 키 표시(`KBD`, 올라온 면의 작은 칩: `raised` + `edge`, 반경 6px). 접근 가능한 이름은 `검색 (Ctrl K)`다. 모바일 `Header`의 검색은 44px 아이콘 버튼(`aria-label="검색"`)이다.
- **로고 줄**: 32px, `BrandMark`(28×24px 마스코트 + 16/600 상호). 마스코트의 왼쪽 끝은 메뉴 아이콘 칸·묶음 이름과 같은 22px 세로선이고, 상호는 마스코트가 아이콘 칸(20px)보다 넓어 58px에서 시작한다. 로고 줄의 가운데가 상단 줄(64px)의 가운데와 같은 높이다.
- **계정**: 맨 아래 블록. 20px 둥근 중립색 아바타(이니셜, `bg-surface-hover text-text-muted`, 환경 설정의 계정 줄과 같은 모양) + 이름(`Truncate`) + 역할(`text-text-faint`). 데모 상자는 서버 상태 아래, 계정 위에 서서 메뉴를 밀어내지 않고, 안은 라벨(`Live Demo`) → 시나리오 선택 → 링크 순서다. 데모 링크 이름은 `EveryUp 소개`이고, 데모 시나리오 `attention`의 라벨은 `장애 있음`이다.
- 테마는 사이드바가 아니라 환경 설정에서 고른다(§1.1). 접히는 사이드바는 없다(시안의 접기 아이콘은 가져오지 않는다).
- **모바일 하단 내비**는 `mobile: 'bottom'`인 `개요, 서버, 알림`에 `더보기`를 더한 네 칸이다. 쉴 때 글자는 `text-text-muted`, 현재 위치는 `text-text`에 아이콘 위(`top-0.5`)의 4px `bg-text` 점이고(2026-12-22, 그전 `bg-accent`), 누름은 `active:bg-surface-hover`다. 바닥은 `pb-safe-1`이다. 더보기 화면은 카드가 아니라 격자(1열, `sm`부터 2열, 묶음 사이 16px)의 행 링크(18px 아이콘 + `type-label`)이고 설명 줄은 없다(2026-12-18). 항목은 `전체 로그`, `환경 설정`(아래에 하위 항목)이다. 모바일 데모 배너는 320px에서도 한 줄이다(`Live Demo` 라벨은 360px 미만에서 `sr-only`, 시나리오 선택은 최대 144px, 링크는 오른쪽). `전체 로그`는 `navSections.ts`의 항목이 아니라 `MorePage`가 앞에 붙인다(아래 "전체 로그").

**환경 설정의 하위 항목** (2026-12-02, 소유자 요청 "설정 하위 페이지를 사이드바에서 바로 열고 싶다", "사이드바가 위아래로 비어 보인다"). 하위 페이지를 섹션 항목 아래에 둔다. 하위 페이지로 가는 길은 이 목록 하나다: 환경 설정 첫 화면의 `관리` 목록은 같은 목적지를 되풀이해서 삭제했다(2026-12-24). 목록은 `navSections.ts`의 `children`이고(`adminOnly`는 읽기 전용 계정에게 숨긴다, `visibleChildren()`), 사이드바와 모바일 더보기가 같은 목록을 읽는다. 순서는 사용자 → API 토큰 → 감사 로그 → 점검 시간이다. 읽기 전용 계정에게는 점검 시간만 남는다. 서버의 하위(서버 하나하나)는 데이터라 사이드바에 두지 않는다.

- **모양**: 32px 줄(`h-8`), 아이콘 없이 13px 400 글자(`type-control`), 쉴 때 `text-text-muted`. 부모 아이콘(18px)의 가운데에 1px `border-border` 세로 헤어라인을 세우고 글자는 부모 라벨과 거의 맞춘다(`ml-5 pl-1.5` + 항목 `px-2.5`). 크기·굵기·아이콘이 모두 한 단 내려가 계층이 한눈에 읽힌다. 하위 항목 사이도 `gap-nav`(4px)다
- **현재 위치**: 하위 페이지(그 아래 경로 포함)에서는 그 하위 항목만 현재 위치 표시(위와 같다) + `aria-current="page"`이고, 환경 설정 항목은 **설정 홈(`/settings`)이거나 하위 항목이 접혀 있을 때** 현재 위치다(접힌 채로도 어디에 있는지 보인다). 첫 크럼은 그대로 `환경 설정`이다(크럼은 담김 관계, 사이드바는 정확한 위치)
- **환경 설정 안에서만 펼쳐 둔다** (2026-12-23, 소유자 요청 "저렇게 열려있는거 별로". 2026-12-02부터는 마지막에 고른 값을 브라우저에 저장하고 저절로 접지 않아 개요에서도 열려 있었다): 환경 설정(하위 페이지 포함)에 들어오면 펼치고, 다른 메뉴로 가면 접는다. 환경 설정 줄의 오른쪽 끝에 14px `ChevronDown`(펼치면 180° 돌아 위를 가리킨다)을 단 28px 버튼(`h-7 w-7`, 쉴 때 `text-text-faint`)이 있고, 그 버튼만 접고 편다. 줄이 이미 hover 바탕이라 버튼은 hover 바탕을 깔지 않고 글자색만 바꾼다. 이름은 `환경 설정 하위 메뉴`, `aria-expanded`와 `aria-controls`(하위 항목 상자)를 갖고 Enter·Space로 동작한다. 링크 안에 버튼을 넣을 수 없어서 줄(`NavItem`의 `trailing`)이 링크와 버튼을 나란히 담고 바탕·글자색은 줄이 갖는다
  - **라벨**: `환경 설정` 라벨은 설정 홈 링크다. 환경 설정 밖에서 누르면 들어가면서 펼쳐진다
  - **다른 화면에서도 펼칠 수 있다**: 버튼으로 펼쳐 하위 페이지로 바로 간다. 펼치기만 하고 다른 화면으로 가면(경로가 바뀌면) 접힌다
  - **환경 설정 안에서 접은 것은 지킨다**: 하위 페이지 사이를 옮겨도, 라벨을 눌러도 접힌 채다. 나갔다 들어오면 다시 펼친다
  - **저장하지 않는다**: 새로고침이나 다음 방문은 주소가 정한다(환경 설정 안이면 펼침, 밖이면 접힘). 하위 화면을 불러오기 전에 돌아와도 접는다
  - **포커스**: 화면이 바뀌며 접힐 때는 포커스가 본문으로 가고(위 "화면이 바뀌면"), 버튼으로 접을 때는 버튼에 남는다. 접힌 링크에는 남지 않는다
  - **움직임**: 높이는 grid 행 `0fr`↔`1fr` 150ms `ease-out`, 셰브런 회전도 150ms다. 모션 최소화 설정에서는 `index.css`의 전역 규칙이 둘 다 없앤다. 접히면 `invisible`이 하위 링크를 탭 순서와 접근성 트리에서 뺀다(접을 때만 visibility를 전환해 접히는 동안은 보인다). 상자가 `overflow-hidden`이라 `-mx-1 px-1`·`-my-1 py-1`로 포커스 링 자리를 두고, 펼친 모양은 접기 전과 픽셀까지 같다. `cross-screen-design.spec`이 버튼과 첫·마지막 하위 항목의 링이 잘리지 않는지 본다
  - 1280×768(데모 상자 포함)에서 접힌 사이드바는 스크롤하지 않는다. 펼치면 31px이 넘쳐 서버 상태의 마지막 줄만 밀리고 메뉴는 모두 보인다(2026-12-22 실측, `no-overflow.spec`의 `1280x768 sidebar`)
- **모바일**: 더보기 화면의 `환경 설정` 카드 아래에 같은 항목을 44px 줄(`h-11`, 글자는 카드 제목과 맞춘 `pl-11`)로 늘어놓는다. 목록 이름은 `환경 설정 하위 메뉴`다. 더보기는 항목이 적어 붐비지 않아 접지 않는다

**사이드바의 세로 리듬** (2026-11-29, 소유자 피드백 "메뉴 항목이 위아래로 붙어 있다"). 모든 항목은 `NavItem` 하나가 그리고, 간격은 부모가 갖는다(§3.7).

| 자리 | 값 | 어디서 |
|------|-----|--------|
| 항목 줄 높이(누르는 영역) | 36px `h-9` (이전 34px) | `NavItem`. 누르는 영역은 32px 아래로 내리지 않는다 |
| 항목 사이 | 4px `gap-nav` (이전 1px `gap-px`) | `nav` |
| 블록 사이(로고·검색 → 메뉴 → 서버 상태 → 데모 → 계정) | 1px `border` 가로선 + 위아래 16px (2026-12-22, 그전 선 없이 16px `gap-heading`) | `aside`. 시안처럼 선이 블록 경계를 말한다 |

묶음 이름 → 첫 항목은 `label`(8px)이다: 항목 사이(4px)보다 넓어야 묶음이 읽힌다. 블록 안쪽 여백(위아래 16px·좌우 12px)이 포커스 링 자리를 겸한다(§8).

**사이드바만 스크롤한다.** 항목이 화면보다 많아지면 메뉴와 서버 상태 묶음을 담은 영역(`min-h-0 flex-1 overflow-y-auto`)만 스크롤하고 로고·검색·데모 상자·계정은 제자리에 있다. 넘치면 끝 표식(`scroll-fade-y`, §3.9)이 붙는다. 접힌 사이드바는 없고, `lg` 미만에서는 사이드바 대신 하단 내비와 더보기 화면이다.

**명령 팔레트**(`CommandPalette`, ⌘K/Ctrl+K)는 네이티브 `<dialog>` + `useModalDialog`다: 뒤 화면이 inert가 되고 Tab이 갇히며, 닫으면 트리거로 포커스가 돌아간다. Escape는 `cancel`로 받고 전파를 막아 밑에 깔린 패널까지 닫지 않는다. 검색 칸이 `role="combobox"`이고 결과는 Tab 지점이 아닌 `role="option"`이며, 결과가 없으면 listbox를 그리지 않는다. 팔레트는 떠 있는 면(`float`, 반경 16px)이고, 결과 줄은 반경 8px이다. 선택 줄은 `SELECTED_CELL`(올라온 면 + 안쪽 1px `control-border`)이다(2026-12-22, 그전 `bg-accent-bg` + 2px 강조 윤곽선). 자리 표시는 `서버, 대상, 메뉴 검색…`이다. 늘 있는 상태 줄(`role="status"`)이 불러오는 중(`항목을 불러오는 중`), 실패, 결과 수를 낭독하고, 일부 목록을 불러오지 못하면 `다시 시도`(`link-underline`)를 둔다. 빈 결과는 `'검색어'에 맞는 항목이 없습니다.`이고, 일부가 실패했으면 ` 일부 항목을 불러오지 못해 결과가 빠졌을 수 있습니다.`, 아직 불러오는 중이면 ` 항목을 아직 불러오는 중입니다.`를 붙인다. 이름과 보조 표시는 자르지 않고 줄을 바꾸며, 목록의 최대 높이는 줄 경계에서 끝나지 않아 다음 줄이 조금 보이고, 넘치면 끝 표식(`scroll-fade-y`, §3.9)이 붙는다. 검색어가 있으면 입력 끝(`Esc` 앞)에 결과 수 `13개`(`type-caption tabular-nums text-text-faint`, `aria-hidden`, 낭독은 상태 줄)를 보인다: 휴대폰에서 결과가 7줄쯤만 보여 나머지가 있는지 알 수 없었다(2026-12-18). 휴대폰에서는 키 안내(↑↓ 이동, Enter 열기)를 숨긴다. **키 표시는 `KBD` 상수 하나다**(올라온 면 `surface-raised rounded-md px-1.5 font-sans type-label-sm text-text-faint`): 사이드바 검색의 `Ctrl K`와 팔레트의 `Esc`가 같고, `<kbd>`에 클래스를 직접 쓰지 않는다.

**서버와 컨테이너의 아이콘은 다르다.** 서버 `Server`, Docker 컨테이너 `Container`, 직접 연결한 앱 `AppWindow`, 업타임 모니터 `Activity`다. 대상 머리말(`TargetHeader`)과 명령 팔레트가 같은 아이콘을 쓴다. 팔레트의 컨테이너는 아이콘 대신 상태 모양이다.

#### 브라우저 탭 제목 (2026-11-20)

`MainLayout`이 `현재 위치 · EveryUp`으로 만든다. 현재 위치는 `AppHeader`와 같은 크럼(`useLocationCrumbs`)의 마지막이다(`서버`, `edge-host-01`, `Checkout API`). 경로에 있는 서버 상세의 탭은 이름을 앞에 붙인다(`로그 · edge-host-01 · EveryUp`, `컨테이너 · edge-host-01 · EveryUp`). 서버 추가 패널(`/servers/new`)은 `서버 추가 · 서버 · EveryUp`이다. 크럼이 없는 화면(찾을 수 없음)도 자기 이름을 크럼으로 선언하고(`페이지를 찾을 수 없음`), 상단 줄은 크럼이 하나뿐이어도 사라지지 않는다(`EveryUp / 페이지를 찾을 수 없음`). 앱이 제목을 정하기 전 `index.html`의 기본 제목은 `EveryUp`이고 `<html lang="ko" dir="ltr">`이다. 장애가 있으면 어느 화면에서든 앞에 `(N) 장애 · `를 붙인다 — N은 장애인 대상(모니터·컨테이너)의 수(`useFailureCount`)이고, 사이드바의 `장애 N`은 서버 수다. 이전에는 모든 화면이 `EveryUp | Self-hosted Monitoring Platform`이었고 장애 수는 개요에서만 붙었다(UI/UX 점검 A3). 화면에서 `document.title`을 직접 바꾸지 않는다.

#### `AppHeader` — 현재 위치 (데스크톱 전용, 2026-11-29 G안)

```
EveryUp / 서버                      ← 메뉴 첫 화면(크럼 하나)은 앞에 EveryUp을 붙인다
서버 / prod-server / shop/payment-worker
```

높이 **`h-16`(64px)**, 바탕 없이 아래 선도 없다(2026-12-22, 시안. 그전 52px + 아래 `border-border` 한 줄). 내용은 본문과 같은 `page-frame px-8` 틀(§3.3). 경로 앞에 현재 섹션의 18px 아이콘(`text-text-faint`)을 둔다. 경로는 13px(`type-control`)이고 조상은 `text-text-faint`, 현재 위치는 `text-text` 500, 구분자는 `/`다. 조상 크럼은 192px(`max-w-48`)까지 쓰고 줄지 않으며, 현재 위치만 줄어든다. 잘린 이름은 hover·포커스에서 다시 읽는다(`Tooltip overflow`, `Truncate`). 경로와 오른쪽 조작 사이는 24px(`gap-6`)이다. 오른쪽은 화면이 포털로 넣는 자리(`actionSlot`: 메뉴 첫 화면과 상세의 갱신 상태(자동 갱신 스위치 포함), 대상 상세의 목록 복귀 링크) 하나이고, 그 오른쪽 끝이 본문 머리말의 주 버튼과 같은 세로선이다. 종(발송 이력 링크)은 두지 않는다(2026-12-19 오너 결정): 사이드바 `알림`과 같은 곳을 두 번 가리켰고, 받은 알림함으로 읽혔다. 본문 래퍼는 `page-frame`(1160px) 가운데 정렬, `lg:px-8 lg:pt-1 lg:pb-10`이다.

**첫 크럼(섹션)은 경로에서 자동으로 나온다** — [`navSections.ts`](src/components/layout/navSections.ts)의 prefix 표, 가장 긴 것이 이긴다. 목록 페이지는 아무 코드도 추가하지 않아도 된다.

**`navSections.ts`가 내비게이션의 유일한 출처다** (2026-10-10) — 사이드바, 모바일 하단 내비와 더보기, 명령 팔레트, 첫 크럼이 모두 이 표의 경로·라벨·아이콘을 읽는다. 섹션을 추가·이름 변경할 때 이 파일만 고친다. 항목마다 모바일에서 들어가는 곳(`mobile`: 하단 내비 또는 더보기), 더보기 설명, 상세 경로(`aliases`: 서버의 `/logs`), 하위 페이지(`children`)를 함께 적는다. 사이드바 활성 항목과 첫 크럼은 같은 `sectionFor()`를 쓰므로 어긋날 수 없다.

**상세 페이지는 그 뒤쪽만 선언한다** — [`useBreadcrumb`](src/contexts/BreadcrumbContext.tsx). 훅은 조건부로 호출할 수 없으므로 데이터 로딩 전에는 배열을 비운다:

```tsx
useBreadcrumb(monitor ? [{ label: monitor.name }] : []);
```

**"목록으로" 버튼을 따로 두지 않는다.** 첫 크럼이 목록 링크라 목적지가 같다. 모바일은 `AppHeader`가 없으므로 기존 `← 목록으로` 버튼을 `lg:hidden`으로 유지한다(서버 상세는 `← 서버 목록`).

**대상 페이지의 목록 복귀 링크** (2026-11-21, 그전의 "서버 탭 안의 대상 상세" 예외를 대신한다). 앱과 업타임 모니터는 자기 페이지가 있다(§4.7 대상 상세의 틀). 목록(서버의 업타임 탭, 전체 로그)에서 연 대상은 그 목록으로 돌아가는 링크(`모니터 목록`, `전체 로그`)를 둔다. 서버의 로그·API 요청·메트릭 탭은 2026-12-10부터 목록이 아니라 고른 앱의 데이터라 `앱 목록` 링크는 없다(크럼과 뒤로 가기가 돌아간다). 링크는 목록에서 넘겨받은 주소(`state.returnTo`)로 돌아가므로 검색어, 필터, 보기 방식이 유지된다(`listBack`). 넓은 화면에서는 상단 바(`AppHeader`)의 오른쪽 조작 자리에 두어 본문의 높이를 쓰지 않고, 좁은 화면에서는 머리말 첫 줄의 복귀 링크가 된다. 크럼(`서버 › edge-host-01 › Storefront`)의 서버 이름은 서버의 개요로 가고 목록의 상태를 모르므로 목적지가 다르다. 모니터는 목록에서 열지 않았어도 그 서버의 업타임 목록으로 돌아가고, 앱은 목록에서 열었을 때만 둔다(앱은 여러 탭에 걸쳐 있다).

**탭은 크럼이 아니다.** 컨테이너 페이지의 `?tab=logs` 같은 하위 뷰는 위치가 아니라 같은 위치의 다른 단면이므로 trail에 넣지 않는다. 서버 상세의 탭은 경로에 있지만(`/servers/web-01/uptime`, §4.6) 같은 이유로 크럼에 넣지 않는다: 크럼은 `서버 › web-01`이고, 대상 페이지(`/servers/web-01/monitors/<id>`, `/servers/web-01/apps/<id>`)에서 `서버 › web-01 › Storefront`가 된다.

**서버 화면의 주소는 `serverPath()`로만 만든다** (2026-11-18, [`features/servers/serverPaths.ts`](src/features/servers/serverPaths.ts)). `/servers/:serverId`(개요 탭)와 `/servers/:serverId/:capability`(기능 탭)는 `serverPath()`, 대상 페이지는 `appPath()`(`/servers/:serverId/apps/:appId?tab=`)와 `monitorPath()`(`/servers/:serverId/monitors/:monitorId`)다(2026-11-21). 컴포넌트마다 문자열을 이어 붙이면 인코딩과 순서가 어긋난다. 옛 주소는 모두 넘어간다(쿼리·해시 보존, 기록 교체): 옛 메뉴의 `/uptime`, `/infrastructure`, `/api`, `/metrics`, `/services`는 `/servers`로, `/uptime/<id>` 같은 대상 주소는 대상을 조회해 서버를 알아낸 뒤 그 대상 페이지로(`LegacyTargetRedirect`), 서버 탭 안의 옛 대상 주소 `/servers/:s/{uptime,logs,api,metrics}/:id`는 대상 페이지로(`LegacyServerMonitorRedirect`, `LegacyServerAppRedirect`), `/servers/:s/infrastructure/:id`는 그 탭으로(`LegacyServerTabRedirect`) 간다. 이미 발송된 알림과 장애 이력의 링크가 이 길로 들어온다.

**전체 로그(`/logs`)는 사이드바에 없는 서버 섹션의 화면이다** (2026-11-18). 직접 연결한 앱과 로그를 보낸 컨테이너를 한 목록에 보인다(2026-12-31, 그전에는 앱만이라 이름이 `앱 로그`였다). 개요의 `오류 로그`가 여는 화면이라 **목록의 합이 개요의 수와 같아야 한다**: 같은 요약(`/logs/summary`)의 모든 줄이 행 하나를 갖고(`allLogRows`), 제목 옆의 `최근 24시간 · 오류 196건`이 그 합이다. 컨테이너 행은 그 컨테이너의 로그 탭을 연다. `navSections.ts`에서 서버의 `aliases`이므로 사이드바의 `서버`가 현재 위치이고 크럼은 `서버 › 전체 로그`다. 서버 목록 제목 줄의 `전체 로그`(quiet, `서버 추가` 왼쪽. 서버가 없거나 목록을 불러오지 못한 화면에도 있다. 2026-12-18 전에는 상단 줄 갱신 묶음 뒤라 스위치의 이름처럼 읽혔다), 개요, 명령 팔레트, 모바일 더보기에서 들어간다. 사이드바에 없는 화면이므로 h1을 숨기지 않는다(아래 규칙의 대상이 아니다). 갱신은 개요·서버 목록과 같은 `RefreshStatus`(마지막 갱신 · 새로고침 · 30초 자동 갱신)를 `PageHeader menu`의 `meta`로 상단 줄에 둔다(2026-12-19, 그전에는 h1 줄의 새로고침 아이콘 하나였다).

전체 로그는 보기 전환을 페이지 머리말에 두고, 목록은 제목 `앱과 컨테이너`를 갖는다. 앱이나 컨테이너와 이름이 다른 서버는 `서버 이름`으로 표시한다. 카드에서 서버 이름이 없는 경우에도 통계와 추이의 시작선은 맞춘다. 로딩 자리는 선택한 표·카드 보기를 따르고, 앱·컨테이너 로그 요약과 반복 패턴 사이는 32px(`gap-section`)로 나눈다.

**그룹은 없다** (2026-11-24, ADR 0013). 모든 것이 서버 단위다: 그룹 메뉴·화면·필드·필터·API가 없고, 서버 이름은 전체에서 하나다(대소문자·앞뒤 공백 무시). 옛 그룹 주소(`/projects`, `/projects/:id`와 그 아래)는 쿼리·해시를 두고 서버 목록으로 간다(`LegacyGroupRedirect`). 그보다 옛날의 `/projects/:agentId`(Docker 환경)는 그 서버로 간다. 서버를 묶어 보는 자리가 필요하면 그룹을 되살리지 말고 서버 목록의 검색·필터로 푼다.

**메뉴 첫 화면의 제목은 본문 h1이다** (2026-11-29 G안 — 2026-11-21 "데스크톱은 `AppHeader`가 제목"을 대체). 상단 줄은 13px 경로만 그리고, 본문 첫 줄이 `h1`(28/500) + 흐린 개수(`API 토큰 2개`, 13px `text-text-faint`, 제목과 같은 기준선) + 오른쪽 주 액션이다. 갱신 상태(meta)는 데스크톱에서 `AppHeader` 오른쪽 자리로 포털된다. 머리말 아래에 구분선을 두지 않는다.
- **개수는 한 목록이 화면의 전부이고 그 수를 말하는 곳이 따로 없는 화면만 단다**: 사용자, API 토큰. 서버와 점검 시간은 상태 탭이, 알림은 탭마다의 목록이 개수를 말하므로 제목 옆에 달지 않는다. 탭의 개수도 화면에 그리지 않고 탭의 접근 가능한 이름에만 담는다(`srDetail`: `, 9개`, 조회 실패면 `, 확인 불가`, §4.6). `발송 이력` 탭에는 개수가 없다. 개수를 아직 모르면(`count={null}`) 숫자 자리만 비운다.
- **개수에는 늘 단위를 붙인다** (2026-12-18): 사용자 `4명`, 그 밖(API 토큰) `2개`다. `PageHeader`의 `countUnit`(`명`·`개`, 기본 `개`)이 숫자에 붙여 그리고, 접근 가능한 이름도 `사용자 4명`이다. 단위 없는 `사용자 4`는 같은 화면의 `3일 남음`, `API 토큰 1개`와 어긋났다. 섹션 메타(`Section` 제목 옆 개수)도 같다: `살펴볼 서버 5대`, `업타임 모니터 9개`(진단 D6, 2026-12-22). 구현 때 `Section`이 `PageHeader`와 같은 `countUnit`을 받는다.
- 메뉴 첫 화면에는 설명 문구(subtitle)를 두지 않는다.
- 상세 화면의 h1은 대상 이름이 상태·메타를 이끈다.

**화면 높이를 계산하는 페이지를 만들지 않는다** (2026-11-29, §3.9). 페이지는 자연 높이로 두고, 하단 제출 바는 본문 스크롤 영역의 바닥에 `sticky`로 붙인다(모바일은 하단 내비 위 `--bottom-nav`(4rem + 홈 표시줄), `lg`부터 `bottom-0`, `ChannelFormPage`). 제출 바를 붙인 화면은 바에 `data-sticky-submit`을 달고 본문 스크롤 영역의 아래 scroll-padding에 바 높이를 더한다. Tab으로 간 칸이 바 뒤에 숨지 않게 하려는 것이다. 예전 데스크톱은 `lg:h-[calc(100dvh-7.25rem)]`에 고정하고 폼만 따로 스크롤해서 본문 안에 둘째 세로 스크롤바가 생겼고, 모바일은 데모 배너처럼 위쪽 크롬이 늘면 같은 계산이 틀려 제출 바가 `BottomNavMobile` 뒤로 숨었다.

**풀블리드로 빠져나가는 페이지의 음수 마진은 본문 래퍼 패딩과 정확히 같아야 한다.** 래퍼는 `p-4 sm:px-6 sm:py-6 lg:px-8 lg:pt-1 lg:pb-10`이므로 탈출값은 `-m-4 sm:-mx-6 sm:-my-6 lg:-mx-8 lg:-mt-1 lg:-mb-10`이다. `ChannelFormPage`가 쓰던 `md:-m-8`은 존재하지 않는 32px 패딩을 가정해 8px 더 당겼고, 헤더가 기준선을 주기 전까지 드러나지 않았다. 탈출한 블록의 안쪽은 래퍼와 같은 가로 패딩(`px-4 sm:px-6 lg:px-8`)으로 되돌린다.

### 3.5 그림자와 테두리 (2026-12-22)

그림자는 §1.8의 세 값 `shadow-card`·`shadow-raised`·`shadow-float`만 쓴다(`pnpm lint`가 Tailwind `shadow-*` 크기 이름을 막는다). 그림자는 단을 말할 뿐 장식이 아니다: 어두운 테마에서는 거의 보이지 않고, 깊이는 `edge`와 `highlight`가 맡는다.

| 단 | 테두리 | 위쪽 밝은 선 | 그림자 |
|---|---|---|---|
| 카드 | 안쪽 1px `edge`(`box-shadow: inset 0 0 0 1px`, 레이아웃을 밀지 않는다) | 안쪽 1px `highlight` | `shadow-card` |
| 올라온 면 | 안쪽 1px `edge`, 트랙이 없는 선택은 `control-border` | 안쪽 1px `highlight` | `shadow-raised` |
| 떠 있는 면(툴팁, 차트 툴팁, `Select` 목록, 메뉴, 토스트, 대화 상자, `ConfirmDialog`, 오버레이 패널, 명령 팔레트) | `shadow-float` 안의 1px `edge` | 없음 | `shadow-float` |
| 바탕 위 표·목록, 사이드바, 상단 줄 | 1px `border` 선 | 없음 | 없음 |

대화 상자 뒤는 `bg-scrim`이고 blur를 걸지 않는다(유리 효과 금지, §1.8). 강제 색상 모드에서는 그림자가 지워지므로 카드·떠 있는 면은 투명 테두리(`border border-transparent`)를 함께 두어 윤곽이 남는다.

### 3.6 클릭 가능한 행·카드

행은 누르면 이동할 때만 `hover:bg-surface-hover`다. 선으로 나눈 표(`ResourceTable`)와 두 줄 목록(`ListRow`)의 행은 네모로 채운다. 카드·사이드바 위의 행은 `hover-fill`이다(§1.8). 두 곳에 다 놓이는 줄(`ListRow`, `더 보기`, 환경 설정의 값 줄, 접힘 줄)은 `ROW_HOVER` 하나가 놓인 면을 보고 고른다: 불투명한 `surface-hover`는 어두운 테마의 카드 위에서 1.05~1.11:1이다. 환경 설정의 값 줄이 1.07:1이었다(2027-01-03). 어느 쪽이든 hover 전후의 밝기 대비는 어두운 테마에서 1.16:1 이상이다(2027-01-02, 4%일 때 카드 위가 1.08:1이라 누를 수 있는 줄 몰랐다). hover 채움은 구분선 밖으로 넘치지 않는다: 글자를 구분선에 맞추려고 음수 여백을 쓰지 말고 안쪽 여백을 준다. 이동하지 않는 행에는 hover 채움도 손가락 커서도 두지 않는다: 누를 수 있어 보인다. hover 바탕 위의 배지·글자도 4.5:1이다(§1.3). 카드 보기의 항목은 `.card-interactive`(`index.css`) 하나만 쓰고, hover에는 `edge`를 `control-border`로, 채움을 `raised`로 한 단 올린다. 들어 올리지 않는다: 뜻 없는 움직임이다. 수치 카드(`StatCard`의 `to`)와 장애 배너도 이 hover다. 밝은 테마의 `surface-hover`는 1.13:1(Solarized Light 1.07:1)이다: 더 진하면 그 위의 배지 글자가 4.5:1 아래로 떨어진다. 카드마다 `hover:-translate-y-*`·`hover:shadow-md`·`transition-all`을 조합하지 않는다.

**누르면 그 자리에서 커지는 칸**(메트릭의 작은 그래프, 2027-01-02)은 `hover-fill` 채움에 1px `edge` 선, 한 단 밝아진 제목, 제목 옆 `Maximize2`(14px, `EnlargeMark`)가 hover에서 함께 나타난다. 키보드 포커스에서도 아이콘이 나온다. 아이콘의 자리는 늘 비워 두어 제목, 값, 그래프가 움직이지 않는다. 채움이 반투명이라 줄(바탕)과 패널(카드) 위에서 같은 만큼 보인다(다크 1.14:1, 1.18:1. `surface-hover`는 카드 위에서 1.07:1이었다).

### 3.7 간격 (2026-10-09)

**관계가 가까울수록 좁게 둔다.** 간격은 값이 아니라 두 요소의 관계로 고른다. 코드 전수 샘플링에서 다수가 이미 이 순서를 따르고 있었고, 아래 표는 그 다수를 규칙으로 올린 것이다. `gap-*`·`space-y-*`·`mt-*`가 같은 표를 따른다.

**부모가 간격을 정한다** (2026-11-21, 간격 체계화 P0). 형제 사이의 간격은 부모의 `gap`·`space-y`·`page-stack`·`section-stack`이 갖는다. 컴포넌트의 루트 요소에는 바깥 여백(`mt-*`, `mb-*`)을 두지 않는다 — 같은 컴포넌트가 놓이는 자리마다 앞뒤 관계가 다르기 때문이다. 예외는 머리 칸의 위 패딩을 상쇄하는 음수 여백(`table-bleed`)과 밀어내기(`ml-auto`)뿐이다. 여백 하나만 가진 감싸개(`<div className="mt-3">`)도 같은 이유로 쓰지 않는다. 측정 방법은 `pnpm measure`(`scripts/measure-layout.mjs`)다.

**관계 토큰** (2026-11-21, 간격 체계화 P1). 아래 이름이 `index.css` `@theme`의 `--spacing-*`라 `gap-heading`, `space-y-label`, `mt-intra`처럼 쓴다. 숫자 클래스(`gap-4`)는 같은 값이지만 관계를 말하지 않으므로, 쌓기 간격은 이름으로 쓴다(`pnpm lint` S8이 숫자 세로 간격을 센다). 2026-11-21 이전에는 관계별 표(9단)와 세로 위계 표(V1~V6)가 따로 있어 같은 4px이 "제목 → 설명"과 "한 항목의 두 줄"로 이름이 갈렸다. 이 표 하나로 합쳤다.

세로(블록 쌓기) — 위계가 읽히게 하는 **보이는 간격**이다(소유자 피드백 "제목과 `장애`가 붙어 있고 글이 뭉친다", 2026-11-21).

| 토큰 | 값 | 단계 | 관계 | 담당 |
|------|-----|------|------|------|
| `intra` | 4px | V1 | 한 항목의 줄 사이: 제목 → 설명, 이름 → 메타, 컨트롤 → 도움말·오류, 라벨 → 값 | `PageHeader`·`Section` 설명, `Field` 도움말, `OptionText`, `Stat`, `ValueRow`의 이름 아래 줄. `ListRow` 둘째 줄은 줄 상자(20 또는 18) 위의 `mt-0.5`로 같은 4px을 보인다 |
| `label` | 8px | V2 | 라벨 → 그 내용 | `Field` 라벨 → 컨트롤, `ListGroup` 라벨 → 항목 |
| `title` | 12px | V2b | 구역 제목(·설명) → 내용 | `Section`(머리와 본문 두 자식의 gap, 덮어쓰지 않는다), 손으로 만든 구역 머리(`이번 장애의 기록`, `장애 이력`, 메트릭 대상 묶음 머리) |
| `heading` | 16px | V3 | 카드 제목 → 본문, 폼 필드 사이, '지금 상태' 덩어리 안의 블록 사이 | `ChartCard` 머리 → 본문, `FormStep` |
| `item` | 20px | V4 | 두 줄 항목끼리, 모달·패널 본문의 섹션 | `ListRow` `py-2.5`(위아래 합), 모달 본문 |
| `group` | 24px | V5 | 같은 섹션 안 하위 그룹끼리, **페이지 블록 사이**(머리말 → 탭 → 패널, 패널 안의 블록, 툴바 → 표) | `page-stack`(본문 래퍼, 페이지·탭 패널의 루트). Tailwind `space-y`와 같은 방식(마지막이 아닌 자식의 아래 여백, 명시도 0)이라 자식이 직접 준 여백이 이긴다. 2026-11-20까지 같은 관계에 20px과 24px이 섞여 있었다 |
| `section` | 32px(알림 폼은 32px + 선 + 32px) | V6 | 카드 없이 놓인 제목 있는 페이지 섹션 사이 | 개요·서버 상세·환경 설정은 `gap-section`(선 없음, §3.1), 알림 폼은 `section-stack`(32 + 선 + 32)이다. 표(`ResourceTable`)로 끝나는 섹션 다음에는 선을 긋지 않는다: 표 아래 선과 겹친다. 테두리가 하던 구분을 간격이 맡으므로 `group`보다 넓다 |
| `summary` | 40px | V7 | 맨 위의 제목 없는 '지금 상태' 덩어리 → 첫 제목 구역 | 공용 `NowBlock`(`components/common/MetricStrip.tsx`, 2026-12-20): 덩어리 안 16px(`gap-tile`), 뒤 40px. 개요(수치 카드 줄 + 주인공 차트 줄, §4.8), 서버 개요(배너 + 업타임 카드 + 지표 카드), 컨테이너 개요(장애 카드 + 업타임 카드), 업타임 모니터 상세(장애 카드 + 업타임·인증서 + 응답 시간)가 쓴다(개요는 진단 D4로 2026-12-22에 더했다) |

가로(한 줄에 놓기):

| 토큰 | 값 | 관계 | 예 |
|------|-----|------|-----|
| `pair` | 6px | 한 요소를 이루는 짝(4px 격자 밖이지만 의도) | 점 + 라벨(`StatusLight`), 인라인 아이콘 + 텍스트, 브레드크럼, 칩 목록 |
| `inline` | 8px | 같은 무리의 독립 요소 | 버튼 사이, 제목 + 단위·배지, 메뉴 행의 아이콘 + 라벨 |
| `lead` | 12px | 선행 요소가 블록을 이끈다, 블록 안의 구획 | 선행 아이콘·타일 + 텍스트 블록, `justify-between` 행의 최소 간격, 툴바 컨트롤 사이 |
| `tile` | 16px | 카드·타일 사이(가로·세로) | 카드 그리드, 폼 필드 2열, 세로로 쌓인 카드 목록(모바일 채널 카드) |

2px(`0.5`)은 토큰이 아니다. 줄 상자 보정(`ListRow` 둘째 줄)과 프리미티브 내부(`SegmentedControl` 트랙, 배지 `py-0.5`)에서만 쓴다.

**간격이 아닌 값** (2026-11-21, P4). 아래는 형제 사이의 관계가 아니라 상자의 밀도나 정렬이라 관계 토큰으로 바꾸지 않고, 정해진 자리가 값을 갖는다.

- **표 칸·코드 블록의 세로 안쪽 12px**: `cell` 유틸리티(`padding-block: 0.75rem`, 2026-12-22 그전 10px). 한 줄 칸이 44px가 된다. 손으로 만든 표(알림 이력·규칙, 트레이스)와 코드 블록이 쓴다. 32px 버튼이 든 표(오류 유형, Endpoint, 전체 요청)는 `py-1.5`라 같은 44px다. 행마다 위 1px과 표 맨 아래 선은 `ResourceTable`과 같다. 가로 안쪽은 호출부(`px-4` 등)다.
- **아이콘·체크박스·작은 표지를 옆 글의 첫 줄에 맞추는 2px**: `icon-lead` 유틸리티. `items-start` 행의 배너 아이콘, 체크박스(16px), 로그 레벨·시각 같은 작은 글이 쓴다. 상태 점(10px)은 `flex h-5 items-center`로 감싸 첫 줄 가운데에 둔다.
- **목록 끝 조작의 자리**: `list-more` 유틸리티(마지막 구분선과 4px, 묶음 끝에서 버튼의 아래 패딩 10px을 거둔다).
- **상자 안쪽 패딩의 반 단계**(컨트롤·칩·안내 상자의 `py-1.5` 등): 컴포넌트 안쪽 값이다. 같은 줄의 컨트롤은 높이 하나를 쓴다(#133).
- **세로·가로가 바뀌는 묶음**(`flex-col sm:flex-row`)은 넓은 화면의 가로 관계 토큰을 쓴다(`gap-lead`). 좁은 화면에서 같은 값이 세로가 된다.
- **외부 서비스 흉내**: 채널 폼의 미리보기(`ChannelPreview.tsx`, Telegram·Discord·Slack 메시지 모양)는 그 서비스의 크기·색·간격을 따르므로 글자 역할(S6)과 간격 규칙(S2·S3·S8)에서 뺀다(§1.7과 같은 예외).

**기계가 지키는 것** (2026-11-21, 간격 체계화 P6). 아래는 사람이 화면마다 다시 재지 않는다.

- `pnpm lint`(금지, 0건이어야 한다): 임의값 간격(S1), 블록 사이 세로 반 단계(S2), 화면 코드의 줄 상자 보정 `mt-0.5`(S3), 여백만 가진 감싸개(S4), 컴포넌트 루트의 바깥 여백(S5, TypeScript AST), 역할 없는 글자 크기(S6), `leading-*`(S7), 숫자 세로 간격(S8). 세는 범위와 예외는 `scripts/check-design-rules.mjs`에 있다.
- `pnpm measure`: 화면을 바꾸지 않는 정리는 전후 비교가 "차이 없음"이어야 한다(`node scripts/measure-layout.mjs --compare`). 화면을 바꾸는 PR은 같은 도구의 `--shots`로 전후 캡처를 붙인다.

- **불변식: intra < label < title < heading < item ≤ group < section < summary** (V1 < V2 < V2b < V3 < V4 ≤ V5 < V6 < V7). 라벨은 자기 항목에, 제목은 섹션 전체에 붙고, 그룹 경계는 항목 사이보다 넓다.
- **구역 간격** (2026-12-18, 데스크톱 점검 AA). 한 페이지의 본문은 위에서부터 이렇게 쌓는다.
  - 맨 위의 '지금 상태'(장애 배너 + 수치 카드 줄 + 주인공 줄)는 제목 없는 한 덩어리이고, 그 안의 블록 사이는 16px(`gap-tile`)다.
  - 제목 없는 덩어리 뒤는 40px(`summary`)이다. 32px이면 제목 없는 수치가 다음 구역의 머리처럼, 혹은 앞 구역의 마지막 줄처럼 읽혔다.
  - 제목 있는 구역 사이는 32px(`section`), 구역 제목 → 내용은 12px(`title`)이다. 제목이 자기 내용에 붙고 구역 사이와 세 배 가까이 벌어져 묶음이 읽힌다(16px일 때는 구역 사이와 차이가 작아 제목이 떠 보였다).
  - 제목 없는 블록은 맨 위 덩어리에만 둔다. 제목 있는 구역 뒤에 오는 블록은 제목을 보인다.
  - 구역 안의 하위 구역(업타임 → `장애 이력`)은 구역 사이보다 좁은 24px(`group`)다. 하위 구역이 상위 구역 사이보다 멀면(예전 48px) 위계가 뒤집힌다.
  - 보이지 않는 내용에 자리를 예약하지 않는다. hover로만 채워지는 줄을 늘 비워 두면 그만큼 간격이 넓어 보인다: 90일 띠의 고른 날은 `90일 전`·`오늘` 축 글자 사이에 쓴다(예전에는 띠 아래 20px 빈 줄이 있어 다음 구역까지 48px로 보였다).
- **목록은 펼치지 않는다** (2026-12-23). 두 줄 목록도 표와 같이 제목 아래 12px에서 시작하고 행 패딩(`px-4 py-2.5`)은 그 안에 둔다. 전에는 목록을 음수 여백으로 사방에 펼쳐(`list-bleed`) hover 채움이 구분선보다 넓었고, 첫 행의 채움이 제목 2px 아래까지 올라왔다. 표만 머리 칸의 위 패딩 10px을 `table-bleed`로 당긴다.
- **표는 이 표 밖이다.** 한 줄 행은 표·목록 모두 44px이다(2026-12-22, 진단 D5: 그전 `ResourceTable`은 칸 `py-2`로 37px, 개요는 45px로 같은 서버 행이 화면마다 달랐다). `ResourceTable`은 칸 `py-3`이고, 칸 안 보조 줄은 호출부가 `CELL_SECONDARY`(= `mt-intra type-caption-stack`, 주 값 아래 4px·12/18)로 둔다. 제목 → 표 머리는 `title` 12px에 `th`의 위 패딩 10px(`pt-2.5`)이 더해진다.
- **쌓이는 줄은 행간 1.5 언저리.** 두 줄 항목의 둘째 줄과 여러 줄이 될 수 있는 한국어 글은 13/20(`type-body`) 또는 12/18(`type-caption-stack`)이다. `type-caption`(12/16)은 다른 글자 옆에 한 줄로 놓이는 메타에만 쓴다.
- **카드 안쪽** (2026-11-21, 전체 간격 점검): 수치 카드는 라벨 → 값 4px(V1), 카드 안쪽 20px다(2026-12-22, 그전 16px). 공용 `Stat`(라벨 `type-card-title` → 값 `type-kpi` → 보조)을 쓴다. 탭 안의 하위 그룹 머리(메트릭 그룹 등)는 `ListGroup` 라벨과 같은 `SUBGROUP_LABEL`(`type-label text-text`, 13/20/500)이고 내용까지 8px다. 차트 카드 제목(`type-card-title` 13/500 `text-muted`)과 달리 `text-text`라 묶음 머리로 읽힌다. 표 칸에서 여러 줄로 접히는 12px 글(로그의 최근 메시지)도 `type-caption-stack`이다.

- **`gap-1`(4px)은 조밀한 액션끼리만**이다 — 표 행·카드 헤더에 나란히 놓인 `IconButton sm`·`Button sm`. `gap-2.5`·`gap-3.5`는 쓰지 않는다(`pnpm lint`).
- **인라인 아이콘과 메뉴 행을 가르는 기준**: 아이콘이 글자 한 줄에 붙어 다니면(메타 줄, 링크, 버튼 라벨) 짝이라 `1.5`다. 행 전체가 누르는 대상인 목록 항목(사이드바·명령 팔레트·드롭다운 메뉴)은 아이콘이 행을 이끄는 독립 요소라 `2`다. 둘이 `1`·`1.5`·`2`·`2.5` 네 값으로 갈려 있었다.
- **선행 요소가 텍스트 블록을 이끌면 크기와 무관하게 `3`**이다 — 배너·안내 상자, `items-start`로 제목·설명을 이끄는 아이콘·타일·**상태 점**. 배너의 아이콘 + 문장이 `2`·`2.5`·`3`으로 갈려 있었다. 상태 점이 **한 줄 라벨**에 붙으면 블록이 아니라 짝이라 `1.5`다(`StatusLight`).
- **가운데 정렬 빈 상태의 제목 → 설명은 4px(`intra`)이다** — `EmptyState`와 같은 값이고, 카드 안에 손으로 만든 작은 빈 상태("이상이 없습니다" 등)도 따른다. 2026-10-10부터는 8px(`2`)로 한 단계 띄웠지만, 지금은 다른 제목 → 설명(V1)과 같다.
- **프리미티브 내부 값은 컴포넌트가 소유한다.** `Button sm`의 `gap-1`, `SegmentedControl` 트랙의 `gap-0.5`는 이 표의 대상이 아니다. 표는 화면·카드를 조립하는 호출부에 적용한다.
- 헤더 아래 24px(§4.1 액션 앵커)와 설정 행의 라벨 ↔ 컨트롤(`sm:gap-group`, 24px)은 이 표 밖의 기존 규칙이다.

**패딩**

| 대상 | 값 |
|------|-----|
| 카드(수치·차트·업타임) | `p-5`(20px), `sm` 미만 `p-4` — §3.1 (2026-12-22, 그전 `p-4`·`p-4 sm:p-6` 두 가지) |
| 장애 배너 | `px-5 py-4` |
| 대화 상자 | 머리·바닥 줄 `px-6 py-4`, 본문 `p-6` |
| 사이드 패널 | 헤더 `h-16 px-5`, 본문 `px-5 py-4`, 바닥 줄 `px-5 py-3` |

모달과 사이드 패널의 패딩이 다른 것은 의도다. 패널은 화면 가장자리에 붙은 좁은 기둥이라 한 단계 좁다.

### 3.8 반응형 (2026-10-09)

Tailwind 기본 브레이크포인트만 쓴다. `2xl`(1536)은 밀기 패널 폭(560px)에만 쓴다. 본문 내용의 배치는 `xl`까지로 정한다(진단 D1, 2026-12-22: 그전 문장 "`2xl`은 쓰지 않는다"가 같은 절의 밀기 패널 규칙과 부딪쳤다).

| 경계 | 바뀌는 것 |
|------|-----------|
| `sm` 640 | 터치 높이 44 → 40px(`Button md`·입력·`IconButton md`, §4.1) · `SegmentedControl` 선택 버튼 44 → 36px(`md`, 트랙 40px)·28px(`sm`, 트랙 32px) · 툴바 버튼 라벨 표시(`collapseLabel`) · 본문 래퍼 패딩 `p-4` → `px-6 py-6` |
| `md` 768 | **뷰 분기**: `useIsMobile()`(`md` 48rem 미만)이 알림을 모바일 전용 뷰(`AlertsMobileView`)로 가른다. 설정은 한 뷰(`SettingsView`)이고 `sm`에서 행 배치만 바뀐다 · `PageHeader` 액션이 설명과 같은 행 · 대상 카드 목록 2열 |
| `lg` 1024 | **셸 전환** — `Sidebar` + `AppHeader` ↔ `Header` + `BottomNavMobile`(§3.4) · 차트 패널 2열 · 모바일 `← 목록으로` 숨김 |
| `xl` 1280 | 대상 카드 목록 3열 · KPI 게이지 4열 · 밀기 패널이 전면 시트에서 본문 옆 440px 기둥이 된다(`2xl` 1536부터 560px, 폭 전환 없음, §7) |

**대상 카드 목록은 `grid-cols-1 md:grid-cols-2 xl:grid-cols-3`이다.** `lg`에서 사이드바(264px)가 생기면 본문이 약 700px로 줄어, 3열이면 카드 한 장이 230px까지 좁아진다 — `lg:grid-cols-3`을 쓰지 않는 이유다. `xl`의 3열은 카드당 약 315px다. 차트 패널은 `lg:grid-cols-2`(§4.2 인프라 추세), KPI 행은 장수에 맞춘다(3장 `sm:grid-cols-3`, 게이지 4장 `grid-cols-2 xl:grid-cols-4`).

**표의 열은 뷰포트가 아니라 목록 컨테이너 폭으로 숨긴다**(2026-11-29, §4.5). 위 경계는 화면 틀(셸·뷰 분기·카드 열 수)의 경계다. 사이드바가 생기는 `lg`부터는 같은 뷰포트에서도 목록이 264px 좁아서, `lg:table-cell`로 숨긴 열이 1024px에서 표를 넘치게 했다. 툴바(`ListToolbar`)와 속성 목록(`DetailMeta`)의 배치도 같은 까닭으로 놓인 자리의 폭(`@container`)을 따른다.

**화면 폭으로 갈리는 JS 분기는 `useBreakpoint('sm'|'md'|'lg'|'xl')`만 쓴다**(`BREAKPOINT`, Tailwind와 같은 rem 조건 `(width >= 64rem)`). px로 쓰면 브라우저의 기본 글자 크기를 키웠을 때 CSS는 모바일 셸인데 JS는 데스크톱이라, 상단 바로 보낸 조작이 사라졌다.

**`md`~`lg` 구간(768~1023px)은 데스크톱 뷰 + 모바일 셸이다.** 뷰 분기(`md`)와 셸 전환(`lg`)의 경계가 달라서, 태블릿 가로 폭에서는 알림이 데스크톱 표를 보여 주면서 내비는 하단바다. 의도로 기록된 결정이 아니므로, 이 구간을 손볼 때 경계를 하나로 맞출지 먼저 정한다(§10).

### 3.9 넘침 — 스크롤바는 기본으로 생기지 않는다 (2026-11-29)

화면에서 스크롤하는 곳은 본문 하나다(`MainLayout`의 본문 스크롤 영역, `data-scroll-y`). 그 안의 요소는 어느 지원 폭(데스크톱 1280·1440, 태블릿 768, 휴대폰 390)에서도 넘치지 않는다. 사용자가 본 두 버그가 계기다: 서버 목록의 상태 탭 줄 오른쪽 끝에 작은 세로 스크롤바가 생겼고(내용 38px > 상자 37px), 알림 규칙 표가 1280px 화면에서 가로로 스크롤되며 `작업` 열이 잘렸다(`min-w-[1180px]`). 둘 다 페이지가 아니라 공용 블록의 기본값이 원인이었다.

| 원인 | 규칙 |
|------|------|
| `overflow-x-auto`만 주면 세로도 `auto`로 계산된다(CSS는 한 축만 `visible`로 둘 수 없다). 밑줄 탭의 `-mb-px` 1px이 세로 스크롤바가 되었다 | 한 줄 조작 줄(탭·상태 탭)은 **`scroll-strip`** 유틸리티를 쓴다: 가로만 스크롤하고 세로는 자른다, 스크롤바 막대를 숨긴다, 넘친 쪽 가장자리를 1.5rem 흐린다(스크롤 타임라인을 아는 브라우저), 포커스 링과 밑줄이 들어갈 안쪽 4px을 두고 같은 만큼 끌어당긴다. 공용 `Tabs`가 쓴다. 넓은 화면에서는 넘치지 않고, 휴대폰에서만 민다. 넘치면 다음 탭 라벨이 32px 이상 보이게 두고, 선택한 탭은 보이는 자리로 민다. 흐린 가장자리만으로는 더 있다는 단서가 되지 않는다. 개수를 한눈에 봐야 하는 상태 탭(`FilterChips variant="tabs"`)은 밀지 않고 줄을 바꾼다: 320px에서 `대기`·`정상`이 흐린 가장자리 너머에 숨었다(2026-12-05) |
| 표가 고정 최소 폭(`min-w-[1180px]`) + 가로 스크롤을 기본으로 깔았다 | 표는 **열 역할과 우선순위**로 목록 폭에 맞춘다(§4.5). 고정 최소 폭과 표 감싸개의 `overflow-x-auto`는 쓰지 않는다 |
| 고정 높이(`calc(100dvh-7.25rem)`) 페이지가 본문 안에서 둘째 세로 스크롤을 만들었다(채널 추가) | 페이지는 자연 높이로 두고 제출 바는 본문 스크롤 영역의 바닥에 `sticky`로 붙인다. 스크롤 영역 안에 스크롤 영역을 두지 않는다(대화 상자·사이드 패널은 본문 밖이라 예외) |
| flex·grid 자식은 기본 `min-width: auto`라 긴 글자만큼 늘어난다 | 공용 틀(`Section` 본문, `ListToolbar`, `PageHeader`, `ListRow`, 표 칸)은 글자를 담는 자식에 `min-w-0`을 이미 준다. 새 틀도 같다. 긴 기계 문자열(호스트·메트릭명·URL)은 `body`의 `overflow-wrap: anywhere`(§2.2)가 줄을 바꾸고, 한 줄에 두는 자리는 `truncate` + 공통 툴팁이다 |

**가로 스크롤은 표시한 곳에만 있다.** 명령·설정·키 블록(`pre`, API Key, 한 번만 보이는 비밀 값)은 `whitespace-pre-wrap break-all`로 줄을 바꾼다(복사한 값은 그대로다). 320px에서 바꿔 넣을 자리가 단서 없이 잘렸다. 가로 스크롤은 열을 맞춰 읽는 블록(큰 메트릭 그래프의 시리즈별 표)만 하고, 그 요소에 **`data-scroll-x`**를 단다. 세로로 스크롤하도록 설계한 영역(본문, 항목이 늘 때의 사이드바 메뉴)에는 `data-scroll-y`를 단다. 대화 상자·목록 상자·사이드 패널처럼 본문 밖에 뜨는 층은 `max-h` + `overflow-y-auto`가 원래 동작이다. 최대 높이가 있는 세로 목록과 패널 본문(대화 상자 `.modal-body`, 점검 대상 목록, 서버 합치기 목록, `Select` 목록 상자, 검색 결과, `FormSidePanel` 본문)은 **`scroll-fade-y`**로 끝을 표시한다(2026-12-18): 넘칠 때만 가려진 쪽 가장자리를 16px 흐리고, 아래에 더 있으면 바닥 가운데에 16px 꺾쇠(`text-muted`)를 둔다. 넘치지 않거나 끝까지 내리면 표식이 없다. 행 경계에서 잘린 목록은 거기서 끝난 것처럼 보였다(서버 옮기기 12개 중 11개, 연결 결과의 `데이터 수신 확인`). `.modal-body`는 이 표식을 기본으로 가진다. 흐림은 mask라 그 요소의 테두리·바탕·그림자까지 흐리므로, 표면을 가진 상자(`Select` 목록, `field` 경계의 점검 대상)는 바깥 표면과 안쪽 스크롤 영역을 나누고 안쪽에만 단다: 표면째 흐리면 목록 가장자리로 뒤의 글자가 비쳤다. 꺾쇠는 배경 이미지와 mask로 그리므로 배경 이미지를 가진 요소에는 달지 않는다. 스크롤 타임라인을 모르는 브라우저에서는 표식 없이 스크롤만 한다. `whitespace-pre-wrap break-all`인 블록은 가로로 넘칠 수 없으므로 `overflow-x-auto`를 주지 않는다(줄 수를 자를 때만 `overflow-y-auto`).

**두 가지 검사가 지킨다.**
- `pnpm lint`(`scripts/check-design-rules.mjs`): `overflow-auto`·`overflow-x-auto`가 있는 줄에 `data-scroll-x`가 없으면, `<table>`에 `min-w-*`가 있으면 실패한다. 본문 화면 코드의 `overflow-y-auto`에 `data-scroll-y`가 없는 것은 아직 보지 않는다(§10).
- e2e `no-overflow.spec.ts`: 주요 화면 27곳(개요, 서버 목록·추가, 서버 상세의 탭 6개, 모니터 둘, 앱의 탭 3개, Docker 서버·컨테이너, 전체 로그, 알림 탭 3개와 채널 추가, 환경 설정과 하위 화면 5개)을 1280×800 라이트 테마에서 열고(서버 추가 패널을 연 목록도, 1280×768에서는 하위 항목을 펼친 사이드바도 잰다, 휴대폰 390×844에서는 대표 화면 6곳만 한 테스트로 연다), 데이터가 그려진 뒤(뼈대·`aria-busy` 없음) 문서가 가로로 넘치거나, `overflow`가 `auto`·`scroll`인 요소가 표시(`data-scroll-x`·`data-scroll-y`) 없이 `scrollWidth > clientWidth` 또는 `scrollHeight > clientHeight`이면 실패한다. 화면을 연 때부터 그때까지의 이동 점수(CLS)가 0.1을 넘어도 실패한다. 같은 화면을 1920·1440px로 넓혀 경로·제목·본문의 왼쪽 시작점과 제목의 위쪽이 공통 틀(§3.3)과 같은지도 잰다. 넘침의 허용치는 0px이다: 상태 탭의 버그가 1px이었다.

새 화면을 만들면 `no-overflow.spec.ts`의 `ROUTES`에 넣는다.

### 3.10 움직임 (2026-12-07)

움직임은 상태가 바뀐 것을 알리는 데만 쓴다. 길이는 자리마다 정하고(사이드바 접기 150ms, 스크림 220ms, 토스트 200ms·150ms), 곡선과 지연은 아래 규칙 하나를 따른다. 감속 모드는 §8이다.

- **곡선은 `--ease-out` 하나다.** `index.css`의 `--default-transition-timing-function`이 `var(--ease-out)`이라 `transition-colors` 같은 Tailwind 전환과 손으로 쓴 전환(`field`, `link-underline`, `card-interactive`, `slide-in`)이 모두 같은 곡선이다. 클래스로 곡선(`ease-in-out` 등)을 따로 주지 않는다.
- **짧은 기다림의 표시는 늦게 나타난다.** 로더는 `appear-delayed` 유틸리티를 쓴다: 400ms 뒤에 `visibility`로 나타나므로 빨리 끝나는 요청에서는 번쩍이지 않는다. 감속 모드에서도 지연은 그대로다. 쓰는 곳은 인증 화면 로더(`AuthLoader`), 지연 로딩의 `PageLoader`, 알림의 `LoadingState`이고, 로더는 `role="status"`로 이름을 갖는다.
- **테마를 바꾸는 순간에는 전환을 끈다.** `ThemeContext`가 `*, *::before, *::after { transition: none !important }`를 넣고 두 프레임 뒤에 지운다. 그대로 두면 요소마다 옛 테마와 새 테마가 섞인 프레임이 생겼다(데모 개요에서 한 번에 107개). 루트 요소에 `transition-colors`를 두지 않는다.
- **도는 아이콘은 한 바퀴에 맞춰 멈춘다.** `useSpinAction`의 기본 길이는 `animate-spin`과 같은 한 바퀴(1초)이고, `RefreshIconButton`은 불러오기가 끝나도 돌던 바퀴를 `animationiteration`까지 마저 돈다. 기운 채로 멈추지 않는다.
- **터치의 기본 탭 강조는 끈다**(`html`의 `-webkit-tap-highlight-color: transparent`). 누름은 컨트롤마다의 `active:`가 그린다(§4.1 누름). 기본 강조가 누름 바탕과 겹쳐 두 번 칠해졌다.

### 3.11 순서 — 화면은 같은 차례로 답한다 (2026-12-23, 소유자 결정)

1. **한 화면은 `지금 상태 → 언제부터 얼마나 → 원인 → 기록과 설정` 차례로 답한다.**
2. **데이터 종류는 어디서나 `업타임 → API 요청 → DB → 로그 → 메트릭 → 인프라` 순서다.** 사용자가 겪는 증상에서 앱 안, 호스트 순으로 들어간다. 탭, 수치 카드, 섹션, 선택 목록이 모두 같고 없는 종류는 건너뛴다. 트레이스는 API 요청 바로 뒤, 컨테이너 목록은 업타임 앞이다. 순서는 `connectCopy.ts`의 `DATA_ORDER` 하나다(서버 탭, `미연결` 문구, 연결 링크, Docker 수집 목록, 데이터 유형 나열이 이 배열을 쓴다). 새 목록에 순서를 다시 적지 않는다. 그전에는 서버 탭만 인프라가 두 번째, API 요청이 네 번째였다.
3. **순서는 상태에 따라 바뀌지 않는다.** 장애일 때는 맨 위에 장애 카드가 더해질 뿐이다. 같은 종류의 행이나 차트를 심각한 것부터 정렬하는 것은 괜찮다.
4. **순서가 중요한 섹션은 한 열로 쌓는다.** 두 열은 나란히 견줄 내용일 때만 쓰고 먼저 볼 것을 왼쪽에 둔다.
5. **설정과 폼은 다른 기준을 쓴다.** 설정은 `자주 쓰는 것 → 모두에게 적용되는 값 → 개인 취향 → 되돌릴 수 없는 일`, 폼은 앞의 답이 뒤의 질문을 정하는 순서다. 길어질 수 있는 목록이 필수 칸을 화면 밖으로 밀지 않게 한다.

**예외: 개요(첫 메뉴)** (2026-12-23, 소유자 결정). 응답 시간 차트와 업타임 모니터를 `살펴볼 서버`보다 먼저 둔다(§4.8). 규칙 1대로 `살펴볼 서버`를 올리면 정상일 때 `장애·확인 필요 서버 없음` 한 줄 아래에 약 180px가 빈다.

**고른 결과는 고른 자리에 보인다**(2026-12-30, 소유자 결정). 한 곳을 고르면 떨어진 목록이 바뀌는 화면은 고른 자리에 결과를 펼치거나(오류 유형·Endpoint의 행), 그 자리에 결과로 가는 버튼을 둔다(업타임 띠의 `이력 N건 보기`). 화면 밖의 목록만 바뀌면 눌러도 아무 일이 없는 것처럼 보인다. 버튼은 `goToSection`으로 그 구역 제목까지 내려가고 포커스도 옮긴다(`prefers-reduced-motion`이면 바로 이동). 다른 화면이나 트레이스 패널에서 거른 `전체 요청`을 여는 링크는 주소에 `#all-requests`를 붙여 그 제목에서 바로 시작한다. 트레이스 패널의 링크는 보던 기간을 넘기고, 그 트레이스가 들어 있지 않으면 들어가는 가장 짧은 기간으로 연다. 요청이 적어도 제목이 화면 위쪽에 오도록 목록이 한 화면 높이를 잡는다. 뒤로·앞으로 가기와 조건 없는 링크에는 적용하지 않는다.

### 3.12 환경 설정 첫 화면 — 값을 읽고, 줄에서 바꾼다 (2026-12-24, 소유자 결정)

평소에는 지금 값만 보인다. 왼쪽(최대 704px)은 모두에게 적용되는 값(`모니터링`, `데이터 보존`), 오른쪽 352px는 나에게만 적용되는 `내 계정`(계정과 `로그아웃`, 비밀번호, 테마)이다. `로그아웃`은 묻지 않고 바로 한다. 두 열의 제목은 한 선에서 시작하고, `xl` 미만에서는 왼쪽 → `내 계정` → `모든 계정 삭제` 순서의 한 열이다. 코드는 `features/settings`의 `SettingsView`·`SettingRow`다.

- **값 줄**(`ValueRow`): 이름 왼쪽, 값과 꺾쇠 오른쪽, 최소 52px. 줄 전체가 펼침 버튼(`aria-expanded`)이고 펼친 조작은 줄에서 12px(`pt-lead`) 아래에 온다: 줄의 hover 채움과 선택지가 붙어 보이지 않는 가장 작은 간격이다. **한 번에 한 줄만** 펼치고 `테마`도 센다.
- **고르는 값**(`ChoiceEditor`): `SegmentedControl` + `저장`·`취소`. 목록 밖의 값(config.json, 환경 변수)은 크기 순서에 끼우고, 표기만 다른 같은 기간은 한 칸이다(`settingOptions`).
- **켜고 끄는 값**(`SwitchRow`): 펼치지 않고 줄의 스위치가 바로 저장한다. 스위치의 오른쪽 끝은 다른 줄의 값과 같은 자리다.
- **보존 기간 줄이기**: 무엇이 언제 지워지는지 펼친 자리에서 말하고, 버튼은 `danger`의 `7일로 줄이기`다. 시각은 서버가 알린 다음 정리 시각(`retention.nextCleanupAt`)을 보는 사람의 시간대로 쓴다(`내일 09:00에 삭제되고`). 끝에 `디스크 사용량은 바로 줄지 않습니다`를 잇고, 업타임 체크 기록에는 `90일 업타임은 그대로 남습니다`를 더한다. `인프라 기록`은 줄이지 않을 때도 `1시간마다 계산한 평균과 최댓값은 이 기간과 관계없이 13개월 동안 남습니다`를 보인다.
- **함께 바뀌는 규칙**: 연속 실패 횟수를 저장하면 같은 횟수를 쓰던 업타임 다운 규칙도 바뀐다. 펼친 자리에서 `같은 횟수를 쓰는 알림 규칙 7개도 함께 바뀝니다`라고 말하고, 없으면 쓰지 않는다. 개수는 서버가 저장과 같은 조건으로 센다(`alerts.followingRules`).
- **보존 기간의 선택지**: 화면에서 볼 수 있는 기간보다 긴 값은 두지 않는다. 기본값이 더 길면 기본값이 가장 긴 선택지다.
- **결과는 그 줄에**: 성공하면 접히고 값 옆에 `저장됨`이 다음 조작 때까지 남는다(낭독은 화면의 `role=status` 하나). 실패하면 이전 값을 그대로 두고 이유와 `다시 시도`를 보인다. 토스트를 쓰지 않는다.
- **아직 적용되지 않은 값**: 수집 주기는 다시 시작해야 적용된다. 저장한 값과 지금 쓰는 값(`system.runningCollectInterval`)이 다른 동안 이름 아래에 `지금은 5초 간격입니다. EveryUp을 다시 시작하면 바뀝니다.`를 둔다. 펼친 자리의 `EveryUp을 다시 시작하면 적용됩니다`는 고른 값이 지금 쓰는 값과 같으면 감춘다.
- **환경 변수로 설정한 값**: 서버가 `fromEnv`로 알린 값은 바꿔도 다시 시작하면 되돌아간다. 꺾쇠와 펼침 없이 값만 보이고 이름 옆에 `환경 변수로 설정됨`(흐린 `type-caption`)을 둔다. 값은 다른 줄과 같은 자리에서 끝난다.
- **떠나기와 포커스**: 고르고 저장하지 않은 채 다른 줄을 열거나, 같은 줄을 다시 누르거나, Escape를 누르거나, 화면을 떠나거나, 로그아웃하면 먼저 묻는다(§6). 공용 창을 그대로 쓰고 본문과 왼쪽 버튼만 다르다: `변경한 로그 보존 기간이 저장되지 않습니다.`, `계속 수정`. `취소`는 묻지 않는다. 접히면 포커스는 그 줄로 돌아온다.
- **불러오는 중·실패·읽기 전용**: 불러오는 동안 이름은 그리고 값 자리만 뼈대다. 실패하면 두 섹션 자리에 `LoadErrorBanner`가 서고 `내 계정`은 그대로 쓴다. 읽기 전용 계정에게는 꺼진 조작 대신 값만 보이고, 누구에게 요청할지 한 줄로 말한다.
- **이름은 실제 대상이다**: `업타임 체크 기록`의 저장 키는 `retention.metrics`지만 지우는 것은 업타임 체크 기록이다. 감사 로그의 칸 이름(`auditDisplay.ts`)도 같은 말을 쓴다.

---

## 4. 컴포넌트 카탈로그

### 4.1 `components/common/` — 공용 프리미티브

| 컴포넌트 | props | 규약 |
|----------|-------|------|
| **`Button`** | `variant` `size` + 네이티브 button | 라벨 있는 액션 버튼의 **유일한** 진입점 |
| **`Input`** | `invalid?` `warn?` `mono?` | 폼 입력 (§6) |
| **`Textarea`** | `invalid?` `mono?` + 네이티브 textarea | 여러 줄 입력. `Input`과 같은 셸 (§6) |
| **`Select`** | 네이티브 `option`·`optgroup` children + 기존 select props, `size?` `wrapperClassName?` | 앱 스타일 listbox (§6). `size="sm"`(32px·12px)은 조밀한 자리이고 터치 화면(`sm` 미만)에서는 44px다(호출부에 `max-sm:h-11`을 달지 않는다). 기본 `md`는 입력과 같은 높이다. 꺾쇠 쪽 안쪽 여백은 글자 쪽보다 2px 좁다(`md` `px-3 pe-2.5`, `sm` `px-2.5 pe-2`) |
| **`SearchInput`** | `aria-label` `wrapperClassName?` `size?` `onClear?` `resultCount?` | 아이콘 붙은 검색창 (§6). `aria-label`은 타입에서 필수다(placeholder는 이름이 아니다). `size="sm"`은 넓은 화면 32px(목록 탭 줄)이고 터치 화면은 44px 그대로다. `onClear`면 값이 있을 때 안쪽 ✕(`sm`에서는 24px·`rounded-md`, 사방 4px 안쪽), `resultCount`면 검색 중 `N개`. 돋보기 쪽 안쪽 여백은 2px 좁다(`ps-2.5`). `/` 같은 수정키 없는 한 글자 단축키는 끌 방법이 있어야 해서(WCAG 2.1.4) 두지 않는다: 2026-12-07에 `shortcut`을 지웠고 검색·이동은 Ctrl K가 맡는다 |
| **`StatusLight`** | `tone` `label` `pulse?` | 대상 상태의 정본. 모양 + 라벨 (§5.1). `pulse`는 진행 중 장애인 머리말 상태 하나에만 쓰고, 두 번 깜빡이고 멈춘다(§5.1). 배너, 실시간 점, 점검 중 행, 뼈대는 멈춘 모양이다 |
| **`StatusShape`** | `tone` `label?` `size?`(8·10) | 상태 모양의 원본. `label`이 있으면 `role="img"`다. 세모는 넓이가 같아 보이게 상자를 거의 다 쓰고, 무게중심이 처져 보이지 않게 위로 올린 경로다 |
| **`CollectionStatusBadge`** | `status`: `collecting` \| `partial` \| `delayed` \| `quiet` \| `waiting` \| `not-configured` | 수집 신선도·설정 상태. 서비스 상태와 별도 축 (§5.1). `quiet`는 `24시간 수신 없음`(중립, 로그 요약), `delayed`는 `수신 끊김`(확인 필요, 인프라 Collector·텔레메트리 수신이 기준보다 오래 끊김)이다 |
| **`Toggle`** | `checked` `onChange` `disabled?` `busy?` `title?` `ariaLabel?` | w-9 h-5, `role="switch"`. 켜짐 트랙은 `accent`다. 초록(`ok`)은 정상·완료의 색이라 쓰지 않는다. 꺼짐 트랙은 `bg-control`(`control-border`, 표면 위 3:1)이고 글자 토큰 `text-faint`를 채움으로 쓰지 않는다. 누르는 자리는 `before:`로 44px다. 비활성은 네이티브 `disabled`가 아니라 `aria-disabled`라 키보드로도 이유 툴팁에 닿고, 누름은 핸들러가 무시한다(저장 중에 토글이 꺼지며 포커스가 `body`로 떨어졌다). **비활성 모양**(2026-12-08 소유자 결정): 트랙 `border-strong` + 손잡이 `control-border`, 손잡이 그림자 없음. `disabled` prop·`ViewerLock`(`data-disabled`)과 `fieldset disabled`(`:disabled`)가 같은 모양이다. 투명도는 걸지 않고, 켜짐·꺼짐은 손잡이 자리가 말한다(읽기 전용 계정도 규칙이 켜졌는지 읽는다). 글자 토큰 `text-faint`는 채움으로 쓰지 않는다(§1.4). 그 전에는 쉴 때와 모양이 같아 커서와 이유 툴팁으로만 갈렸다. **저장 중**은 `disabled`가 아니라 `busy`다: 누름을 무시하고 `aria-busy`이지만 모양은 그대로라, 누를 때마다 비활성 회색이 깜박이지 않는다(알림 규칙·채널 목록). `ViewerLock` 안이면 읽기 전용 계정에게 꺼지고 툴팁은 `title` 대신 잠금 이유다. 강제 색상에서는 토글만 `forced-color-adjust: none`으로 켜짐 `Highlight` 트랙 + `HighlightText` 손잡이, 꺼짐 `Canvas` + `CanvasText` 손잡이, 비활성 `Canvas` 트랙 + `GrayText` 선·손잡이를 칠하고, 트랙 경계는 안쪽 선이다(바깥 외곽선은 포커스 링 자리) |
| **`SegmentedControl<T>`** | `options` `value` `onChange` `size?` `ariaLabel` `fill?` | 2~4지 배타 선택. `size`를 주지 않으면 자리가 정한다: `AppHeader` 안(`ControlDefaultsContext`)은 `sm`, 본문은 `md`(2026-11-20). 선택지에 `icon`을 주면 label을 접근성 이름·툴팁으로 유지. 선택 칸은 `SELECTED_CELL`(아래)이다. 선은 옅은 `edge`다. 트랙은 눌린 바탕(`bg-sunken` + 안쪽 1px `edge`, 반경 10px)이고 칸은 트랙 2px 안쪽의 8px(`rounded-lg`)이다. 모바일은 트랙 안쪽 여백이 없어 칸도 10px다(2026-12-22, 그전 트랙 8px·칸 6px). 글자는 `type-label`(`sm` 이상의 `size="sm"`은 `type-label-sm`)이고, hover·누름(`surface-active`)은 `enabled:`에만 건다. 선택지에 `tone`·`toneLabel`을 주면 이름 있는 상태 점을 붙이고, 정상이 아니면 문구도 보인다(서버의 앱 선택, 2026-11-18). 넘치면 줄바꿈한다. 가로 스크롤하던 `scroll`은 쓰는 곳이 없어 2026-11-29에 지웠다(§3.9). 선택은 중립(올라온 면 + 글자색)이고 강조색이 아니다. 역할은 `role="group"` + 버튼마다 `aria-pressed`이고 키보드는 버튼 그대로(Tab, Enter, Space)다(§4.6, `radiogroup`은 §10). 강제 색상 모드에서는 선택 칸을 `SELECTED_CELL`이 시스템 색으로 칠하고, 트랙은 보이는 경계(모바일 외곽선, `sm` 이상 테두리)로 남는다 |
| **`SELECTED_CELL`** | 클래스 상수(`selectedCell.ts`) | 고른 칸의 모양 하나: 올라온 면(`raised-top` → `raised` 그라데이션, 위쪽 `highlight`, `shadow-raised`) + `text-text` + 안쪽 1px 선. 선은 `control-border`(3:1)다: 칩·쪽 번호·눌린 버튼·고르는 카드는 옆의 선택지에도 옅은 테두리가 있어 진한 선이 있어야 고른 것이 갈린다. **트랙 안의 칸**(`SegmentedControl`, 세그먼트 모양 탭, 요일 버튼)은 사이드바 현재 위치처럼 `edge`다(2026-12-30 소유자 결정): 진한 선이 키보드 포커스로 읽혔고, 트랙 안에서는 올라온 면과 글자색으로 갈린다. 면만의 명도 대비는 1.07~1.26:1이라 `prefers-contrast: more`에서는 트랙 안에서도 `control-border`다. 트랙에 `selection-track`(`index.css`)을 달면 선이 바뀐다. 2026-12-22까지는 `bg-surface-hover` 채움이었다. 고르는 카드·필터 칩·테마 선택지·채널 유형·명령 팔레트 선택 줄도 이 모양이다(§1.4 "선택은 강조색이 아니다"). 강제 색상에서는 이 칸만 `forced-color-adjust: none`으로 `Highlight` 채움과 `HighlightText` 글자(자손까지)를 직접 칠한다. 세그먼트 선택 칸, `Pagination` 현재 페이지, `Button`의 눌린(`aria-pressed`) 상태, 점검 창의 요일 칩, 알림 모바일의 세그먼트 모양 탭이 쓴다 |
| **`Tabs<T>`** | `items` `active` `onChange(key, source?)` `ariaLabel` `idPrefix` | 패널을 바꾸는 밑줄 탭(§4.6, 2026-11-18). 항목은 `label` `tone?` `toneLabel?` `caption?` `srDetail?` `muted?`. 패널의 id는 `tabIds.ts`의 `tabId`·`tabPanelId`로 맞춘다. 상태 점이 있는 탭은 툴팁으로 `toneLabel`을 보인다(2026-11-19) |
| **`ListViewToggle`** | `view` `onChange` | 대상 목록의 표·카드 전환. `SegmentedControl` 래퍼라 크기도 자리를 따른다 — 헤더 32px, 본문 40px(§4.5). 크기를 화면마다 넘기지 않는다 |
| **`ResourceTable<T>`** | `rows` `columns` `rowKey` `ariaLabel` `renderDetails?` | 대상 비교 표. 숫자 우측 정렬·반응형 열·행 아래 구성 관리 (§4.5). 흐린 12px 열 이름, 행마다 위 1px `border`, 맨 아래 선, 한 줄 행 44px(칸 `py-3`). 카드로 감싸지 않는다. 장애 행도 채우지 않는다. hover 채움(네모)은 행이 이동할 때만이다 |
| **`TimeRangePicker`** | `value?: GlobalTimeRange` `size?` `long?` | 시간 고르기(§4.16). 고른 시간을 주소에서 읽고 쓰므로 `onChange`가 없다. `value`는 주소에 시간이 없을 때의 기간, `long`은 서버 자원 화면의 `최근 30일`~`최근 1년`이다 |
| **`ConfirmDialog`** | `isOpen` `title` `message` `variant` `icon` … | `window.confirm()` 금지 — 항상 이것. 삭제 확인은 제목 `{이름} {대상}을 삭제할까요?`, 본문은 결과(무엇이 사라지고 무엇이 남는지, `되돌릴 수 없습니다`), 확정 버튼 `{대상} 삭제`(`규칙 삭제`, `채널 삭제`)다. 알림 채널 삭제는 영향받는 규칙 수와 `켜진 채널 전체로 보내게 됩니다`를 말한다. 본문은 `type-body text-text`, 보조 설명은 `text-text-muted`이고 `aria-describedby`로 창에 잇는다. 바닥 줄은 위 구분선 + `px-6 py-4`(다른 모달과 같다) |
| **`FormSidePanel`** | `open` `title` `onClose` `footer` `mode?` | 사이드 패널 폼(헤더·스크롤 본문·하단 고정 바). `mode="push"`면 xl(80rem) 이상에서 본문 옆에 서서 본문을 미는 비모달 패널이고 그 미만은 전면 시트다. 기본은 스크림 위 모달 패널. 폭 전환 애니메이션은 없다. 바뀐 입력이 있으면 머리의 ×·스크림 클릭·Escape는 같은 길(`dismiss`)로 먼저 묻고, 바닥의 `취소`만 바로 닫는다. 고르는 기준은 §7 "밀기 패널과 오버레이 패널" |
| **`EmptyState`** | `compact?` `icon` `title` `description?` `action?` `children?` `headingLevel?` | 빈 목록의 정본. 라벨+핸들러면 `action`, 자체 상태를 가진 트리거(연결 다이얼로그 등)는 children. 제목은 기본 h3, 페이지의 h1 바로 아래면 `h2`, 화면 전체가 이 안내면 `h1`. `action` 버튼은 `secondary`다: 빈 상태의 버튼은 다시 시도·필터 해제 같은 복구이거나 머리말 주 버튼과 같은 동작이라, 한 화면에 채운 버튼이 둘이 되지 않게 한다. 빈 상태가 화면의 유일한 진행 동작이면(개요의 첫 `서버 추가`) children으로 주 버튼을 넘긴다(2026-12-05). 제목의 무게는 단계를 따른다: 기본 h3는 `type-card-title`(16px 500), h1·h2는 `type-section-title`(16px 600)이다. 설명은 `type-body`(13px)라 설명이 제목보다 크지 않고(2026-12-02 전에는 설명이 본문 기본 크기 16px로 제목보다 컸다), 제목 → 설명은 4px(`mt-intra`)다. **좁은 폭(`md` 미만)은 조밀하다**(2026-12-18): 위아래 24px(`py-6`), 아이콘 원 48px, 원 → 제목 12px, 설명 → 버튼 16px이고, `md`부터 64px·80px·24px·24px이다. 휴대폰에서 64px 패딩과 80px 원 때문에 주 버튼이 하단 내비 아래로 내려갔다. `action`에 `icon?`을 주면 같은 동작의 다른 버튼(`Plus` 추가 등)과 아이콘을 맞춘다 |
| **`PageHeader`** | `title` `titleNote?` `subtitle?` `meta?` `aside?` `actions?` `children` `menu?` `compactActions?` `count?` `countUnit?` | h1 등급 고정. `count`는 h1 제목 뒤의 흐린 숫자이고 `countUnit`(`대`·`명`·`개`)을 붙여 쓴다(모든 폭, §3.4). `null`이면 숫자 자리만 비운다. `actions`는 상세의 대상 조작으로 제목 줄 오른쪽, 제목과 세로 가운데다(§4.1 상세 헤더). `meta`는 대상 메타데이터 — 상세는 `DetailMeta`. `aside`는 서비스 상세의 우측 조회 제어·바로가기. `menu`는 메뉴 첫 화면(§3.4): 모바일에서 조작이 제목 줄 오른쪽이다. `compactActions`는 메뉴가 아닌 화면에서 조작을 제목과 같은 줄에 둔다(전체 로그, 서버 상세, §4.1 액션 앵커의 예외). 이 조작도 `ControlDefaultsContext`(넓은 화면 32px, 좁은 화면 터치 높이)를 받고, 제목이 여러 줄이어도 제목 첫 줄(32px 상자)의 가운데에 선다. `titleNote`는 제목과 같은 기준선이고, `count` 숫자는 제목의 음수 자간을 물려받지 않는다(`tracking-normal`). 제목은 말줄임하지 않고 줄을 바꾼다(2026-12-05: `truncateTitle`을 지웠다. 서버 이름이 320px에서 `staging-…`만 남았고 툴팁은 키보드·터치로 열리지 않았다) |
| **`OverflowMenu`** | `items` `label?` `textTrigger?` | 상세 머리말의 `더보기` 메뉴(2026-11-21). 항목은 `label` `icon?` `onSelect` 또는 `to`, `danger?`(메뉴 끝, 붉은 글자), `disabled?` `disabledReason?`. 아이콘 버튼과 `role="menu"` 목록이고, 버튼 높이는 같은 줄의 다른 조작과 같다(`ControlDefaultsContext`). `textTrigger`는 아이콘 대신 글자 버튼이다(연결 줄의 `데이터 연결`). 읽기 전용 계정에게는 메뉴째 숨긴다. 비활성 항목도 화살표로 닿고(`aria-disabled`) 이유를 툴팁과 설명으로 말한다. 비활성 항목은 투명도 없이 `text-faint` 하나다(붉은 파괴 항목이 `opacity-50`으로 2.3:1까지 떨어졌다). 열린 동안 버튼은 `surface-hover` 채움에 `text` 글자다. 주 조작 하나 외의 조작을 여기에 둔다(§4.1 상세 헤더) |
| **`RefreshStatus`** | `updatedAt` `failed?` `onRefresh?` `refreshing?` `autoRefresh?` `onAutoRefreshChange?` `past?` | 갱신 상태 한 묶음(`past`면 시각 대신 회색 점과 `지난 시간`, §4.16): 마지막으로 성공한 시각(툴팁에 전체 시각), 새로고침, `자동 갱신` 글자 뒤의 스위치(이름과 툴팁은 `자동 갱신(30초마다)`, 글자를 눌러도 켜고 끈다. 묶음의 끝이 스위치 모양이라 오른쪽 여백선에 버튼처럼 선다. 글자가 끝이면 390px에서 여백선에 붙어 잘린 듯 보였다). 시각 앞에 6px 둥근 점 하나가 상태를 말한다: 자동 갱신 켜짐 `bg-ok`, 꺼짐 `bg-wait`, 갱신에 실패했거나(`failed`) 성공한 적이 없으면(`updatedAt` 없음) `bg-attn`이고 글은 `갱신 실패 · 마지막 갱신 2분 전`이다. `갱신 실패` 글자는 `text-text-muted`다(색은 점 하나에 싣는다). 넓은 화면은 상단 줄(`AppHeader`) 오른쪽이고(개요, 서버 목록, 서버·대상 상세), 어느 화면이든 새로고침은 32px다: 상단 줄에 그리는 것은 모두 `HeaderSlot`(또는 `PageHeader menu`)을 거쳐 32px 크기 문맥을 받는다(서버·대상 상세만 40px이던 것, 2026-12-18). 좁은 화면은 상세의 복귀 링크 줄 오른쪽 끝(기간 선택이 있는 대상은 기간과 같은 줄), 메뉴 첫 화면은 제목 아래다. `short`는 좁은 대상 상세에서 기간 선택과 44px 한 줄에 들어가는 꼴이다: `● 8초 전`·새로고침·`자동` 스위치(낭독 이름은 그대로 `자동 갱신(30초마다)`), 기간 칸은 좌우 여백 10px. 자동 갱신을 하는 화면은 목록(서버 목록 포함)이든 상세든 모두 스위치를 둔다(WCAG 2.2.2). 자동 갱신의 성공은 낭독하지 않는다. `aria-live`로 알리는 때는 사용자가 새로고침을 눌렀을 때, 처음 실패했을 때(실패 중에 다시 눌러 또 실패해도), 실패에서 돌아왔을 때다 |
| **`DetailMeta`** | `status` `connection?` `fields?` `collapseOnMobile?` `collapsed?` `collapseLabel?` `oneLine?` | 상세 헤더 `meta`의 정본. 상태 줄 + (대상 상세의 연결 줄, §4.7) + 속성 목록(라벨 좌 / 값 우, 놓인 자리 폭 32rem(`@lg`) 이상에서 2열. 머리말 오른쪽 aside가 폭을 나눠 쓰기 때문이다). 값은 자르지 않고 줄을 바꾼다(`wrap-anywhere`). 접힌 요약 줄은 브라우저 기본 표지 대신 `ChevronDown`이 돌고 hover 채움(`rounded-md`)이 있으며, 접근 이름은 `연결 정보: CPU, 메모리`처럼 이름 사이를 끊는다. `collapsed`이면 요약 앞 8px을 당겨(`-mt-label`) 상태 줄 → 요약 → 본문이 한 묶음으로 읽힌다. `oneLine`(모니터·컨테이너)은 상태 묶음과 접힘을 한 줄에 두고 묶음 사이를 세로선(`STATUS_GROUP`)으로 나누며, 연결 줄은 접힘 안에 든다. 접고 펴는 줄은 `<details>`가 아니라 `aria-expanded` 버튼이고 내용은 그 아래 줄 전체를 쓴다: 한 줄 머리말에서 펼쳐도 누른 버튼이 제자리에 남는다. `collapsed`는 모든 폭에서 접고, 접힌 동안만 요약 줄에 속성 이름을 적는다(서버 인프라 탭의 `연결 정보`). 요약 줄은 13/500(`type-label`) 한 줄이고 넘치는 이름은 자르며, 펼치면 이름 목록을 숨긴다(바로 아래 라벨이 같은 말을 한다). 같은 접힘 줄은 `FOLD_SUMMARY`·`FoldChevron`으로 다른 곳(API 제외 경로)도 쓴다. 읽기 전용 행은 32px이고, 조작이 든 행은 조작 높이(넓은 화면 sm 32px, 터치 화면 44px)가 정한다. 라벨 열은 96px, 좁은 화면(`sm` 미만) 72px·간격 12px. 값 안의 조작(`변경`, `API Key 재발급`)은 값 바로 뒤 12px에 둔다(칸 끝에 두면 값과 128~200px 떨어졌다). 편집 중인 행(값 안에 `data-editing`)만 2열 전체 폭을 쓰고 라벨(13/500)을 조작 위 8px에 둔다(2026-12-18 점검 M) |
| **`ListToolbar`** | `search` `children?` `inline?` `foldActiveCount?` | 목록 검색은 왼쪽, 필터는 그다음. `inline`은 검색과 필터를 한 줄에 두고 필터를 오른쪽 끝에 붙인다. `@container`라 놓인 자리가 36rem(`@xl`) 이상이면 가로로 놓고, 검색창은 224~320px 사이에서 늘고 줄어 필터 칩 하나만 다음 줄로 떨어지지 않는다(필터가 제 폭을 먼저 갖는다. 224px로 줄여도 모자라면 필터 묶음이 통째로 다음 줄에 선다). 그보다 좁으면 검색창이 전체 폭이다. 검색·필터 사이와 칩 사이는 `gap-lead`(12px). `foldActiveCount`를 주면 `@xl`보다 좁을 때 선택 상자들이 검색 옆 `필터` 버튼 아래로 접히고(2열, 감사 로그와 같은 모양·이름) 버튼 뒤에 기본값이 아닌 필터 수를 붙인다(발송 이력) |
| **`FilterChips<T>`** | `ariaLabel` `options` `value` `onChange` `variant?`(`chips`·`tabs`) `total?` | 목록을 한 값으로 거르는 토글 칩(2026-11-20). 선택지는 `label` `count` `tone?`. 라벨과 개수는 같은 `type-body` 크기이고 개수만 500·고정폭 숫자다. 둥근 테두리 칩(`rounded-full`, 높이는 버튼과 같은 40px, 모바일 44px), 칩 사이 `gap-2`, 칩 안 `gap-1.5`(모바일은 둘 다 한 단계 좁혀 390px에서 네 칩이 한 줄이다). 쉴 때는 채움 없이 선만 있고 hover는 `surface-hover` + `border-strong`이다. 선택은 `aria-pressed` + `SELECTED_CELL`이고(2026-12-22, 그전 `border-accent` + `surface-hover`), hover는 그 면에 `hover-fill`을 겹친다(`SELECTED_HOVER`). 다시 누르면 해제한다. 키보드는 버튼 그대로다(Tab, Enter, Space). `tone`은 상태 점이다: 상태 필터 전용이고(§5.3 칩은 상태 전용), 0건인 장애·확인 필요는 호출부가 `idle`로 넘긴다(§5.4). 개수는 다른 필터(검색·연결 방식·심각도 등)를 따르고 자기 선택은 따르지 않는다(고른 칩 옆의 다른 칩이 0이 되지 않는다). 쓰는 곳: 서버 목록의 상태는 `variant="tabs"`(밑줄 상태 탭, 맨 앞 `전체 N`, 줄바꿈. 탭 사이는 휴대폰 12px·`sm` 이상 20px이고 높이는 휴대폰 44px·`sm` 이상 38px, 개수는 `전체`까지 모두 흐린 `type-caption tabular-nums text-text-faint` 숫자다. 16px 간격이면 380px 아래에서 탭 하나만 다음 줄로 떨어졌다), 업타임 탭의 상태(장애·정상·확인 대기·일시정지), 알림 규칙의 상태(발동 중·정상·꺼짐, 데스크톱·모바일 같음), 데스크톱 발송 이력의 상태(발송·실패, 라벨은 행의 `historyStatus`). 툴바에 선택(`Select`)과 함께 놓이면 선택이 먼저이고 칩 묶음이 마지막이다: 줄이 넘치면 칩 묶음이 통째로 다음 줄로 간다. 검색어와 칩 선택은 `useListSearch`가 주소(`q`, `status`)에 둔다(알림 규칙은 `severity`·`type`·`sort`·`dir`·`channel`, 발송 이력은 `type`·`period`·`channel`·`page`도 둔다) |
| **`ResourceCardHeader`** | `title` `badge?` `subtitle?` `status?` | 대상 이름·출처·상태의 고정 배치 (종류 아이콘 없음). 부제는 한 줄 `Truncate`(`type-caption-stack`)다 |
| **`Stat`** | `label` `value` `unit?` `detail?` `chart?` `labelTone?` `list?` `rows?` | 수치 타일의 글자. 라벨 `type-card-title`(13/500 `text-muted`) → 값 4px, 값은 `type-kpi`(28/500), 보조 줄은 고정폭 숫자다. 단위는 `unit`으로 넘기고 크기는 길이가 정한다(§2.2 수치 단위). `list`면 `<dl>` 안의 항목(dt·dd)으로 그린다(업타임 요약, 응답 시간 평균). 타일 안쪽(`p-4`)은 호출부가 둔다. 개요 요약 띠, 서버 개요 주요 지표, 인프라 게이지, 업타임 요약, 응답 시간 평균, 컨테이너 장애 띠가 모두 이것이다. 문자열 라벨만 좁은 칸에서 잘리고(`Truncate`) 링크 같은 노드 라벨은 자르지 않는다: 자르는 상자가 포커스 링을 잘랐다. 값은 줄을 바꾸지 않는다(320px에서 숫자가 쪼개졌다). `rows`면 라벨·값·보조 줄이 부모 격자의 행 셋에 놓여 같은 줄 카드의 값 높이가 맞는다(서버 개요 지표 카드). `chart`는 업타임 띠에만 쓴다(§2.2 수치 카드의 그림). 값 오른쪽 16px(`gap-x-tile`)에 바닥을 글자 기준선에 맞추고, 자리가 없으면 값 아래 줄(세로 4px)로 내려간다. 수치 카드로 쓸 때는 `StatCard`(카드 면 + `Stat`, 안쪽 20px)가 감싼다 |
| **`LoadErrorBanner`** | `title` `message?` `onRetry?` `retryLabel?` `retrying?` `inline?` `role?` | 화면 일부의 조회 실패(아래 "다시 시도") |
| **`OptionText`** | `title` `description?` `descriptionId?` `truncate?` `disabled?` `descriptionSize?` | 체크박스·라디오·선택지 카드의 제목 + 설명(§6). 고를 수 없는 선택지는 `disabled`다: 제목은 `text-faint`, 이유(설명)는 `text-muted`이고 줄에 `opacity`를 걸지 않는다. `tone`은 없앴다 |
| **`ViewerLock`** | `children` | 읽기 전용 계정에게 주 조작을 끈 채 보이고 이유를 툴팁으로 말한다(§4.11). DOM 없이 `ViewerLockContext`로 이유만 내려 주고, 안의 `Button`·`IconButton`·`Toggle`(과 `TargetHeader`의 글자 조작 `수정`)이 스스로 `aria-disabled` + 이유 툴팁이 된다. 버튼 자신이 Tab 지점이자 이름이고, 네이티브 `disabled`를 걸지 않아 원래 꺼진 버튼이어도 Tab으로 닿는다. 잠긴 글자 조작은 `opacity-50`이 아니라 `text-faint`다. 관리자에게는 아무것도 바꾸지 않는다 |
| **`LeaveGuardDialog`** | `released` `allow?` `copy?` | `useLeaveGuard`가 그리는 이탈 확인(§6) |
| **`Section`** | `title` `meta?` `description?` `actions?` `id?` `label?` `className?` `children` | 본문 1단계 섹션(§2.2). 16px 600 제목 + 기준선을 맞춘 메타 + 제목 줄과 가운데를 맞춘 조작 + 둘째 줄 설명, 그리고 본문. 제목 → 본문 12px(`title`, 2026-12-18)은 머리와 본문 두 자식의 `gap`이다(2026-11-21, 이전 `SectionHeader`는 루트의 `mb-4`로 간격을 가졌다). 메타의 개수는 `countUnit`으로 단위를 붙인다(§3.4). `<section>`의 이름은 제목이고 `label`을 주면 그것이다. 2026-11-20에 `DetailActionToolbar`를 없애고 그 조작은 `PageHeader actions`로 옮겼다 |
| **`List` · `ListRow` · `ListGroup` · `ListMore`** | `ListRow`: `to` `marker` `title` `detail?` `detailSize?` `trailing?` `trailingDetail?` | 두 줄 목록(§3.7 세로 위계). 표와 같이 행마다 위 1px `border` 선으로 나눈다(2026-12-22, 그전 선 없이 안쪽 여백으로 나눴다). 개요의 최근 장애 이력, 컨테이너의 장애 이력, 로그의 반복 패턴이 쓴다. `List`는 720px(`max-w-180`)까지만 써서 오른쪽 값(시각, 개수)이 이름에서 멀어지지 않게 한다. `wide`를 주면 이 제한을 풀어 같은 화면의 띠·표와 오른쪽 끝을 맞춘다(개요: 1024~1279px에서 목록만 720px에 멈춰 오른쪽 끝이 둘이었다). `ListGroup`은 하위 그룹(라벨 `type-label` `text-text`, 라벨 → 항목 8px), `ListMore`는 목록 끝의 펼치기 조작으로 아이콘은 표지 열, 글자는 항목 제목 열에 서고, `ChevronDown` 하나가 펼치면 180° 돈다. 2026-11-21 이전에는 세 화면이 각자 만들었다. 제목·설명은 자르지 않고 줄을 바꾼다(`wrap-anywhere`). 노드로 넘긴 일부를 `line-clamp-*` + `data-overflow`로 자를 때는 `overflowText`(전체 글자)를 넘겨 행 링크에 `Tooltip overflow`를 건다(행 안에 Tab 지점을 더하지 않는다). 표지(marker)는 앞 칸(20px, 첫 줄 가운데)에 서지만 문서 순서는 제목 뒤라, 링크 이름이 상태 단어가 아니라 대상 이름으로 시작한다. 아이콘만 있는 오른쪽 값(→)은 첫 줄 가운데에 서고 오른쪽 끝을 글자에 맞춘다 |
| **`Pagination`** | `page` `totalPages` `onChange` `previousLabel?` `nextLabel?` `ariaLabel?` | 목록 페이지 이동. `<nav aria-label="페이지 이동">` 랜드마크이고, 한 화면에 둘이면 `ariaLabel`로 이름을 가른다. 현재 페이지는 `aria-current="page"` + `SELECTED_CELL`(채움만으로는 hover와 같았다). 버튼은 모두 `type="button"`, `rounded-lg`, 모바일 44px·`sm` 이상 32px, 누름 `surface-active`, 비활성은 `text-faint`이고 hover·누름이 없다. 첫 쪽과 마지막 쪽의 이전·다음은 `disabled`가 아니라 `aria-disabled`다: 막 누른 버튼이 `disabled`가 되면 포커스가 `body`로 떨어진다 |
| 아이콘 | `lucide-react` 컴포넌트를 직접 import | 감싸는 컴포넌트가 없다. 기본값(16px, 선 1.5px 고정)은 `main.tsx`의 `LucideProvider` 한 곳이다(아래 "아이콘") |
| **`Tooltip`** | `content` `focusable?` `overflow?` + 단일 자식 | hover·포커스·탭 힌트. DOM 래퍼 없이 기존 요소에 연결. `overflow`는 말줄임한 글자의 전체이고 실제로 잘렸을 때만 생긴다(§7) |
| **`NoValue`** | `reason` `focusable?` `className?` | 연결했지만 값이 없는 `-`(§2.8). 툴팁 + `aria-hidden` `-` + `sr-only` 까닭 |
| **`ContainerName`** | `name` `text?` `wrap?` | 컨테이너 이름(§4.7 대상의 이름). `text`는 이름이 든 문장(`shop/api 응답 없음`), `wrap`은 줄을 바꾸는 자리(제목, 원인 문장). 좁은 칸의 전체 이름은 감싼 링크의 `Tooltip overflow`가 연다. `Select`는 `<option data-container={이름}>`으로 받는다 |
| **`Truncate`** | `text` `lines?` `as?` `className?` | 읽기 전용 글자를 한 줄이나 두세 줄로 자르고, 잘렸을 때만 힌트와 Tab 지점을 단다(§7 공통 툴팁) |
| **`IconButton`** | `icon` `label` `tone?` `size?` `iconClassName?` | 라벨 없는 아이콘 액션. `tone`은 `action`(기본)·`danger`·`quiet`. `danger`는 쉴 때 `text-muted`이고 hover·포커스에서만 붉다(2026-11-21) — 행마다 반복되는 붉은 휴지통이 목록 오른쪽 끝에 색 기둥을 만들어 시선이 규칙 이름보다 거기서 먼저 멈췄다. 표·카드 행의 편집 아이콘은 `quiet`다. `size`를 주지 않으면 `ControlDefaultsContext`를 따른다. className을 받는 자리(CopyButton)는 같은 파일의 `ICON_ACTION`/`ICON_ACTION_SM` |
| **`ExpandToggle`** | `expanded` + `IconButton` props | 행 아래 상세를 펼치고 접는 버튼. `IconButton tone="quiet" size="sm"`에 `ChevronDown` 하나이고 펼치면 180° 돈다. 이름은 고정하고 펼침 여부는 `aria-expanded`만 말한다(`펼치기`/`접기`로 바꾸지 않는다). 감사 로그, 로그 상세(`로그 상세 보기`), Span 상세가 쓴다 |
| **`CopyButton`** | `onCopy` `title` `className` … | 3초 완료 피드백. 복사·완료 아이콘을 한 칸에 겹쳐 두고 200ms `ease-out`으로 불투명도와 크기(50%↔100%)를 엇갈려 바꾼다(아이콘을 갈아 끼우지 않는다). 글자는 13px `type-label`이고, 쓸 수 없을 때는 `aria-disabled` + `disabledReason`(이유 툴팁)이다. 완료 아이콘은 버튼 글자색을 물려받는다(상태색을 칠하지 않는다). 클래스는 같은 파일이 export하는 `COPY_ACTION_PRIMARY`/`COPY_ACTION_SUBTLE`/`COPY_ACTION_MAIN`을 쓴다. `SUBTLE`은 32px이라 터치 화면에서는 `IconButton sm`처럼 보이지 않는 `::after`로 누르는 자리를 44px로 넓힌다. `MAIN`은 한 번 보기 창 바닥의 주 버튼(`SecretCopyButton`)으로, 옆 `Button md`와 높이·글자가 같다 |

상태 모양은 `StatusShape` 하나가 그린다(`StatusLight`·`Tabs`·`SegmentedControl`·`FilterChips`). 장애 네모, 확인 필요 세모, 정상 동그라미, 대기 점선 동그라미이고 색은 채움 토큰(`crit`·`attn`·`ok`·`wait`)이다. 상수 파일(2026-11-18): `collectionStatus.ts`의 `COLLECTION_STATUS_LABEL`은 수집 상태 문구이고, 점 없이 문구만 필요한 자리(인프라 탭 상태 줄의 원인)도 같은 말을 쓴다. 컴포넌트 파일에서 상수를 export하면 fast refresh 규칙에 걸려서 따로 둔다.

**Button 스펙**

| variant | 용도 | 클래스 |
|---------|------|--------|
| `primary` | 주 액션 (화면당 1개) | `bg-accent text-accent-text hover:bg-accent-hover active:bg-accent-active` + 투명 테두리(강제 색상 모드에서 윤곽이 남는다). `ButtonLink`·`COPY_ACTION_PRIMARY`도 같은 색이다 |
| `secondary` | 보더 있는 보조 액션 | 올라온 면(`bg-raised` + 안쪽 1px `edge` + `highlight` + `shadow-raised`) + `text-text`, 아이콘도 `text-text`. 2026-12-22까지는 `bg-surface border border-border` |
| `ghost` | 배경 없는 3순위 | `text-text hover:bg-text/10` |
| `text` | 경로처럼 본문 안에 놓는 액션. hover 채움 없음 | `text-text` |
| `destructive` | 삭제·비활성화 — secondary와 **같은 모양**에 글자만 빨강 | `secondary`와 같은 올라온 면 + `text-crit-text`, hover `bg-crit-bg`, 누름 `bg-crit/15` |
| `quiet` | 정보만 보여주는 다이얼로그의 `닫기` — 눈에 띄지 않아야 하는 이탈 | `text-text-muted hover:text-text hover:bg-text/10`. 투명 버튼이라 본문·카드·떠 있는 면 어디서나 보여야 한다: `surface-hover`는 다크의 떠 있는 면 위에서 1.06:1(Gruvbox Dark 1.01), `hover-fill`은 본문 위에서 1.06이었다. `text/10`은 모든 테마의 세 면 위 1.17 이상이다(2026-12-22) |
| `danger` | 확인 다이얼로그의 파괴 확정 | `bg-crit text-bg hover:bg-crit-hover active:bg-crit-active` (§1.4). hover·누름은 불투명 토큰이고 반투명 채움(`bg-crit/90`)을 쓰지 않는다 |

**액션은 색이 아니라 형태로 드러낸다 (2026-11-15, 무채색 전환).** `ghost` 글자는 본문과 같은 `text`라 색으로 본문과 갈리지 않는다. 그래서 **`ghost`는 아이콘을 함께 둔다** — 아이콘 없는 글자만의 `ghost`는 라벨로 읽힌다(예: 개요의 `전체 N건 보기`에 `ChevronDown`). 아이콘을 둘 수 없으면 `secondary`(보더가 버튼임을 말한다)나 텍스트 링크(`link-underline`)를 쓴다. **예외는 이탈 액션뿐이다** — 닫기를 색으로 강조하면 정작 그 화면의 주 액션보다 먼저 눈에 들어온다. `quiet`가 그 자리다. 폼 푸터의 `취소`는 주 액션과 짝을 이루므로 `secondary`다(§7 푸터 규칙).

**버튼 색을 `className`으로 덮어쓰지 않는다.** `variant="ghost" className="text-crit-text"`로 쓰던 삭제 버튼 5곳이 전부 회색으로 렌더되고 있었다 — Tailwind가 같은 속성의 유틸리티를 **알파벳 순**으로 내보내기 때문에 `text-crit-text`가 `text-text-muted`보다 앞서 나가 매번 졌다. 색은 variant로 고른다.

| size | 높이 | 용도 |
|------|------|------|
| `sm` | `h-8` (32) | 테이블 행, 조밀한 툴바, 인라인 액션 |
| `md` | `h-11 sm:h-10` (터치 44 / 그 외 40) | **기본** — 입력·검색창과 같은 높이 |

좌우 여백은 `sm` 12px(`px-3`), `md` 16px(`px-4`)이고 아이콘 쪽만 2px 좁다(광학 보정): 앞 아이콘은 시작 쪽, 뒤 아이콘(꺾쇠)은 끝 쪽이 `md` 14px·`sm` 10px다. `Button`·`ButtonLink`가 children을 보고 고른다. 16px 아이콘 상자 안의 글리프 둘레가 비어 있어서다. `CopyButton`은 라벨이 있을 때(`data-label`) 앞쪽만 2px 좁고, `Select`의 꺾쇠·`SearchInput`의 돋보기도 같은 규칙이다. CSS `:has(>svg:first-child)`는 글자 노드를 세지 않아 뒤 아이콘도 첫 자식으로 잡으므로 쓰지 않는다.

**`md`는 `sm`(640px) 미만에서 44px다.** Apple 44pt·Material 48dp의 터치 영역 권장을 따른다. 입력(`FIELD_HEIGHT`)·`SearchInput`·`IconButton md`·`SegmentedControl md`가 같은 규칙이라 모바일에서도 나란히 놓인 밑변이 맞는다. `lg`(44px 고정)는 로그인 1곳에서만 쓰이다가 이 규칙에 흡수돼 제거했다.

`SegmentedControl`은 트랙을 포함해 `sm` 32px, `md` 40px로 같은 크기의 `Button`과 높이가 같다. 같은 행의 조작은 한 높이다. 640px 미만에서는 `sm`·`md` 모두 선택 버튼이 44px(터치 영역)이고, 그 이상에서 선택 버튼은 `sm` 28px·`md` 36px다. 모바일에서 `sm`을 직접 쓰는 곳은 감사 로그의 기간 하나다. 모바일 트랙은 패딩·테두리 대신 높이를 차지하지 않는 안쪽 외곽선(`outline-1 -outline-offset-1`)을 써서 바깥 높이가 버튼과 같은 44px이고, `sm` 이상은 `p-px border`다(2026-11-20 — 이전에는 트랙의 패딩·테두리가 4px를 더해 48px로 옆 버튼보다 컸다. 안쪽 선을 그림자로 그리던 때는 강제 색상 모드에서 트랙 경계가 사라졌다). `TimeRangePicker`도 `md`를 써 모바일 터치 영역을 확보한다.

아이콘 전용 `md`도 모바일에서 **버튼 자체를 44×44px**로 둔다(트랙은 안쪽 1px 선이라 바깥도 44px). `sm` 이상은 36×36px(트랙 포함 40px)다. 아이콘은 16px이고, `label`을 `aria-label`과 공통 툴팁으로 제공한다. `aria-pressed` 선택 표현과 전역 포커스 링은 텍스트형과 같다.

**눌린 버튼(`aria-pressed="true"`)** 은 중립 variant(`secondary`·`ghost`·`quiet`)에서 고른 필터 칩과 같은 `SELECTED_CELL`(`control-border` 선)이고 hover와 누름은 그 면에 `hover-fill`·`press-fill`을 겹친다(`SELECTED_HOVER`, 다시 눌러 풀 수 있으므로 고른 필터 칩도 같다). `primary`·`destructive`로 눌림을 말하는 호출부(로그의 `실시간`)는 그대로 둔다. 켜고 끄는 필터 토글(`오류만`, 로그의 `실시간`)은 `secondary` + `aria-pressed`이고 상태를 말하는 아이콘·모양을 함께 둔다(`오류만`: 켜짐 `Check` / 꺼짐 `CircleAlert`, `실시간`: 정상 동그라미 / 점선 동그라미). 색만 바꾸는 `destructive` 전환이나 손으로 만든 칩을 쓰지 않는다.

**상태**
- **진행 중** — `loading` prop. 네이티브 `disabled`를 걸지 않고 `aria-disabled` + `aria-busy`로 표시한다: `disabled`가 되면 포커스가 `body`로 떨어졌다. 반복 입력은 `Button`이 막는다: 진행 중 클릭은 `preventDefault`로 무시하고, Enter의 암묵 제출도 기본 버튼 클릭을 거치므로 함께 막힌다. 호출부가 따로 막지 않는다. `loading`과 `disabled`를 함께 받아도 진행 중에는 `disabled`를 걸지 않는다. 저장 중인 대화 상자·패널은 `fieldset disabled`로 입력을 끄지 않는다: Enter로 제출한 뒤 포커스를 잃었다. 스피너는 라벨 자리에 겹치고 라벨은 투명하게 남겨 버튼 폭이 그대로다. 진행 중에는 흐리게 하지 않는다. `저장 중…`처럼 라벨을 바꾸지 않는다 — 버튼 폭이 흔들리고 화면마다 문구가 갈렸다.
- **비활성** — 글자·아이콘은 `text-faint`이고(§1.2) 테두리·채움은 쉴 때 모양 그대로, hover와 누름이 없다. 예외는 채움 버튼(`primary`·`danger`·`COPY_ACTION_PRIMARY`)이다: 강조·`crit` 채움 위의 `text-faint`는 읽히지 않으므로 꺼지면 채움이 `surface-hover`가 된다(진행 중 `aria-busy`일 때는 바꾸지 않는다). 비활성에 `opacity-*`를 거는 클래스는 `pnpm lint`가 막는다. `secondary`는 고정한 아이콘색도 `text-faint`로 내린다. 내용에 `opacity`를 걸지 않는다: 반투명은 테마마다 대비가 달라지고 위아래 색이 비친다(버튼·아이콘 버튼·입력·`Select`·`SegmentedControl`·`Toggle`·`Pagination`·`CopyButton`, 비활성 채널·규칙 카드까지 같다). 2026-12-07까지는 `opacity-50` 하나였다. `disabled`에서도 공통 툴팁의 hover는 유지한다. **키보드로도 이유를 확인해야 하면 `aria-disabled`** 를 쓴다. `aria-disabled`가 있으면 `Button`·`IconButton`이 스스로 클릭을 무시하므로 호출부 핸들러에서 막지 않아도 된다(예: 꺼진 채널의 `테스트`는 `aria-disabled` + 툴팁 `채널을 켜야 테스트할 수 있습니다`, 삭제 중인 규칙의 삭제 아이콘). 네이티브 `disabled`는 Tab 순서에서 제외되고, 쓸 때도 `aria-disabled`를 함께 단다.
- **누름** — 색 변화만. `active:scale-95` 같은 축소 애니메이션은 쓰지 않는다(주요 디자인 시스템 공통, `transition-colors`로 충분). 누름은 hover보다 한 단계 진하다: 채움은 `accent-active`(파괴 채움은 `crit-active`), 테두리 버튼(`secondary`)은 `bg-surface-active`, 투명 버튼(`ghost`·`quiet`, `IconButton`의 기본·`quiet`, 더보기 버튼, 토스트 닫기)은 `text/15`, 붉은 글자 버튼(`destructive`, `IconButton tone="danger"`)은 `crit/15`다. **터치에는 hover가 없다** — Tailwind v4의 `hover:`는 `@media (hover: hover)` 안에서만 걸리므로, `active:`가 없으면 터치 화면에서 버튼을 눌러도 아무 변화가 없었다(2026-11-13까지 코드 전체에 `active:` 0건). 비활성(`disabled`·`aria-disabled`)은 hover와 누름을 모두 막는다. `Button`·`IconButton`·`CopyButton`의 hover·누름은 `pressable:` 변형(`index.css`의 `@custom-variant`, `:not(:disabled, [aria-disabled='true'])`)으로만 건다: `aria-disabled`만 보면 `fieldset`이 끈 버튼(설정의 권한 잠금)이 꺼진 글자인데도 hover에 반응했다. 링크(`ButtonLink`의 `<a>`)에도 맞도록 `:enabled`가 아니라 `:not(:disabled)`다. 경계선 토큰을 누름 채움으로 쓰는 `active:bg-border`는 `pnpm lint`가 막는다.
- **모든 조작에 공통인 규칙** (2026-12-23)
  - **누를 수 있으면 반응한다**: 손가락 커서(`index.css` base가 버튼·`summary`·선택지·체크 상자 라벨에 준다), hover 채움, 한 단계 진한 누름. 짝은 `surface-hover` → `surface-active`(표 행, 카드), `hover-fill` → `press-fill`(사이드바, 메뉴, 접힘 줄, 선택지)이다. 불투명한 `surface-active`는 어두운 테마의 떠 있는 면에서 `hover-fill`과 1.01~1.04:1이라 구분되지 않았다. 행·접힘 줄·라디오 선택지도 같다. 눌러도 바뀌지 않는 것(이미 고른 탭·세그먼트·쪽 번호)은 `cursor-default`이고 반응하지 않는다.
  - **상태가 바뀌어도 자리와 크기는 그대로다**: 정렬 화살표처럼 고를 때 생기는 표시는 자리를 비워 두고, 고르면 나타나는 작업 막대는 목록을 밀지 않게 목록 뒤에서 화면 아래에 붙인다. 쪽·필터를 바꾸는 동안 이전 내용을 흐리게 남긴다.
  - **채움과 링의 끝은 그 요소의 끝이다**: 행의 채움은 구분선과 같은 좌우 끝(§4.5), 이어 붙은 칸(값 + 단위)의 경계와 링은 `field` 하나가 전체를 두른다.
  - **포커스 링은 잘리거나 옆 내용을 덮지 않는다**: 스크롤 영역은 링 4px만큼 안쪽 여백을 두거나(`-m-1 p-1`) 링을 안쪽(`-outline-offset-2`)으로 그린다.
  - e2e `no-overflow.spec`이 행의 채움·링 끝과 상태 전후의 자리를 대표 화면에서 잰다.

**이동은 링크다.** 다른 화면으로 가는 버튼은 `<ButtonLink to>`(같은 모양의 `<a href>`)를 쓴다. `<Button onClick={() => navigate(…)}>`은 새 탭 열기·주소 미리보기가 안 되고 스크린리더가 "링크"로 읽지 않는다. `EmptyState`의 `action`도 `{ label, to }`를 받는다. 같은 화면 안에서 상태만 바꾸는 것(탭 전환 등)은 버튼이다.

크기는 **높이로 고정**한다. `px/py` 조합으로 높이를 만들지 않는다 — 나란히 놓았을 때 밑변이 어긋난다.
`p-2 rounded-lg` + 아이콘 하나짜리 **아이콘 전용 토글 버튼은 이 컴포넌트 대상이 아니다**.

**액션 앵커**

- 페이지의 주 액션은 `PageHeader`의 `children`에 둔다. 메뉴 첫 화면(`menu`)은 **h1 + 흐린 개수(§3.4) + 오른쪽 주 액션이 한 줄**이다(`서버 … 서버 추가`). 전체 로그·서버 상세(`compactActions`)와 대상 상세(`actions`)도 조작이 제목 줄 오른쪽이다. 제목이 길면 제목이 줄고 버튼은 줄지 않는다. 넓은 화면에서 제목 줄의 조작은 32px다.
- 액션은 **보조 → 주 액션** 순서로 전달해 주 액션을 우측 끝에 둔다. 헤더 내부에 별도 flex 래퍼를 만들지 않는다. 버튼은 제목 줄 위쪽에 맞춘다(`md:items-start`): 가운데에 맞추면 부제가 버튼 가운데로 내려가 제목 → 부제가 14px로 벌어졌다. `sm` 미만에서는 버튼을 전체 폭으로 쌓고, 그 이상에서는 같은 순서로 줄바꿈한다. 메뉴 첫 화면(`PageHeader menu`)은 쌓지 않고 한 줄에 두며 마지막(주 액션)이 남은 폭을 채운다 — 아이콘 새로고침 + 주 액션(2026-11-15). 버튼 아이콘은 16px, 버튼 간격은 8px, 헤더 아래 간격은 24px다.
- **버튼 라벨은 대상 + 동작이다** (2026-12-07). `서버 추가`, `토큰 추가`, `토큰 폐기`, `확인 처리`처럼 버튼만 읽어도 무엇을 하는지 안다. 보기·변경도 같다: `서버 목록 보기`, `설치 명령 보기`, `API Key 보기`, `비밀번호 변경`(대화 상자의 제출도 `변경`이 아니라 `비밀번호 변경`). 인증 화면도 같다: 초기 설정 `관리자 계정 추가`, 초대 `초대 수락`, 재설정 `비밀번호 재설정`, 임시 비밀번호 `비밀번호 변경`이고 초대·재설정의 제출 버튼은 화면 제목과 같은 말이다. 만드는 동작은 `추가`이고, `생성`·`만들기`처럼 동사를 바꾸거나 `추가하기`처럼 어미를 붙이지 않는다(2026-09-24에 같은 푸터에 `[취소][추가하기]`와 `[취소][저장]`이 섞여 있었다). 편집 제출 `저장`, 이탈 `취소`·`닫기`는 대상을 붙이지 않는다. 확인 대화 상자의 확정 버튼은 기본값이 없고 호출부가 대상 + 동작을 준다(`서버 삭제`). 진행 중에도 라벨은 바꾸지 않는다(`loading`). 페이지 헤더 CTA, 빈 상태의 액션, 다이얼로그 제출 버튼이 같은 문구를 쓴다. 대상은 제품 용어(§2.7)로 쓰고 영어 리소스명(`Logs`·`Metrics`)을 넣지 않는다. 2026-12-06까지는 명사형 `추가` 하나에 대상을 붙이지 않고, 제목이 대상을 말하지 않는 자리만 예외로 두었다. 예외가 늘고 `만들기`·`확인`처럼 무엇을 하는지 모르는 버튼이 남아 규칙을 뒤집었다.
- **제목도 대상을 밝힌다** — 다이얼로그·페이지 제목은 `업타임 모니터 추가`·`채널 추가`다.
- Docker·로그·API 요청·메트릭·인프라의 연결 진입점은 `Docker Collector 설치`(2026-11-22, 이전 `Docker 연결`)·`앱 연결`·`인프라 연결`이다(§9.17). API 요청·로그·메트릭은 앱 하나가 함께 보내므로 `앱 연결` 하나다. 있는 앱에 데이터 하나를 더할 때만 `로그 연결`처럼 데이터 이름을 쓴다. 이 서버에 있는 앱에 더하는 일도 포함하므로 위의 생성 전용 `추가` 규칙과 구분한다. 키나 명령을 받는 연결 대화 상자의 제출 버튼은 `추가`가 아니라 `연결`이다.
- **자리별 라벨과 모양**:
  - 서버 탭 줄의 조작 자리(§4.6): `업타임 모니터 추가`, `앱 연결`(`connectCopy.ts`의 `connectAction`·`CONNECT_APP`). 연결 안내의 주 버튼도 같은 문구다(인프라는 `인프라 연결`). 탭 줄의 버튼은 `secondary`, 연결 안내(빈 상태) 안의 버튼은 `primary`다.
  - 대상이 없는 서버의 개요 탭: `업타임 모니터 추가`(primary)와 `앱 연결`, `인프라 연결`, Docker Collector가 없으면 `Docker Collector 설치`(secondary).
  - 개요의 빈 화면(`아직 모니터링 대상이 없습니다`)과 서버 목록이 비었을 때의 안내: `서버 추가`. 다른 서버가 없어 옮길 곳이 없는 `다른 서버로 옮기기` 대화 상자의 `서버 추가`도 같다.
  - 서버 목록의 머리말 버튼도 `서버 추가`다(G안, 2026-11-29 — 2026-11-19의 `추가`를 되돌렸다).
- 헤더 블록 아래에는 선을 두지 않는다(G안). 헤더 → 본문은 24px(`mb-6`)이다.
- 검색·필터는 페이지 헤더에 섞지 않고 그 아래의 보조 툴바에 둔다. 모바일에서는 툴바가 CTA보다 앞서지 않는다.
- 목록의 보조 툴바는 `ListToolbar`를 쓴다. 검색창은 왼쪽 224~320px(놓인 자리가 36rem 미만이면 전체 폭), 필터는 오른쪽부터 이어지며 공간이 부족하면 다음 줄로 흐른다. 새로고침·보기 전환은 툴바에 넣지 않는다(§4.5 "목록 조작의 자리"). 검색·필터·버튼은 한 줄에서 같은 높이다(보통 40px, 서버 목록·감사 로그의 탭 줄은 `size="sm"` 32px). 탭 안의 검색은 해당 탭의 목록 위에 둔다. 검색 기능이 없는 화면에 정렬만을 위한 빈 검색창을 만들지 않는다.
- **거르기의 첫 선택지는 `전체 {대상}`이다**(`전체 심각도`, `전체 레벨`, `전체 사용자·토큰`). `모든 서버`·`모든 컨테이너`는 거르기가 아니라 규칙·점검이 적용되는 대상에 쓴다(2026-12-27).
- **상세 화면의 헤더는 하나다 — `PageHeader`(제목·설명·`meta`) + `actions`(제목 줄 오른쪽).** 2026-11-20부터 조작은 제목 줄에 둔다: 머리말 아래 조작만 담은 줄(`DetailActionToolbar`)이 본문 위에 64px(40 + 24)를 더 차지했고, 그 줄의 왼쪽 끝에 새로고침 아이콘 하나만 떠 있었다. 조작은 제목 줄의 세로 가운데에 맞고(`min-h-9 items-center`, 제목 높이와 같다), 좁은 화면에서는 제목 아래로 줄바꿈된다. 대상의 상태(`StatusLight`)는 제목 옆이 아니라 `meta` 줄의 첫 항목이다. 2026-09-23까지 상세 9곳 중 5곳이 `h1`을 직접 쓰고 버튼을 제목 행에 붙여서, 새로고침이 좌측 라벨 버튼·우측 첫 아이콘·우측 끝 아이콘으로 화면마다 달랐고 삭제는 라벨 버튼과 라벨 없는 빨간 아이콘이 섞여 있었다.
  - **조회 제어가 먼저**: `새로고침`(아이콘)이 `actions`의 맨 앞이다. 기간 선택의 자리는 §4.16이다.
  - **그다음 대상 자체에 대한 액션, 순서 고정**: 이동(`알림 규칙`) → 편집(`수정`·설정 다이얼로그) → 파괴(`삭제`·`비활성화`)가 **항상 맨 끝**. `수정 | 삭제`는 붙어 있는 짝이다.
  - **운영 상태를 켜고 끄는 조작(모니터의 `일시정지`/`재개`)은 제목 줄 오른쪽 조작이다.** 오른쪽 끝에서부터 자리가 정해져 누른 뒤에도 제자리이고, 두 글자의 폭을 같게(`min-w-24`) 두어 같은 자리를 다시 누르면 되돌아간다. 확인 처리 뒤, `알림 규칙` 앞에 둔다. 상태 줄 끝에 두면 앞 글자가 바뀔 때마다 버튼이 336~883px 옮겨 갔다(2026-12-31). 드물게 쓰는 `연결 중지`는 `더보기`(파괴 항목 앞, 붉은 글자)다. `API Key ••• [키 재발급]`처럼 **속성 옆에 그 속성을 바꾸는 액션**을 두는 것은 meta 줄이다. 상태 표시(`StatusLight`)는 읽기 전용이다(§5.1).
  - **툴바 안 버튼은 모두 같은 모양이다** — 테두리 있는 `secondary`, 파괴만 `destructive`(같은 테두리에 빨간 글자), 전부 아이콘 + 라벨. 역할을 `secondary`/`ghost`/`destructive` 모양으로 가르면 한 줄에 놓였을 때 위계가 아니라 들쭉날쭉으로 읽혔다(2026-09-24, *"왜 뭐는 border를 넣고 뭐는 안 넣었어?"*). 위계는 순서와 색으로 말한다 — Primer·Polaris의 danger 버튼도 기본 버튼과 모양이 같다. 테두리 없는 `ghost`는 카드·문장 안의 인라인 액션 전용이다.
  - **좁은 화면(sm 미만)에서는 아이콘만** — 툴바 버튼에 `collapseLabel`을 건다. 라벨은 sr-only로 남아 접근 가능한 이름이 되고, 숨긴 동안만 툴팁으로도 나온다(글자가 보이는 폭에서는 뜨지 않는다). 그래서 툴바의 모든 버튼에는 아이콘이 있어야 한다.
  - 상세의 액션은 **라벨 버튼**이다(sm 이상). 데스크톱에서 아이콘 전용 버튼을 나란히 두지 않는다 — 라벨 없는 아이콘 다섯 개(설치·API Key·상세 수집 설정·연결 해제)는 hover 전까지 무엇인지 읽히지 않았다. 모바일의 아이콘만 표시는 공간 때문에 허용한 예외이고, title·sr-only 라벨로 보완한다.
  - **예외: 새로고침과 설정은 모든 폭에서 아이콘만이다** (2026-11-19). 상용 모니터링 도구(Grafana·Datadog·Sentry)가 모두 ⟳·⚙을 라벨 없이 쓰고, 누구나 아는 아이콘이라 hover 전에도 읽힌다. 새로고침은 `RefreshIconButton`(`IconButton tone="quiet"`, 불러오는 중에는 회전하고 `aria-disabled` + `aria-busy`, 끝나면 돌던 바퀴를 마저 돌고 멈춘다, §3.10)으로 **갱신 시각 바로 옆**에 둔다 — 갱신 시각이 없는 화면은 머리말 액션의 맨 앞이다. 서버 상세의 `서버 설정`은 제목 줄 오른쪽의 `IconButton tone="quiet"`다. 다른 액션(수정·삭제·API Key 등)은 이 예외에 넣지 않는다.
  - 두 그룹은 양 끝에 둔다. 넘치면 줄이 바뀌어도 액션 그룹은 오른쪽에 붙는다.
- **대상의 속성은 본문이 아니라 헤더 띠 안에 둔다.** API Key·API Key 재발급·마지막 수신처럼 제목이 가리키는 대상을 설명하는 값은 `PageHeader`의 `meta`에 `DetailMeta`로 싣는다. **상태 줄**(`status`, `type-caption`)은 상태 → 수시로 바뀌는 값(마지막 수신·서비스 수) 순이고(아직 받지 않았으면 상태 `수신 대기`가 이미 말하므로 `마지막 수신`을 두지 않고, 이전 정보면 숨긴다. 오른쪽 조작 묶음은 `gap-lead`로 상태 묶음과 나눈다), **속성 목록**(`fields`)은 라벨 좌(`type-body text-text-faint`, 96px 고정) / 값 우(`type-body text-text`) 행을 놓인 자리 폭 32rem 이상에서 2열로 둔다. 값을 바꾸는 액션(`API Key 재발급`)은 그 값의 행 안에 둔다. 2026-09-24까지는 모든 항목을 12px 한 줄에 흘려서 라벨·값·버튼이 한 문장처럼 읽혔고, 라벨 위/값 아래 그리드도 시안에서 검토했으나 시선이 칸마다 위아래로 오르내려 기각했다 — 속성 몇 개를 확인하는 자리는 좌→우로 읽히는 키-값 행이 맞다. **최근 결과는 상태 줄에 둔다** (2026-11-14) — 업타임 상세는 `● 정상 · 최근 체크 HTTP 200, 356ms (11:03)`, 장애 중이면 `장애 12분째`가 상태 바로 뒤에 온다. 예전의 "현재 상태" 카드는 제목 둘에 헤더의 상태·"마지막 확인"을 다시 말했다. 상세 속성은 모바일에서 접는다(`collapseOnMobile`). **상세 헤더에는 `subtitle`을 두지 않는다** — `직접 연결한 OpenTelemetry traces 서비스입니다.` 같은 설명은 `허용 신호`·`어댑터` 행을 문장으로 한 번 더 말할 뿐이었다(2026-09-24). 대상의 종류는 `meta`가 말한다. **`fields` 라벨은 개발자가 쓰는 용어 그대로다** — `API Key`·`URL`/`Host`·`Signals`·`Image`·`Runtime`·`Restarts`·`Version`. `수집 키`·`대상`·`허용 신호`·`어댑터`처럼 기술 용어를 한글로 풀어 쓰지 않는다(2026-09-24, 모니터링 사용자는 개발자다). 다만 제품 용어와 부딪치는 말은 §2.7을 따른다(2026-12-02): `Protocol` → `방식`, `Interval` → `체크 주기`, 컨테이너의 `Uptime` → `실행 시간`. 한글이 더 정확한 곳만 한글(`연결 방식`)이고, 값이 늘 같은 행(`출처: 직접 설정`)은 두지 않는다. 직접 연결 상세 4종이 이 값들을 본문 최상단에 카드 두 장으로 펼치고 있어서, 정작 그 페이지가 보여줘야 할 로그·차트가 첫 화면 밖으로 밀려났다 — 메타데이터는 읽는 대상이 아니라 확인하는 값이다. 메타 줄 안의 버튼·입력은 넓은 화면에서 32px(sm)이다.
- 아이콘 전용 액션은 `IconButton md`(`h-11 w-11 sm:h-10 sm:w-10`)다. `sm`(32px)은 테이블 행·다이얼로그 헤더·입력 안의 지우기처럼 조밀한 맥락에서만 쓴다. `size`를 주지 않으면 같은 줄의 `ControlDefaultsContext`를 따른다(데스크톱 머리말에서는 `sm`, 그 밖은 `md`). 그래서 `RefreshIconButton`도 옆 버튼과 같은 높이다. **`sm`도 640px 미만에서는 44px다**(2026-12-18, 디자인 점검 K) — `Button sm`(`h-8 max-sm:h-11`, 여백·글자는 그대로), `IconButton sm`, `OverflowMenu`, `CopyButton`의 `COPY_ACTION_*`가 같다. 예전에는 보이지 않는 `::after`로 누르는 자리만 넓혀서 로그 행의 `트레이스`(32px)가 옆 펼침(44px)과 높이·중심이 어긋났다. 행 첫 줄에 놓인 버튼은 `-my-1.5 max-sm:-my-3`으로 당겨 행을 키우지 않는다(`ResourceTable` 칸은 자동이다).
- **인라인 액션**(문장 속 `필터 해제`, 카드 안 `트레이스`·`로그 보기` 이동, `새 코드`)은 `Button variant="ghost" size="sm"`이다. 파란 밑줄 텍스트 링크 버튼이나 `primary/5` 틴트 칩(배경·보더·글자 3중)을 손으로 만들지 않는다. 외부 문서로 가는 진짜 `<a>`는 링크 모양을 유지한다.
- **켜짐 스위치는 액션이 아니라 상태라 이름 옆이다**(2026-12-08 소유자 결정): 표는 이름 열 바로 다음의 `켜짐` 열(`w-20`, 휴대폰 표는 `w-16`), 카드는 제목 줄 오른쪽(심각도 배지가 있으면 그 뒤)이다. 알림 규칙·채널, 데스크톱·모바일 모두 같은 자리다. 전에는 채널만 이름 옆이고 규칙은 표의 `작업` 열, 휴대폰 카드의 왼쪽 아래였다.
- **행·카드 액션은 우측 끝**, 순서는 보조(`테스트` 등) → 수정 → 삭제다. 표 행은 `IconButton size="sm"`, 카드는 `ResourceCardHeader`의 `status` 슬롯(우측 상단)에 둔다. **휴대폰 목록의 행은 `수정`·`삭제`를 44px `OverflowMenu` 하나(`{이름} 작업`)에 넣는다**(2026-12-18, 알림 채널·규칙): 32px 아이콘 둘셋이 8px 간격으로 붙어 손가락에 작았고 삭제가 수정 바로 옆이었다. 자주 쓰는 보조 조작(`테스트`)만 내용 폭 버튼으로 메뉴 앞에 남는다.
- **강조색 채움(`primary`)은 한 화면에 하나다** — 그 화면의 주 조작(추가·저장)이다. 여러 개를 고르는 토글은 채우지 않고 체크박스(`accent-accent`) + 고른 칸의 1px `control-border` 테두리(`has-checked:border-control`, 2026-12-22 전에는 `border-accent`)로 말한다(로그 수집 레벨, 2026-12-18): 고른 레벨 셋이 `저장`과 같은 파란 채움이라 무엇이 주 버튼인지 읽히지 않았다. 지금 키를 폐기하는 `API Key 재발급` 확인은 `ConfirmDialog variant="danger"`다: 기존 수집을 끊는 조작이 연결 추가와 같은 파란 확정이었다.
- **다시 시도**: 화면 일부가 실패하면 [`LoadErrorBanner`](src/components/common/LoadErrorBanner.tsx)를 쓴다. 중립 배너(카드 면, 안쪽 `p-4`. 카드 안에서는 `inline`으로 바탕 없이)에 `attn-text` 아이콘, 제목은 `type-label text-text`, 원인은 `type-body text-text-muted`, `Button variant="secondary" size="sm"` `다시 시도`다. 좁으면 버튼이 다음 줄 오른쪽으로 내려간다. 다시 시도해 배너가 사라지면 포커스는 그 영역의 제목으로 옮긴다. 표 칸·카드·차트 카드 안처럼 상자를 하나 더 두면 카드 속 카드가 되는 자리는 `inline`(상자 없이 아이콘 + 글자 + 버튼)이다. 화면 전체가 실패하면 `EmptyState`의 `action`. **실패 문장을 경고색으로 칠하지 않는다** — 2026-11-14까지 10곳이 `text-attn-text` 문장이었다. 색은 아이콘 하나에 싣는다(§5.3). 일회성 주의문(`API Key는 지금 한 번만 표시됩니다`)도 같다: 경고 아이콘 + 기본 글자색.

**아이콘 (2026-11-29, Lucide)** — 아이콘은 [`lucide-react`](https://lucide.dev)의 선 아이콘이다. Material 채움 아이콘 116개를 문자열 이름(`<MaterialIcon name="..." />`)으로 그리던 것을 바꿨다: 이름을 틀려도 빌드가 통과하고 화면에 `?`가 나왔다(`help_outline` 폴백).
- **컴포넌트를 직접 import한다** — `import { Server } from 'lucide-react'`, `<Server />`. 이름을 틀리면 타입 검사가 막고, 쓰는 아이콘만 번들에 들어간다. 문자열 이름으로 아이콘을 고르는 감싸개를 다시 만들지 않는다. 아이콘을 prop으로 받는 컴포넌트(`IconButton`·`EmptyState`·`OverflowMenu` 항목·`SegmentedControl` 선택지·`ConfirmDialog`)는 `LucideIcon` 타입(컴포넌트)을 받는다.
- **기본값은 한 곳이다** — `main.tsx`의 `LucideProvider`가 16px, 선 1.5px(`absoluteStrokeWidth`), `shrink-0`을 준다. 호출부에서 `strokeWidth`를 바꾸지 않고, `shrink-0`도 다시 적지 않는다(`className`을 주어도 기본 클래스와 합쳐진다).
- **선은 1.5px 고정이다** (2026-12-07, 한 화면에서 시험한 뒤 적용). `strokeWidth={1.5}` + `absoluteStrokeWidth`라 아이콘 크기와 관계없이 선이 1.5px이고, 굵은(500) 라벨 버튼 안의 아이콘만 2px다. 2026-11-29의 비율 선 1.75는 24px 기준이라 16px에서 1.17px로 그려져 13px 글자 획보다 가늘었다. 그때 비교한 1.5도 비율로 줄어든 1.0px였다.
- **크기는 세 단계다** (2026-12-22, 진단 D7) — **14px**(`size={14}`): 12px 글자와 한 줄에 놓이는 아이콘(캡션 링크의 꺾쇠, `이번 장애의 기록`의 종, 사이드바 `환경 설정`의 꺾쇠). **16px**(기본): 표, 버튼(`IconButton` 포함), 13px 글자와 한 줄에 놓이는 자리, 메뉴·명령 팔레트 행. **18px**(`size={18}`): 사이드바·모바일 하단 내비·더보기의 내비게이션 아이콘, 상단 줄의 섹션 아이콘, 채널 타일처럼 머리에 서는 아이콘, 화면 가운데의 스피너(그전 20px, 시안이 18px). 더 큰 것은 빈 상태(`EmptyState` 24px)와 로그인 로고(24px)뿐이다. `text-*`는 색에만 쓰고 글자 크기로 아이콘 크기를 정하지 않는다.
- **정렬** — 아이콘은 감싸는 `span` 없는 `svg`라 flex 줄에서는 `items-center`로 가운데에 선다. `items-start` 줄(배너·안내 문구)에서는 `icon-lead`(2px)가 16px 아이콘을 20px 첫 줄 가운데에 맞춘다.
- **색은 `currentColor`다** — 글자색 토큰(`text-text`·`text-text-muted`·`text-text-faint`·`text-*-text`)만 쓴다. 채움 토큰(`text-crit`·`text-attn`)을 아이콘에 쓰지 않는다(대비 4.5:1은 `*-text`가 맞춘다, §1.4).
- **뜻이 같으면 아이콘도 같다** — 삭제 `Trash2`, 수정 `Pencil`, 닫기 `X`, 추가 `Plus`(제출 버튼에는 생성에만 붙인다), 알림 `Bell`, 채널 없음 `BellOff`, 오류 `CircleAlert`(동그라미 !), 경고 `TriangleAlert`(세모 !), 불러오지 못함 `RefreshCwOff`(동기화 화살표에 사선), 진행 중 `LoaderCircle`(회전), 서버 `Server`, 컨테이너 `Container`, 앱 `AppWindow`, 업타임 `Activity`, 로그 `ScrollText`, 감사 로그 `FileClock`(로그와 다른 기능이라 `ScrollText`를 쓰지 않는다), API 요청 `Globe`, 메트릭 `ChartLine`, 인프라 `Cpu`, 트레이스 `ChartGantt`.
- **꺾쇠는 결과를 말한다** — 그 자리에서 펼치면 `⌄`(`ChevronDown`, 펼치면 180°. `<details>`에는 `FoldChevron`), 다른 화면이나 상세로 가면 `›`(`ChevronRight`)다. 펼침 꺾쇠는 이름 뒤에 둔다.
- **장식 아이콘은 두지 않는다** — 제목·숫자 옆에서 글자가 이미 말하는 것을 반복하는 아이콘(옛 개요 요약 띠의 칸 제목, 패널·절 제목, 모바일 알림 탭)은 뺐다. 내비게이션과 조작, 상태를 말하는 아이콘만 남긴다. 아이콘만 있는 버튼은 `IconButton`의 `label`(접근 이름 + 툴팁)이 필수다(§8).
- **브랜드 로고는 직접 그린다** — Lucide에는 브랜드 로고가 없어 Telegram·Discord·Slack은 [`ChannelIcons.tsx`](src/components/icons/ChannelIcons.tsx)의 글리프다. Lucide와 같은 선형이다(24 격자, 둥근 끝, 크기와 상관없이 1.5px 선: `strokeWidth = 1.5 × 24 / size`). 브랜드가 아닌 채널은 Lucide다: Webhook `Webhook`, 이메일 `Mail`, ntfy `Bell`(`ChannelIcon`이 유형으로 고른다). 채널 폼의 유형 카드 아이콘도 무채색(고른 카드 `text-text`, 나머지 `text-text-muted`)이고 선택은 강조색 테두리 + 틴트다(§6 고르는 카드, §1.7). 브랜드 색은 `ChannelPreview`에만 남는다. 크기 단계는 Lucide와 같고(기본 16px), 24px 채널 아바타 안에서만 13px다(16px이면 겹친 아바타끼리 닿는다). 채널 아바타는 `bg-surface border border-border`에 `text-text-muted` 아이콘이고, `-ml-1`로 겹치며 링을 두르지 않는다(hover 행과 같은 바탕이라 사라졌다). 꺼진 채널은 아바타에서 빼고 옆에 `꺼짐 N`을 적는다. 알림 미리보기(`ChannelPreview`)는 각 앱의 화면을 흉내 내는 자리라 그 앱의 크기를 따른다.

**KPI 설명문의 색은 `warn`·`error`일 때만 싣는다.** `healthy`·`idle`은 `text-text-muted`다. 타일 넷이 전부 색 문장을 달고 있으면 정작 문제인 타일이 묻힌다 — §5.1 `StatusLight`와 같은 논리다. 분모(`전체 5개 대상 중`)나 설명은 상태가 아니므로 칠하지 않는다.

**대상 목록의 카드 헤더** — 카드 보기의 대상 카드(업타임 모니터 `UptimeTargetCard`, 로그 앱 `LogServiceOverview`, Docker 컨테이너 `DockerContainersPanel`)는 `ResourceCardHeader`를 쓴다. 출처는 이름 옆, 상태 또는 대상별 작업은 우측이다.

**대상 카드에 종류 아이콘을 달지 않는다** (2026-09-20). 한 목록의 카드가 전부 같은 아이콘을 달고 있어서(당시 Material 이름으로 업타임=`monitor_heart`, API=`api`, 로그=`article`, …) 카드끼리 구분되는 정보가 **0**이었다. 대상의 종류는 페이지 제목과 사이드바의 활성 항목(서버 화면에서는 탭)이 이미 말한다. 직접 연결/Docker 연결 여부로 아이콘을 달리하는 것도 마찬가지다 — 그건 출처 라벨이 말한다.

아이콘이 의미를 지니는 자리는 남는다: 사이드바 내비, 알림 채널의 브랜드 아이콘, 상태 아이콘, `EmptyState`의 안내 아이콘. 이들은 **선택지마다 아이콘이 다르거나 하나뿐이라** 반복 장식이 아니다.

**카드의 좌측 기준선은 하나다.** 제목·부제·본문(endpoint·통계 그리드·푸터)이 전부 카드 패딩에 정렬한다. 아이콘을 없애면서 자동으로 성립하지만, 무엇이든 제목 줄에 거터를 도입하면 그 아래 본문과 좌변이 어긋난다는 규칙 자체는 유효하다 — `ResourceCardHeader`를 쓰는 8개 카드 전부가 그 증상이었다(2026-09-20 해소).

배치 판단 참고: [PatternFly Page header](https://www.patternfly.org/component-groups/content-containers/page-header/)의 제목 우측 액션, [Carbon Data table](https://carbondesignsystem.com/components/data-table/usage/)의 검색·필터 툴바. 이 프로젝트에서는 기존 페이지 CTA 앵커를 유지하고 목록 조회 제어를 별도 줄로 통일한다.

**상세 헤더는 한 모양이다 (2026-11-21, 점검 B1·B2).** 서버·컨테이너 상세와 서버 탭의 대상 패널(모니터, 앱, 인프라)이 같다.
- **제목 줄 오른쪽**: 주 조작 하나(secondary)와 `OverflowMenu`(`더보기`, 주 조작과 같은 높이의 아이콘 버튼). 드물게 쓰는 조작과 파괴적 조작(삭제, 비활성화, 연결 해제)은 메뉴에 두고 파괴적 항목은 메뉴 끝에 붉은 글자로 둔다. 메뉴의 이름은 `더보기`이고, Docker Collector가 있는 서버만 `Docker Collector 관리`다(2026-12-18: `서버 설정` 옆의 `더보기`는 `다시 설치`·`API Key 보기`가 서버의 것인지 Collector의 것인지 말하지 않았다). 주 조작: 서버 `서버 설정`(아이콘), Docker Collector가 있는 서버는 설치 전에만 `설치 명령 보기`를 더한다(메뉴: 설치 뒤의 `다시 설치`, `API Key 보기`, 상세 수집 설정, `Docker Collector 연결 해제` — `useDockerActions`), Docker 서비스 `알림 규칙`(장애일 때만 `로그 보기`을 더한다 — 이전에는 정상일 때 이유 없이 비활성이었다), 모니터 `수정`(메뉴: 알림 규칙, 다른 서버로 옮기기, 삭제), 앱·인프라 `알림 규칙`(메뉴: 다른 서버로 옮기기, 삭제·연결 해제). 이전에는 화면마다 3~4개의 버튼을 같은 무게로 늘어놓았다.
- **갱신 상태는 넓은 화면에서 상단 줄(`AppHeader`) 오른쪽, 좁은 화면에서 복귀 링크 줄의 오른쪽 끝**: `RefreshStatus`(마지막 갱신 시각 + 새로고침 + `자동 갱신` 스위치)다. 개요와 서버 목록도 같은 컨트롤(스위치 포함)이다. 스스로 다시 받지 않는 화면(알림, 환경 설정과 하위 화면)은 이 자리를 비우고 종만 둔다: 갱신 시각을 보이면 자동으로 새로워지는 화면처럼 읽힌다. 발송 이력은 탭을 다시 열거나 거르기를 바꾸면 새로 받는다. 이전에는 아이콘만, 시각 + 아이콘, 글자로만 적은 자동 갱신 등 다섯 모양이었다.
- **좁은 화면**: `RefreshStatus`의 `자동 갱신` 글자도 남긴다(2026-12-02, 글자 없는 스위치는 무엇을 켜는지 알 수 없었다). 서버 상세는 복귀 링크와 같은 줄, 컨테이너 페이지 상세는 기간 선택과 같은 줄의 오른쪽 끝에 둔다 — 상태 줄 아래로 흘러 한 줄을 더 쓰던 것을 줄였다. 넓은 화면에서는 새로고침 버튼이 상태 줄(24px)을 키우지 않게 묶음이 위아래로 펼쳐진다: 버튼이 40px이면 8px(`sm:-my-2`), 데스크톱 머리말(32px 버튼)에서는 4px(`sm:-my-1`)이다. 터치 화면은 44px 그대로다.
- 메뉴(`OverflowMenu`)는 `role="menu"`다. 열면 첫 항목에 포커스가 가고 화살표로 돌며(끝에서 처음으로), Esc·바깥 누름으로 닫힌다. 항목을 고르면 포커스를 먼저 `더보기` 버튼에 두므로, 그 항목이 연 대화 상자가 닫히면 포커스가 버튼으로 돌아온다.

**컨테이너 상세 헤더 (`ContainerDetailView`)** — `TargetHeader`를 쓴다. 제목 줄 오른쪽은 `알림 규칙`(secondary)이고, 장애일 때만 `로그 보기`을 더해 로그 탭으로 간다. 기간 선택은 넓은 화면에서 탭 줄의 오른쪽 끝(§4.16), 좁은 화면에서 `PageHeader.aside`다. 200% 글자 확대처럼 액션 그룹이 한 행에 들어가지 않으면 버튼을 숨기거나 가로로 넘기지 않고 줄을 바꾼다. 제목 아래는 한 줄이다: 상태 | 이미지 | `HTTP 체크 · Node.js · 실행 시간 3일` | `체크 응답 42 ms · 마지막 체크 23:42:01` | 접힌 `컨테이너 정보`(연결 줄, 재시작, 수집 레벨). 원인과 장애 중의 재시작 횟수는 본문의 장애 카드만 말한다. `ContainerTabs`는 탭과 데이터 본문만 맡는다.

**서버 상세 헤더 예외 (2026-11-18, `ServerHeader`)** — "상세 화면의 헤더는 `PageHeader` + `actions`" 규칙의 예외다. 서버 상세는 탭이 패널을 바꾸므로 머리말이 모든 탭에 걸린다.
- `서버 설정`(아이콘), Docker Collector의 주 조작, `Docker Collector 관리` 메뉴는 서버 이름(h1)과 **같은 줄의 오른쪽**이다(`PageHeader compactActions`). 새로고침은 `RefreshStatus` 안에 있다. 이름이 길면 이름이 줄을 바꾸고 버튼은 줄지 않는다(2026-12-05, 그전에는 말줄임 + 툴팁이라 휴대폰에서 이름을 되찾을 길이 없었다). 설명은 두 줄까지 보이고 더 길면 `Tooltip overflow`가 전체를 보인다. 원인이 연결 줄과 같은 말이면(`Docker Collector 설치 대기`) 한 번만 쓴다. 버튼만 있는 줄이 탭과 본문을 아래로 밀었다.
- 설명(있으면 한 줄) 아래의 상태 줄은 `StatusLight` → 원인 문구 → 연결 방식과 대상 수다. 수집 중인 기능은 쓰지 않는다: 바로 아래 탭이 말한다(2026-12-25). `RefreshStatus`는 넓은 화면에서 상단 줄, 좁은 화면에서 복귀 링크 줄의 오른쪽 끝이다. 대상 수 뒤의 `버전 보기`는 이 서버로 거른 버전 목록(§4.15)으로 간다. 원인 문구는 그 대상으로 가는 링크이고, 이미 그 대상을 보고 있으면 같은 높이의 글자다.
- 서버를 고른 점검이 진행 중이면 상태 줄 아래에 한 줄을 더한다(2026-12-24, `MaintenanceNote`, 모니터 상세와 같은 말): 빗금 네모 `점검 중` → `02:00 ~ 04:00, DB 엔진 업그레이드 점검 수정` → 흐린 `알림 꺼짐` 또는 `알림 켜짐`. 상태 줄의 장애·정상은 바꾸지 않는다. 상태 줄 안에 넣으면 원인이 먼저 잘렸다. 모든 탭에 같은 줄이 있어 머리말 높이는 탭마다 같다.
- **머리말의 높이는 모든 탭에서 같다.** 탭을 바꿔도 탭 줄이 움직이지 않는다. 갱신 중 표시는 새로고침 버튼의 회전이 맡는다(글자를 바꾸면 줄바꿈 위치가 흔들린다).
- **새로고침과 자동 갱신 스위치는 서버 상세의 머리말에 하나씩만 있다.** 열린 패널의 데이터도 함께 다시 불러오고(`refreshToken`), 스위치를 끄면 패널의 주기적 갱신도 멈춘다(`autoRefresh`). 패널 안에 새로고침을 다시 두지 않는다. 대상 페이지, 개요, 서버 목록도 같은 `RefreshStatus`로 자동 갱신을 끌 수 있다(§4.5 "목록 조작의 자리").

**서버 탭 안의 패널 (2026-11-18)** — 옛 메뉴의 상세 본문이 서버 탭 안에 들어가면서 정한 배치다. 지금은 인프라 패널(`InfrastructurePanel`)만 남았다. 앱 패널과 업타임 모니터 상세는 2026-11-21에 자기 페이지로 옮겼다(§4.7 대상 상세의 틀). 서버 이름이 h1이므로 패널의 대상 이름은 h2다.
- **대상 이름을 h2 한 줄로 두고, 대상에 대한 조작은 그 줄의 오른쪽이다**: `알림 규칙` → `다른 서버로 옮기기` → `수정` → `삭제`(다른 데이터도 보내는 앱은 그 데이터의 연결 해제). 상세 헤더 규칙(위)의 예외다. 순서(이동 → 편집 → 파괴, 파괴는 맨 끝)와 버튼 모양(`secondary`, 파괴만 `destructive`, `collapseLabel`)은 툴바 규칙 그대로다.
- **`연결 중지`는 `더보기`**다(위 상세 헤더의 예외, 2026-12-18). 인프라 패널의 상태 줄에는 상태와 마지막 수신만 남는다.
- **기간 선택과 보기 전환은 상태 줄의 오른쪽 끝**이다(`DirectConnectionMeta`의 `statusAside`). 좁으면 상태 줄 아래 44px 한 줄로 흐르고, 기간이 왼쪽, `알림 규칙`·`더보기`가 오른쪽이다.
- **연결 정보는 접어 둔다.** API Key, 수집 데이터, 연결 방식은 `DetailMeta collapsed`의 `연결 정보`다. 탭 안에서는 본문(차트)이 먼저다. 대상 페이지(앱, 모니터, Docker 서비스)는 넓은 화면에서 속성을 펼쳐 둔다(`TargetHeader`).
- **인프라 탭은 제목을 화면에서 숨긴다**(`sr-only` h2). 리소스가 서버마다 하나이고 이름이 서버 이름과 같은 경우가 많다. 그래서 조작(`알림 규칙` 등)을 상태 줄의 오른쪽에 둔다(기간은 탭 줄, §4.16). 리소스 이름이 서버 이름과 다를 때만 상태 줄에 적는다.
- **상태 줄의 상태는 탭이 계산해서 넘긴다** (2026-11-19). 패널은 상태를 스스로 판정하지 않는다. 서버 탭의 범위 줄(`ScopeBar`)과 앱 페이지(`ServerAppPage`, 앱이 받는 데이터 유형 중 가장 나쁜 것)는 `appPanelStatus(row, capability, app, stale)`, 인프라 패널은 `infrastructurePanelStatus(resource, stale)`의 결과(`PanelStatus`: `tone`, `label`, `detail?`, `stale`)를 쓴다. 인프라는 `DirectConnectionMeta`가, 앱 페이지는 `TargetHeader`의 상태 줄이 그린다. 그래서 상태는 탭의 점, 개요 탭의 행과 같은 판정과 문구다(§5.4). 예외는 API 오류율 하나다: 범위 줄과 앱 머리말은 `오류율 기준 초과`를 쓰지 않고 수집 상태만 말한다(`withoutErrorRate`). 서버의 API 요청 탭에서는 바로 아래 오류율 칸이, 앱 머리말에서는 `▲ 확인 필요`가 이미 말한다(2026-12-26). 메트릭은 임계값을 넘은 지표가 있으면 `기준 초과`, 이전에 불러온 목록(`stale`)이면 `확인 불가`(중립색)이고 원인과 `마지막 수집` 시각을 숨긴다. 이전에는 패널이 따로 계산해서 임계값을 넘은 앱의 메트릭 패널이 `수집 중`이었다. 업타임 패널은 자기 모니터를 단건 조회해서 상태를 보이고, 그 조회가 실패하면 `확인 불가`다.

### 4.2 `components/charts/` — 차트 스펙

**차트는 `ChartCard` 안에 넣고, 팩토리를 스프레드해서 쓴다. 개별 차트에서 카드 헤더·선 굵기·그리드·축을 다시 정의하지 않는다.**

**같은 줄 카드는 높이가 같고, 같은 줄 차트의 플롯 위아래 선이 같다** (2026-12-20 소유자 지시). 격자에 나란히 놓인 차트 카드는 `ChartCard alignRows`로 행 두 칸(머리·본문)을 subgrid로 나눠 쓰고, 플롯은 고정 높이(`CHART_HEIGHT`)다. 범례·시리즈 표는 플롯 아래에 붙고 남는 높이는 카드 맨 아래가 갖는다: 범례 유무나 줄 수가 플롯을 밀거나 카드 높이를 바꾸지 않는다. 격자 칸을 감싸는 요소가 필요하면 `display: contents`다. 카드는 `data-layout-card`, 플롯 묶음은 `data-plot` 속성을 단다(정렬 검사의 기준).

**차트 값 상자는 하나, 카드 안이다** (2026-12-20 소유자 지시). 커서를 나눠 가진 차트 묶음(`SharedTimeCursor`, recharts `syncId`의 요청 추이)은 마우스·방향키가 있는 차트만 값 상자를 그리고 나머지는 세로 기준선만 그린다(`useHoverOwner`, `TimeReadout showBox`). 상자 자리는 `CardBoundBox`가 정한다: 기준점 오른쪽 아래, 카드를 넘으면 왼쪽·위로 뒤집고 그래도 넘치면 카드 안쪽 끝에 붙인다. 폭은 내용만큼, 최대 20rem이고 이름은 그 폭을 넘을 때만 말줄임이다. recharts `<Tooltip>`은 `cardTooltipProps`를 펼치고 내용을 `CardTooltip`으로 감싼다. e2e `no-overflow`가 메트릭 보드와 요청 추이 아래 단에 한 번씩 hover해 상자 수·카드 경계·잘린 이름을 잰다.

```tsx
const theme = useChartTheme();                       // 테마 전환 시 다시 그린다
const gradientId = useId().replace(/[^\w-]/g, '');
const { rows, gaps } = splitGaps(data);              // 행마다 t(epoch ms)
<ChartCard title="응답 시간" unit="ms" right={<ChartStats items={[{ label: '평균', value: '116', unit: 'ms' }]} />}>
<ResponsiveContainer height={CHART_HEIGHT}>
<ComposedChart data={rows} margin={CHART_MARGIN}>
  {areaGradient(gradientId, color)}
  <CartesianGrid {...gridProps(theme)} />
  <XAxis {...timeXAxisProps(theme, [from, to])} />   // 조회한 창
  <YAxis {...yAxisProps(theme)} {...niceYAxis(max)} />
  {rangeAreas(gaps, theme.tickColor, 0.06)}
  <Area {...areaProps(gradientId)} dataKey="v" />     // 시리즈 1개일 때만
  <Line {...lineProps(color, theme)} dataKey="v" name="…" />
</ComposedChart>
</ResponsiveContainer>
</ChartCard>
```

**차트 카드 표준 구조 (2026-09-25)** — 메뉴마다 제목 크기·여백·숫자 요약·범례·높이·빈 상태가 제각각이던 것을 `ChartCard` 하나로 고정했다. 캔버스 ⑦에 해부도가 있다.

**머리 줄 높이는 40px 하나다** (2026-11-21). `ChartCard`의 제목 줄은 `min-h-10 items-center`라 오른쪽 조작(기간 선택 40px)이 있든 없든, 좁은 폭에서 오른쪽 값이 다음 줄로 내려가든 제목이 카드 위에서 같은 거리(카드 패딩 20 + 8, `sm` 미만은 16 + 8)에 선다. 이전에는 `items-baseline min-h-6`이라 조작이 있는 카드만 제목이 8px 내려가, 같은 탭에 나란히 놓인 카드의 제목 선이 어긋났다.

수치만 있는 단독 카드에는 `compactHeader`를 쓸 수 있다(2026-12-13, 요청 추이. 2026-12-19부터 오른쪽이 범례뿐인 로그 발생량도). 제목 줄은 24px, 모바일 머리 → 본문은 8px(`label`), 넓은 화면은 16px(`heading`)이다. 기간 선택 같은 조작이나 나란한 카드의 행 정렬에는 쓰지 않는다. 공용 서버 머리말을 유지하면서 첫 화면에 차트 데이터가 보이게 한다.

**제목 아래 설명은 머리에 속한다** (2026-11-21, P6). 코어 수·용량(인프라), 메트릭 카드의 현재 값 줄처럼 제목 아래 한 줄은 `ChartCard`의 `description`이다. 제목 줄 → 설명 4px(`intra`), 머리 → 본문 16px(`heading`)이다. 이전에는 본문 첫 줄을 `-mt-2`로 제목 쪽에 끌어올려 머리 → 본문이 8px로 보였다.

1. **제목 + 단위** — 왼쪽. `type-card-title`(13/500 `text-muted`) + `type-caption text-text-faint`. 주인공 차트 카드는 제목 아래에 대표 값(`type-kpi` 28/500)과 보조 줄(`type-caption-stack`, 상태가 있을 때만 그 글자색)을 더해 수치 카드와 같은 위계(이름 → 값 → 보조)로 시작한다(§4.8 개요). 제목은 한국어, 기술 용어는 영어(`CPU`·`메모리`·`디스크`·`네트워크`). 메트릭 이름처럼 식별자인 제목만 `font-mono text-sm`
2. **오른쪽 칸 — 하나만** — 요약(`ChartStats` 평균·최대) · 상태(`StatusLight`) + 요약 · 기간 합계 줄(`ChartStats period`, 항목마다 레벨 견본 `mark`) · 기간 선택 중 하나. 칩 범례(`ChartLegend`)는 2026-12-20에 없앴다(아래 "범례")
3. **여러 단 차트** — 요청 추이 한 카드에 요청 수 막대(120px, 모바일 112px), 오류율 선(76px), 응답 시간 선(120px)을 같은 시간축과 `syncId`로 쌓는다. 각 아래 단 제목 앞에는 `heading` 16px, 제목과 플롯 사이에는 `intra` 4px을 둔다. 요청 0건 구간의 오류율은 빈칸이다. 측정한 응답 시간이 없으면 오류율 단에 시간 눈금을 둔다. 인프라는 네 추이를 2×2로 배치한다
4. **캡션 줄** — 여러 단 차트에도 범례 칩을 두지 않는다(2026-12-19): 분류는 단 이름 줄의 견본과 이름, 아래 단은 단 이름이 말한다. 단위는 제목 옆에 둔다. 메트릭 탐색은 histogram의 큰 그래프에서 분포 줄(아래 "메트릭 탐색")
5. **차트** — `CHART_HEIGHT` 220px. 목록 위에 붙는 막대 띠(로그 발생량)만 `CHART_STRIP_HEIGHT` 120px
6. **빈 상태 · 로딩** — `ChartEmpty`("이 기간에 데이터 없음") · `ChartSkeleton`, 둘 다 차트 높이. 예외: 요청 추이는 데이터가 없으면 카드 자체를 숨긴다 — 바로 아래 수신 확인이 무엇을 할지 말하므로 빈 카드는 소음이다

**인프라 추세** — 2×2 차트 머리 아래에 CPU load average, 메모리 스왑, 디스크 마운트(`마운트 /`), 곧 가득 찰 디스크(확인 필요 모양의 `/data 86.2%, 약 5시간 뒤 가득 참(시간당 2.4 GB 증가)`, 그 디스크의 차트면 이름과 사용률을 뺀다. 평소에는 없다), 조회 기간의 네트워크 오류·드롭을 짧은 값으로 표시한다. 수집된 값만 표시한다. 사용률의 현재·평균은 머리에, 현재보다 높은 최대 표본은 시각과 함께 플롯에 둔다. 네트워크 머리는 수신·송신의 현재 값을 같은 통계 양식으로 쓴다. 기준을 위반한 선 구간은 기준선의 상태색을 쓴다.

**요청 화면**(`ServiceRequestsTab`, 2026-12-13 A안, 소유자 결정)은 개발자의 세 질문 순서다: 지금 정상인가 → 시간대별로 어떤가 → 오류는 언제 어떤 API에서 났는가. 위에서 아래로 **최근 10분 띠 → 요청 추이 카드 → 오류 유형 → Endpoint → 전체 요청**이고 API 제외 경로 편집은 그 아래 기본 접힘이다. 전체 요청은 기본 10행, 필터를 적용하면 25행이다. 오류 추이는 `오류 유형`에만 두고, 바로 아래 `Endpoint` 표에서는 되풀이하지 않는다. 섹션 제목 옆 건수는 조건으로 걸렀을 때만 화면에 보인다: 거르지 않은 건수는 요청 추이가 이미 말한다(낭독은 늘 한다).
- **최근 10분 띠**(`RecentRequestStrip`, 2026-12-20 개정: 2026-12-13 A안의 한 줄 `RequestNowLine`을 지표 띠로 올렸다): 최근을 보는 동안에는 기간 선택과 무관한 **최근 10분**의(지난 시간을 보면 그 시간의, 판정 없이) R·E·D 세 칸 `요청 · 최근 10분`(건) | `오류율`(%) | `p95`(ms)다(G19 순서, `MetricStrip`, 칸 숫자 `type-kpi`). 한 줄 13/500일 때는 바로 아래 차트 머리의 `최근 6시간 · 오류율 9.9%`와 크기·굵기가 같아 41.1%와 9.9%를 기간 이름으로만 갈랐고, 요청량(R)이 없어 트래픽 0과 정상이 갈리지 않았다. 띠는 읽기 전용 수치라 2026-12-13에 버린 "지표 타일"(눌러서 차트를 바꾸던 조작)을 되살린 것이 아니다. **오류율이 기준(`ATTENTION_ERROR_RATE` 20%, 표본 20건 이상) 이상이면 오류율 칸 라벨 옆 `▲ 확인 필요`이고 값은 `attn-text`다**(§5.2, 오너 결정 2026-12-20). **지난주와 견준 판정은 그 까닭의 칸 아래 보조 줄**(`평소보다 높음` `TrendingUp`, `평소 수준` `Equal`, muted)이고 상태 모양을 쓰지 않는다: 오류율 때문이면 오류율 칸, 응답 시간만이면 p95 칸이다. **세 칸 모두 보조 줄에 지난주 같은 10분의 값을 둔다**(`지난주 14건`, `지난주 7.1%`, `지난주 1,032 ms`, 2026-12-22): 판정 글과 같은 조회의 값이고, 받지 못했거나 그때 요청이 없어 견줄 값이 없으면 그 칸의 줄을 비운다. 초록 원이 `평소 수준` 옆에서 오류율 25%를 정상처럼 보이게 했다. **요청이 20건(`MIN_RATE_REQUESTS`) 미만이면 오류율 대신 `오류 N건`이고 판정도 확인 필요도 붙이지 않는다**(2026-12-19): 1건 실패가 `오류율 100%`로 장애처럼 읽혔다. 차트 머리의 기간 합계와 대상별 요청도 같은 기준이다(`fewRequestsText`). 현재 10분과 지난주 같은 10분을 `request-status-summary`로 각각 조회한다(`useRecentRequests`, 서버 개요 API 칸·앱 머리말과 같은 훅). p95는 각 구간 전체 요청의 백분위이며 버킷 p95의 최댓값이나 중앙값을 쓰지 않는다. 차트 기간(1·6·24시간)을 바꿔도 비교 구간과 판정은 그대로다. `judgeRecent`는 오류율 1% 이상이면서 지난주 같은 10분의 두 배 이상, 또는 p95가 지난주의 두 배 이상이면 `평소보다 높음`으로 본다. 지난주 값이 없으면 오류율 1% 이상일 때만 이 판정을 보이고, 나머지는 판정 글을 비운다. 기준을 넘었으면 `평소 수준`을 붙이지 않는다(지난주도 실패가 많았으면 두 배 규칙이 성립하지 않는다). 예전의 `오류율 높음` 판정 글은 `▲ 확인 필요`가 대신한다. 요청이 없으면 `0건`과 나머지 칸 `-`이다. 조회에 실패하면 대기 모양과 `최근 10분 요청 확인 불가` + 다시 시도다. API 지표만 말한다: 업타임 장애는 탭의 장애 표시와 차트 띠가 잇는다.
- **요청 추이 카드**: 제목 옆 단위(`건 / 10분`), 오른쪽 `ChartStats`(`최근 6시간 · 요청 584건 · 오류율 9.9% · p95 최대 1,032ms`: `period`로 기간 이름을 수치 앞 13/500에 둔다. 요청이 20건 미만이면 `오류 1건`), **세 단**(요청 수 쌓은 막대 2xx(`fill-neutral`)·3xx·4xx·5xx·기타 → 오류율 선 → p50·p95 선, `syncId`로 크로스헤어 공유, Y축 폭 52 고정)이다. 범례 칩은 없다(2026-12-19): 상태 분류 이름은 첫 단의 이름 줄(`요청(건)`) 뒤에 막대와 같은 견본(`LevelBlock`)과 함께 쌓인 순서(위부터 `5xx` crit, `4xx` attn, 나머지 muted)로 두고 기간에 있는 분류만 보인다(2026-12-22, 그전에는 막대 위 이름표라 정작 오류 구간의 막대를 가렸다). 아래 단의 이름은 `오류율(%)`, `응답 시간(ms)`(12/500 muted)다. 단 이름이 없을 때 위 단의 `0` 바로 아래 `6,000`이 같은 축처럼 읽혔다. 요청 수 축은 정수 눈금이고(`niceYAxis(max, '건')`) 상한은 최소 4건이다: 1건이 플롯을 꽉 채운 빨간 막대가 되어 큰 사건처럼 보였다. p95 축의 눈금은 셋(0·중간·상한)이고 상한은 최댓값 바로 위 nice 값이다(5,001 → 6,000. 전에는 10,000이라 5,001이 절반 높이였다). 눈금은 쉼표 숫자(`6,000`, `3,000`, `0`)이고 단위는 단 이름에 한 번만 쓴다(`2.0k ms`·`1,032 ms`를 오가며 단위를 바꿔 읽었다). 앞뒤 구간에 값이 없어 선이 생기지 않는 값에는 점을 찍는다(`lineDot`, 지난주는 고리라 같은 자리의 지금 값을 가리지 않는다). 요청 1건의 p95가 보이지 않았다. 아래 오류 유형은 처음 세 묶음만 보이고 나머지는 `모두 보기 (N개)`로 펼친다(휴대폰에서 일곱 묶음이 요청 목록을 밀어냈다). 구간 폭은 1시간 2분, 6시간 10분, 24시간 30분(`RANGE_BUCKETS`). 지난주 같은 시간(회색 `2 3`)과 배포 선은 그대로다. 장애는 직접 이름표가 있어 범례에서 반복하지 않는다.
- **장애 띠**: 같은 서버 모니터의 진행 중 장애(`monitorIncidents`)를 요청·로그·인프라의 시간축에 `incident-band`로 깔고, 플롯 위 줄(`ChartSpanRow`)에 **이름표** `업타임 장애 · 6분`(`type-label-sm text-crit-text`, 밑줄 링크)을 띠 시작점에 단다. 배포 이름표(이미지가 바뀌었으면 `배포`, 그대로면 `재시작`. 이벤트 목록과 같은 `deployEvent`)도 같은 줄의 선 꼭대기다(겹치면 다음 줄, 붙은 같은 이름은 하나만). 이름표가 플롯 오른쪽 끝을 넘으면 띠 끝(지금)에 맞춘다. hover·포커스는 `Checkout API · 16:17 시작`, 누르면 그 모니터 페이지(장애 이력)다. 범례 칩만으로는 띠가 무엇인지 읽히지 않았다(소유자 점검). 서버 탭과 앱 페이지가 `row.targets.monitors`를 넘기고, 응답 시간과 장애 상세도 `incidentSpans`로 장애 시작·종료를 같은 문법으로 표시한다. 장애 상세와 모니터는 그 장애가 들어가는 시간(`incidentRange`: 하루 안이면 1·6·24시간, 끝난 지 오래면 시작 1시간 전부터의 지난 시간)으로 열고, 사용자가 선택한 기간을 우선한다. 응답 시간의 자리는 장애 중에도 업타임 다음이다(§3.11).
- **구간 고르기**: 차트의 한 열을 누르거나(어느 단에서든) 키보드로 고른 뒤 Enter를 누르면 `?at=`이 그 구간이 되고, 중립 `ReferenceArea`(`text` 8% 채움 + 1px `control-border`, §1.6)가 모든 단에서 그 구간을 표시하며, 카드 머리의 `최근 6시간 …` 자리에 `선택한 구간 12월 31일 00:10 ~ 00:20 · 요청 60건 · 오류율 11.7% · p95 1,032 ms`와 해제 버튼(`구간 선택 해제`)이 온다. 카드 높이가 그대로라 아래 표가 밀리지 않고, 시각과 요약을 다른 곳에서 되풀이하지 않는다(전체 요청의 조건은 `선택한 구간의 요청만`이다). 해제하면 포커스는 차트로 간다. **아래 세 블록이 모두 그 구간으로 좁아진다**: 오류 유형·Endpoint의 건수·처음·마지막·p95는 받아 둔 구간별 추이에서 그 구간만 세고(추이 칸은 전체 기간을 그대로 둔다), 전체 요청은 그 구간을 `from`·`to`로 다시 조회한다. 기간을 바꾸면 선택은 풀린다.
- **오류 유형**(`ApiErrorGroupTable`, `GET …/request-errors`): 같은 Endpoint가 같은 상태 코드·메시지로 실패한 요청을 하나로 센다. 5xx가 먼저, 많은 순이다. 서버는 앞의 200개까지만 주고, 제목 줄의 `N개, 5xx N건, 4xx N건`은 자르지 않은 전체의 합계다. 처음에는 3개만 보이고, 펼치는 버튼은 전부 받았으면 `모두 보기 (N개)`, 200개가 넘으면 실제로 보이는 수인 `상위 200개 보기`다(Endpoint 표도 같고 처음에는 10개다). 차트에서 구간을 고르면 그 구간으로 다시 조회한다: 전체 기간의 앞 200개에는 그 구간에만 몰린 오류가 빠질 수 있다. 추이 열만 조회 기간 전체다. 열은 코드 · Endpoint · 메시지(mono) · 건수 · 처음 · 마지막 · 추이(`TrendCells`, 5xx 채움·4xx 테두리) · 펼침 꺾쇠(`ExpandToggle`)다. 상태색은 코드 글자와 추이만 싣고 건수는 중립이다(§5.3). 행을 누르면 그 자리에서 최근 요청이 펼쳐진다(아래 "펼친 요청"). `모두 보기`는 전체 요청을 그 Endpoint + 상태 코드 + 메시지(`?status=503&errorMessage=…`)로 정확히 거른다. `errorMessage=`는 메시지 없는 오류이며 필터 미지정과 구별한다. 앱·에이전트 연결과 데모가 같은 조건을 쓴다.
- **Endpoint**(`ApiEndpointTable`, `bucketMins`로 구간별 추이를 함께 받는다): 요청 · 오류율 · p95 · p95 추이(`Sparkline`, 요청이 없던 구간은 선이 끊긴다). 첫 열 머리는 `경로`다(섹션 제목이 `Endpoint`라 같은 말이 겹쳤다). 오류율은 높음 기준(`ABSOLUTE_HIGH_ERROR_RATE` 20%, 요청 상태 줄의 판정과 같다) 이상일 때만 `crit-text`이고 그 밖은 중립이다: 오류가 하나라도 있으면 빨강이던 때는 4.8%와 22.6%가 같은 색이었다. 행을 누르면 그 method + template의 최근 요청이 펼쳐진다.
- **펼친 요청**(`GroupRequests`, 2026-12-30): 오류 유형·Endpoint의 행 바로 아래에 그 행의 최근 요청 5건을 보인다. 열은 `최근 요청`(메서드와 경로) · `응답 시간` · `시작`이고, Endpoint에서는 요청마다 결과가 달라 `상태 코드`를 더한다. 트레이스가 있는 요청만 누르면 트레이스 패널이 열린다. 5건보다 많으면 아래의 `요청 18건 모두 보기`가 전체 요청을 그 조건으로 거르고(걸려 있던 검색·`오류만`·트레이스 조건은 푼다) 그 제목으로 내려간다. **행을 여는 것만으로는 전체 요청을 거르지 않는다.** 행마다 따로 여닫는다: 하나를 열 때 다른 하나를 닫으면 누른 행이 밀린다. 열었던 행은 자동 갱신으로 순위가 밀려도 남는다(`useOpenRows`). 불러오는 동안 건수만큼(최대 5줄) 자리를 잡고, 자동 갱신은 새 값이 올 때까지 이전 줄을 둔다. 실패는 그 자리의 `LoadErrorBanner inline`, 집계한 뒤 원본이 지워졌으면 `남아 있는 요청이 없습니다. 보존 기간이 지나 삭제되었을 수 있습니다.`다.
- **전체 요청**: 원본 목록. 경로 뒤에 `오류` 글자를 붙이지 않는다(2026-12-19): 5xx에만 붙어 4xx도 세는 오류 유형과 엇갈렸고, 상태 코드 색이 4xx·5xx를 이미 가른다. 경로가 남는 폭보다 길 때만 줄이고, 버튼 포커스·hover에서 전체 경로를 읽을 수 있다. 2026-12-13에는 버튼의 `-ml-3`이 자동 폭 감싸개를 12px 좁혀 `max-w-full`이 경로를 불필요하게 잘랐다. 음수 여백을 감싸개로 옮겨 실제 남는 폭을 쓰게 했다.
- 조회 실패는 블록마다 재시도를 보여 준다. 상태 코드 분포 띠와 `5xx 최다` 줄(`request-status-summary`)은 2026-12-13에 없앴다: 막대의 쌓임과 오류 유형이 같은 사실을 말한다.

**서버 전체의 API 요청**(`ServerRequestsTab`, 2027-01-03 소유자 승인)은 앱·컨테이너 하나의 화면과 같은 본문이고 순서도 같다. 그 서버의 앱과 컨테이너가 받은 요청을 조회 하나로 센다. p95는 모든 요청의 백분위다: 대상별 p95를 평균하지 않는다.
- **대상별 요청**(`RequestTargets`, 400px)은 요청 추이의 오른쪽에 선다(`xl`부터, 그보다 좁으면 아래). 열은 이름 · 요청 · 오류율 · p95이고 오류가 많은 순이다. 요청이 20건 미만이면 오류율 대신 오류 건수다. 수치 아래의 작은 추이(`TrendBars`)는 구간별 요청(회색)과 그 위의 오류(빨강)이고, 시간축은 왼쪽 차트와 같으며 세로 척도는 대상마다 따로다(바닥은 4건). 추이가 있는 줄은 68~160px에서 늘어나 상자를 나눠 채운다. 기간 내내 요청이 없던 대상은 추이 없이 한 줄이고 맨 아래에 `-`로 둔다. 차트에서 구간을 고르면 수치와 순서는 그 구간의 것이고(제목 옆 `기간 전체`가 `선택한 구간`이 된다), 추이는 그대로 두고 고른 구간을 차트와 같은 `SELECTED_AREA`로 표시한다. 누르면 그 대상으로 좁힌다. 여섯 줄까지는 모두, 그보다 많으면 다섯 줄과 `N개 더 보기`이고, 펼쳐도 왼쪽 차트의 높이는 그대로다. 상자는 대상별 로그와 같은 부품(`TargetCounts`)이다.
- **오류 유형·Endpoint·전체 요청은 전체에서만 `대상` 열을 갖는다**(`OwnerName`). 같은 경로라도 대상이 다르면 다른 행이다.
- 펼친 행의 `모두 보기`는 그 행의 대상으로 좁힌 뒤 전체 요청을 그 조건으로 거른다: 전체에서 거르면 같은 경로를 가진 다른 대상의 요청이 섞여 버튼의 건수와 맞지 않는다.

API 제외 경로 편집은 대상을 하나로 좁혔을 때 결과 아래에서 기본 접힘으로 제공한다.

카드 여백은 `p-5`, `sm` 미만 `p-4`다(2026-12-22, 그전 `p-4 sm:p-6`. 320px에서 `p-6`이면 플롯이 223px로 줄었다). `ChartCard`의 머리와 본문 칸이 `@container`라(카드 자체가 아니다: 컨테이너는 레이아웃을 격리해 subgrid를 끈다. 2026-12-08 전에는 그래서 `alignRows`가 동작하지 않아 설명 줄이 없는 네트워크 카드의 플롯이 옆 카드보다 11px 높았다) 카드가 `@md`(28rem)보다 좁으면 오른쪽 칸(요약, 범례, 기간 선택)이 설명 줄 아래로 내려가 왼쪽에서 시작하고, 문서 순서는 제목 → 설명 → 오른쪽 칸이다. 격자에 나란히 놓인 카드는 `alignRows`로 부모 격자의 행 두 칸을 subgrid로 써서 머리 줄과 본문 줄이 맞는다(인프라 2×2). 차트 아래 표·설명 문장은 두지 않는다 — 메트릭 탐색 상세 보기의 시리즈 표(시리즈 2개 이상일 때)와 데이터가 잘렸다는 경고만 예외. 조작 안내("막대를 누르면…")는 `ChartTooltip`의 `footer`로 포인터가 있는 자리에 둔다.

| export | 역할 |
|--------|------|
| `useChartTheme()` | CSS var를 읽어 `{gridColor, tickColor, surfaceColor, primaryColor, errorColor, warnColor}`(`surfaceColor`는 누적 막대 사이 헤어라인과 활성 점 테두리, 값은 `var(--chart-surface, var(--card))`라 차트가 놓인 면을 따른다: `surface-card`·`surface-float`가 `--chart-surface`를 정하고, 선 끝·띠 이름표의 바탕 `bg-chart-surface`도 같은 값이다. `errorColor`·`warnColor`는 상태 채움 §1.4). 값이 `var(--토큰)`이라 테마를 바꿔도 다시 그릴 필요가 없다(구독하지 않는다) |
| `gridProps` `xAxisProps` `yAxisProps` `tooltipCursor` | 축·그리드 |
| `timeXAxisProps` `timeTicks` `formatTimeTick` `formatTimeLabel` | 숫자 시간축 — 정시 눈금, 24시간제, 툴팁 제목에 날짜. 플롯 끝에서 20px 안의 눈금은 그리지 않는다(`tickFits`, 2026-12-22): 가운데 정렬이면 잘리고, 그전처럼 글자를 안쪽으로 밀면 그 눈금만 옆 눈금과 가까워 간격이 고르지 않았다. 좁은 차트에서는 이름 사이가 24px보다 좁으면 같은 간격으로 건너뛴다(`minTickGap` + `equidistantPreserveStart`, 예: 18:00·20:00·22:00). 40일이 넘으면 매달 1일과 15일, 120일이 넘으면 매달 1일이고 달만 쓴다(`3월`) |
| `niceYAxis` `niceTicks` | Y축 눈금 1·2·2.5·5×10ⁿ (0·25·50·75·100). 세는 단위(`건`·`개`·`회`)를 넘기면 정수 간격만 쓴다(`niceYAxis(max, '건')`, 1·2·5×10ⁿ, 최소 1): 요청 1건 축이 0·0.25·0.50·0.75·1이었다(2026-12-19). 건수 축은 단위를 넘긴다 |
| `splitGaps` `fillBuckets` | 공백·빈 버킷 |
| `rangeAreas` `thresholdLines` `ruleLabels` `gapNote` `areaGradient` `OPERATOR_LABEL` | 공백 음영, 알림 임계값 점선(색은 규칙 심각도), 알림 규칙선 이름표(`경고 알림 > 80%`), 수집 공백 이름표, 채움 그라데이션, 임계값 연산자 기호 |
| `ChartAnnotations` `ChartSpanRow` `placeLabels` | 겹친 표시의 이름표 층(플롯 위 HTML), 플롯 위 줄의 시각 이름표(링크 가능), 이름표 자리 계산(곡선·막대·다른 선·다른 이름표를 피한다, 단위 테스트) |
| `tierLine(tier, theme, dash?)` `tierLabel(tier, dash?)` `tierStyle(tier, dash?)` `compareTier(i)` `seriesStyle(i)` | 선 단계(§1.6). `tier`는 `'hero'`(주인공 차트의 첫 선) · `'lead'`(그 밖의 첫 선) · `1` · `2` · `3` · `'past'`(지난주) · `'rest'`이고 화면 코드는 색·굵기를 정하지 않는다. `tierLine`은 `<Line>` 속성, `tierLabel`은 선 끝 이름표의 글자색(첫 선만 `strong` = `text`)과 견본, `tierStyle`은 툴팁 견본처럼 Line 밖에서 쓰는 색·파선, `compareTier(i)`는 i번째 비교 선의 단계(넷째부터 `'rest'`), `seriesStyle(i)`는 메트릭 차트의 i번째 시리즈다 |
| `HeroGlow` `SELECTED_AREA` | 주인공 선의 번짐(아래 "주인공 선의 번짐"), 고른 구간 `ReferenceArea` 속성(`text` 8% + `control-border`) |
| `lineProps(color, theme)` `areaProps(gradientId)` | 시리즈(단계 밖의 선: 오류율 등) |
| `medianStep` | 표본 간격 중앙값 |
| `useChartKeyboard` | 차트 Tab 진입 + 좌우·Home·End 시점 선택 |
| `CHART_INITIAL_DIMENSION` | ResponsiveContainer 첫 그림 크기(경고 방지) |
| `ChartCard` `ChartEmpty` `ChartSkeleton` `CHART_HEIGHT` `CHART_STRIP_HEIGHT` `CHART_MARGIN` | 카드 틀 · 빈 상태 · 로딩 · 높이 · 여백(위 8px — niceYAxis의 맨 위 눈금 라벨이 플롯 위 끝에 걸려, 4px이면 윗부분이 잘렸다) |
| `formatAxisValue` `formatMetricValue` `metricValueFormatter` `metricDisplayUnit` | 포맷 · OTel 단위 → 표시 단위 환산. 한 차트의 값과 기준이 모두 정수이면 이름표·표·툴팁·임계선을 모두 정수로 쓰고(`20건`), 실수가 섞이면 최댓값에 맞춘 한 가지 자릿수를 함께 쓴다(`metricValueFormatter`). 눈금도 한 축 안에서 자릿수가 같다(`0 · 0.5 · 1.0`) |
| `ChartTooltip` `ChartStats` `ChartStatsLegend` | 툴팁·요약과 기간 합계·큰 메트릭 그래프의 시리즈별 표 |
| `Sparkline` | 두 모양이다. `trend`는 서버 개요 지표 카드의 64px 6시간 추세다: 시각 위치를 지키고, 끊긴 구간을 잇지 않으며, 기준을 넘은 부분만 `attn`이고 기준선(`2 3` 점선)과 이름표가 붙는다(§4.7). `values`는 축 없는 32px 추세선, 회색 실선(`tierStyle(2)`)에 채움 없음(§1.6)(표 칸의 추이: Endpoint, 컨테이너의 CPU·메모리는 더 작은 `small`이고 한도에 가까우면 `attention`이 `attn`으로 바꾼다). 장식이라 `aria-hidden`이다. `values`는 행마다 하나씩 200개까지 놓이므로 recharts가 아니라 SVG 선 하나로 그린다. `values`는 시각을 모르므로 시간 위치가 중요한 자리에는 쓰지 않는다. 앞뒤가 빈 값은 짧은 수평선 + 점, 마지막 값은 점이다(`lineDot`, 2026-12-19: 값이 하나면 2px 점 하나라 보이지 않았다). 표 칸의 막대 추이 `TrendCells`는 바닥선을 깐다(막대 하나가 3px 조각으로 떠 있었다) |

**룩 (Grafana풍 2026-07-10 확정, 2026-09-24 개정)**
- `monotoneX` 라인(굵기는 §1.6), 둥근 캡, dot 없음. monotoneX는 모든 표본점을 정확히 지나고 점 사이에서 튀어나가지 않는다. 2026-09-24에 잠깐 직선(`linear`)으로 바꿨다가 되돌렸다 — 30분 간격처럼 성긴 표본에서 각진 꺾은선이 되어 *"초등학생이 그린 것 같다"*는 피드백을 받았다
- 라인 아래 채움은 **위 26% → 바닥 0% 그라데이션**(`areaGradient`), 그래프의 첫 선에만 둔다(2027-01-01). 채움이 겹치면 탁해지므로 둘째 선부터는 채우지 않는다
- **주인공 선의 번짐** (2026-12-22, 유리 효과·색 번짐 금지의 유일한 예외). 조건을 모두 갖출 때만 그린다: 그 화면의 주인공 차트의 주인공 선이다 · 어두운 테마다(밝은 테마에서는 번짐이 얼룩이 된다) · 실선이다(파선·스파크라인·표 칸 추이에는 없다) · 선이 상태색으로 바뀐 구간이 아니다. 모양은 같은 경로를 4px 굵기, 불투명도 45%, `feGaussianBlur stdDeviation 7`로 선 아래에 한 번 더 그린다. 카드 밖으로 번지지 않게 플롯 안에서 자른다. `prefers-reduced-transparency`·강제 색상 모드에서는 그리지 않는다. 구현은 `<HeroGlow id dataKey />`(`charts/HeroGlow.tsx`)다: 주인공 `<Line>` 바로 앞에 두면 필터 영역을 플롯(`usePlotArea`)으로 잡은 흐린 선을 그리고, 테마·접근성 조건은 `index.css`의 `chart-hero-glow` 유틸리티가 맡는다
- 주인공 차트의 첫 선은 2px, 나머지는 1.5px이다(§1.6)
- 수평 실선 그리드만 (`vertical: false`, opacity 0.55)
- 눈금은 `0.75rem`(12px, 브라우저 글자 크기 설정을 따른다) medium + `tabular-nums`, 축선·틱선 없음
- **애니메이션 없음** (`isAnimationActive: false`)
- activeDot = r4 + **표면색** 테두리 2px (흰색 고정은 다크 카드에서 번쩍인다)

**데이터를 정직하게 그리는 규칙 (2026-09-24)**
- **X축은 숫자 시간축이다.** 문자열 라벨(카테고리) 축은 행을 균등 간격으로 늘어놓아 수집이 끊긴 두 시간을 한 시간 반과 같은 폭으로 그렸다. 도메인은 데이터 범위가 아니라 **조회한 창**이다 — 1시간치만 있으면 6시간 창의 나머지는 비어 보여야 한다
- **공백은 선을 끊고 음영으로 표시한다** (`splitGaps` → `connectNulls: false` + `rangeAreas`). 여러 시리즈의 타임스탬프가 조금씩 어긋나는 OTel 메트릭은 시리즈마다 자기 표본만 잇고(`Line`의 `data`) 공백 가운데에 빈 행을 넣어 끊는다(2026-12-18, 전에는 공백 위로 선을 이었다)
- **건수 차트의 빈 버킷은 0이다** (`fillBuckets`) — 서버는 데이터가 있는 버킷만 준다. 반대로 응답 시간·오류율처럼 건수가 0이면 값이 없는 지표는 null로 비운다
- **업타임 응답 시간은 성공한 체크의 평균이다.** 실패한 체크의 대기 시간을 응답 시간이나 0ms로 그리지 않는다. 실패 횟수와 장애 구간은 응답 선과 함께 구분해 표시한다. 백엔드 버킷 평균도 성공한 체크만 집계한다
- **겹친 표시에는 표시 위에 이름표를 단다** (2026-12-18 데스크톱 점검 P, 소유자 결정. 2026-12-05의 "라벨 없음, 범례로"를 뒤집었다). 기준선·알림 규칙선·장애 띠·실패한 체크·배포선·지난주 선·수집 공백은 범례 칩이나 머리 둘째 줄 견본 없이 표시 바로 위에 이름을 단다: 이름이 머리에만 있으면 눈이 머리 줄과 그림 사이를 오가야 했고, 1px 선은 격자와 구분되지 않았다. 이름표는 `type-label-sm`(12/500) 높이 20px 칸이고 글자색은 표시의 뜻과 같다(심각 `crit-text`, 경고·확인 필요 `attn-text`, 나머지 `text-muted`). 바탕은 카드색이라 격자·선을 가리고, 띠 안의 이름표만 바탕 없이 띠 색이 비친다. 그래서 기준선이나 데이터 선이 글자를 지나가면 띠 안에서 선을 피하는 첫 자리로 내린다(피할 자리가 없으면 맨 위). 그리는 쪽은 하나다: 플롯 위 HTML 층 `ChartAnnotations`(플롯 안), 플롯 위 줄 `ChartSpanRow`(막대가 플롯 맨 위까지 차는 요청 추이), 자리 계산 `placeLabels`(`chartLabels.ts`). 인프라·업타임 응답 시간·요청 추이·메트릭이 모두 이것을 쓴다
  - **자리 규칙(충돌 회피)**: 가로선 이름표의 기본 자리는 **선 오른쪽 끝 위**다. 곡선·쌓은 막대(막대 폭까지)·다른 가로선·이미 놓인 이름표를 덮으면 선 아래 → 왼쪽 끝 위·아래 → 가운데 쪽(1/2, 1/4, 3/4) 순으로 옮긴다. 모두 무언가를 덮으면 이름표 > 곡선 > 다른 선 순으로 무거운 것을 피한 자리다. 곡선의 마지막 20%(가장 최근 구간)를 덮는 자리는 곡선을 덮는 무게가 한 번 더 붙는다(2026-12-20): 지금 값이 가려지는 것이 지난 구간보다 해롭다. 맨 위 이름표는 플롯 위 여백까지 올라갈 수 있다(100% 축의 80% 선). 그래서 70%·80% 두 선이 가까워도 80%는 선 위, 70%는 선 아래로 갈라진다. Recharts `label`(SVG 글자)은 쓰지 않는다: 자리를 고를 수 없어 곡선이 글자를 덮었다
  - **선 끝 이름표**: 지난주 점선과 여러 시리즈 차트의 선(인프라 네트워크의 `수신`·`송신`, 메트릭 격자의 다중 시리즈)은 선 끝 위에 이름을 단다. 덮으면 끝 아래 → 시작 위·아래 → 한 칸씩 더 위이고, 그 자리가 모두 곡선이나 막대를 덮으면 세 줄 안에서 덮지 않는 자리를 위아래로 찾는다. 이름표가 여럿이면 덮지 않는 줄부터 나눠 갖는다. 이름이 붙으므로 시리즈 범례 칩을 두지 않는다. 여러 시리즈의 이름표는 **선 모양 견본 + 이름 + 끝 값**이다(`— 수신 3.20`, 2026-12-20, `EndLabel.swatch`): 견본은 그 선의 색·파선을 그린 12px이고, 끝 값은 선 끝이 곧 지금 값이라 붙인다(단위는 제목 옆에 한 번. 끝 점이 구간의 평균인 긴 기간에는 붙이지 않는다). 긴 기간의 `최대`와 `평균`은 오른쪽 끝에 모아 `최대`는 선 위, `평균`은 선 아래에 두고(`EndLabel.side`), 기준선의 이름표가 겹치면 기준선 쪽이 왼쪽 끝으로 간다. **자기 선 끝보다 다른 선에 더 가까운 자리는 버린다**: 이름표의 세로 가운데가 다른 선에 더 가까우면 그 선의 이름으로 읽힌다. 그런 자리밖에 없을 때는 이름표가 서로 겹치지 않는 자리를 고른다. 이름표를 위아래로 옮길 때 끝값이 큰 쪽을 위에 두고 2px 이상 띄운다. 놓을 자리가 모자라면 우선순위가 낮은 시리즈의 이름표는 `그 밖 N개`에 합친다. 인프라 탭 2×2의 네트워크는 머리 오른쪽에도 지금 값(`ChartStats` `현재 · 수신 3.20 · 송신 1.40 MB/s`)을 둔다
  - **시각 이름표**: 띠는 띠 위쪽 안(`장애 22:18~`, 끝난 장애는 `장애 22:18–22:24`). 띠가 이름표보다 좁으면 띠 바깥 양쪽 중 곡선을 덜 덮는 쪽에 카드 바탕을 깔고 놓는다: 경계에 걸치지 않는다(2026-12-22), 세로선은 선 꼭대기 가운데(`배포`·`재시작`, 실패한 체크 파선 묶음은 `실패 24회` 하나), 수집 공백은 공백 위쪽 안이다. 수집 공백 이름표는 창의 15%를 넘는 가장 넓은 공백 하나에만 달고, 끝난 공백은 `17:19~19:20 수집 기록 없음`, 창 시작부터면 `19:20까지 수집 기록 없음`, 지금까지면 `17:19부터 수집 기록 없음`이다(`17:19부터`만 쓰면 지금까지 끊긴 것처럼 읽혔다). 띠와 공백 안의 이름표는 바탕이 없으므로 기준선이 글자를 지나가면 그 선 아래로 내린다. 공백에서는 선도 끊는다
  - 장애 띠는 `incident-band`(라이트 14%, 다크 18%)다. 8%·10%일 때 다크에서 거의 보이지 않았다
- **이중축 금지.** 요청 수 + 오류율(0–100% 고정 오른쪽 축)에서 오류율 5% 스파이크가 바닥에 깔려 보이지 않았다. 단위가 다른 지표를 한 카드에 둘 때는 둘 중 하나다:
  - ~~**지표 타일 + 차트 1개**~~ (요청 추이, 2026-09-25~2026-12-12. 지연 추이가 타일을 눌러야 보여 2026-12-13 두 단 + `syncId`로 바꿨다) — 카드 위 타일(`요청 수 1,530건 │ 오류율 0.5% │ 응답 시간 p95 121ms`)을 누르면 아래 차트가 그 지표로 바뀐다. 타일은 `aria-pressed` 버튼 그룹(`SegmentedControl`과 같은 이유로 ARIA 탭이 아니다), 선택은 `border-accent` + 안쪽 1px 외곽선(`outline -outline-offset-2 outline-accent`, 그림자 링과 달리 강제 색상에서도 남는다). 타일은 `flex-col`이라 보조 줄이 없는 타일의 숫자가 내려앉지 않는다. 툴팁은 어느 지표를 그리든 그 버킷의 모든 값을 보여준다(행마다 `unit`). 요청 수 막대는 오류를 빨간색으로 쌓아 기본 화면에서 요청량과 오류가 함께 보인다. 차트 높이는 지표를 바꿔도 같다. 세 패널을 위아래로 쌓은 이전 방식은 *"보기 어렵다"*는 피드백으로 바꿨다
  - **패널 분리 + `SharedTimeCursor`** — 여러 지표를 동시에 봐야 하는 자리(인프라 추세 4종, 메트릭 탐색 격자)
- **나란한 차트는 크로스헤어를 공유한다** (`SharedTimeCursor`, 요청 추이는 `syncId`). 툴팁 상자는 마우스가 있는 차트에만 띄운다
- **시간축 선 그래프의 한 시점을 누르면 시각이 고정된다** (2027-01-03, `MomentPlot`). 커서, 방향키, 누르기, 고정, 값 상자, 낭독 줄을 이 틀이 맡고 그림만 `children`으로 넣는다. 새 그래프에 따로 만들지 않는다.
  - 상자(`MomentBox`)에는 시각, 값, 그 시각의 데이터로 가는 링크, 닫기가 있다. 누른 그래프의 선은 `accent` 2px이고, 같은 `SharedTimeCursor` 안의 그래프는 모두 그 시각의 선과 값을 보인다. 안내 문구는 마우스가 있는 그래프에만 둔다.
  - 링크의 범위는 앞뒤 5분이고 점 하나가 나타내는 시간이 더 길면 그만큼이며 지금을 넘지 않는다(`momentRange`). 대상이 보내지 않는 데이터의 링크는 두지 않고, 하나도 없으면 값만 고정한다. 수집 기록이 없는 시각도 고정된다.
  - 닫기, Esc, 상자 밖 누르기로 풀린다. 키보드는 방향키로 고른 시점에서 Enter이고 첫 링크로 포커스가 간다. 누르기는 recharts의 그림이 아니라 감싼 상자가 받는다(`QUIET_PLOT`): 다시 그리며 선의 요소가 바뀌면 click이 생기지 않는다.
  - 좁거나 낮아 상자가 선을 가리는 그래프(DB)는 `below`로 상자를 그림 아래에 둔다. 주소의 기간을 쓰지 않는 개요의 그래프는 `zoom={false}`다.
  - 요청 추이와 로그 발생량은 예외다. 누르면 그 구간의 목록으로 좁혀진다.

  | 그래프 | 링크(`momentTarget.ts`, `useIncidentMoment.ts`) |
  | --- | --- |
  | 서버의 인프라 | 그 서버의 로그와 API 요청. Docker 서버는 컨테이너도(CPU와 메모리는 그 값이 높은 순서) |
  | 컨테이너의 인프라와 메트릭, 앱의 메트릭 | 그 컨테이너나 앱의 로그와 API 요청 |
  | DB | 그 서버의 로그와 API 요청. 컨테이너로 실행하는 DB의 로그는 그 컨테이너의 것 |
  | 모니터의 체크 응답 시간, 개요의 큰 그래프 | 그 기간의 가장 최근 장애가 장애 전후 비교에서 잇는 앱이나 컨테이너. 없으면 서버 |
  | 장애 화면 | 그 장애의 대상 |

- **지연 백분위도 같은 순서다**: p95가 첫 선, p50이 둘째 선이고 지난주 p95는 짧은 점선이다. 업타임 응답 시간은 평균이 첫 선이고 p95가 둘째 선이다(§1.6). 선 끝 이름표·툴팁·시리즈별 표의 견본이 같은 선 모양을 그린다.
- **지난주 같은 시간은 회색 점선이다** (`tierLine("past")`, `2 3`, 요청 추이 2026-09-30) — 지금 그리는 지표의 7일 전 값(지연은 p95)을 겹친다. 알림을 넘지 않고 서서히 나빠진 것을 드러내는 선이다. 선 끝 이름표 `지난주`(두 단 각각, 막대를 덮지 않는 자리), 툴팁에 한 줄. 7일 전 데이터가 없으면 선도 이름표도 없다
- **배포는 세로 실선이다** (`DEPLOY_COLOR` = `text-muted` 1.5px, 2026-12-22 `deploy-marker` 토큰 삭제, 요청 추이 2026-09-30) — "배포 전이냐 후냐"를 한눈에 가르는 선. 무엇이 바뀌었는지는 그 버킷 툴팁의 `footer`가 말한다(`17:47 api · 배포 api:1.4.1 → api:1.4.2`, 이미지가 같으면 `재시작 api:1.4.2`) — 선이 가늘어 따로 hover할 수 없다. 이름은 플롯 위 줄의 선 꼭대기 이름표 `배포`·`재시작`이다(라벨 없이 범례 칩만 있을 때 고른 구간이나 커서처럼 보였다). Docker 서비스만 — Direct 서비스는 배포를 알 수 없다
- ~~**기준선의 이름은 그림 밖, 카드 머리 둘째 줄이다**~~ (`thresholdKey`, 2026-12-05~2026-12-17) → 위 "겹친 표시에는 표시 위에 이름표". 이름표는 상태 기준 `확인 필요 70%`, 알림 규칙 `경고 알림 > 80%`(`ruleLabels`)다. 알림 규칙 이름표는 심각도가 있으면 글자로 적는다: 선 색만으로 심각도를 가르지 않는다. 메트릭 차트도 같은 이름표다(전에는 `기준 512MB`). 머리 둘째 줄에는 코어 수·용량만 남는다
- **알림 임계값은 점선이다** (`thresholdLines`, 이름은 선 위 이름표). 색은 규칙의 심각도다: critical은 `crit`, warning은 `attn`. 경고 규칙과 70% 기준선은 같은 `attn`이지만 점선과 실선, 이름표 글자로 갈린다. 대상에 걸린 규칙만 — 전역 규칙은 어느 차트에서 왔는지 말할 수 없다. 단위가 맞는 차트에만 긋는다(인프라의 CPU·메모리·디스크 차트는 규칙과 같은 사용률 %라 긋고, 네트워크(MB/s)에는 규칙이 없다). Y 스케일에 임계값을 포함해 데이터보다 높아도 보이게 한다
- **새로고침은 이전 차트를 유지한다.** 스켈레톤은 첫 로드와 보는 대상이 바뀔 때만

**범례**
- **시리즈 1개** → 범례 없음(제목이 곧 범례). 통계는 카드 제목 줄 오른쪽 — 최근을 보면 `현재 105 · 평균 116 ms`, 지난 시간을 보면 `평균 116 · 최대 149 ms`. 평균과 최대는 서버가 준 값을 먼저 쓴다: 그린 점은 줄인 값이라 점에서 구하면 어긋난다
- **시리즈 2개 이상의 선** → 선 끝 이름표(위 "선 끝 이름표", 견본 + 이름 + 끝 값). 인프라 네트워크와 **메트릭 격자 패널**이 이것이다(2026-12-20 소유자 결정: "격자 패널은 칩이다"를 바꿨다. 6개 시리즈 칩이 220px 플롯의 35%, `시리즈 선택하기`까지 54%였고, 두 선이 겹치는 카드도 칩이라 겹친 시리즈는 직접 이름표라는 결정과 어긋났다). 격자 패널의 시리즈가 넷 이상이면 가장 나쁜(기준이 없으면 가장 큰) 셋만 §1.6의 순서(첫 선, 1단, 2단)와 이름표로 그리고, 나머지는 `tickColor` 1px 선 묶음에 이름표 `그 밖 N개` 하나다(N은 그리지 않은 시리즈까지 센다). 격자에는 칩도 `시리즈 선택하기` 버튼도 없다: 시리즈별 값과 시리즈 고르기는 펼친 그래프가 맡는다. 겹친 표시(지난주·배포·장애·기준선)는 범례에 넣지 않는다(위 "겹친 표시에는 이름표"). 시리즈별 통계 표(`ChartStatsLegend`)는 큰 메트릭 그래프에서 시리즈가 2개 이상일 때만 — 차트 아래 왼쪽에 붙는 좁은 표로. 카드 폭 전체로 펼친 표는 숫자가 시리즈 이름에서 멀어져 읽히지 않았다
- 차트 아래에 설명 문장을 붙이지 않는다 — 말해야 할 사실(실패 횟수)은 제목 줄로 올린다
- **쌓은 막대(로그 발생량)** → 오른쪽 칸의 기간 합계 줄(`ChartStats period="6시간 합계"`, 2026-12-20): `6시간 합계  ■ error 9  □ warn 6  ▤ info 35`. 항목마다 이름 앞에 막대와 같은 레벨 견본(`mark`, `LevelBlock`)을 두고 이름은 `type-caption text-muted`, 값은 `type-label tabular-nums`다. 테두리·바탕 있는 알약 칩은 바로 위 레벨 필터와 같은 낱말이라 눌리는 것처럼 보였지만 반응하지 않았다. 10px 막대 칸마다 이름표를 달 수 없어 견본 있는 범례는 남긴다. 레벨 떼어 보기는 위 레벨 필터가 한다. 요청 추이의 `최근 6시간` 줄과 같은 문법이다
- recharts `<Legend>` **사용 금지**

**메트릭 탐색 (`MetricsOverview`, 2026-09-26, 2027-01-02 한 모양으로 통일)** — 한 차트를 보려고 눈이 여섯 곳을 오간다는 피드백(*"정보가 너무 흩어져 있다"*)에서 시작했다. 서버의 메트릭 탭, 거기서 대상을 하나로 좁힌 보기, 앱 페이지, 컨테이너 페이지가 모두 같은 화면이다(소유자 결정: 어떤 서버만 카드 격자라 *"왜 UI가 다르냐"*고 물었다).
- **서버의 메트릭 탭은 전체로 시작하고, 문제가 있는 대상이 맨 위에 크다** (2027-01-02 소유자 결정, `MetricsOverview`). 범위 줄(`ScopeBar`: 대상 선택기 · 기간 · 연결 버튼) 아래에 메트릭을 연결한 앱과 그 서버의 모든 컨테이너를 그린다. 선택기에서 하나로 좁히면 주소에 `?app=` 또는 `?container=`가 남고, 대상을 바꾸면 `?range=`만 남는다.
  - **대상이 하나뿐이면 문제가 없어도 큰 패널 하나다.** 하나로 좁힌 보기, 앱·컨테이너 페이지, 메트릭이 있는 대상이 하나뿐인 서버가 그렇다. 앱·컨테이너 페이지의 패널에는 이름, 지금 상태, `로그 보기`를 쓰지 않는다: 머리말과 탭이 이미 말한다. 메트릭만의 일(`수신 끊김`)과 그 기간의 일(`재시작 4회`, `이 기간에 장애 1건`)만 적는다. 적을 것이 없으면 머리 줄을 두지 않고 `알림 규칙 추가`는 큰 그래프의 제목 줄 오른쪽 끝(`필터` 옆)에 둔다(2027-01-03). 검색해도 패널이다.
  - **큰 패널**(`surface-card`)은 컨테이너 장애 → 알림 기준 초과 → 메모리 한도 90% 이상 순서로 둘까지다. 셋째부터는 줄이지만 정상보다 위다(`arrange`). 판정은 컨테이너 탭의 함수(`containerTone`, `nearLimit`)다. 이유는 값 옆에서 한 번만 말한다(`한도 1 GB의 95%`, `기준 200건 초과`). 크게 그리는 것은 기준을 넘은 메트릭 → 한도에 가까운 메모리 → (문제가 없으면) API 응답 시간(`http.server.*duration`) → 메모리 → 첫 메트릭이고(`mainCell`), 한도선·기준선·재시작·장애 띠에 이름표를 단다. 재시작과 장애의 이름은 플롯 위 여백 줄에 둔다(`SpanLabel.above`). 나머지 메트릭이 넷 이하면 모두 오른쪽 열이고, 다섯 이상이면 오른쪽에 셋, 나머지는 패널 아래 칸이다(`sideCount`, 아래에 하나만 남지 않는다). 큰 그래프는 오른쪽 열의 아래 끝까지 늘어나고, 오른쪽 칸은 144px까지만 늘어난다. 끌어서 확대는 큰 그래프에서만 된다.
  - **나머지는 대상마다 한 줄**이다: 왼쪽에 이름과 상태, 오른쪽에 칸(이름, 값, 작은 그래프). 카드 틀 없이 구분선만 둔다. 칸 순서는 CPU → 메모리 → 고정한 메트릭 → `orderMetrics`이고, 기준을 넘어도 순서를 바꾸지 않는다. 고정한 메트릭은 제목 옆에 핀을 둔다(대상마다 4개까지, 브라우저에 저장). 열 수는 메트릭이 가장 많은 대상에 맞춰 모든 줄이 같다(2~5열, 넘치면 다음 줄). 칸 전체가 그 메트릭을 펼치는 버튼이다. 오른쪽 위 옅은 글자는 눈금의 최댓값이고, 커서가 있으면 그 시각의 값이다.
  - **맨 위에 개수를 되풀이하지 않는다.** 알림 기준 조회 실패, 보관 기간, 시리즈 한도처럼 말할 것이 있을 때만 줄을 둔다. 검색창은 메트릭이 30개를 넘을 때만 있다.
  - **지난 기간은 지금 상태로 판단하지 않는다.** 그 기간에 장애가 있었거나 기준·한도에 닿은 대상이 패널이고(`이 기간에 장애 1건`), 값은 평균(문제가 된 값은 최대)이며 줄에 상태를 쓰지 않는다.
  - **컨테이너마다 따로 묻지 않는다**: CPU·메모리(`getContainerUsage`), 재시작, 지난 장애는 서버에 한 번씩이고, 큰 그래프의 사용량만 패널마다 한 번 더 읽는다. 어느 대상이 패널이 될지 알기 전에는 뼈대이고, 기간을 바꾸는 동안에는 이전 그림을 흐리게 남긴다. 그린 다음에 순서를 바꾸지 않는다.
  - 보드 폭 64rem 미만이면 패널의 오른쪽 칸은 큰 그래프 아래로, 줄의 이름은 칸 위로 간다.
- **판정은 보드가 한 번 계산한다** (`useMetricBoardData`가 대상별 health와 원본 표본을 읽고, `metricStatus`: 2 초과, 1 복구, 0 이내·기준 미설정, -1 보류). 순서와 그래프가 같은 판정을 읽고, 실제 알림 규칙의 기준만 그린다. 알림 기준을 불러오지 못했으면 `알림 기준을 불러오지 못했습니다`와 `다시 시도`이고, 이전 기준이 있으면 그것으로 판정하고 `최신 알림 기준을 불러오지 못했습니다`를 보인다. 메트릭 상태의 갱신이 실패하면 이전 값을 남기고 `최신 메트릭 상태를 불러오지 못했습니다`를 보인다. 기준 미설정은 펼친 그래프의 정보에만 적는다.
- **메트릭의 순서** (`orderMetrics`): 고정한 메트릭 → 분류(`요청과 응답`·`작업과 메시지`·`런타임과 리소스`·`사용자 정의 메트릭`, `metricGroup`) → 신호 역할(`metricRole`: 처리량 sum → 오류 → 처리 시간 histogram·duration → 대기열 pending·waiting·active → 그 밖) → 이름. 이름순이면 두 worker의 `대기 중인 메시지`가 다른 칸에 놓여 세로로 견줄 수 없었다. 분류 머리는 따로 그리지 않고, 모든 메트릭을 그린다.
- **메트릭 탭도 본문 틀을 넓히지 않는다.** 배치는 화면이 아니라 보드 폭(`[data-metrics-board]`의 컨테이너 쿼리)을 따른다. 모든 그래프는 같은 시각의 커서와 값을 함께 보인다(`SharedTimeCursor`). 키보드는 큰 그래프마다 Tab 한 번(`useChartKeyboard`)이고, 좌우 방향키·Home·End로 고른 시점은 세로선과 `aria-live` 값 줄로 읽는다.
- **누르면 그 자리에서 커진다** (2027-01-02 소유자 결정. 대화 상자는 보드를 가렸고 한도·재시작·장애 구간이 없었다). 큰 그래프는 `BigMetric` 하나다: 패널과 펼친 줄이 함께 쓴다.
  - 패널에서는 누른 메트릭이 큰 그래프 자리로 오고 크던 메트릭은 칸으로 돌아간다. 칸의 순서는 그대로다. 정상인 대상의 줄은 같은 패널로 펼쳐지고 오른쪽 위에 `접기`가 있다. 펼친 메트릭은 화면에 하나다.
  - 처음부터 보이는 것은 수치, 그래프, 시리즈가 둘 이상일 때의 시리즈별 표, 분포의 p50·p95·p99와 값이 큰 트레이스다. 조회 조건은 `필터`, 이름·설명·기준·측정과 수신 시각·수집 정보는 정보 버튼을 눌러야 열리고 한 번에 하나다. 고정은 제목 옆 아이콘이다. 표가 선의 이름을 적으므로 선 끝 이름표는 없다.
  - 누르면 이미 받은 선으로 바로 그리고, 촘촘한 표본과 분포는 온 뒤 자리 이동 없이 채운다. 펼치지 않은 그래프는 더 읽지 않는다.
  - 누른 대상은 화면의 같은 높이에 남고, 펼친 틀이 화면 밖이면 보일 만큼만 스크롤한다. 표와 분포가 늦게 와 길어지면 다시 맞추되, 사용자가 스크롤하거나 무엇을 누른 뒤에는 움직이지 않는다. 포커스는 펼친 그래프로 가고 접으면 누른 칸으로 돌아온다(`useOpenedPlace`).
  - 주소는 `metric`·`metricType`·`metricUnit`(서버의 메트릭 탭은 `metricTarget`도. 대상이 하나면 없어도 된다)이라 링크로 바로 열린다. 처음 펼칠 때만 기록을 쌓고 그 뒤로는 바꾼다: 몇 번을 바꿔 눌러도 뒤로 가기 한 번이면 접힌다(router state `metricOpened`).
- **메트릭의 제목은 표시 이름이다** (`metricTitle`, 2026-12-19) — 흔한 OTel 지표(`process.*`·`container.*`·`system.*`·`jvm.*`·`go.*`·`http.*`·`db.*`·`messaging.*`)와 데모 지표는 사전(`metricPresentation.ts`의 `TITLES`)의 한국어 이름이고, 사전에 없는 이름은 마디를 띄어 쓴다(`app.orders.created_total` → `App orders created total`). 번역했든 못 했든 제목은 같은 `type-card-title`이다 — 원래 이름을 mono 13px로 두면 한 격자에 제목 크기가 둘이었다. 원래 이름은 펼친 그래프의 정보에만 둔다.
- **대표 수치는 메트릭 종류에 맞는 집계다** (`metricHead`, 2026-12-20). 시리즈가 하나면 그 최신 값이다. 여럿이면 **sum(처리량·처리 중인 수)은 그린 모든 시리즈의 최신 값 합**, **그 밖(지연·대기열·사용률)은 가장 나쁜 시리즈**이고 값 옆에 그 시리즈의 이름을 쓴다. 가장 나쁜 쪽은 규칙 방향을 아는 `worstOf`(`metricStatus.ts`)가 고르고, 기준을 넘은 메트릭은 판정이 고른 시리즈(`worstLatest`, 기준에서 가장 멀리 벗어난 것)를 따른다. 종류(`p95`·`평균`·`합계`)는 제목 옆에 둔다. 기준을 넘은 수치는 상태와 같은 `attn-text`다(§2.2 숫자 색은 상태가 있을 때만).
- **기준 초과는 장애의 빨간 네모가 아니라 확인 필요(`▲`, `attn`)다** (2026-12-20). 서버 머리말·탭·개요 원인과 같은 말이다(§5.1·§5.4). 그래프 안 규칙선과 이름표 색은 그대로 규칙의 심각도다: 선은 규칙을, 모양은 대상의 상태를 말한다.
- **값은 표시 단위로 먼저 환산한다** (`metricDisplayUnit`). OTel은 s·By로 보낸다 — 그대로면 `0.05s`와 `95.4MB · 190.7MB` 눈금(10진 nice tick을 2진으로 찍음)이 된다. 환산 후 눈금·통계·툴팁·임계값이 모두 같은 단위이고, 단위는 제목 옆 캡션에만 쓴다(`gauge, MB`). 바이트는 1024로 나누고 `KB`·`MB`·`GB`로 쓴다(2027-01-02, 컨테이너·인프라 화면과 같다). 눈금도 1024 단위로 나눈다(`512 MB`, `1 GB`, `byteTicks`). 컨테이너 CPU(`container.cpu.usage`)는 서버 전체 대비 비율이고(`1.9%`), 기준선 이름표에는 규칙에 적은 코어 수도 붙인다(`기준 8% · 0.64코어`). 코어 수를 모르면 코어 그대로다. `1`(무차원)은 값이 0~1이면 비율이라 ×100 해 `%`로 쓰고(`process.cpu.utilization` 0.39 → `39%`, 기준 `90%`), 1을 넘으면 단위 없이 쓴다. `{message}`·`{request}` 같은 UCUM 주석은 센 개수라 한국어 세는 말로 바꾼다: 일어난 일(요청·메시지·작업·명령)은 `건`, 놓여 있는 것(연결·스레드)은 `개`, CPU 코어 수(`{cpu}`)는 `코어`(`2.7코어`)(2026-12-18, 이전에는 비워 초과 이름표가 `20:13 260`처럼 숫자만 남았다)
- **버킷이 있는 histogram 선은 표본마다의 p95다** (2026-12-20, 전에는 수신 평균이었다: 앱 메트릭 탭의 `응답 시간 83.61 ms 평균`이 같은 앱 API 요청 탭의 p95 1,032 ms를 숨겼다). 표본 조회가 버킷(`bucketBounds`·`bucketCounts`)을 함께 돌려주고 `histogramP95`(`metricSeries.ts`)가 백엔드 `bucketQuantile`과 같은 버킷 안 보간으로 계산한다. 누적(temporality 2)은 같은 스트림의 앞 표본을 뺀 구간 분포이고, 앞 표본이 없거나 재시작이면 선을 끊는다. 종류 표기는 `p95`다. 모든 표본에 버킷이 없으면(지수 histogram·summary) 지금처럼 수신 평균이고 캡션 `평균`이다. **p95 선에는 알림 규칙선을 긋지 않는다**: 메트릭 규칙은 수신 평균으로 판정하므로(`otlp_ingest.go`), p95 선이 기준선을 넘어도 초과가 아닌 화면이 된다(초당 증가량 선과 같은 이유). 판정과 `기준 초과` 상태는 그대로 보인다. 기간 전체의 p50·p95·p99는 펼친 그래프 아래 한 줄이고, 값이 큰 트레이스(exemplar) 버튼도 같은 줄에 묶는다. 알림 기준을 넘은 분포를 크게 그릴 때는 판정에 쓴 수신 평균과 기준선을 그린다
- **메트릭 패널의 머리는 다른 직접 연결 패널(로그·API 요청·인프라)과 같다** — 2026-11-04에는 API Key·그룹·수집 데이터를 펼친 속성 목록이었다("연결 관리" 접힘은 메뉴마다 헤더가 달라 보인다는 피드백으로 없앴다). 2026-11-18부터는 서버의 메트릭 탭 안이라 §4.1 "서버 탭 안의 패널"을 따른다: 앱 이름 h2와 조작 한 줄, 상태 줄, 접힌 `연결 정보`. 상태는 서버 탭이 넘긴 상태다(§4.1 서버 탭 안의 패널, §5.4). 본문 수집 현황 줄은 `N개 지표`만 남긴다. 한 번도 받지 않은 앱은 `메트릭 수신 대기` + 내보내기 주기 안내 + `설정 다시 받기`(키 재발급)다(2026-11-12). 앱 페이지의 로그 탭도 같은 모양(`AwaitingData`)이다: 아무것도 받은 적 없는 앱이 조건 없이 비면 `이 기간에 받은 로그가 없습니다` 대신 `로그 수신 대기`와 `앱을 다시 시작한 뒤 로그를 남기면 바로 들어옵니다. 연결 설정이 없다면 API Key를 재발급해 새 설정을 받으세요.`다. 읽기 전용 계정에게는 `설정 다시 받기`가 없다.
- **조회 조건과 조회 창** — `range`, 대상 `app`·`container`, 메트릭 검색 `metricSearch`, 펼친 `metric`을 URL로 복원한다. 모든 차트와 분포는 같은 `from`·`to`를 쓰며, 기간 변경·새로고침 때 창을 다시 잡는다. 검색·펼치고 접기·개별 재시도는 창을 바꾸지 않는다. 새로고침 중에는 이전 차트와 그 조회 구간을 유지한다.
- **attribute의 전체 이름을 보존한다** — `http.method`와 `rpc.method`를 모두 `method`로 줄이지 않는다. 표시 이름은 전체 key와 JSON 형식의 값이며, 시리즈 식별자는 key 순서와 관계없는 attribute 조합이다. 차트 data key는 별도로 둔다. 큰 그래프의 시리즈별 표는 좁은 화면에서 표 안에서만 가로 스크롤한다.
- **탐색 조건은 `필터` 안에 있다** — 제목 줄의 `필터 (N)`를 누르면 수치 아래에 한 줄로 열린다: `원본 값 / 초당 증가량` 전환(계산 기준은 옆 정보 아이콘의 툴팁), `Attribute 필터 (N)`·`시리즈 선택 (6/8)` 버튼, 적용한 필터 칩, 초기화. 필터 입력과 시리즈 목록은 버튼을 누르면 그 줄 아래로 펼친다(기본 접힘, 한 번에 하나). 차트 앞의 별도 카드(약 210px)는 1440×900에서 차트를 첫 화면 밖으로 밀었고 조건과 결과가 떨어져 있었다(2026-11-12). 값 타입을 보존한 완전 일치 필터(최대 8개)와 최대 6개 시리즈 선택을 차트·분포에 함께 적용한다. resource·instrumentation scope가 다른 새 수신 스트림은 같은 attribute라도 분리하고 인스턴스·scope 및 스트림 식별자를 라벨에 표시한다. `metricAttributes`, `metricSeries`, `metricMode`를 URL로 복원한다. 조건을 바꿀 때는 이전 차트를 새 조건의 결과처럼 표시하지 않는다.
- **상태 판정의 근거** (2026-11-04) — **현재 초과는 서버의 health API(`otel-metrics/health`)가 전체 메트릭의 최신 시리즈를 검사한 결과다**(2026-11-06) — 그려진 패널만 집계하면 그리지 않은 지표의 문제가 빠진다. 상태는 `기준 초과`(최근 5분 측정값의 원값이 대상 규칙을 넘음, 알림 발화와는 다르다 — 쿨다운·dedup이 있다), `타입·단위 충돌`, 수신 상태(`수신 끊김`·`측정 시각이 오래됨`·`측정 시각이 미래`·`수신 기록 없음`)다. **수신은 서버 도착 시각(`receivedAt`), 측정은 OTLP 시각이다** — 둘을 섞으면 늦게 도착한 오래된 측정값이 '방금 수신'처럼 보인다. 이 기록 이전의 행은 수신 시각을 추정하지 않고 `수신 기록 없음`으로 둔다. 같은 이름에 타입·단위가 여러 개면 보드 위에서 하나를 고르게 한다(`?metric=`과 함께 타입·단위를 URL에 남긴다).
- **끊긴 지표는 어디서나 `수신 끊김`이다** (2026-12-18) — 마지막 수신이 5분(`STOPPED_MS`)보다 오래된 지표는 카드의 상태 자리에 `수신 끊김`(확인 필요 모양)과 `마지막 수신 22:16`을 보인다(기준 초과는 그대로 둔다). 대상 머리의 수집 상태도 가장 최근 수신만 보지 않고, 일부가 끊겼으면 `메트릭 1개 수신 끊김`이다. 보드 맨 위 상태 한 줄에 `수신 끊김 1개`이 붙는다. 이전에는 카드가 회색 `마지막 수신`만 보였는데 머리는 `수집 중`이었다. 복구는 기준 이내와 다른 모양이다(§5.1 `recovered`).
- **탭에 설명 문구를 늘 붙여 두지 않는다** (2026-12-10, 소유자 결정). 고정 한도(`MAX_PINS`, 4개)는 한도가 찼을 때 꺼진 고정 버튼(`aria-disabled`)의 툴팁 `메트릭은 4개까지 고정할 수 있습니다`가 말한다. 검색 칸 옆의 `자주 보는 지표를 최대 4개 고정할 수 있습니다.`, `확인 필요` 목록의 `전체 지표 기준`·`최근 5분 원값 임계값과 수신 상태로 판단`, 다중 시리즈 패널의 `최신 값은 범례에서 확인`은 지웠다. 판정 기준은 위 항목과 상태 단어가 말한다.
- **초당 증가량** — sum은 어디서나 초당 증가량이 기본이다(누적 카운터는 오르기만 해서 원값 선이 정보를 주지 않는다). 계산할 수 없는 sum(UpDownCounter, 시작 시각 없음)은 원값으로 돌아간다. `필터`에서 원본 값과 전환하며, 고른 값은 `metricMode`로 URL에 남는다. monotonic·temporality·시작 시각이 확인된 포인트만 계산하며, 누락·재시작·겹침은 공백이다. 값의 단위에는 `/s`를 붙이고 원값 임계선을 그리지 않는다. gauge·histogram에 증가율을 적용하지 않는다.
- **조회 한도** — 시리즈 목록 200개, 차트의 포인트는 플롯이 그릴 칸 수(격자 360, 펼친 그래프 1,440)에 맞춰 서버가 줄인다(칸마다 최소·최대, 누적 값은 마지막 값, 합쳐서 최대 20,000개), 분포 포인트 50,000개. 한도 초과를 응답으로 구분해 표시한다. 분포 한도를 넘으면 부분 분포 수치를 표시하지 않는다. 기간·Attribute 필터를 좁히거나 시리즈 선택을 바꿀 수 있게 한다.

**업타임 응답 시간 (`ResponseTimeCard`, 2026-11-08)** — 모니터 상세, 장애 화면, 컨테이너 페이지의 상태 탭이 같은 선 그래프를 쓴다. 제목은 `체크 응답 시간`이다(요청 지연 `p95`와 가른다, §2.7).
- **실패 왼쪽, 지연 오른쪽** (2026-12-20, RED의 오류 → 지연 순서). 기간 안에 장애가 있으면 `체크 121회 중 실패` `13회`(장애 빨강)가 왼쪽 큰 수치이고 그 오른쪽에 `평균 응답`·`p95`다. 장애가 없으면 `평균 응답`·`p95` 줄 바로 아래(4px)에 `체크 721회 중 실패 13회`가 붙는다(장애 밖 실패만 있으면 `attn`). 전에는 평균이 왼쪽 큰 수치이고 실패 수는 같은 줄 오른쪽 끝(약 920px 떨어진) 작은 글자라, 장애 화면에서 가장 큰 숫자가 정상 범위를 말했다. 평균은 성공한 체크 수로 가중한다. 라벨 `선택 기간 평균`은 무엇의 평균인지 말하지 않아 `평균 응답`으로 바꿨다.
- **p95는 원시 체크에서** (2026-12-20). 서버(`GetHistoryBuckets`·`GetServiceHistoryBuckets`, 카드 전용 `…/response-history`)가 성공한 체크의 응답 시간을 nearest-rank로 낸다(기간 전체 한 값과 버킷마다). 버킷 평균에서 원시 최대값이나 p95를 추정하지 않는다. 성공한 체크가 20회 미만이면 p95는 사실상 최대값이라 서버가 주지 않는다: 수치는 숨고, 선은 버킷에 20회 이상인 범위(24시간의 20분 버킷)에서만 `chart-1` `6 3` 파선으로 그리며 선 끝에 `평균`·`p95` 이름표를 단다(1·6시간 버킷은 4~10회라 선이 없다).
- `ResponsiveContainer → ComposedChart` 안에서 축·선·커서·툴팁·장애 배경을 함께 렌더링한다. 선은 공용 `lineProps`의 `monotoneX`·1.5px·둥근 캡을 사용한다. 고립된 성공 버킷은 점으로 표시한다.
- **전체 실패·미수집 버킷은 선을 끊는다.** 성공한 0ms는 유효한 값이다. 모든 체크가 실패하면 평균은 `-`로 표시하고 성공 응답이 없다는 안내를 둔다.
- 서버가 확인한 장애 구간만 옅은 오류색 배경(`incident-band`)으로 표시한다. 장애로 이어지지 않은 실패한 체크는 플롯 전체 높이의 불투명한 `attn` 파선(`3 3`)이다. 툴팁·목록이 같은 색과 같은 이름 `실패한 체크`를 쓴다(장애 구간 안의 실패만 `crit`). 범례는 없다: 띠 위쪽 안에 `장애 22:18~`, 파선 묶음 위에 `실패 24회` 이름표가 있다(2026-12-18). 차트 아래는 조회 창(`17:15 ~ 23:15 · GMT+9`) 한 줄이다. 실패 목록은 접혀 있고(`장애 1건 · 장애 밖 실패 3회 보기`/`… 접기`) 펼치면 모두 보인다. 이름은 무엇을 셌는지 말한다(2026-12-18): 장애 구간은 건, 장애 밖의 실패는 체크 횟수다. 머리의 `체크 721회 중 실패 13회`는 장애 안의 실패까지 센 체크 수라, 목록을 `이 기간의 실패 1건`이라 부르면 같은 이름에 다른 수였다. 장애는 바로 위 장애 이력 표와 같은 내용이라 늘 펼쳐 두면 카드 안에 표가 하나 더 생겼다. 카드 안에 작은 스크롤 영역을 두지 않는다. 미수집은 장애로 추정하지 않는다.
- 조회 범위를 실제 시간축으로 유지하고 누락 버킷을 null로 채운다. Y축은 성공 평균값의 범위에 여유와 최소 표시 폭을 둬 작은 변화를 과장하지 않는다. 화면 범위 안의 알림 임계값은 점선으로 표시하며, 범위 밖의 값도 텍스트로 안내한다.
- Tab 한 번으로 차트에 진입하고 좌우 방향키로 버킷을 옮긴다. 포인터와 키보드, 고정한 시각의 상자(`MomentPlot`)에서 모두 날짜·구간·평균 응답(p95 선이 있으면 p95, 파선 견본)·체크/실패 수를 읽는다. 미수집 툴팁은 `수집 기록 없음`으로 구분한다. 카드 왼쪽에 `체크 N회 중 실패` · `평균 응답` · `p95`를 위아래로 두고 오른쪽이 차트다. 조회 기간의 날짜 줄과 장애 목록은 두지 않는다: 축, 장애 구간의 이름표(`업타임 장애 · 6분`), 툴팁의 오류 문구, 장애 이력 표가 말한다.
- 모니터 상세에는 별도 체크 기록 표를 두지 않는다. 최신 체크는 머리말의 상태 줄에서, 장기 기록은 장애 이력에서 확인한다.
- **응답 시간**의 기본은 최근 6시간이고 한 구간의 길이는 서버가 정한다(`stepSeconds`). 기간 선택(§4.16)은 응답 시간 카드 제목 줄의 오른쪽이다. 응답 시간 차트만 바꾸는 조작이라 머리말에 두지 않는다(2026-12-07, 2026-11-21부터는 머리말에 있었다). 첫 조회 실패에서도 범위 선택과 재시도를 유지하며, 자동 갱신 실패 시 마지막 차트를 유지한다.
- **장애 이력**(모니터 상세)은 본문의 맨 아래 구역이다(h2). 위의 장애 카드가 말하는 진행 중 장애는 빼고, 남은 기록이 없으면 `이번 장애 외에는 90일 동안 기록이 없습니다`다. 일시정지라 카드가 없으면 그 장애도 표에 남는다. 세 종류를 시간순으로 섞는다(점검 행은 §4.9): 장애(연속 실패가 환경설정 기준을 넘은 구간, `장애 진행 중` 오류 · `장애 복구` 정상, 지속 시간 있음)와 장애로 이어지지 않은 실패 체크(`실패한 체크` 주의, 지속 시간 `-`, `GET /services/:id/failures` — 장애 구간과 그 장애를 연 연속 실패는 서버가 뺀다). 열은 상태 · 시각 · 지속 시간 · 메시지, `전체 · 장애 구간 · 실패한 체크` 구분(`SegmentedControl`, 점검 행이 있으면 `점검`이 더해지고 제목은 `장애 이력` 대신 `이력`이다 — 점검이 장애처럼 읽혔다), 시각은 `formatTableTime`(오늘 아닌 행이 있으면 모든 행에 날짜), 10행 뒤는 `N개 더 보기`. 메시지 칸은 고정폭 글꼴과 말줄임 없이 줄을 바꾸고(`wrap-anywhere`) 원문 오류가 따로 있을 때만 힌트를 단다. 시각 칸의 툴팁은 Tab 지점이 아니다(§7 표 칸 규칙). 장애 행은 메시지가 그 장애의 화면(`/incidents/N`, §4.13)을 여는 행 링크이고(`text`), 실패한 체크와 점검 행은 갈 곳이 없어 hover 채움이 없다. 표는 `table-bleed`, 행은 `align-top`, 머리글은 `type-label-sm`이다. 90일 띠의 날짜를 누르거나 Enter로 고르면 그날 이력만 남고, 띠 아래 줄이 `11월 6일 업타임 98.20% 이력 2건 보기 선택 해제`가 된다. `이력 N건 보기`는 구분을 `전체`로 되돌리고 이 구역으로 내려가며, 그날 이력이 없으면 두지 않는다. 띠 아래의 `선택 해제`나 표 제목 옆 날짜 버튼(`12월 5일`)으로 해제하며 해제하면 포커스가 90일 띠로 돌아간다. 90일 이력을 불러오는 중과 실패는 화면 낭독기가 읽는다(`role="status"`, 실패는 `90일 이력을 불러오지 못했습니다`). 90일 띠는 Tab 한 번에 방향키·Home·End로 날을 옮기는 `role="slider"`(`aria-valuemin` 0, `aria-valuemax` 89)이고, `aria-valuetext`가 `12월 5일 업타임 99.4%`(고른 날이면 `, 선택됨`)를 읽는다. 날마다 바뀌던 `aria-live` 줄은 없앴다. hover한 날은 `outline-1 outline-text-muted`, 고른 날은 `outline-2 outline-text`다(투명도로 가르지 않는다). 날짜는 ISO가 아니라 `12월 5일`이다. 칸 사이는 `gap-px sm:gap-0.5`(320px에서 1px)다.
- 인증서 만료는 업타임 카드 오른쪽의 별도 카드(232px)다. 인증서가 없으면 업타임 카드가 한 줄을 다 쓴다(HTTPS만, `83일 남음`·`오늘 만료`·`만료됨`). 주의 기준은 켜진 인증서 알림 규칙 가운데 가장 넉넉한 일수이고(없으면 14일), 그 안이면 `text-attn-text`, 지나면 `만료됨` + `text-crit-text`다. 기준을 넘은 수치는 글자색에 더해 라벨 옆에 상태 모양(`StatusShape` 8px, 이름 `확인 필요`·`장애`)을 둔다. 색은 넘은 경우에만 싣는다(§5.3)
- **업타임 카드**(`UptimeOverview`): 왼쪽에 큰 수치 하나(`업타임 · 90일`, 보조 줄 `30일 99.98% · 24시간 99.55%`), 오른쪽에 90일 띠와 그 아래 `90일 전 | 일부 실패 1일 | 오늘`이다. 제목은 따로 없다: 수치의 라벨이 제목이다. 가운데 글은 있는 것만 ` · `로 잇는다: `기록 5일`(90일보다 짧을 때만. 오늘만 비었으면 쓰지 않는다: 첫 체크 전일 뿐이다), `일부 실패 N일`, `절반 이상 실패 N일`(업타임 50% 미만인 날), 빗금 견본과 `점검 N일`. 날을 가리키거나 고르면 그날의 내용이다. 하루는 서버가 한국 시각 0시부터 24시로 나누고(알림의 시각과 같은 `models.KST`), 칸과 이력 필터는 브라우저의 날짜다. 띠의 칸은 `UptimeStrip`과 같은 높이 문법이다(§4.8 체크 띠). 수치 칸은 `w-56`, 간격은 `gap-group`이고 장애 카드와 응답 시간 카드도 같아, 세 카드의 둘째 칸(원인, 띠, 차트)이 한 세로선에서 시작한다. 카드 폭이 672px(`@2xl`)보다 좁으면 수치가 위, 띠가 아래다. 평균 응답은 응답 시간 카드에만 있다.

**로그 요약 (`LogServiceOverview`, 2026-09-27 — Grafana Logs Drilldown·Sentry Issues 참고)** — 전체 로그(`LogsPage`)의 본문이다. 질문은 "지금 이상이 있는가"이고 시간은 24시간 하나다.
- **앱 카드**: error·warn 건수(라벨은 표 보기와 같은 mono 소문자 레벨 이름, §1.5) → 시간대별 오류·경고 막대(HTML, 24칸 안팎) → 한 줄(가장 최근 오류, 없으면 경고 — 레벨 토큰 + mono 메시지 + 상대 시각). 지금 오류를 내는 앱이 먼저다: 최근 60분 오류(서버가 세는 `errorLastHour`. 2026-12-23 전에는 정시부터 세어 매시 정각에 0건이 됐다) → 24시간 오류 → 24시간 경고 순(`withLogSummaries`, 표·카드 공통, 2026-12-20. 24시간 합계만 보면 20시간 전에 오류를 내고 조용해진 앱이 위였다)
- **추세 배지를 달지 않는다** — 막대가 추세를 말한다. 게이지 카드와 같은 이유다(아래)
- **건수 숫자는 보기와 관계없이 중립(`text-text`)이다**(2026-12-20). 카드든 표든 0보다 크다고 빨강·노랑으로 칠하지 않는다: 일곱 행이 모두 빨강 `9`·노랑 `12`면 가장 나쁜 앱이 묻혔다. 레벨의 색과 모양은 라벨·머리의 견본, 추이 막대, 최근 로그의 레벨 글자가 싣는다. 표의 추이 열 머리는 `추이`다(옆 열 머리가 이미 `error`·`warn`이다)
- **막대 척도는 카드마다지만 바닥이 10건이다.** 하루 경고 3건이 카드 높이를 꽉 채우자 급증처럼 읽혔다
- **창 안에 수신한 로그가 하나도 없으면 건수는 `-`, 상태는 중립색 `24시간 수신 없음`**(수신 기록이 없으면 `수신 대기`)이다. 앱은 조용해도 정상이라 경고색을 쓰지 않는다(§5.4). 0건은 "이상 없음"이 아니라 "모름"이고, 문구도 "오류·경고 없음"이라 하지 않고 마지막 수신 시각만 말한다. 상태는 `CollectionStatusBadge`(수신 시각 = 서버 `signal_receipts`)
- **자주 발생한 오류·경고**(`LogPatternTable`, 로그 탭과 공용): 숫자·ID만 다른 메시지를 하나로 센 목록(오류 먼저, 건수순). 처음 발생이 창 안이면 `새로 발생 2시간 전`을 `font-medium`으로 — 배지로 만들지 않는다(§5.1b). 행을 누르면 그 앱·컨테이너의 로그가 `?range=24h&pattern=`로 열리고, 필터는 `선택한 패턴만` 칩으로 해제한다. 오류가 하나도 없으면 섹션째 숨긴다

**로그 탭** (`ServiceLogsTab`, 2027-01-03 소유자 승인) — 서버 전체(`ServerLogsTab`), 앱, 컨테이너가 같은 본문이다. 위에서 아래로 레벨 필터·검색·`실시간` → 로그 발생량 → `시간순 | 자주 발생한 오류·경고 N`(`SegmentedControl`) → 목록이다.
- **대상별 로그**(`LogTargets`, 336px)는 서버 전체에서만 로그 발생량의 오른쪽에 선다(`xl`부터, 그보다 좁으면 아래). 차트와 같은 조건(레벨, 검색어)으로 센 대상마다의 error·warn 건수이고 많은 순이다. 막대를 고르면 그 구간의 건수이고, 제목 옆 `기간 전체`가 `선택한 구간`이 된다. 누르면 그 대상으로 좁힌다. 네 줄까지는 모두, 그보다 많으면 세 줄과 `N개 더 보기`다. 상자 안에 스크롤을 두지 않고 그 자리에서 펼치며, 펼쳐도 옆의 차트는 늘어나지 않는다. 레벨 필터가 뺀 레벨과 맞는 로그가 없는 대상은 `-`다(0건이라고 단정하지 않는다). 휴대폰에서는 로그 발생량처럼 제목 한 줄로 접는다.
- **목록은 전체에서만 대상 이름 열을 갖는다.** 행 펼치기, 반복 묶기, 트레이스, Attribute 필터, 쪽, `실시간`은 전체와 대상 하나가 같다.
- `자주 발생한 오류·경고`는 목록과 같은 조건(레벨, 검색어, 고른 구간, Attribute)을 따르고 처음 50개를 보인다. 버튼의 수는 전체 개수다. 행을 누르면 그 패턴의 로그를 시간순으로 본다.
- 막대를 누르면 그 구간만 남는다. 주소는 `?logAt=`(구간의 시작)이고 새로고침해도 남는다. 보기는 `?logView=frequent`다.

**~~KPI 게이지 카드 (`InfraGauges`)~~** (2026-12-18 삭제) — Docker 서버의 호스트 요약에만 쓰던 수치 타일이다. 같은 이름의 인프라 탭이 일반 서버는 2×2 추세, Docker 서버는 타일 넷이라 1920에서 화면의 75%가 비었다. 지금은 Docker 서버도 아래 2×2 추세다.

**서버의 인프라 탭(`InfrastructurePanel`)(Docker Collector의 호스트 메트릭 포함, 2026-11-11)** — 게이지 줄 없이 2×2 추세(`InfraTrends`)만 둔다. Docker Collector가 모으는 호스트(`everyup-agent`)도 같은 2×2이고(`DockerHostInfra`, 2026-12-18), 상태 줄은 상태 · 마지막 수신 | 기간 · `알림 규칙`이다: 키·이동·연결 중지는 서버 머리말의 Docker 조작이라 접힌 `연결 정보`와 더보기가 없다. OpenTelemetry Collector로 받는 서버에 Docker Collector도 있으면 더보기에 `Docker Collector 수집으로 변경`가 있다(설정 가이드는 이미 받는 기능을 더하라고 하지 않는다, §4.7). 게이지가 아래 차트의 "현재"를 한 번 더 말했고, 스파크라인은 기간 선택과 무관하게 6시간이라 24H에서 두 선의 범위가 달랐다. 대신 사용률 차트 머리에 `확인 필요`(70% 이상) `StatusLight`와 70% 실선 기준선(같은 값의 알림 규칙이 있으면 그 선이 겸한다)을, 제목 아래 보조 줄에 용량(`27.1 GB / 32.0 GB`)·코어 수를 둔다(모르는 값은 줄째 뺀다). 조회 실패는 `LoadErrorBanner`(`인프라 추이를 불러오지 못했습니다` + 다시 시도)이고, 새로고침이 실패하면 차트를 남긴 채 그 위에 `인프라 추이를 새로 불러오지 못했습니다`를 띄운다. 불러오는 동안은 실제 카드와 같은 틀·제목·높이의 뼈대(`role="status"` + `sr-only` 문장, 카드는 `aria-hidden`)이고, 기간을 바꾸는 동안은 이전 기간의 차트를 그 기간의 창 그대로 흐리게 둔다(`aria-busy`, `opacity-60`). 새 기간을 받지 못하면 차트를 두지 않고 실패 배너만 남긴다. 빈 상태(`ChartEmpty`)는 측정값이 하나도 없을 때만이고, 0에 가까운 값도 측정값으로 그린다. 네트워크는 1 MB/s를 넘지 않으면 KB/s로 그리고 송신은 파선(`6 3`)이다. 네 그래프는 커서를 나눠 가지고, 시점을 고르고 고정하는 방법은 공용 `MomentPlot`이다. 확인 창은 결과를 말한다: 재발급은 `API Key를 재발급할까요?`에 새 키를 넣기 전까지 메트릭이 들어오지 않는다는 것, 연결 중지는 이력이 남는다는 것과 다시 받는 방법, 삭제는 `{서버} 인프라를 삭제할까요?`에 함께 지워지는 알림 규칙 수와 `되돌릴 수 없습니다`다. 실패 토스트는 무엇을 못 했는지부터 말한다(`API Key를 재발급하지 못했습니다.`). 한 번도 수신하지 않은 호스트는 `EmptyState` `메트릭 수신 대기`(상태 줄이 이미 `수신 대기`라 제목은 기다리는 대상을 말한다) + 관리자에게 `API Key 재발급`(확인 창의 버튼도 같다) — 빈 차트로 그리지 않는다.

### 4.3 `components/layout/`

`MainLayout`(셸) · `Sidebar`(lg+) · `AppHeader`(lg+ 상단 줄, 갱신 상태·목록 복귀 슬롯) · `Header`(모바일) · `BottomNavMobile` · `Footer` · `BrandMark` · `CommandPalette`(⌘K/Ctrl+K) · `DemoBanner` · `DemoHelpLinks` · `DemoScenarioSwitcher` · `navSections.ts` · `useLocationCrumbs`

### 4.4 기타

`components/error/`(ErrorBoundary·ErrorFallback) · `components/feedback/`(`NetworkStatusBanner`, `ToastLayer`) · `components/AppProviders` · `components/skeleton/Skeleton` · `components/icons/`(ChannelIcons — 브랜드 로고)

**뼈대는 `Skeleton`이다.** 멈춘 `bg-surface-hover` 면(`aria-hidden`)이고 `data-skeleton`을 단다. `label?`을 주면 `role="status"`와 숨긴 글자(`sr-only`)로 불러오는 중임을 읽힌다. e2e(`no-overflow.spec`)는 이 표시가 사라지기를 기다려 로딩이 끝났다고 본다. 뼈대 `div`를 손으로 쓰지 않는다(지연 로딩의 `PageLoader`가 아직 손으로 쓴 뼈대다).

**뼈대는 다 불러온 화면과 같은 자리, 같은 높이다.** 내용이 채워질 때 이미 보이던 것이 움직이지 않아야 한다. 제목 줄, 건수 줄, 도구 줄처럼 늘 있는 줄은 뼈대에도 두고, 늦게 오는 조회가 배치를 바꾸면(알림 규칙, 설정 안내, 메트릭 차트의 순서) 그 답이 올 때까지 뼈대를 둔다. 표는 `ResourceTableSkeleton`, 제목 아래가 표인 구역은 `ListSkeleton`, 상세 화면(서버·앱·컨테이너·업타임 모니터)은 `DetailSkeleton`이다. 목록의 길이는 미리 알 수 없으므로 본문에 `data-skeleton`이 있는 동안 바닥글은 자리만 차지하고 보이지 않는다(`Footer`). 화면 전체를 다 불러올 때까지 숨기거나 이동을 애니메이션으로 바꾸지 않는다. 주요 화면의 이동 점수(CLS)는 0.1 이하이고 `no-overflow.spec`이 잰다(§3.9).

### 4.5 표 (2026-10-09)

열은 이름 → 상태 → 증상 수치 → 원인 수치 → 설정 값 순서다. 설정 값은 이름 아래 보조 줄에 붙일 수 있다. 날짜 묶음 표는 시각이 첫 열이다. 좁은 서버 표에서는 기준 안의 원인 수치부터 접고, 상태의 원인에 폭을 준다. 사용률 원인은 같은 수치가 보이면 생략한다. 서버 목록의 연결 줄은 미연결 기능부터 적고, 오류 로그 열 머리에 24시간을 명시한다.

머리말의 개수는 전체 수다. 필터 결과만 아는 감사 로그는 제목에 개수를 표시하지 않는다. 미리보기의 끝은 뒤에 숨은 개수를 말하고 실제 대상 목록이나 펼치기와 연결한다.

대상 비교 목록은 공용 `ResourceTable`을 쓴다. 정렬·페이지·고정 작업 열이 있는 알림 데스크톱 표와 로그·트레이스 표는 아래 마크업 규약을 따른다. 두 종류다.

**데이터 표** — 목록 하나를 통째로 보여 주는 표(알림 규칙·채널·발송 이력, 트레이스). 카드 셸 없이 페이지에 바로 놓는다(§3.1).

API 요청 경로에서 사이드패널을 여는 액션은 경로를 `Button text`(화살표 없음)로 표시한다. 버튼의 hover 채움 없이 경로에만 밑줄을 표시하며, 키보드 포커스에서도 같은 밑줄을 표시한다. `aria-haspopup="dialog"`이고 접근 가능한 이름은 보이는 경로로 시작한다(`/v1/orders 트레이스 상세 열기, GET 200`). 긴 경로는 말줄임하고 잘렸을 때만 `Tooltip overflow`(`data-overflow`)로 전체를 읽는다. 행 전체는 `data-row-link` + `tableRowLinkHandlers`다. trace ID가 없는 경로는 버튼 없이 글자(`break-all`)이고 hover 채움도 없다. Endpoint 표의 행은 경로 `Button text` + `aria-pressed`로 요청 결과를 거르고, 고른 행은 `bg-surface-hover` 채움과 경로의 굵은 밑줄(`decoration-2`)로 말한다(채움만으로는 hover와 같고 강제 색상에서 지워진다).

| 부분 | 클래스 |
|------|--------|
| 헤더 행 | 배경 없이 `border-b border-border` 한 줄 |
| 헤더 셀 | `tableColumns.ts`의 `HEAD_CELL`(`px-4 pt-2.5 pb-2 text-left type-label-sm text-text-faint`, `ResourceTable`과 같다), 오른쪽 정렬 열은 `HEAD_CELL_END`. 손으로 클래스를 다시 쓰지 않는다 |
| 본문 셀 | `px-4 cell`(세로 12px, 한 줄 행 44px), 행 사이 구분선 없음(§3.1). 칸은 위쪽 맞춤(`align-top`)이다: 줄을 바꾼 칸 옆의 값이 가운데로 내려앉지 않고 첫 줄끼리 맞는다 |
| 숫자·시간 열 | 헤더와 셀 모두 `text-right`, 셀은 `tabular-nums` |
| 상세로 이동하는 행 | 행이 이동할 때만 `hover:bg-surface-hover`(§3.6, hover 바탕 위 배지도 4.5:1), `data-row-link` 제목 링크와 `tableRowLinkHandlers`. 행 빈 공간도 같은 링크로 이동. 제목 뒤 8px에 16px 꺾쇠(`text-faint`)가 붙는다: `index.css`가 `a[data-row-link]`와 `button[data-row-link][aria-haspopup="dialog"]`에 그리므로 화면에서 따로 넣지 않는다(2026-12-18). 상태 모양과 이름을 나란히 놓은 링크는 `flex gap-2`이고, 꺾쇠는 그 gap을 간격으로 쓰며 첫 줄 가운데에 선다(2026-12-22). 펼침 토글·거르기 버튼(`aria-pressed`)은 제 표시가 있어 붙지 않는다 |
| 감싸개 | `@container table-bleed`(위 10px 당김) 안에 `w-full table-fixed`. 가로 스크롤·고정 최소 폭은 두지 않는다(아래 "열 역할과 우선순위", §3.9) |

본문 글자는 `text-sm`, 로그·트레이스처럼 기계 문자열이 주인 표는 `text-xs`(§2.2).

**열 역할과 우선순위** (2026-11-29, §3.9) — 표는 어느 폭에서도 목록 폭 안에 맞는다. 사이드바가 열린 1280px(표 폭 약 1000px)에서도, 768px에서도 가로로 스크롤하지 않는다. 열마다 역할을 정한다.

| 역할 | 폭 | 예 |
|------|----|----|
| 고정 열 | `w-*`로 내용만큼(토글·작업·아이콘·심각도·숫자·시간) | 심각도 `w-20`, 켜짐 `w-20`, 작업(아이콘 버튼 둘) `w-25`, 테스트 버튼이 있는 작업 `w-48`, 상대 시각 `w-28`~`w-40` |
| 글자 열 | 폭을 주지 않는다. 남는 폭을 다른 글자 열과 나눈다. 행의 주인공(이름·감사 문장)은 줄을 바꾸고(`wrap-anywhere`), 기계 문자열(이메일, IP, 경로, trace ID)은 `withWordBreaks`(`utils/wordBreaks.tsx`)가 `@`·`/`·`:` 뒤와 `.` 앞에 `<wbr>`을 넣고 칸은 `wrap-break-word`다(`wrap-anywhere`는 `doyun@demo.ever`/`yup.dev`처럼 아무 글자에서나 끊었다), 한 줄로 둘 보조 값(IP, 만든 사람, 이미지)은 `truncate`를 `<Tooltip content overflow>`로 감싼다(§7: 잘렸을 때만 힌트, 키보드·탭으로 열림). 툴팁 없는 `truncate`는 두지 않는다 | 규칙·대상·조건, 채널·최근 발송, 메시지 |

- **시각 순서는 증상 → 원인 → 설정 값이다**(2026-12-20). 상태 바로 옆에 증상(업타임, 오류 로그, 요청 오류), 그다음 원인(CPU·메모리·디스크), 맨 뒤에 설정 값(방식, 체크 주기)이다. 숨는 차례도 거꾸로 따라 설정 값 → 원인 → 증상이고 증상이 가장 오래 남는다. 목록 행 안의 이상 목록(`issues`)도 장애 → 확인 필요 순이다(§5.4).
- **글자 열은 어느 폭에서나 하나 이상 남는다.** 글자 열에 고정 폭을 주면, 다른 글자 열이 숨는 폭에서 고정 폭의 합이 목록보다 넓어진다(Docker 서버 개요의 컨테이너 요약이 390px에서 9px 넘쳤다). 넓을 때만 고정하려면 `@2xl:w-48`처럼 그 열이 숨지 않는 폭에만 준다. 숨지 않는 고정 열도 휴대폰 폭에서는 고정하지 않는다(`@sm:w-36`): 320px에서 `w-36`과 오류 로그 `w-20`이 먼저 자리를 잡아 이름 칸이 81px만 남았고, 줄바꿈하지 않는 접은 수치가 옆 칸과 겹쳤다(2026-12-05). 접은 줄의 한 덩어리(`CPU 67.4%`)는 휴대폰 이름 칸(약 110px)보다 짧게 둔다.
- **우선순위는 `hideBelow`**(`ResourceTable`의 열 속성, 손으로 만든 표는 `HIDE_BELOW['@4xl']` 클래스): 목록 컨테이너가 그 폭보다 좁으면 열을 숨긴다. 이름·상태·작업에는 대개 주지 않는다. 다만 상태 칸 옆에 수치를 이름 칸에 쌓아야 하는 표(서버 목록)는 휴대폰에서 상태도 이름 칸으로 접는다(§4.5 서버 목록). 기준은 뷰포트가 아니라 컨테이너다(§3.8) — `ResourceTable`은 `@container`를 스스로 갖고, 손으로 만든 표는 감싸개에 `@container`를 준다. 데스크톱 1280px의 표 폭은 `@4xl`(896)과 `@5xl`(1024) 사이, 1440px 이상은 1096px(`@5xl` 이상), 768px은 `@2xl`(672)과 `@3xl`(768) 사이다.
- **숨긴 값은 접는다**: 첫 열(또는 관계가 가까운 열) 아래 흐린 줄에 `FOLD_ABOVE['@4xl']`(그 열이 보이기 시작하는 폭부터 숨는 클래스)로 보인다. 알림 규칙의 발동은 규칙 이름 아래, 조건은 대상 아래, 채널의 7일 발송·규칙은 채널 종류 옆, 발송 이력의 채널은 규칙 아래·심각도는 상태 아래, 업타임 장애 이력의 지속 시간은 시각 아래다. 이것이 좁은 폭의 쌓인 행이다: 휴대폰에서는 이름·상태·작업만 열로 남고 나머지는 이름 아래 줄이다(컨테이너·API 요청·트레이스가 같은 방식, 서버 목록은 상태까지 이름 칸에 접는다).
- **1열 모드** (2026-12-18): 목록이 `@lg`(512px)보다 좁아 글자 열이 하나만 남으면 행은 카드처럼 쌓인다. 이때 머리 줄은 화면에서 지우고 낭독기에는 남긴다(`STACKED_HEAD`: 머리 칸의 글자를 `<span>`으로 감싸 sr-only로 빼고 아래 패딩을 없앤다. 위 10px은 `table-bleed`가 당기는 만큼이라 남긴다). `ResourceTable`은 `hideBelow` 없는 열 가운데 이름이 글자인 열이 하나뿐이면 스스로 붙인다(작업 열은 이름이 sr-only 요소라 세지 않는다). 글자 열이 둘 남는 표(역할별 권한)는 머리를 둔다. 손으로 만든 표(업타임 모니터, 발송 이력)는 `<thead className={STACKED_HEAD}>`다. 390px에서 `서버` 한 칸뿐인 머리 줄이 35px을 차지했다. **행은 세 줄까지다**: `이름·상태 / 원인 / 기준을 넘은 값`. 나머지(연결 방식, 기준 안의 수치, 방식·체크 주기, 만든 사람·IP)는 상세나 넓은 폭이 말한다. 서버 목록은 이름·상태 / 원인 한 줄 / 업타임과 70% 이상인 수치, 업타임 모니터는 이름·상태 / 체크 주소 / 업타임·응답, API 토큰은 이름 / 접두어·범위 / 만료·마지막 사용, 발송 이력은 상태·심각도·시각 / 메시지 / 규칙·채널(실패면 사유와 `채널 수정`이 더 붙는다)이다. 2026-12-18 전에는 행마다 4~5줄이 쌓여 390px 첫 화면에 서버 두 대 반, 업타임 대상 하나만 들어왔다.
- **열이 적은 표**(글자 열이 이름 하나)는 이름 열에 `LEAD_COLUMN_FEW`(`@xl:w-1/3`)를 주고 끝 열에는 폭을 주지 않는다: 이름 열이 남는 폭을 모두 가지면 상태가 오른쪽 끝 가까이 떨어졌다(서버의 API 요청·메트릭 탭, 2026-12-08). 고정 열의 글자가 늘 잘리고 옆 글자 열이 비어 있으면 넓은 폭에서 고정 열을 넓힌다(발송 이력의 채널 `w-40 @5xl:w-52`).
- **작업 열을 `sticky`로 고정하지 않는다.** 가로 스크롤이 없으니 필요 없다. 2026-11-29 전까지 알림 표 세 개가 `sticky right-0` + 행 배경을 복사해 두었다.
- **가로 스크롤은 마지막 수단이고 표시한다.** 열을 줄일 수 없는 넓은 원자료(큰 메트릭 그래프의 시리즈별 표)만 감싸개에 `overflow-x-auto data-scroll-x`를 준다.

`EmptyState compact`는 목록의 다른 탭에 데이터가 있거나 필터 결과가 비었을 때 아이콘 원 없이 제목과 해당 위치의 조작을 보여 준다. 머리말의 버튼을 빈 상태에 반복하지 않는다.

**날짜로 묶는 표**(발송 이력, 감사 로그)는 첫 묶음의 위 여백을 6px로 줄여 열 이름에 붙인다. 열 이름과 첫 묶음 사이에는 행과 같은 선이 있다. 묶음마다 `<tbody>`이고 첫 행이 `<th scope="rowgroup" data-sticky-head colSpan={보이는 열 수}>`(`GROUP_HEADER_CELL`)다. 내려가는 동안 지금 날짜 머리가 본문 맨 위에 28px 띠(`bg-bg`)로 붙고, 다음 날짜가 올라와 덮는다. 머리 아래의 선은 행의 테두리가 아니라 머리 칸이 직접 그려(`after`) 붙어 있을 때도 따라온다. 본문 스크롤러의 위 scroll-padding은 `data-sticky-head`가 있으면 그 띠만큼 커져, 역방향 Tab으로 간 칸이 띠 밑에 숨지 않는다. 열 수는 `useVisibleColumnCount`로 지금 보이는 열만 센다. 이름은 `dateGroupLabel`(`오늘 · 12월 19일`, `어제 · 12월 18일`, `12월 17일`)이고, 묶은 표의 시각 열은 날짜 없이 시각만 쓴다. `ResourceTable`은 `groupLabel` prop으로 같은 묶음을 그린다(주지 않으면 행마다 tbody인 기존 표). 카드 보기는 묶음마다 `<section>`이다.

**표의 공용 도우미.** 표를 불러오는 동안은 `<ResourceTableSkeleton label>`이다: 머리 줄과 행 높이가 실제 표와 같고 `role="status"`로 `{label} 불러오는 중…`을 읽힌다. 손으로 만든 표의 `colSpan`은 `useVisibleColumnCount(tableRef, columns.length)`로 보이는 열만 센다(`hideBelow`로 숨은 열은 뺀다). `ResourceTable`은 행마다 `<tbody>` 하나라, 펼친 상세 줄이 제 행과 함께 hover 채움을 받는다(`data-row-link`가 있는 행만).

헤더는 배경을 쓰지 않는다. 행 hover는 `data-row-link`가 있는 행에만 두고, 상세 목적지가 없는 행은 hover 채움도 커서도 두지 않는다. 상세 행의 기본 클릭은 제목의 실제 링크로 전달해 Router state와 복귀 경로를 보존하고, Ctrl/Meta/중간 클릭은 같은 URL을 새 탭에서 연다. 키보드는 같은 제목 링크를 사용하며, 행을 별도 버튼으로 바꾸거나 중복 Tab 지점을 추가하지 않는다. 행 안의 링크·버튼·토글·입력·summary와 텍스트 선택은 행 이동을 실행하지 않는다. `table-row-link`는 비활성 버튼도 클릭 대상으로 유지해 `pointer-events:none` 때문에 클릭이 행에 전달되는 것을 막는다. 상세 목적지가 없는 행은 이동 가능한 커서를 표시하지 않는다.

**목록 보기 (2026-10-18, 대상 화면은 2026-11-18 기준)** — 서버의 업타임 탭과 로그 탭, 전체 로그, 서버의 컨테이너 탭, 알림의 기본은 표(비교 표)다. **서버 목록은 표만 있고 보기 전환이 없다.** 머리말이나 탭 줄 조작 자리의 `ListViewToggle`(아래 "목록 조작의 자리")로 카드를 선택하며, `useListView`가 `view=card`를 URL에 보존한다. 기본값과 알 수 없는 값은 표다. 보기만 바꿀 때 검색·탭·대상 필터를 지우지 않고, 두 보기는 같은 데이터·순서·작업을 사용한다. 개요 상태판·상세 차트·설정 폼에는 적용하지 않는다.

`ResourceTable`의 셀은 `px-4`, 본문은 `py-3`이다(한 줄 행 44px, 2026-12-22, 그전 `py-2`). **표와 목록의 바깥선은 하나다** (2026-12-23 소유자 결정): 머리 줄, 행 구분선, hover·고른 행의 채움이 모두 본문 폭의 양 끝에서 끝난다. 이 선이 페이지 제목·탭 밑줄·카드의 끝과 같은 x이고, 글자와 상태 모양은 카드처럼 그 안쪽 16px(칸의 `px-4`)에 선다. 채움을 표 밖으로 내보내지 않는다. 표가 아닌 행(두 줄 목록, 로그 행, 살펴볼 서버)은 `row-inset`(가로 16px, 행 전체가 링크면 포커스 링도 행 안쪽)이다. 수제 표도 셀 가로 패딩을 `px-4`로 두고, 첫 열·끝 열의 고정 폭은 바깥 패딩 16px을 더한 값이다. 표 아래의 조작은 글자를 칸의 글자에 맞춘다: 페이지 넘김 줄은 `px-4`, `모두 보기`·`더 보기` 고스트 버튼도 `px-4`. 그전(2026-11-20~12-22)에는 양 끝 칸의 패딩을 거둬 글자를 정렬선에 두고 채움만 16px 바깥으로 내보냈다: hover한 행이 표의 선보다 좌우로 넓어 넘친 것처럼 보였다. 선까지 16px 바깥으로 펼치는 방법은 탭 밑줄·카드·버튼과 끝선이 둘이 되어 쓰지 않았고, 글자를 채움 끝에 붙이는 방법은 상태 모양이 가장자리에 닿아 쓰지 않았다. **위로는 머리 칸의 위 패딩(`HEAD_CELL`의 `pt-2.5`)만큼 10px 당긴다**(`table-bleed`, 2026-12-08 소유자 결정): 전에는 그 10px이 제목 → 표 간격에 더해져 같은 간격 토큰이 표 앞에서만 넓게 보였다. 그래서 `table-bleed`는 첫 줄이 머리 칸인 표만 쓴다. 모바일에서는 보조 열을 숨기고 필요한 수치·수집 상태를 대상 이름 아래로 모아 페이지의 가로 넘침을 막는다. 카드 선택 시에는 기존 대상 카드의 반응형 열 수를 따른다.

**서버 목록** (2026-11-18, G안 2026-11-29, `ServersPage`·`ServerTable`) — 서버를 나란히 비교하는 표다.
- **Docker 호스트도 서버다** (ADR 0012): `useServers({ includeDocker: true })`라 Docker Collector로 연결한 호스트가 같은 행으로 있다. 검색은 컨테이너 이름도 찾는다. Docker 서버가 있으면 `연결 방식으로 거르기`(`전체 연결 방식`·`Docker Collector`·`직접 연결`, `?connection=`)가 검색 옆에 선다. `직접 연결` 필터와 이름 아래 연결 줄은 같은 판정(`serverText.ts`의 `hasDirectTargets`: 업타임 모니터·앱·OpenTelemetry Collector 인프라, Docker Collector의 호스트 메트릭은 빼고)이다. 옛 `?connect=docker`는 서버 추가의 `Docker Collector 설치`로 간다.
- **열**(G안, 2026-12-20 순서 변경): `서버 | 상태 | 24시간 | 업타임 · 90일 | 오류 로그 · 24시간 | CPU | 메모리 | 디스크`. 증상(업타임·오류 로그)이 원인(사용률)보다 앞이다: 전에는 `CPU | 메모리 | 디스크 | 업타임 · 90일 | 오류 로그`라 장애 원인을 읽은 눈이 장애와 상관없는 CPU 막대를 먼저 만났다. 2026-12-07에 `수집` 열을 없앴다: `@6xl`부터 보였는데 본문 최대 폭 때문에 그 폭이 오지 않았고, 연결한 기능은 이름 아래 연결 줄과 상세 머리말이 말한다. 이름 칸은 상태 모양(`StatusShape`) + 이름(자르지 않고 줄을 바꾼다) + 아래 한 줄의 연결 방식과 미연결 기능(넘치면 말줄임과 툴팁. 두 줄로 나누면 행 높이가 59·77px로 섞였다, 2026-12-19)(`컨테이너 3개 · 업타임 미연결`, `직접 연결 · 로그·인프라 미연결`, 두 출처가 섞인 서버는 `직접 연결 · 컨테이너 2개`. 컨테이너는 Docker Collector만 모으므로 개수가 연결 방식을 말하고, 업타임 모니터 수는 상세 머리말이 말한다. 1440px에서 잘리지 않아야 한다(2026-12-22, `connectionLine`). 개수를 모르면 `Docker Collector`, `Docker Collector 설치 대기`, `연결한 대상 없음`. 2026-12-18: 혼합 서버가 Docker만 말해 `직접 연결` 필터와 행이 어긋났다). 상태 칸(`w-40`, `@4xl`부터 `w-47`, 62~64rem(1366 화면)은 `w-53`, 디스크 열이 생기는 `@5xl`부터 다시 `w-48`)은 상태 단어(장애 빨강, 확인 필요 노랑, 정상 `text-muted`, 대기 `text-faint`)와 아래 세 줄까지의 원인이다(사용률이 원인이어도 상태 열이 있는 폭에서는 늘 쓴다. 2026-12-24까지 1280·1366에서 사라졌다. 읽는 문장이라 `text-muted`, 잘리면 툴팁, 연결 줄과 같은 말이면 생략). 이름 → 연결 줄, 상태 단어 → 원인은 `mt-intra`, 접은 수치 묶음은 연결 줄 아래 8px(`mt-label`)이고, 검색이 맞힌 대상 줄은 `Truncate`다. 칸은 `align-top`이라 원인이 두 줄인 행에서도 이름·상태·수치의 첫 줄이 한 높이다. 업타임 숫자는 옆 열과 같은 본문 글자다. CPU·메모리·디스크는 88px 열(`w-22`)에 수치와 그 아래 같은 폭(56px)의 얇은 막대(4px. 2026-12-24까지는 막대가 수치 옆이라 열이 136px이었고, 본문 틀에 디스크 열이 들어가지 않았다, 트랙 `border-strong`, 채움 70% 미만 중립 `fill-neutral`, 70% 이상 `attn`. 2026-12-20까지 70% 미만이 `ok` 초록이라 정상 행의 초록 면적이 문제 행보다 넓었다. 85% 단계는 없다: 사용률은 장애가 아니다, §5.4). 업타임은 두 열이다(2026-12-20): `24시간` 열(`w-35`)에 서버 모니터들의 체크 띠(§4.8, 107px)와 그 아래 보이는 보조 줄로 가장 낮은 24시간 업타임(`99.41%`, 이름 칸이 늘 두 줄이라 행이 늘지 않는다), `업타임 · 90일` 열(`w-25`, 오른쪽 정렬)에 가장 낮은 90일 업타임이다. 한 머리 `업타임 · 90일` 아래 띠와 숫자를 두었을 때는 붉은 24시간 띠가 90일로 읽혔고, 기간 설명은 머리의 점선 툴팁에만 있었다. 모니터가 여럿이면 `가장 낮은 값`이라는 사정은 숫자의 툴팁이 말한다.
- **빈 열은 두지 않는다**(2026-12-23): 보이는 행 가운데 연결한 대상이 하나도 없는 수치는 열째 뺀다(Docker Collector로 거른 목록의 `24시간`·`업타임 · 90일`). 조회에 실패한 값이 있으면 `확인 불가`를 보여야 하므로 남긴다. 업타임 두 열이 빠지면 상태(원인) 열이 `@2xl`부터 256px이고 나머지는 이름 열이 쓴다. 빈 두 열이 244px을 차지해 원인이 160px 칸에서 세 줄로 꺾이고 연결 줄이 잘렸다. 전체 목록의 열 폭은 그대로다.
- **값이 없는 까닭은 셋이고 모양이 다르다**(§2.8): 그 수치를 내는 기능을 연결하지 않았으면 칸을 비우고 이름 아래 줄에 한 번만 말한다(`인프라 미연결`, 2026-12-02 UX 점검 결정. 이전의 칸마다 놓던 점선 상자 `연결 전`은 업타임만 쓰는 서버의 표를 칩으로 덮었다). 연결했지만 값이 아직 없으면 `-`(툴팁 `데이터 없음`, 설치를 기다리는 Docker 서버는 `Docker Collector 설치 대기`). 불러오지 못했으면 `RefreshCwOff` 아이콘(`확인 불가`). 까닭은 툴팁과 `sr-only` 글자가 말하고, Tab 지점은 실패·빈 값 칸에만 둔다(`Tooltip focusable`): 터치와 키보드로도 까닭을 열 수 있어야 한다. 값이 있는 칸에는 두지 않는다. 오류 로그 열은 앱과 Docker Collector 컨테이너를 함께 세어, 모든 서버의 합이 개요의 `오류 로그`, `전체 로그`의 합과 같다.
- **행을 채우지 않는다**(G안, 2026-11-20의 장애 행 채움을 대체): 상태는 행 앞의 모양과 상태 단어가 말한다. 모든 목록(`ResourceTable`)이 같다: 흐린 12px 열 이름, 행마다 위 1px `border`, 표 맨 아래 선 하나. 표를 카드로 감싸지 않는다(§3.1).
- **수치의 색**: 70% 이상은 `attn-text` 글자에 숫자 뒤 확인 필요 세모(`StatusShape tone="warn"` 8px)이고, 화면 낭독기에는 `, 기준 70% 이상`(`WARNING_PCT`)을 붙인다(색만으로 전달하지 않는다). 머리글·수치·막대는 같은 왼쪽 끝에서 시작하고 세모는 수치 뒤에 붙는다. 접은 수치 줄(`CPU 76.1%▲`)도 같다.
- **정렬**: 상태가 나쁜 순서(장애, 확인 필요, 대기, 정상), 같은 상태 안에서는 이름순.
- **좁은 폭**: 열은 목록 컨테이너의 폭에 맞춘다. 이름은 항상 보인다. 상태와 오류 로그는 `@lg`부터 열이고, 그보다 좁으면(휴대폰) 한 칸 세 줄이다(위 "1열 모드"): 이름 줄 오른쪽에 상태 단어, 그 아래 원인 한 줄(연결 줄과 같은 말이어도 쓴다: 연결 줄이 숨어 대기의 까닭이 이 줄뿐이다), 업타임 띠와 70%를 넘은 수치(`▮▮▮ 업타임 99.41%  CPU 76.1%▲`). 연결 줄, 기준 안의 수치, 오류 로그는 서버 상세가 말한다. 상태 칸을 옆에 둔 채 수치를 이름 칸에 한 줄씩 쌓았을 때는 행 하나가 화면 절반을 넘고 상태 칸은 비어 있었다(2026-12-05). 그 밖의 열은 업타임(띠·숫자) `@2xl`, CPU·메모리 `@4xl`, 디스크 `@5xl`(1440·1920 모두)부터다(2026-12-20: 증상이 마지막에 숨는다. 전에는 CPU·메모리 `@2xl`, 업타임 `@4xl`이라 밀기 패널을 연 1440에서 업타임이 접히고 CPU·메모리가 열로 남았다). 숨긴 수치는 이름 아래 줄에 모은다. 업타임은 접혀도 띠와 함께다(§0 업타임은 늘 보인다): 띠 폭은 칸이 정수 px가 되게 정한다: 서버 목록은 열과 접힌 띠 모두 `w-26.75`(107px = 2px × 36 + 1px × 35, `shrink-0`), 그 밖의 기본은 `w-44.75`(179px = 4px × 36 + 1px × 35)다. 옆에 자리가 없으면 `업타임 99.41%`가 띠 아래 줄로 내려간다.
- **머리말**: 제목 `서버`(본문 h1), 오른쪽 주 액션 `서버 추가`(primary, 강조색 채움). 밀기 패널이 열린 동안 머리말의 `서버 추가`는 숨는다(`invisible`, 자리는 남겨 `전체 로그`가 뛰지 않고 닫으면 포커스가 돌아온다): 패널 바닥의 제출 `서버 추가`와 같은 이름의 버튼이 한 화면에 둘이었다(2026-12-19). 갱신 상태와 `전체 로그`(quiet)는 데스크톱에서 상단 줄 오른쪽, 모바일에서 제목 아래다. `전체 로그`는 패딩만큼 왼쪽으로 당겨 줄을 바꿔도 글자가 제목 정렬선에 선다.
- **상태 탭**(G안): 목록 위의 밑줄 탭(자리가 모자라면 줄을 바꾼다, §3.9) `전체 13 | ■ 장애 2 | ▲ 확인 필요 3 | ◌ 대기 2 | ● 정상 6`(`FilterChips variant="tabs"`). 누르면 그 상태만(`?status=`, `aria-pressed`), 다시 누르거나 `전체`를 누르면 해제한다. 장애·확인 필요가 0이면 모양을 중립(대기)으로 둔다. 개수는 검색어와 연결 방식을 따른다(상태 선택은 따르지 않는다). 툴바는 뷰포트가 아니라 목록 폭(`@container`, `@4xl`)으로 가른다: `@4xl`부터 탭 줄 오른쪽에 검색(32px, `w-56`)과 연결 방식(`@md:w-44`)이 서고, 그보다 좁으면 탭 아래 줄이다. 검색과 연결 방식은 한 줄을 시도하고(검색 `min-w-40` 남는 폭, 연결 방식 `min-w-36`), 들어가지 않으면(320px에 Docker 서버) 연결 방식이 다음 줄로 내려간다: 한 줄에 우겨 넣었을 때 검색창이 44px만 남았다. 컨트롤 사이는 `gap-lead`, 검색의 자리 표시는 `서버, 앱, 모니터 이름`이다(390px 검색창은 118px라 `서버 또는 대상 이름`은 `이름`이 잘렸다). 검색은 서버 이름, 소속 대상(모니터·앱·인프라)의 이름, 모니터 주소, 앱의 지표 이름을 찾고, 서버 이름이 아니라 소속 대상이 맞으면 이름 아래에 맞은 것을 쉼표로 잇는다. 검색어·상태·연결 방식은 주소에 남는다(`q`, `status`, `connection`).
- 시안의 `24시간` 기간 선택은 두지 않는다: 목록의 수치(업타임·오류 로그)는 서버가 24시간으로만 준다.
- **빈 상태**: 서버가 없으면 제목 `아직 서버가 없습니다`에 `서버 추가` 하나를 안내한다(Docker 호스트는 서버를 추가할 때 Docker Collector 설치를 고른다). 개요의 빈 상태도 같은 제목과 버튼이다(설명은 화면마다 다르다). 읽기 전용 계정에게는 버튼 없이 `관리자가 서버를 추가하면 여기에 보입니다.`(개요는 `…여기에 상태가 보입니다.`)다. 첫 조회 실패의 빈 상태는 `role="alert"`로 감싼다. 한 번도 불러오지 못했으면 서버가 없는 것이 아니라 모르는 것이므로 빈 상태가 아니라 조회 실패(`다시 시도`)다. `전체 로그`는 머리말에 있으므로 두 화면에도 그대로 있다(2026-11-20, 그전에는 버튼 옆에 따로 두었다).
- **조회 실패**: 일부 대상 목록만 실패하면 해당 칸이 `확인 불가` 표시가 되고 `일부 정보를 불러오지 못했습니다` 배너와 다시 시도를 둔다. **서버 목록을 다시 불러오다 실패하면**(2026-11-19) 이전 행을 지우지 않는다: 마지막으로 성공한 서버 목록과 새로 받은 대상 목록으로 행을 다시 만들고, `서버 목록을 새로 불러오지 못했습니다`(`이전에 불러온 정보입니다.` + 원인) 배너와 다시 시도를 둔다. 마지막 갱신 시각은 서버 목록과 대상 목록(모니터, 앱, 인프라)이 모두 성공해야 바뀐다. 서버 상세도 같은 배너(`서버 정보를 새로 불러오지 못했습니다`)이고, 실패한 동안 주소의 서버를 이전 목록에서 찾지 못하면 "찾을 수 없습니다"가 아니라 `서버를 불러오지 못했습니다` + 다시 시도다.

**목록 필터의 공통 규칙** (2026-11-21). 서버, 업타임 탭, 알림 규칙·발송 이력이 같은 방식이다.
- 툴바는 `ListToolbar`: 검색 → (선택) → 칩. 요약이 곧 필터라 요약 줄을 따로 두지 않는다. 데스크톱 발송 이력만 상태 칩을 툴바 아래 줄에 둔다(선택 상자가 많아 한 줄에 들어가지 않는다). 검색창은 결과 수를 낭독한다(`resultCount`).
- 상태 요약은 `FilterChips`이고 개수는 다른 필터를 따른다. 상태를 모르면(목록을 불러오지 못함, 이전 정보) 칩을 두지 않는다: 모르는 것을 세지 않는다(업타임 탭).
- 검색어와 칩 선택은 주소에 남는다(`useListSearch`). 개요와 장애 화면의 기간(`?range=`), 점검 시간의 탭(`?tab=past`)도 같다. 주소를 읽어 일부만 바꾸는 곳은 `useLiveSearchParams`를 쓴다: react-router는 마지막으로 그린 주소를 넘겨, 잇달아 바꾼 둘 중 하나가 사라졌다. 입력은 로컬 상태가 쥐고 주소는 replace로 따라간다(한글 조합 중 글자가 덮이지 않게). 링크·뒤로 가기로 주소가 바뀌면 검색창이 주소를 따른다. 서버 목록·업타임 탭에 따로 있던 같은 코드를 2026-11-21 하나로 합쳤다.
- 알림 화면의 탭은 조건 이름이 겹치므로 탭을 바꿀 때 그 탭의 조건만 주소에 남기고, 떠난 탭의 조건은 돌아올 때 되살린다.
- **직접 바꾼 행은 제자리에 있다**(`useHeldRows`, 알림 규칙과 업타임 모니터의 표·카드·일괄 작업). 켜고 끄거나 일시정지한 행은 바꾸기 전 상태로 정렬하고 거르되, 보이는 상태와 칩의 개수는 지금 값이다. 자동 갱신으로는 옮기지 않고, 필터·검색·정렬을 바꾸거나 화면을 떠나면 새 상태로 다시 정렬한다. 곧바로 옮기면 같은 자리를 다시 눌렀을 때 다른 행이 바뀌었다. 결과 알림은 바꾼 행의 이름을 말한다(`Checkout API 장애 규칙을 껐습니다`).
- 거른 결과가 비면 `조건에 맞는 {대상}이 없습니다`(검색어가 있으면 `검색어 '…'에 맞는 {대상}이 없습니다`) + `필터 해제`(검색어와 칩 선택을 함께 지운다). 상태 탭이 거른 것이면 그 상태부터 말한다(`장애 서버가 없습니다`, `검색어 '…'에 맞는 장애 서버가 없습니다`). 업타임 탭도 무엇으로 걸렀는지 말한다(`‘…’에 맞는 장애 상태 모니터가 없습니다`, `장애 상태인 모니터가 없습니다`, 설명 `검색어나 상태를 바꾸거나 필터를 해제하세요.`). `필터 해제`나 첫 조회의 `다시 시도`로 버튼이 사라지면 포커스는 검색창(없으면 목록 제목)으로 간다.
- 발송 이력의 칩은 `실패` → `성공` 순서다. 데스크톱 발송 이력은 서버가 쪽을 나누므로 칩의 개수는 같은 조건(유형, 채널, 기간, 검색)의 `total`을 상태마다 한 건짜리 요청으로 받는다. 휴대폰도 같은 목록이다(2026-12-08, 그전에는 검색·선택·칩·쪽 넘김 없이 최근 30건만 보여 25건 뒤 기록과 거르기에 닿을 수 없었다): 유형·채널·기간은 검색 옆 `필터` 버튼 아래로 접히고(`ListToolbar foldActiveCount`), 표는 `@lg`보다 좁으면 상태와 메시지만 열로 남고 규칙·채널·시각이 메시지 아래 줄로 접힌다.
- 알림 채널에는 상태·유형 요약이 없어 칩도 없다. 발송 현황을 받지 못했으면 `발송 없음`·`규칙 0개`가 아니라 `확인 불가`이고, 탭에도 확인 필요 세모를 둔다.
- **알림의 세 탭도 `RefreshStatus`로 갱신한다.** 보고 있는 탭의 자료만 다시 받고 갱신 시각도 탭마다 따로다. 조회 실패 안내는 `다시 시도`의 답이 올 때까지 남고(`useLoaded`), 앞서 받은 값이 있으면 그대로 보인다.

**업타임 목록** (2026-11-08, 2026-11-18부터 서버의 업타임 탭) — 서버의 업타임 탭(`UptimeMonitorList`, 모니터가 하나여도 목록)이 옛 업타임 목록의 본문을 서버 범위로 좁혀 쓴다. 아래 규칙은 그대로다. `UptimeTargets`의 두 보기는 검색 결과와 상태 우선 순서를 공유한다. 상태 요약은 `장애, 정상, 점검 중(있을 때만), 확인 대기, 일시정지` 순서의 `FilterChips`다(2026-11-21, 그전에는 라벨 아래 24px 숫자를 둔 수치 행이라 서버 목록의 칩과 모양이 달랐다). 개수는 검색어를 따른다. 표의 대상 열에는 이름과 체크 주소만 두 줄로 표시한다(하트비트는 주소 대신 `작업 주기 1일`). 체크 방식과 체크 주기는 상세의 머리말에 있다. 최근 체크는 막대 아래 한 줄(`23:07 시간 초과: …`)이고 `실패`라는 말은 붙이지 않는다: 막대의 색과 까닭이 말한다. 수치 열은 `업타임 · 90일`(값 아래 보이는 보조 줄 `24시간 99.55%`, 2026-12-20 전에는 키보드·터치로 열리지 않는 툴팁)과 `평균 응답 · 24시간`(성공한 체크만, `w-32`)이다. 진행 중 장애가 있는 행의 평균 응답은 `text-text-faint`다: 성공한 체크만의 평균이라 장애 중에도 건강한 값처럼 보였고, 지금의 응답은 같은 행의 최근 체크 줄(`시간 초과…`)이 말한다. 체크 막대 열은 `최근 체크 · 10회`다(카드도 `최근 체크 · N회`): 막대는 최근 10회(약 5분)인데 같은 모양이 서버 목록에서는 24시간이었다. 평균 응답은 숫자만 오른쪽으로 정렬하고, 응답 추이는 상세 화면에서 확인한다. 일시정지했거나 24시간 체크가 없으면 `-`, 모두 실패했으면 `0.00%`다. 평균 응답은 정수 ms로 표시한다.

표와 카드의 배치는 뷰포트 대신 **목록 컨테이너의 폭**에 맞춘다. 표는 관리자에게 선택 칸을 두고 대상 이름과 상태를 차례로 표시한다. 열은 중요한 순서로 한 단계씩 보인다: 업타임 `@xl` → 최근 체크 `@2xl` → 평균 응답 `@3xl`. 숨긴 값은 이름 아래 줄로 옮기고, `@lg` 미만에서는 상태 열을 이름 위로 접는다. 이름은 자르지 않고 줄을 바꾸며(`wrap-anywhere`) 행은 `align-top`이다. 표와 구역의 이름은 `업타임 모니터` 하나다. 이름과 주소, 상태는 항상 보이고, 상태 변경 열은 관리자에게만 있다. 카드 열 수는 `@2xl`부터 2열, `@5xl`부터 3열이다.

**갱신과 최근 체크** — `RefreshStatus`(2026-11-21 `UptimeRefreshControls`에서 이름이 바뀌어 공용이 되었다)는 마지막 성공 갱신 시각과 30초 자동 갱신 스위치다. 서버 상세, 대상 페이지(앱, 모니터, 컨테이너), 개요, 서버 목록의 머리말에 있고, 업타임 탭의 목록은 서버 상세의 것을 따른다(§4.1 서버 상세 헤더). 서버 목록도 스위치를 둔다: 30초 자동 갱신을 멈출 수 있어야 한다(WCAG 2.2.2). 숨긴 탭에서는 자동 조회를 멈추고 다시 보이면 갱신한다. 조회가 실패하면 성공 시각을 유지하고 이전 정보임을 표시한다. 서버 수준의 자동 갱신(서버 데이터)은 대화 상자가 열려 있어도 계속된다. 대신 변경 요청(일시정지, 저장, 삭제, 키 재발급 등)이 진행 중인 패널은 그동안 들어온 머리말의 새로고침 신호를 버린다(`useHeldToken`): 변경이 끝나면 패널이 어차피 다시 불러오고, 변경 전에 시작한 조회의 응답이 변경 뒤의 화면을 덮지 않게 한다. 모니터 상세(`UptimeMonitorDetail`)는 자기 30초 갱신을 수정·삭제 확인 창이 열려 있거나 변경 중일 때 멈춘다.

최근 체크와 장애 정보는 표·카드에서 바로 읽는다. 별도 빠른 확인 버튼이나 패널은 사용하지 않는다. `RecentUptimeChecks`는 최근 10회까지의 성공·실패를 높이 16px의 띠(막대는 칸 폭을 나눠 갖고 최대 12px. 6px 고정이면 1920에서 열의 2/3가 비었다. 칸은 `UptimeStrip`과 같은 `SLOT_CLASS`이고, 고른 칸은 불투명도가 아니라 `outline-1 outline-offset-1 outline-text-muted`로 표시한다)와 한 줄 결과로 표시한다. 마지막 확인 시각도 이 줄에 함께 표시한다. 띠는 Tab 한 번으로 진입하는 `role="slider"`(값 1~N)이고 방향키·Home·End로 체크를 고르며, `aria-valuetext`가 그 체크의 시각과 결과를 읽는다. 긴 실패 메시지와 정확한 시각은 툴팁에서 읽는다. 진행 중인 장애는 상태와 같은 줄에 지속 시간을 붙이고(`장애 · 6분`. 아래 줄이면 장애 카드만 주소 줄이 내려갔다), 툴팁에 시작 시각과 메시지를 담는다. 일시정지한 대상의 이력에는 `일시정지 전`을 붙인다. 행의 일시정지·재개는 상태와 무관하게 `quiet`(sm, 누르는 자리 최소 44px)이고, 아이콘만 보이는 폭(`@5xl` 미만)에서는 툴팁이 이름을 보인다. 재생 삼각형은 1px 광학 보정을 한다. 모니터 상세의 일시정지·재개는 제목 줄 오른쪽이다(§4.1 상세 헤더). 제목 링크와 행 빈 공간의 상세 이동, 새 탭 동작은 유지한다.

목록은 `GET /services?type=http,tcp&include=checks`로 최근 체크와 진행 중인 장애를 함께 받는다. 대상마다 이력 API를 추가로 호출하지 않는다. 일반 목록 호출은 이 상세 필드를 생략한다. 체크 없음은 빈 배열, 확인할 수 없는 이력은 필드 생략으로 구분한다. 실패한 체크의 대기 시간을 응답 시간으로 표시하지 않는다. 모니터 상세(`UptimeMonitorDetail`, `ServerMonitorPage`)의 순서는 §4.7에 있다. 장애 여부로 업타임과 응답 시간이 자리를 바꾸지 않는다(§3.11).

요약 숫자는 **상태 필터**이기도 하다. 누르면 그 상태만(`?status=`, `aria-pressed`), 다시 누르면 해제한다. 표는 행마다 일시정지·재개를 제공한다. **일괄 작업**은 체크박스로 고르고(카드·표 두 보기 같음, 2026-12-19: 기본 보기인 표에 선택이 없어 일괄 작업이 숨어 있었다), 목록 뒤에서 화면 아래에 붙는 `N개 선택 · 일시정지 · 재개 · 삭제 · 선택 해제` 막대(`surface-float`, sticky)로 실행한다. 목록 위에 두었을 때는 체크하는 순간 목록이 72px 밀렸다(2026-12-23). 보기 방식을 바꿔도 선택은 남는다. 카드의 체크 상자에는 보이는 `선택`(12px)이 붙고, 표는 맨 앞 칸(`w-10`, 체크 상자는 칸 안쪽 16px에 서고 누르는 자리는 칸보다 넓다, 머리글은 낭독 전용 `선택`)이며 고른 행은 `surface-hover` 바탕이다. 검색·필터로 가려진 대상은 작업에서 빠진다. 실패한 대상만 선택에 남아 다시 시도할 수 있다. 누른 동작의 버튼만 진행 중으로 돌고, 작업 막대가 사라지면 포커스는 목록의 첫 체크 상자로 간다. 삭제 확인은 `모니터 N개를 삭제할까요?` / `모니터 삭제`, 실패 토스트는 `모니터 N개를 {동작}하지 못했습니다.`다(모니터 상세의 단건 삭제는 `{이름} 모니터를 삭제할까요?`). 고른 카드는 테두리와 바탕이 바뀌고(`border-accent bg-surface-hover`), 카드 제목은 줄을 바꾸고 주소는 `Truncate`이며, 값(`dd`)은 `type-label`이라 라벨(`type-caption`)과 갈린다. 행의 일시정지·재개 버튼과 카드 선택 상자(곧 일괄 작업)는 읽기 전용 계정에게 두지 않는다(§4.11). 일괄 작업은 서버 하나의 업타임 탭 안에서만 동작한다(여러 서버에 걸친 일괄 작업은 없다, 설계 문서 10절 4).

**~~메트릭 목록~~** (2026-11-07 ~ 2026-11-18) — 메뉴와 함께 없어졌다. 당시의 열은 `서비스 | 수집 | 확인 필요 | 메트릭 | 확인할 지표`였다. 판정은 서버로 옮겨 남았다: 임계값을 넘은 지표가 있는 앱은 서버의 메트릭 기능에서 확인 필요(`기준 초과`)이고, 원인 문구는 이 목록의 `확인할 지표` 표현(`기준 초과 <첫 지표> 외 N개`)을 이어 쓴다(§5.4).

목록 보기 전환은 텍스트 대신 Lucide `List`(표의 행·열 비교)와 `LayoutGrid`(카드 배열) 아이콘을 쓴다. 순서는 표 → 카드이며, 접근성 이름과 툴팁은 `표`·`카드`, 묶음 이름은 `보기 방식`이다(2026-12-07 전에는 `그리드`). 표 자체의 이름은 `{대상} 표`다.

**목록 조작의 자리** (2026-11-15, 2026-11-14 "보기 전환의 자리"를 대체, 대상 화면은 2026-11-18 기준). 메뉴 h1이 데스크톱에서 사라진 뒤(§3.4) 같은 조작이 메뉴마다 다른 자리에 있었다 — 당시 보기 전환은 업타임·메트릭·Docker 환경에서 검색 툴바, 로그·인프라·그룹에서 제목 줄, API에서 기간 줄이었고, 새로고침은 개요는 헤더, 업타임은 상태 줄, 메트릭·API는 툴바였다. 모든 목록 메뉴가 같은 세 층을 쓴다.
1. **화면 전체 조작은 헤더**: 새로고침은 `PageHeader`에서 주 액션 **앞**에 둔다 — 데스크톱은 `AppHeader` 오른쪽에 `[갱신 조작] [주 액션]`. 서버 목록의 헤더는 `[갱신 상태(시각·새로고침·자동 갱신 스위치)] [전체 로그] [서버 추가]`다(앞의 둘은 `meta`). 개요도 `meta`의 `RefreshStatus`(시각, 새로고침, `자동 갱신` 스위치)다. 자동 갱신 스위치는 `RefreshStatus`를 쓰는 모든 화면에 있다.
2. **툴바는 검색이나 필터가 있을 때만**: 왼쪽 검색, 그 옆 필터(상태 요약·연결 방식·기간·정렬). 새로고침과 보기 전환은 툴바에 두지 않는다. 둘 다 없는 화면은 툴바 줄을 만들지 않는다. 상태 요약(서버 목록의 장애·확인 필요·대기·정상, 업타임 탭의 장애·정상·확인 대기·일시정지)은 필터이므로 검색 오른쪽이다(2026-11-16) — 따로 한 줄이면 두 줄 모두 오른쪽 60%가 비었다. 서버 목록의 툴바는 검색, 상태 칩, 연결 방식뿐이다(2026-11-20, 갱신 시각과 `전체 로그`는 머리말로 옮겼다).
3. **보기 전환도 헤더, 목록 제목 줄은 없다** (2026-11-16): 메뉴 첫 화면의 목록은 메뉴 이름을 되풀이하는 제목(당시 `로그 서비스`·`인프라 대상`)과 개수 메타를 보이지 않는다 — 제목 줄이 이미 이름을 말했고, 제목을 빼자 메타와 토글만 남은 줄이 어정쩡했다(사용자 요청). `ListViewToggle`은 `PageHeader` children으로 **주 액션 바로 앞**에 두고 목록이 있을 때만 그린다: 데스크톱 `AppHeader`는 `[갱신 조작] [보기 전환] [주 액션]`. 목록 `section`에는 `sr-only` `h2`만 남겨 스크린리더 제목 탐색을 지킨다. 전체 개수는 메뉴 제목이(§3.4, 2026-11-21), 거른 개수는 검색창의 결과 수가 말한다. `PageHeader menu`는 조작을 `ControlDefaultsContext`로 감싼다: 데스크톱 헤더로 포털된 조작은 크기를 정하지 않은 `Button`·`ListViewToggle`이 32px(sm)이다. variant는 바꾸지 않는다: 주 액션은 primary다(서버 목록 머리말의 `서버 추가`). 빈 상태(EmptyState)의 연결 버튼과 대화상자는 그대로 primary다(헤더 버튼 안에서 대화상자를 열던 `MonitoringConnection`은 2026-11-18에 메뉴와 함께 없어졌다). 알림의 추가 버튼은 탭에 따라 `규칙 추가`·`채널 추가`다. 메뉴가 아닌 화면 안의 목록(전체 로그, 서버의 로그 탭 등)은 여러 섹션 중 하나라 제목 줄을 유지하고 보기 전환을 그 줄 오른쪽에 둔다. 서버의 업타임 탭은 탭 줄의 조작 자리(§4.6)에 `[보기 전환] [모니터 추가]`를 둔다.

알림은 탭이 패널을 바꾸므로 예외다 — 보기 전환은 데스크톱·모바일 모두 탭 줄 오른쪽 끝이고(데스크톱은 헤더와 같은 sm). 알림 탭에는 모바일·데스크톱 모두 아이콘이 없고, 380px보다 좁으면 라벨 앞의 `알림 `을 화면에서만 숨겨 폭을 낸다. 헤더 아래에 토글만 있는 줄을 두지 않는다. 메뉴 첫 화면 위의 안내 문장(`Docker Collector가 수집한 데이터는 Docker 환경에서 확인합니다.`)은 없앴다(2026-11-16, 사용자 요청). 서버 목록의 빈 상태는 `Docker 호스트라면 서버를 추가할 때 Docker Collector 설치를 선택하세요.`라고 쓴다.

**휴대폰(`sm` 미만)의 탭 안 조작은 본문을 밀어내지 않는다** (2026-12-18 점검, 390px에서 첫 데이터가 y≈660~950에 시작했다). 조작 하나당 한 줄을 쓰지 않고 44px 줄 두 개 안에 묶는다.
- 서버의 업타임 탭: 탭 줄 아래 조작 줄을 따로 두지 않고 **검색 · 보기 전환 · 추가(아이콘만, `collapseLabel`)가 한 줄**이다(`UptimeMonitorList controlsBesideSearch`). 상태 칩은 그다음 줄이다. 넓은 화면은 그대로 탭 줄의 조작 자리다.
- 로그(서버의 로그 탭, 앱·컨테이너의 로그 탭, `ServiceLogsTab`): **검색 · 레벨 · `실시간`이 한 줄**이다. 검색창이 약 110px이라 자리 표시는 예시 대신 `메시지 검색`이다(예시 `예: connection refused`는 잘렸다). 넓은 화면에 있는 `검색` 버튼을 두지 않고 키보드의 검색 키(`enterKeyHint="search"`)로 검색한다. 레벨은 여섯 칸 버튼 대신 공용 `Select`(이름 `레벨 필터`, 첫 선택지 `전체 레벨`)이고 `레벨 필터` 글자는 보이지 않는다. 걸어 둔 조건의 칩은 그 줄 뒤로 간다. **로그 발생량 차트는 접혀** 제목·레벨별 합계 한 줄(카드 높이 약 76~96px)이고 제목(`aria-expanded` 버튼)을 누르면 펼친다. 차트에서 구간을 골랐으면 펼친 채다.

**목록 행 높이는 내용으로만 달라진다.** `ResourceTable` 칸에 바로 놓인 아이콘 버튼(28~44px)은 위아래를 당겨 첫 줄(20px) 높이만 차지한다(사용자 표의 행이 57px에서 내용 높이로 줄었다). 행 안의 인라인 버튼(로그의 요청 칸, 경로 링크)도 행을 키우지 않게 한다: 로그 행은 펼침 버튼처럼 `-my-1.5`, 요청 행은 첫 칸에 `min-h-8`(버튼 높이)을 주고 셀 여백을 `py-2`로 둔다. 버튼이 있는 행만 높아져 목록이 들쭉날쭉했다. 손으로 만든 API 요청·Endpoint·트레이스 표의 행은 `align-top`이고, 숫자·시간 칸은 값을 `flex min-h-8 items-center justify-end` 줄에 넣어 첫 칸 버튼의 첫 줄 가운데에 세운다(오류 문장이 붙은 행에서도 첫 줄이 한 높이다).

**반복 패턴 목록은 상위 5개**를 먼저 보이고 `전체 보기 (N)`로 펼친다. 20행이 이어지면 위의 서비스 목록보다 길어졌다.

**거르는 조작은 거르는 대상의 제목 아래에 둔다.** 앱 페이지와 컨테이너 페이지의 API 요청 탭의 검색·`오류만`은 "요청 결과" 제목과 표 사이다 — 제목 위에 있으면 위의 Endpoint 표를 거르는 것처럼 읽혔다.

**카드 안 보조 표** — 패딩 있는 카드 안의 짧은 기록(업타임 체크 기록). 헤더 채움 없이 `type-caption text-text-muted`, 래퍼 `-mx-2` + 셀 `px-2`로 글자를 카드 좌측 기준선에 맞춘다(§4.1 "카드의 좌측 기준선은 하나다").

**정렬할 수 있는 머리**(`SortButton`과 `ariaSort`: 알림 규칙 표와 컨테이너 표의 CPU·메모리)는 정렬한 열에만 화살표가 늘 보인다. 다른 열의 화살표는 자리만 두고 가리키거나 키보드로 닿을 때 흐리게 보인다(2026-12-08: 세 열 모두 ↑이라 어느 열로 정렬했는지 굵기로만 갈렸다). 정렬한 열이든 아니든 가리키면 머리 글자와 화살표 뒤에 `surface-hover` 채움이 나온다(2027-01-03: 정렬한 열은 누르면 방향이 뒤집히는데 커서만 바뀌었다).

**알림 규칙 표** (2026-12-20). 열은 `규칙 | 켜짐 | 발동 | 심각도 | 대상 | 조건 | 채널 | 작업`이다. 시각 순서는 증상 → 원인 → 설정 값이다.
- **발동 칸**(`RuleFiring`)은 지금 울리는지 말하는 상태 칸이라 켜짐 바로 다음이고 가장 늦게(`@xl`) 숨는다. 숨으면 규칙 이름 아래 줄로 접힌다. 진행 중이면 `StatusLight` `발동 중`과 그 아래 `12분째`(`type-caption-stack`, 글자색은 `STATUS_TEXT`)이고, 모양은 규칙 심각도다(심각 = 장애 네모, 경고 = 확인 필요 세모, `incidentTone`). 아니면 흐린 `45분 전`, 발동한 적 없으면 `NoValue`(`발동한 적 없음`)다. 진행 중은 백엔드 `AlertRule.firingSince`(인프라·API 요청 규칙은 열린 위반, 업타임 규칙은 첫 알림부터 복구까지)다. 로그·메트릭 규칙은 한 건마다 알리고 복구가 없어 진행 중이 없다. 2026-12-20 전에는 맨 오른쪽 흐린 `최근 발동`뿐이라 발동한 적 없는 행의 `-`와 무게가 같았다.
- **기본 정렬은 발동**(`compareRuleStatus`): 발동 중 → 최근에 발동한 것 → 심각도 → 증상(업타임·API 요청) → 원인(로그·메트릭·인프라) → 이름. 심각도 정렬도 같은 심각도 안에서는 증상이 먼저다. 카드 보기와 모바일 목록도 같은 순서다.
- **대상 칸은 그 규칙이 보는 차트로 가는 텍스트 링크**(`RuleTargetLink`, 경로는 `alertTargetPath`, `alertRulesPath`의 반대): 업타임은 모니터, API 요청·메트릭·로그는 앱(또는 컨테이너)의 그 탭, 인프라는 서버의 인프라 탭이다. 대상 화면의 차트가 이미 규칙선을 그리므로 따라가면 같은 기준이 선으로 보인다. 대상이 전체이거나 지워졌으면 글자다. 반대로 대상 화면의 `알림 규칙`은 백엔드가 그 대상에 평가하는 규칙을 모두 보인다(`ruleAppliesTo`): 그 대상을 겨눈 규칙과 `모든 컨테이너` 같은 전체 대상 규칙이다. 차트의 기준선은 그 대상을 겨눈 규칙만 그린다(`matchesAlertTarget`). 행 자체는 이동하지 않으므로 hover 채움은 그대로다(켜짐·수정·삭제가 행 안에 있다).

**발송 기록 행** (2026-12-20). 한 행이 알림 하나다(`groupDeliveries`): 여러 채널로 보낸 알림은 채널 칸에 채널을 줄마다 적는다. 상태는 모두 실패하면 `실패`, 일부만 실패하면 `일부 실패`이고, 일부 실패일 때 실패한 채널 옆에 장애 네모를 둔다. 실패 사유는 메시지 아래에 채널 이름을 붙여 적는다. 쪽 넘김·칩·검색 결과의 건수는 발송 단위라 `발송 28건`처럼 무엇을 셌는지 적는다. 7일 성공률 카드는 없다: 칩 `실패`의 개수가 같은 말을 한다. `규칙` 칸의 둘째 줄은 유형 대신 대상이다(규칙 표와 같은 이름, 규칙이 없으면 응답의 `hostName`·`serviceName`). 전체 대상 규칙이면 `모든 업타임 대상`이 아니라 실제로 알린 대상 하나를 보인다(2026-12-25, `sentRule`: 알림 문장에는 대상 이름이 없다). 규칙 이름이 `data-row-link`이고 행 전체가 한 곳으로 간다(`deliveryPaths`, §4.5 상세로 이동하는 행, 좁은 표에서는 접힌 줄의 이름이 같은 링크다). 그 알림을 만든 장애·규칙 위반이 있으면(`NotificationHistory.incidentId`) 그 장애 화면(`/incidents/:id`)이고, 없으면(컨테이너, 메트릭, 로그, API 상태 코드, 복구 알림) 대상의 화면을 알린 시각이 든 기간(`incidentRange`)으로 연다. 메트릭은 그 그래프를 펼친 채다. 장애 화면으로 가는 행만 대상 이름이 따로 링크이고, 역시 알린 시각을 연다: 같은 곳으로 가는 링크를 둘 두지 않는다. 규칙이나 대상이 지워진 알림과 시스템 알림은 갈 곳이 없어 hover 채움도 커서도 없다. 카드 보기는 카드 전체가 같은 곳으로 간다(`CARD_LINK`).

**헤더에 `uppercase`·`tracking-wider`를 걸지 않는다.** 영어 헤더(`Span`)도 옆 헤더와 같은 모양으로 둔다(§2.5).

### 4.6 탭 (2026-10-09)

**패널을 바꾸면 탭, 같은 데이터의 보기·필터를 바꾸면 `SegmentedControl`이다.** 탭은 `role="tablist"`/`role="tab"` + `aria-selected`, `SegmentedControl`은 `aria-pressed`다. 탭은 위치가 아니므로 브레드크럼에 넣지 않는다(§3.4).

**공용 `Tabs`** (2026-11-18, [`components/common/Tabs.tsx`](src/components/common/Tabs.tsx)) — 서버 상세, 앱 페이지, 컨테이너 페이지(`ContainerTabs`), 알림 데스크톱이 쓴다. 이전에는 `ContainerTabs`가 자기 탭 줄을 그렸다.
- **밑줄 탭**: 탭은 `border-b-2 py-2.5 type-label`이고 좌우 패딩이 없다(사이 24px, `sm`부터 28px. 누르는 영역은 `before`가 사이 간격을 반씩 채운다). 선택은 `border-text text-text`(2026-12-22, 그전 `border-accent`. 선택은 강조색이 아니다, §1.4), 비선택은 `border-transparent text-text-muted hover:text-text`. 탭 아래 전폭 기준선은 두지 않는다(§3.1). **라벨을 `action`으로 칠하지 않는다** — 밑줄이 이미 선택을 말한다(§4.1 `secondary` 라벨을 칠하지 않는 것과 같은 이유). 첫 탭의 글자와 밑줄이 모두 h1·본문과 같은 세로선에서 시작한다(목록의 상태 탭 `FilterChips variant="tabs"`와 같다. 2026-12-22, 그전에는 탭 `px-4`만큼 줄을 왼쪽으로 펼쳐 밑줄만 본문 선보다 16px 앞에서 시작했다). 강제 색상 모드는 투명한 밑줄도 글자색으로 칠해 모든 탭에 밑줄이 생기므로, 선택 밑줄은 `forced-colors:border-[Highlight]`, 비선택은 `forced-colors:border-[Canvas]`다(`FilterChips variant="tabs"`의 선택 밑줄도 `Highlight`).
- **상태 모양**(8px `StatusShape`, 장애 네모·확인 필요 세모): 장애나 확인 필요인 기능의 탭에만 `tone`을 주고, 점의 이름은 `toneLabel`(`role="img"`, §5.2)이다. 정상인 탭에는 점이 없다. 알림 링크나 옛 주소로 다른 탭에 바로 들어와도 어느 기능에 문제가 있는지 보여야 한다. 이름 없이 점만 주면 점은 `aria-hidden`이 되므로 `toneLabel`을 함께 준다. 점이 있는 탭은 마우스를 올리거나 키보드로 포커스하면 툴팁으로 `toneLabel`(`확인 필요`, `오류율 기준 초과`, `기준 초과` 등)을 보인다(2026-11-19). 점은 탭 버튼 안이라 따로 포커스를 받지 못하므로 탭 버튼이 툴팁의 트리거다.
- **보조 문구**(`caption`, `type-caption text-text-faint`): `연결 전`은 대상이 없는 기능이고 탭 글자를 `muted`(`text-text-faint`)로 흐린다. 선택은 가능하다(연결 안내가 나온다). `확인 불가`는 대상 목록을 불러오지 못했거나 이전에 불러온 목록인 기능이다(`capabilityUnverified`). 연결 전이 아니므로 흐리게 두지 않고 상태 점도 붙이지 않는다(§5.4). 보조 문구 앞에는 `sr-only` 쉼표를 두어 이름이 `메트릭, 연결 전`처럼 끊어 읽힌다(전에는 `로그연결 전`). 패널은 선택된 탭의 것 하나만 그리므로 `aria-controls`는 선택된 탭에만 단다.
- **대상 수는 화면에 숫자로 그리지 않는다.** 탭 옆 숫자가 오류 건수로 읽힌다. `srDetail`(`, 모니터 2개`)로 접근 가능한 이름에만 담는다. Docker가 모으는 로그·API 요청·메트릭 탭은 `, 컨테이너 N개`를 더하고, 직접 연결한 앱이 없으면 `앱 0개`를 읽지 않는다. 컨테이너 목록을 불러오지 못했으면 컨테이너 개수는 뺀다. 컨테이너 탭은 `, N개`다. 탭 줄 오른쪽 조작 묶음의 이름은 `{탭} 탭 조작`이다.
- **키보드**: 선택된 탭 하나만 Tab 순서에 있고(`tabIndex` 0/-1), ←/→로 옮긴다(끝에서 반대쪽으로 돈다). Home·End는 처음과 끝이다. 키로 옮기면 `onChange(key, 'keyboard')`이고 포커스가 새 탭으로 간다. 서버 상세, 앱 페이지, 컨테이너 페이지는 첫 키보드 이동만 기록을 쌓고 이어지는 키보드 이동은 그 기록을 덮어써서, 뒤로 가기 한 번이면 키보드 탐색을 시작한 탭으로 돌아간다. 마우스 이동은 매번 쌓인다.
- **넘침**: 탭 줄은 줄바꿈하지 않고, 넘치면 탭 줄만 가로로 민다(320px에서도 페이지는 가로로 넘치지 않는다). 넘침은 `scroll-strip`이 맡는다(§3.9): 세로는 자르고(예전 `FilterChips` 탭 줄은 `overflow-x-auto`만 있어 1px 세로 스크롤바가 생겼다), 스크롤바 막대는 숨기고, 넘친 쪽 가장자리를 흐리고, 포커스 링(2px + 간격 2px)과 밑줄이 들어갈 안쪽 4px을 같은 만큼 끌어당긴다. 탭 줄에는 `data-scroll-x`를 함께 단다. 주소로 바로 들어와 선택된 탭이 줄 밖에 있으면 탭 줄의 `scrollLeft`만 맞춰 보이게 한다. `scrollIntoView`는 탭 줄이 화면 밖이면 페이지까지 세로로 움직였다. 맞출 때 양쪽에 32px을 남겨 이웃 탭이 엿보이게 하고, 웹폰트가 늦게 오면 한 번 더 맞춘다. 줄이 넘치면 가려진 쪽에 꺾쇠(`ChevronLeft`·`ChevronRight`, `aria-hidden`)를 보인다. 가려진 탭에 상태 모양이 있으면 꺾쇠 옆에 가장 나쁜 것 하나를 8px로 둔다(2026-12-23): 인프라가 마지막 탭이라 휴대폰에서 `확인 필요`가 줄 밖에 있었다. 꺾쇠는 표시일 뿐이고 이동은 스와이프와 방향키가 한다.

**서버 상세는 탭을 경로로 표현한다** (2026-11-18) — `/servers/<id>`(개요), `/servers/<id>/uptime`, 모니터는 자기 페이지 `/servers/<id>/monitors/<monitorId>`(옛 `/uptime/<monitorId>`는 옮긴다). `?tab=`을 쓰지 않는 것은 API 요청 탭의 요청 쿼리가 이미 `?tab=requests|traces`를 쓰기 때문이다. 탭을 바꾸면 주소가 바뀌어 뒤로 가기로 돌아온다. 고른 기간(`?range=`)은 탭을 옮겨도 남는다(2026-12-28): 기간이 없는 탭(개요, 업타임)은 읽지 않고 주소에만 둔다. 컨테이너 탭은 지난 시간만 읽는다(§4.16). **나머지 조건은 탭마다 기억한다**(2026-12-31, `tabSearch`): 요청의 검색과 `오류만`, 로그의 레벨과 검색은 다른 탭에 갔다 와도 남고, 다른 탭의 주소에는 붙지 않는다. API 요청과 로그는 고른 앱을 함께 쓰고, 앱이 바뀌었으면 앞 앱의 조건은 버린다. 서버를 떠나면 잊는다. **이미 선택된 탭을 다시 누르면 쿼리 없는 그 탭의 첫 화면으로 간다**(대상 상세나 필터를 걸어 둔 상태에서 탭의 처음으로 돌아가는 길이다). 앱·컨테이너 페이지는 `?tab=`이다. **Docker Collector가 있는 서버는 `/servers/<id>/containers`(컨테이너 탭)를 더 갖는다**(2026-11-22, ADR 0012): 탭은 개요 바로 다음이고(`DockerContainersPanel`), 위에서 아래로 장애 배너(`IncidentBanners`) → `컨테이너`(전체 개수와 0보다 큰 상태별 개수, 개요와 같다. 컨테이너가 있을 때만 보기 전환) → `업타임 · 90일` → `장애 이력 · 30일 · N건`(100건이면 `N건 이상`, 다섯 건 뒤 `장애 N건 더 보기`) | `이벤트`(`@4xl`부터 두 열)다. 표의 열은 컨테이너 이름(아래 이미지) → 상태 → 재시작 → 상태 코드와 응답 시간(`@5xl`, 좁으면 이름 아래) → CPU → 메모리(`@2xl`, 좁으면 이름 아래)이고, 볼 것이 먼저다(`byContainerState`: 장애·확인 필요·대기·정상, 같으면 이름순). 체크 주소는 컨테이너 페이지의 `컨테이너 정보`에 있다. **CPU·메모리 칸**(`ContainerUsageCell`, 2027-01-01)은 최근 6시간의 작은 선(`Sparkline small`, `@4xl`)과 지금 값이고, 메모리 한도가 있으면 아래 줄에 `한도 1 GB`다. 지난 시간을 골랐으면 그 시간의 선과 평균이고 아래 줄은 `최대 995 MB`다(§4.16). CPU는 서버의 모든 코어를 100%로 본 비율이고 코어 수를 모르면 `0.4코어`다. 한도의 90%부터 값과 선이 `attn`이지만 컨테이너의 상태는 바꾸지 않는다. 열 머리를 누르면 많이 쓰는 순서이고 다시 누르면 볼 것이 먼저인 순서로 돌아간다(`?sort=cpu|memory`). 모든 컨테이너의 값은 요청 하나(`/container-usage`)로 받고, 늦으면 빈 칸이라 줄 높이가 바뀌지 않는다. 값이 없으면 까닭이 붙은 `-`이고, 옛 Docker Collector라 모두 비면 표 위에 업데이트 안내를 한 번 쓴다. 장애 이력·이벤트는 불러오는 중(`role="status"` 자리 표시), 실패(구역 안 `LoadErrorBanner inline`), 없음(`30일 동안 장애 없음`, `이벤트 없음`)을 나눈다. 목록 조회 실패는 0개가 아니라 `컨테이너를 불러오지 못했습니다` 배너이고 탭의 보조 문구는 `확인 불가`다. 빈 목록은 설치 전 `Docker Collector를 설치하면 컨테이너가 표시됩니다.`, 설치 뒤 `컨테이너가 없습니다` + `설정 가이드 보기`다. 복구된 장애는 중립 글자 `복구` + 끝난 장애 모양(`ResolvedMark`, 흐린 빈 동그라미. 개요의 최근 장애와 같다. 대기의 점선 동그라미가 아니다: 끝난 장애는 기다리는 것이 아니다), 진행 중은 `crit-text`다. 컨테이너 탭이 없는 서버의 그 주소는 개요로 간다. Docker Collector가 모으는 데이터는 같은 서버의 기능 탭에 붙는다: 인프라 탭의 호스트 2×2 추세, 로그 탭의 `컨테이너 로그`, API 요청 탭의 Docker 요청(앱이 없으면 차트 위에 `모든 컨테이너` 범위 줄: 연결 버튼은 앱이 있을 때와 같은 자리이고 카드 머리에는 합계만이다), 메트릭 탭의 컨테이너 메트릭(`DockerDataSections`). Docker가 어느 기능을 모으는지는 `dockerCollects` 하나가 정한다(프로필이 비면 메트릭을 포함한 모든 기능, 설정 가이드와 같다): 탭 상태, 낭독 개수, 개요의 연결 제안, 탭 본문이 같은 판정을 쓴다. 이 구역들도 불러오는 중(`{구역} 불러오는 중…`), 실패(다시 시도), 받은 것 없음(`아직 수집된 인프라 데이터가 없습니다`)을 나눈다. 개요에는 지표 카드 다음에 `컨테이너` 섹션이 선다(§4.7). 설정 가이드(`MonitoringSetupPanel`)는 설정이 끝나지 않았을 때만 개요 맨 위(장애 배너 위)이고, 끝나면 개요 내용 아래로 간다.

**~~Docker 환경 상세도 탭을 경로로 표현한다~~** (2026-11-19, 2026-11-22 화면과 함께 없어짐 — 옛 `/agents/<id>/<tab>`은 같은 키의 서버 탭으로 간다) — `/agents/<id>`(개요), `/agents/<id>/infrastructure`·`/logs`·`/api`. 섹션 여섯 개를 세로로 쌓은 스크롤 화면이라 로그·요청 추이가 서비스 목록 아래로 멀었고, 서버 상세·Docker 서비스 상세와 같은 깊이인데 형식이 달랐다(사용자 요청). **서비스 목록은 개요 탭**이다: 이 화면의 주 내용이고(어느 서비스가 죽었는지 보고 들어간다), 진행 중 장애·90일 업타임·장애 이력·타임라인·설정 가이드가 함께 있다. 설정 가이드는 탭 위에 두면 모든 탭에서 탭 줄을 밀어내서 개요로 옮겼다. 수집하지 않는 기능의 탭은 두지 않고(`profile.capabilities`), 없는 탭 주소는 개요로 보낸다. 메트릭 탭은 없다: Docker 메트릭은 서비스 목록의 열로만 보인다.

**탭 줄의 오른쪽 끝은 현재 탭의 조작 자리다** (2026-11-18). 서버·앱·컨테이너 페이지가 같은 `TabRow`를 쓰고, 서버의 탭은 자기 조작을 이 자리로 포털한다(`TabAction`): 기간 선택(§4.16), `업타임 모니터 추가`(§4.1)와 업타임 목록의 보기 전환(추가 앞). 로그·API 요청·메트릭 탭의 `앱 연결`은 범위 줄(§4.7)에 있다. 연결 전인 탭은 연결 안내 안에 주 버튼이 있으므로 비어 있다. 조작이 있든 없든 탭 줄의 높이는 같다. 탭과 한 줄에 들어가지 않으면(좁은 폭, 이름이 긴 지난 시간) 탭 아래 오른쪽으로 내려가고 탭은 잘리지 않는다. 비어 있으면 높이가 없다. 모바일(< sm)에서 그 줄은 폭 전체이고 조작이 오른쪽 끝이다. 패널 안에 조작만 있는 줄을 따로 두지 않는다. 대상(앱, 모니터)은 자기 페이지라 이 자리에 복귀 링크를 두지 않는다(2026-11-21, 그전에는 `TabBackLink`가 맨 앞이었다).

**탭 안에서 같은 데이터의 보기를 바꾸는 것은 `SegmentedControl`이다. 탭 줄을 두 겹으로 쌓지 않는다.** 대상 상세(컨테이너 페이지, 앱 페이지)에서 요청과 트레이스는 한 탭 줄의 두 탭이다(2026-11-21, 그전에는 서버 탭 안 API 요청 패널의 `요청`/`트레이스` 전환이었다). 서버의 로그·API 요청·메트릭 탭에서 대상을 고르는 것은 범위 줄의 공용 `Select`다(§4.7).

**공용 `Tabs`가 아닌 탭** (2026-12-07 기준. 알림 데스크톱 탭은 2026-12-07에 공용 `Tabs`(`idPrefix="alerts"`)로 옮겼다)
- **세그먼트 모양 탭** — 모바일에서 화면 폭을 탭 수로 나눠 쓰는 자리(알림 모바일). 모양은 `SegmentedControl`과 같다: 트랙은 눌린 바탕(`bg-sunken` + `edge`, 반경 10px), 선택 칸은 8px(`rounded-lg`)의 `SELECTED_CELL`(강제 색상 포함)이다. 선택 칸의 선은 옅은 `edge`이고 고대비 설정에서만 `control-border`다(§4.1). 380px보다 좁으면 라벨 앞의 `알림 `을 화면에서만 숨긴다(`sr-only`, 접근 가능한 이름은 `알림 규칙` 그대로): 320px에서 세 탭의 글자가 겹쳤다. 키보드는 공용 `Tabs`와 같다(선택된 탭 하나만 Tab 순서, ←/→로 돌고 Home·End, 키로 옮기면 포커스가 새 탭으로). 탭의 개수는 화면에 그리지 않고 `sr-only`로 이름에만 둔다.

### 4.7 서버 상세의 본문 (2026-11-18)

장애 원인이 전부 현재 탭에 있으면 머리말의 `원인 보기` 링크를 생략한다. 앱 메타는 상태와 연결 두 줄이다. 연결 줄의 조용한 `연결 정보`를 펼치면 키와 연결 속성이 보인다. 인프라 탭에서는 연결 속성을 차트 뒤에 둔다.

**대상 상세의 위계** (2026-11-21). 대상(앱, 모니터)은 자기 페이지가 있어 서버 화면이 대상을 그리지 않는다. 그래서 서버 이름(h1)은 늘 `type-page-title`이다. #151에서 탭 안에 대상을 열면 서버 이름을 16px로 낮추던 `PageHeader subordinateTitle`과 `ServerHeader targetOpen`은 지웠다. 대상 페이지에서는 대상 이름이 h1(24/600, `type-page-title`)이고 서버는 크럼에만 있다.

**대상 상세의 틀** (2026-11-21, 소유자 결정: 대상 하나 = 한 페이지). 업타임 모니터, 직접 연결한 앱, 컨테이너의 상세는 연결 방식과 상관없이 같은 머리말과 같은 수치를 쓴다. 컨테이너 페이지, 직접 연결한 앱의 페이지, 업타임 모니터의 페이지가 이 틀을 쓴다.
- **머리말은 `TargetHeader` 하나다**(`features/targets/TargetHeader.tsx`): 제목(`type-page-title` 28/500) → 상태 줄. 모니터와 컨테이너는 상태 한 줄이 전부이고(`DetailMeta oneLine`, 2026-12-25), 앱은 상태 줄 아래에 **연결 줄**과 접힌 속성이 한 줄 더 있다. 넓은 화면의 `RefreshStatus`·목록 복귀는 상단 줄(`AppHeader`) 오른쪽이고, 제목 줄의 조작은 32px다. 제목 줄 오른쪽에 주 조작과 `더보기`(§4.1 상세 헤더)다. 기간 선택은 넓은 화면에서 탭 줄의 오른쪽 끝이고, 탭이 없는 업타임 모니터는 응답 시간 카드 제목 줄 오른쪽이다(§4.16). 좁은 화면(`lg` 미만)은 복귀 링크가 맨 위 줄이고, 갱신 상태는 기간 선택과 같은 44px 한 줄이다(`RefreshStatus short`, 기간 선택이 없는 대상은 복귀 링크와 같은 줄). 기간과 갱신이 한 줄씩이면 탭이 390px에서 y≈490에 시작했다(2026-12-18 점검, 지금은 y≈430).
- **앱 머리말의 상태 줄은 앱의 건강을 말한다**(2026-12-20): 트레이스를 받는 앱은 첫 항목이 RED 한 줄 `최근 10분 · 요청 73건 · 오류율 41.1% · p95 1,032 ms`(13/500 `text-text`, `RecentRequestLine`)과 지난주와 견준 판정(중립 아이콘)이고, 오류율이 기준(20%)을 넘으면 그 앞에 `▲ 확인 필요`다. `▲`는 탭의 표시와 같은 서버 상태 판정(§5.4)에서 온다. **API 요청 탭에서는 수치와 판정을 빼고 `▲ 확인 필요`만 남긴다**(2026-12-25): 그 탭의 첫 세 칸이 같은 값을 다시 보였다. 수집 상태는 문제가 있을 때만 모양과 함께 남고(`수신 대기`, `연결 중지됨`, `확인 불가`, `기준 초과`), 받고 있으면(`수집 중`) 모양 없이 `마지막 수신 …`만 둔다(`PanelStatus.receiving`): 수신 여부는 건강이 아닌데 초록 동그라미가 붙어 오류율 41%인 앱이 `● 수집 중`으로 정상처럼 읽혔다. 서버의 로그·API 요청 탭 앱 범위 줄도 `수집 중`을 모양 없는 글자로 쓴다.
- **연결 줄은 대상이 어떻게 연결되어 있는지를 한 자리에서 말한다**(`DetailMeta connection`, `data-connection`): `연결 Docker Collector · <모으는 데이터 유형>`(예: `컨테이너 상태·API 요청·로그`, 서버 이름은 크럼에 있다, 2026-11-22), `연결 OpenTelemetry · <받는 신호>`. 컨테이너의 연결 줄은 접힌 `컨테이너 정보` 안에 있다. 업타임 모니터는 연결 줄이 없다: EveryUp이 직접 확인하므로 상태 줄의 주소와 방식이 곧 연결이다. 오른쪽에 방식마다 조작 하나를 둔다: Docker는 수집이 서버 단위라 `설정 가이드`(그 서버의 개요), 직접 연결은 데이터를 더하는 곳. 좁은 화면(`lg` 미만)에서 기간 선택이 있는 대상은 복귀 링크 줄의 오른쪽 끝에 아이콘·방식·조작을 두고, 세부는 머리말의 연결 자리에 따로 보인다. 기간 선택이 없는 대상은 복귀 링크 줄에 갱신 상태를 두고 연결 줄 전체(조작 포함)를 머리말에 둔다. 복귀 링크의 이름(긴 서버 이름)은 자르지 않고 줄을 바꾼다. 처음에는 좁은 화면에도 한 줄을 따로 두어 탭 줄이 76px 내려갔고, 탭 → 첫 내용을 줄인 정리(#141)를 되돌렸다. 연결 설정 흐름 자체는 이 틀이 바꾸지 않는다.
- **업타임 수치는 한 카드다**(`uptimeStat`): `업타임 · 90일` 하나가 큰 수치이고 값 아래 보조 줄이 긴 기간부터 `30일 99.98% · 24시간 99.55%`다. HTTPS면 `인증서 만료` 카드가 옆에 붙는다. Docker 컨테이너는 같은 카드를 `응답률 · 90일`로 부른다(§2.7). 대표 업타임은 90일이다(2026-12-19 오너 결정, 2026-10-26의 `24시간이 큰 수치, 90일은 띠 머리글` 결정을 바꿨다: 90일만 12px 캡션이라 세 기간이 한 줄에서 비교되지 않았다). 목록의 90일 값(`uptime90d`)은 상세 90일 띠의 값과 같은 계산(체크가 있는 날의 평균)이다. 순서는 업타임 → 응답 시간이고, 모니터의 장애 이력은 맨 아래다(2026-12-25). 진행 중 장애가 있으면 그 앞에 장애 카드가 온다(장애 우선 배치, 아래). 평균 응답은 체크 응답 시간 카드의 `평균 응답`(성공한 체크 수로 가중)에만 있다. Docker 서비스는 일별 업타임(30일·90일, 체크 수로 가중)과 24시간 이력에서 같은 값을 계산한다. 예전의 `24시간 체크`·`90일 장애` 칸은 띠(`일부 실패 N일`)와 응답 시간 카드(`체크 N회 중 실패 N회`)가 이미 말하므로 없앴다.
- **컨테이너도 서버 아래에 자기 페이지가 있다** (2026-11-22, `ServerContainerPage`, `/servers/:serverId/containers/:key?tab=uptime|logs|requests|traces|metrics|infra`, `uptime`이 첫 탭 `개요`, ADR 0012). 크럼은 `서버 › <서버> › <컨테이너>`로 앱 페이지와 같고, 서버의 Docker Collector(`agents.serverId`)를 찾아 그 Collector의 컨테이너를 키로 찾는다. 키는 주소의 원래 조각을 읽는다(인코딩된 `/`). 서버의 `컨테이너` 탭이나 로그 탭에서 열었으면 `컨테이너 목록`으로 돌아가는 링크가 있다. 옛 주소 `/services/:agentId/:key`는 같은 ID의 서버로 쿼리·해시·state를 넘겨 옮긴다(`LegacyContainerRedirect`). 장애 이력의 `targetPath`도 이 주소다(백엔드 `incidents.go`, Docker Collector의 연결을 해제해 서버가 없으면 옛 주소).
- **직접 연결한 앱은 자기 페이지가 있다** (2026-11-21, `ServerAppPage`, `/servers/:serverId/apps/:appId?tab=logs|requests|traces|metrics`. 머리말·탭 본문·탭 상태·이 앱에 더하기는 `features/servers/app/`에 있다). 예전에는 같은 앱이 서버의 로그·API 요청·메트릭 탭에 따로 나와 "앱 하나"를 한 번에 볼 수 없었다. 탭 이름과 순서, 주소의 `tab` 값은 Docker 서비스 상세와 같다(업타임·인프라는 앱에 없다). 앱이 보내지 않는 데이터 유형은 흐린 `연결 전` 탭이고, 그 본문은 이 앱에 그 유형을 더하는 연결 안내다(대화 상자는 고를 것 없이 이 앱에 더한다). 탭 순서는 `API 요청 · 트레이스 · 로그 · 메트릭`이다(2026-12-20, 전에는 로그가 먼저): 증상(요청 오류율·지연 → 그 요청의 트레이스)이 먼저, 원인을 찾는 로그와 런타임 메트릭이 뒤다. 컨테이너 페이지도 `개요` 다음 같은 순서다. `?tab`이 없으면 첫 탭은 앱이 받는 데이터로 고른다(API 요청 > 로그 > 메트릭, `appCapability`).
  - 연결 줄: `연결 OpenTelemetry · <받는 신호> 수신`. 조작은 받지 않는 유형이 있으면 `데이터 연결`(그 유형의 탭으로 옮기면서 연결 대화 상자를 연다. 둘 이상이면 고르는 메뉴, `OverflowMenu textTrigger`), 다 받으면 조작이 없다: 키 재발급은 `연결 정보`의 API Key 옆 `API Key 재발급` 하나다(2026-12-08, 같은 동작이 `설정 다시 받기`라는 다른 이름으로 연결 줄에도 있었다). 한 번도 받지 못한 신호의 탭은 빈 상태의 `API Key 재발급`이 안내한다(`연결 정보`는 접혀 있어 두 버튼이 함께 보이지 않는다). 옮기기, `연결 중지`(수집 중일 때만), 연결 해제(마지막 유형이면 삭제)는 `더보기`다(2026-12-18 전에는 `연결 중지`가 상태 줄에 있었다). 연결 해제의 대상은 열린 탭의 데이터 유형이다.
  - **서버의 로그·API 요청·메트릭 탭은 전체로 시작한다** (로그·API 요청 2027-01-03, 메트릭 2026-12-17 소유자 결정. `ServerAppTab` 하나가 세 탭을 그린다). 그 데이터를 보내는 앱과 Docker Collector가 아는 컨테이너를 함께 보이고, 범위 줄의 대상 선택기로 하나만 좁힌다. 좁히면 그 앱·컨테이너 페이지의 탭과 같은 본문이다(`AppTabPanel`, `AgentServiceLogsTab`). 그래서 Docker가 있든 없든 같은 모양이다. 서버 전체는 `/servers/:id/…` 조회 하나가 센다: 대상마다 따로 불러 브라우저에서 합치면 쪽과 전체 건수가 맞지 않는다.
    - 범위 줄(`data-app-scope`, 세 탭이 같은 틀 `ScopeBar`): 왼쪽에 대상이 **둘 이상이면 선택기**(`TargetSelect`. 첫 값이 `전체`, 선택지는 `이름 · 앱|컨테이너`, 256px. 앱은 확인이 필요한 것부터, 컨테이너는 그 뒤다. 휴대폰은 폭 전체), **하나면 그 이름**(그 페이지로 가는 밑줄 링크), 이어서 고른 앱의 상태(`StatusLight`, `수집 중`·`수신 대기`·`기준 초과`·`연결 중지됨`·`확인 불가`. API 요청 탭의 `오류율 기준 초과`는 바로 아래 오류율 칸이 말하므로 쓰지 않는다)와 `마지막 수신 12-10 14:00`(흐린 글자, 이전 정보면 숨긴다), 대상이 둘 이상이면 `앱 정보`·`컨테이너 정보`(그 페이지). 앱 이름은 선택기와 링크 모두 500이다. 오른쪽에는 세 탭 모두 연결 버튼을 둔다. 기간은 탭 줄의 오른쪽 끝이고(§4.16), 좁은 화면(`lg` 미만)에서만 연결 버튼 앞이다. 앱·컨테이너 페이지의 로그 기간은 태블릿(`sm` 이상 `lg` 미만)에서만 필터 줄의 `실시간` 앞이고, 줄이 바뀌어도 둘은 함께 오른쪽 끝에 남는다. 건수와 목록은 8px(`label`)로 묶는다. 휴대폰에서는 **대상 선택(이름)·기간·`더보기`가 44px 한 줄**이고 상태·마지막 수신·`앱 정보`는 그 아래 줄이다(`ScopeBar meta`). 연결은 `더보기` 안의 `앱 연결`이다: 기간 옆 `+` 아이콘만으로는 무엇을 더하는지 몰랐다(2026-12-18 점검). 기간 칸은 좌우 여백 10px이고, 선택기가 112px보다 좁아지면(320px) 기간이 다음 줄로 간다. 상자로 감싸지 않고 설명 문장을 두지 않는다.
    - 주소: 고른 앱은 `?app=<id>`, 컨테이너는 `?container=<key>`, 기간은 `?range=`다. 대상을 바꾸면 기록이 하나 쌓인다(뒤로 가기가 앞 대상으로 돌아간다). 로그 탭은 레벨·검색어·고른 구간·보기를, API 요청 탭은 고른 구간·`오류만`·검색어를 남기고 쪽·패턴·트레이스와 한 대상의 Endpoint·오류 유형으로 거른 조건을 버린다: 같은 조건을 다른 대상에서 보는 일이 잦다. **고른 대상은 세 탭이 함께 쓴다**(`tabSearch`): 탭을 옮겨도 이어지고, 옮긴 탭에 그 대상이 없으면 전체를 보이되 주소에는 남겨 돌아오면 그대로다. 연결 대화 상자를 마치면 서버의 그 탭에 머물며 새 앱을 고른다(`?app=<새 앱>`, 예전에는 새 앱의 페이지로 갔다). 탭을 바꿨다 돌아오면 그 탭의 조건이 남는다(§4.6). 로그의 검색어와 쪽은 `?logQ=`와 `?logPage=`다: 요청의 `?q=`, `?page=`와 이름을 나눠 앱·컨테이너 페이지에서 서로의 값을 읽지 않는다. `실시간`은 주소에 두지 않아 새로고침하면 꺼진다.
    - 앱이 없으면 연결 안내(`ConnectPrompt`), Docker Collector가 데이터를 모으면 앱이 없어도 본문을 보인다. 앱 목록을 불러오지 못했으면 아래 "탭 본문의 진행 중·실패 상태"와 같다. 서버 로그 탭의 `모든 서버의 로그` 링크도 없앴다(전체 로그는 서버 목록 머리말, 개요, 명령 팔레트, 더보기에서 들어간다).
    - 앱 페이지(`/servers/:s/apps/:id`)는 그대로다: 연결 정보, 알림 규칙, 옮기기, 연결 해제, 트레이스 탭은 거기에만 있다. 옛 앱 주소(`/servers/:s/{logs,api,metrics}/:app`)도 그대로 앱 페이지로 간다. 서버 탭에서 연 앱 페이지에는 목록 복귀 링크가 없다. 전체 로그에서 열었으면 `전체 로그`로 돌아가는 링크가 있다: 좁은 화면은 머리말 첫 줄, 넓은 화면은 상단 바 오른쪽(§3.4 `AppHeader`의 대상 페이지의 목록 복귀 링크). 기간은 주소(`?range=`)에 둔다.
  - 옛 주소: `/servers/:s/logs/:app` → `?tab=logs`, `/servers/:s/api/:app` → `?tab=requests`(옛 `tab=traces`는 `?tab=traces`), `/servers/:s/metrics/:app` → `?tab=metrics`. 쿼리와 해시, 화면 state를 그대로 넘기고 기록을 바꾼다(`LegacyServerAppRedirect`). 옛 기능 메뉴 주소(`/logs/:id` 등)도 바로 앱 페이지로 간다.
  - 높이: 첫 데이터(로그 발생량 차트, 요청 수, 첫 지표 차트)가 1440에서 541·630·556 → 496·585·511px, 390에서 809·839·776 → 620·650·587px에서 시작한다. 서버 머리말과 서버 탭 줄이 빠진 만큼이다.
  - 탭 패널이 h1 바로 아래라 로그 발생량과 요청 추이 카드의 제목은 h2다(예전 앱 패널은 h2 제목 아래라 h3였고, Docker 서비스 상세에서는 h1 → h3로 한 단계를 건너뛰었다).
- **업타임 모니터도 자기 페이지가 있다** (2026-11-21, `ServerMonitorPage` + `UptimeMonitorDetail`, `/servers/:serverId/monitors/:monitorId`). 예전에는 서버의 업타임 탭 안에서 서버 머리말과 탭 줄 아래에 그렸고, 모니터가 하나면 탭의 첫 화면이 그 상세였다. 이제 업타임 탭은 모니터가 하나여도 목록이다.
  - 머리말: 모니터 이름(h1), 상태 한 줄 `■ 장애 | <주소> | HTTP · 체크 주기 30초 · 성공 상태 코드 200 수정 | 최근 체크 23:02 · HTTP 200 · 114 ms`. 장애를 알릴 켜진 규칙이 없으면 `장애 알림 꺼짐`(muted)과 `알림 켜기`가 더 붙는다(`OutageAlertOff`). 장애 카드가 보이면 최근 체크를 뺀다. 하트비트는 주소 자리가 없고 `하트비트 · 작업 주기 1일 · 유예 30분`과 `최근 신호`·`다음 신호`다. `다음 신호`의 툴팁은 서버가 판정에 쓰는 마감 시각(`pushDueAt`)이다. 긴 주소는 448px에서 자르고 툴팁으로 보인다. 본문은 (진행 중) 장애 카드 → 업타임 카드와 인증서 카드 → 체크 응답 시간 카드 → 장애 이력이다. 하트비트의 하트비트 URL은 첫 신호 전에는 맨 위, 온 뒤에는 응답 시간 카드 자리다. 제목 줄 오른쪽은 (확인 처리) → `일시정지`/`재개` → 다른 대상과 같은 `알림 규칙`이고(예전에는 `수정`이 주 조작이고 알림 규칙이 더보기 안이었다), 더보기는 `다른 서버로 옮기기`·`삭제`. `수정`은 그것이 고치는 방식·주기 바로 뒤에 둔다.
  - 기간 선택(`?range=`)은 응답 시간 카드 제목 줄의 오른쪽이다. 응답 시간 차트만 바꾸므로 머리말에 두지 않는다. 구역 제목은 h2(체크 응답 시간, 장애 이력)이고, 장애 카드와 업타임 카드는 보이는 제목 없이 이름(`aria-label`)만 있다.
  - 옛 주소 `/servers/:s/uptime/:id`는 쿼리·해시·state를 넘겨 바꾼다(`LegacyServerMonitorRedirect`). 옛 기능 메뉴 주소 `/uptime/:id`와 백엔드 장애 이력의 `targetPath`(`handlers/incidents.go`)도 새 주소다. 대상 페이지가 없는 `/servers/:s/infrastructure/:id`는 그 탭으로 간다(`LegacyServerTabRedirect`).
  - 높이: 장애 중 본문이 1440×900에서 스크롤 없이 들어온다.
- 높이: Docker 서비스의 탭 줄은 1440에서 343 → 375px(연결 줄), 1024에서 403 → 435px, 390에서 343 → 367px(복귀 링크 줄을 터치 높이 44px로)이다. 서버의 앱과 모니터는 이 틀로 옮기면 서버 머리말이 빠져 지금보다 짧아진다.

**DB 탭** (2027-01-01, 소유자가 시안 승인). `언제부터 느려졌고 어느 쿼리 때문인지`를 한 화면에서 답한다. 코드는 `features/databases`다.
- **차례는 모든 종류가 같다**: 범위 줄(`ScopeBar`: DB 선택, 상태, 종류·버전·실행 시간(지난 시간을 볼 때는 뺀다), `DB 추가`. 1280px에서도 한 줄이다) → 지금 막힌 쿼리 → 그래프 셋(초당 쿼리, 평균 응답 시간, 접속 수. 지난주 같은 시간은 점선) → 시간을 많이 쓴 쿼리 → 막힌 쿼리 기록 → 그 밖의 지표 → 접힌 `연결 정보`. 종류마다 그 DB가 주는 값만 넣고 없는 카드는 그리지 않는다. `그 밖의 지표`는 카드가 셋이면 세 열, 그보다 적으면 두 열이다. 값이 없는 것과 0은 다르다. MongoDB의 쿼리 목록에는 느린 쿼리만 담기므로 제목 옆에 `느린 쿼리만(기본 100ms 이상)`이라고 쓰고, Redis는 `명령`, Elasticsearch는 `작업`별 목록이다.
- **지금 막힌 쿼리는 지난 시간을 볼 때도 둔다**: 어느 시간을 보고 있어도 알아야 하고, 사라지면 방금 끌어 확대한 그래프가 위로 밀린다. 제목이 `지금`이라고 말하고, 머리말의 상태와 함께 30초마다 갱신한다. `막힌 쿼리 기록`에는 카드에 나온 것을 다시 적지 않는다. 고른 DB(`?db=`), 정렬, 펼친 쿼리, 기간은 주소에 남는다.
- **연결한 DB가 없어도 탭은 있다**(흐린 `연결 전`). 본문은 `DB 추가` 하나이고 서버에서 찾은 DB가 있으면 이름을 말한다. 첫 값을 기다리는 DB는 빈 그래프 대신 `연결 명령 보기`를 둔다. 서버 개요에는 연결한 DB가 있을 때만 목록이 나온다.
- **`DB 추가` 창**(`SetupDialog`): 고르기 → 연결 명령 → 수신 확인을 한 창에서 잇는다. 연결 명령이 있는 종류(`CONNECTABLE`)만 보인다. 명령은 그 서버의 운영체제(`os`)에 맞춰 나오고, 모를 때만 고르게 한다. 컨테이너는 `redis 7.4.7 · redis 컨테이너`처럼 이름을 붙이고 Docker Collector용 명령을 준다. 인프라를 연결하지 않은 서버에서는 컨테이너만 고를 수 있고, 찾은 컨테이너도 없으면 `인프라 연결`로 보낸다. 명령에 비밀값이 없어 닫을 때 묻지 않는다.
- **연결 해제**는 서버에서 실행할 명령을 먼저 보이고 그다음 기록을 지운다. 화면에서만 지우면 수집기가 계속 보내고 만든 계정이 DB에 남는다. 읽기 전용 계정에게는 추가, 이름 변경, 연결 해제가 없다.

**서버·Docker 통합 뒤의 용어** (2026-11-22, [ADR 0012](../../docs/adr/0012-servers-include-docker-hosts.md)). 제품 문구에서 `Docker 환경`은 없다: Docker Collector가 있는 호스트도 `서버`이고, 구분이 필요하면 연결 방식인 `Docker Collector`로 말한다(서버 목록의 캡션·필터, 연결 줄). Docker Collector가 발견한 대상은 `컨테이너`(이전 `Docker 서비스`)이고, 시작 버튼은 `Docker Collector 설치`(이전 `Docker 연결`, `DOCKER_INSTALL`)다. 설정 가이드의 제목은 `Docker Collector 설정 가이드`(이전 `모니터링 설정 가이드`)다. 이 문서의 날짜가 붙은 기록과 취소선 항목에 남은 옛 이름은 당시 이름이다.

**대상의 이름** — 서버 화면에서는 직접 연결한 대상을 "앱"이라고 부르고(로그·API 요청·메트릭 탭, 개요, 대화 상자) "서비스"와 "메뉴"라는 말을 쓰지 않는다. Docker Collector가 발견한 대상은 "컨테이너"다(2026-11-22, ADR 0012, 이전 "Docker 서비스"). 컨테이너의 이름은 `프로젝트/서비스`(`shop/api`)이고 `ContainerName` 하나로 그린다(2026-12-26): 프로젝트와 `/`는 `text-faint`, 서비스는 그 자리의 글자색이다. 좁으면 프로젝트부터 줄고 서비스 이름은 자르지 않는다. 앱 이름의 `/`는 흐리게 하지 않는다. 알림, 토스트, 문서 제목, 낭독처럼 글로만 쓰는 곳은 이름 그대로다. "서비스"라는 말은 대상의 이름으로 쓰지 않는다(알림 규칙의 대상 선택도 `대상`이다). 업타임의 대상은 "모니터", 인프라의 대상은 "인프라"다. 여러 부모를 가로지르는 목록에서 대상의 이름은 **`부모 / 대상`** 형식이다(`edge-host-01 / Checkout API`, `prod-server / shop/payment-worker`): 개요의 현재 확인 필요와 최근 장애 이력, 알림 규칙의 대상 선택과 목록(`directTargetLabel`, 컨테이너는 `containerLabel`). 부모는 언제나 서버다: 컨테이너 앞의 이름도 Docker Collector가 속한 서버의 이름이다(2026-11-22, ADR 0012). 대상 이름이 부모 이름과 같으면(인프라) 부모 이름만 쓴다(개요, 알림 규칙). 알림 규칙의 대상 선택은 `Docker Collector`(컨테이너, Docker 호스트 인프라)와 `직접 연결` 묶음이다.

**장애 우선 배치 · 원인은 한 곳** (2026-12-18, 사이트 디자인 점검 묶음 A). 장애가 있으면 장애와 원인 목록이 첫 줄이고, 같은 원인 문장은 한 화면에 한 번만 쓴다.
- 장애의 원인 문장은 **화면마다 한 곳**이다(2026-12-20 개정, 전에는 "장애 배너 한 곳"). 서버 화면은 장애 배너(`TargetIssue.text`)이고, 대상 화면(컨테이너·업타임 모니터)은 본문 맨 위의 장애 카드(`IncidentCard`, `features/incidents/`)의 `원인` 칸이다: 장애 이력·알림에서 대상 페이지로 바로 들어온 당번이 서버 개요로 되돌아가야 원인을 읽었다. 그래서 모니터 머리말은 장애 중 최근 체크 결과를 쓰지 않고(`UptimeLatestCheck`), 펼친 기록의 `장애 시작`에도 원인을 쓰지 않으며, 이력 표에서는 그 장애를 뺀다. 지속 시간은 차트의 장애 구간 이름표에만 한 번 더 나온다. 서버 머리말은 장애일 때 상태(`장애`)만 말하고 원인을 쓰지 않는다. 컨테이너 탭의 카드도 응답 없는 까닭(`lastError`)을 다시 쓰지 않는다. 이전에는 머리말 12/400 링크 · 배너 13/500 · 카드 12px에 `payment gateway timeout`이 세 번 나왔다. 배너가 없는 확인 필요·대기의 까닭(`메모리 72.8%(기준 70%)`, `업타임 확인 불가`, `worker 수신 대기`)은 머리말에 남는다. 다른 탭에서는 탭 이름 옆 장애 모양이 그 기능을 가리킨다.
- 서버 개요: 상태와 상관없이 제목 없는 '지금 상태'(장애 배너 → 업타임 카드 → 지표 카드 줄, 사이 16px, 뒤 40px, `NowBlock`) → 컨테이너(Docker 서버) → 최근 오류 로그의 한 열이다(2026-12-25). **개요에서 같은 내용은 한 번만 보인다.** 업타임 장애 표시는 상태 줄·업타임 탭·장애 배너 세 곳뿐이고 카드에는 붙이지 않는다. 전에는 업타임·CPU·메모리·디스크가 지표 띠와 그 아래 구역(90일 띠, 120px 추세)에 두 번씩 나오고 장애 표시가 다섯 곳이었다. 장애 컨테이너는 배너가 `컨테이너 보기`로 가리킨다.
- 개요 수치 카드: 진행 중 장애 칸이 늘 첫 칸(휴대폰 2×2의 왼쪽 위)이고, 원인 목록은 아래 `살펴볼 서버`다(§4.8).
- 인프라 탭: 상태 줄의 사용률 원인(`메모리 72.8%(기준 70%)`)은 그 차트 카드로 옮겨 가는 링크다(`peakSeries` → `infraTrendId`, 카드가 포커스를 받는다). `lg`부터는 차트 네 개가 상태 줄과 한 화면에 보이고 넘은 차트가 스스로 말하므로 이 원인을 숨긴다. 차트 순서는 바꾸지 않는다.
- 모니터·컨테이너 상세: 장애 중이면 본문 맨 위가 장애 카드(`IncidentCard`)다. 첫 칸 `장애 지속`(crit, 아래 `23:00:11부터`), 둘째 칸 `원인`이고, 모니터는 `알림`(마지막으로 보낸 시각, 채널, 반복 상태. 못 보낸 채널은 `▲ 보내지 못함: …`, 없으면 `보낸 알림 없음`)과 `담당자`(이름, 시각, 확인한 곳, `확인 처리 취소`), 컨테이너는 `재시작`과 `장애 · 7일`가 이어진다. 시작 시각은 장애로 판정한 때다: `마지막 정상 응답`이라 부르지 않는다(연속 실패가 기준을 채운 시각이라 마지막 정상 체크보다 늦다). 붉은 바탕·좌측 보더는 쓰지 않는다. 모니터 카드의 `기록 N건 보기`는 카드 안에서 아래로 펼친다. 버튼은 `기록 접기`와 둘 중 긴 글자의 폭을 늘 차지해 펼쳐도 옆 칸이 움직이지 않는다. 기록을 불러오지 못하면 `알림` 칸에서만 알리고 나머지 칸은 그대로다. 아래 구역의 순서는 정상일 때와 같다.
- **장애 전후 비교**(업타임 모니터의 장애 카드 아래 줄이자 끝난 업타임 장애의 화면(§4.13)의 첫 카드, `IncidentCompareRow`, 2026-12-28): 첫 칸이 `장애 전후 비교`와 견준 길이(`직전 8분 → 첫 실패 후 8분`)이고 `API 오류율 | 오류 로그 | CPU | 메모리`가 이어진다. 라벨은 그 데이터의 화면을 같은 기간으로 여는 링크이고, 값은 `앞 → 뒤`(앞은 `text-muted`), 그 아래가 앱 이름이나 `평균`이다. 앱이 여럿이면 가장 나빠진 앱이나 컨테이너 하나이고, 나빠진 것이 없으면 `서버 전체`의 합이다. 원인이라고 말하지 않고 상태색도 쓰지 않는다. 연결하지 않은 데이터는 칸이 없다. 끝난 장애는 한 번만, 진행 중인 장애는 한 시간을 채울 때까지만 조회한다. 2분 안에 끝난 장애는 값이 `-`다.
  - **앞뒤의 길이는 늘 같다.** 경계는 장애로 판정한 때가 아니라 마지막 정상 체크와 첫 실패 체크다: 판정은 연속 실패가 기준을 채운 때라 5분 주기·3회면 10분 늦다. 두 체크 사이는 언제 실패가 시작했는지 모르므로 어느 쪽에도 넣지 않고, 바로 앞의 다른 장애도 앞쪽에 넣지 않는다. 두 체크가 10분 넘게 떨어졌으면(하트비트, 주기가 긴 모니터) `직전`이 아니라 `마지막 정상 전`이다. 길이는 2분에서 1시간까지다: 첫 실패 뒤 2분이 안 되면 `첫 실패 2분 뒤부터 비교`와 `집계 중`, 정상 기록이 없으면 `비교할 정상 구간 없음`과 `-`다.
  - 양쪽 요청이 20건 이상일 때만 `API 오류율`이고 적으면 `API 오류` 건수다. 요청이 10분의 1 이하로 줄면 `API 요청` 건수로 견준다: 끊긴 앱의 오류율은 나아진 것처럼 보인다. 칸 하나를 불러오지 못하면 그 칸만 `불러오지 못함`이다. 불러오는 동안에도 칸은 세 줄이고 이름표가 있어 아래 카드가 움직이지 않는다. 카드 안쪽이 1024px 이상이면 두 줄이 다섯 칸 격자를 함께 쓴다(원인 2 · 알림 2 · 담당자 1, 창 1440px부터): 첫 칸은 원인, 셋째 칸은 알림과 같은 자리에서 시작한다.

**개요 탭은 서버 한 대의 대시보드다** (G안 2026-11-29, `ServerOverviewTab`). 정상일 때 위에서 아래로(장애가 있을 때의 순서는 위):
- **장애 배너**: 개요와 컨테이너 탭이 같은 `IncidentBanners`를 쓴다. 장애 원인 문장(`TargetIssue.text`)이 쓰이는 유일한 자리이고 링크는 `{모니터|컨테이너|앱|인프라|Docker Collector} 보기` + 셰브런이다. 지금 장애인 대상마다 한 줄이다. 개요는 세 건, 컨테이너 탭은 한 건 먼저 보이고 나머지는 `장애 N건 더 보기`로 펼친다. 카드 면(`surface-card`, `px-5 py-4`) + 장애 모양 + `crit-text` 원인 문구(`Checkout API 응답 없음, 6분째`, `payment-worker 응답 없음, 12분째: payment gateway timeout`, 말줄임하지 않고 줄을 바꾼다), 오른쪽 `모니터 보기`·`컨테이너 보기` 등(2026-12-22, 그전 옅은 빨강 바탕 + `crit-border` 상자. §3.1). hover는 바탕을 채우지 않고 `모니터 보기`에 밑줄을 긋는다. 하나여도 둔다(2026-11-21의 "둘 이상일 때만"을 대체). 이전에 불러온 모니터의 장애는 띄우지 않는다.
- **업타임 카드**(`UptimeOverview`, §4.2): 한 줄을 다 쓴다. 왼쪽 `업타임 · 90일`(보조 줄 `24시간 99.41% · 2개 중 최저`), 오른쪽 90일 띠와 그 아래 `90일 전 | 일부 실패 3일 | 오늘`이다. 가운데 글은 평소 날 수 요약(0일인 항목은 뺀다)이고, 날을 가리키면 그날의 내용이다. 띠는 서버 모니터들의 일별 상태를 합친다(하루 업타임이 50% 미만인 모니터가 하나라도 있으면 `절반 이상 실패`, 100% 미만이면 `일부 실패`). 띠를 불러오지 못하면 카드 안에서 알린다. Docker 서버의 `컨테이너 응답률 · 90일`도 같은 카드이고, 업타임 모니터도 있으면 넓은 화면에서 한 줄에 반씩이다. 이전에 불러온 모니터만 있으면(목록 조회 실패) 카드를 그리지 않는다: 탭이 `확인 불가`라고 말한다.
- **지표 카드 줄**(`MetricCards`): 증상(RED) 먼저, 원인(USE) 뒤로 늘 같은 순서다: `API 오류율 · 10분`(`요청 73건 · p95 1,032 ms`) → CPU(코어 수) → 메모리(사용/전체 GB) → 디스크(사용/전체 GB) → 네트워크 수신(`송신 1.40 MB/s`). 값이 있는 카드만 보인다. 라벨 → 값 → 보조 글 → 최근 6시간 선(64px)이고, 네 행을 subgrid로 나눠 같은 줄 카드의 값과 선 높이가 같다. 다섯 장이 한 줄(`@4xl`)이고 좁으면 두 열·한 열이다. 카드가 넓으면(한 줄에 하나이거나 둘) 선이 값 오른쪽에 놓인다. 카드 줄 아래에 `선은 최근 6시간의 추이입니다`를 한 번 쓴다.
  - **상태는 라벨 옆 모양과 낱말**(`Stat status`)이다: API 오류율 20% 이상, 사용률 70% 이상이면 `▲ 확인 필요`이고 값은 `attn-text`다.
  - **선**: 카드의 값과 같은 단위이고 끝이 카드의 값이다. 사용률은 0~100%로 그려 서로 견주고, API 오류율의 상한은 20%와 최댓값 중 큰 쪽이다. 네트워크는 수신 실선·송신 파선이다. 수집이 끊긴 구간은 잇지 않는다. **기준선**은 지금이나 6시간 안에 기준을 넘은 카드에만 점선과 이름(`기준 70%`)으로 긋고, 넘은 부분만 `attn`이다. 선은 장식이라 화면 낭독기에는 `최근 6시간 최고 79.4%`로 읽힌다.
  - **API 선**(`errorTrend`): 카드가 고른 출처(가장 나쁜 하나. 앱과 컨테이너를 견주면 `N개 중 최대`이고 N은 앱과 최근 10분에 요청을 받은 컨테이너의 수다. 컨테이너는 요청이 적어 판정하지 못하고 합계만 기준을 넘으면 `컨테이너 전체 합계`)의 10분 구간이다. 다 차지 않은 구간은 그리지 않고, 요청이 20건보다 적은 구간은 20건이 찰 때까지 다음 구간과 합쳐 점 하나로 그린다(3건 중 1건 오류가 33%로 솟지 않는다). 카드가 건수(`API 오류 · 10분`)면 선도 건수다. 10분에 한 번만 조회한다.
  - 불러오는 동안 값을 먼저 보이고 선 자리는 비워 둔다. 추세 조회가 실패하면 값은 남기고 카드 줄 아래 글 자리에서 한 번만 알린다(다시 시도).
- **카드 전체가 그 지표의 탭으로 간다**(`CARD_LINK`): 링크는 라벨 하나이고 누르는 자리와 포커스 링만 카드로 넓힌다. 90일 띠는 링크 위에 있어 날을 가리킬 수 있다.
- **구역 머리는 한 모양이다**(2026-12-18 데스크톱 점검 묶음 T): `제목 + 흐린 메타 + 오른쪽 '… 열기'`(`Section`의 `meta`·`actions`, 열기는 `type-caption text-muted` 밑줄 글자). `컨테이너 보기`, `로그 보기`가 그 탭으로 간다. **한 구역에서 같은 곳으로 가는 링크는 하나다**(2026-12-25): 줄이 잘리면 이 링크가 `컨테이너 9개 모두 보기`로 개수를 말하고, 표 뒤에 링크를 더 두지 않는다. 개요는 요약만이고 기간 선택·자세한 차트는 각 탭이다.
- **컨테이너**(Docker 서버): 컨테이너 탭과 같은 순서(`byContainerState`)의 여섯 줄 표(`ResourceTable`: 컨테이너 이름 · 상태 · 재시작 · 이미지). 상태와 재시작은 탭과 같은 정의를 쓰고, 상태 모양은 `상태` 열에만 있다(이름 앞에 다시 두지 않는다, 컨테이너 탭도 같다). 제목 옆 `6개 · 실행 중 5`(컨테이너 탭 메타와 같다). 이름은 줄을 바꾸고 이미지는 `wrap-anywhere`다. 목록 조회에 실패하면 메타를 빼고 `컨테이너를 불러오지 못했습니다` + 다시 시도이고, 빈 목록은 `컨테이너 없음`이다. Docker Collector 설치 전에는 이 구역도 Docker 로그만 있는 `최근 오류 로그`도 그리지 않는다: 위의 설정 가이드가 `설치 대기`를 이미 말한다(탭도 `컨테이너`·`로그` 등 Docker가 모을 탭에 `설치 대기` 캡션). **혼합 서버**(직접 연결 앱 + Docker Collector)는 `앱·컨테이너`로 같은 표에 앱 줄을 먼저 둔다(열 `이름 · 상태 · 재시작`, 상태는 앱 페이지와 같은 판정 `appSummary`): 한쪽만 보이면 앱의 경고를 개요에서 따라갈 길이 없었다. 메타는 `앱 1개 · 컨테이너 2개 · 실행 중 2`다. 컨테이너 값의 표기와 정렬은 `features/docker/containerValues.ts` 한 곳이다(응답 시간은 정수 ms, `1ms 미만`, docker 체크·`0s`는 값 없음).
- **최근 오류 로그**: 앱과 컨테이너마다 가장 최근의 오류(없으면 경고) 한 줄씩 새것부터 다섯(`/logs/summary?serverId=`의 `latest`, 그 서버 Docker Collector의 컨테이너 로그를 포함한다. 컨테이너 줄은 그 컨테이너 페이지의 로그 탭으로, 목록에 없는 컨테이너는 서버의 로그 탭으로 간다). 행은 로그 탭과 같은 `LogLine`(시각 · 레벨 글자 `error`/`warn` · 출처 · 메시지 최대 두 줄, §1 로그 행)이고 줄 전체가 그 앱의 로그로 가는 링크다. 이 섹션의 링크는 모두 24시간(`?range=24h`)과 그 줄의 레벨로 연다: 24시간 안의 한 줄이라 6시간 목록에는 없을 수 있다. 메타는 `24시간 · 오류 23건 · 대상 2개`다. 한 번도 받지 않았으면 `아직 수집된 로그 없음`이다(모르는 것을 `없음`으로 단정하지 않는다).
- 연결되지 않은 기능은 맨 아래 `연결할 수 있는 기능` 섹션 하나에 밑줄 글자(`link-underline`, `로그 보기`와 같은 모양)로 모은다. 밑줄 없는 `Button text`는 본문 문장처럼 보였다(2026-12-05). API 요청·로그·메트릭 중 하나라도 비어 있으면 `앱 연결` 하나를 둔다. `인프라 연결`·`업타임 모니터 추가`는 버튼이 아니라 그 탭으로 가는 링크이고(`state`의 `CONNECT_STATE`가 대화 상자를 연다), 이 화면에서 창을 여는 `앱 연결`과 `Docker Collector 설치`는 버튼이다. Docker 서버에서는 업타임 모니터만 여기 두고 나머지는 설정 가이드가 맡는다. 설정 가이드도 서버가 이미 직접 연결(앱, OpenTelemetry Collector)로 받는 기능은 더하라고 하지 않고(`collectedElsewhere`), 남는 버튼은 출처를 이름에 쓴다(`Docker로 로그 수집`): 앱의 OpenTelemetry로 받는 `로그 연결`과 같은 이름으로 다른 흐름을 열었다(2026-12-18).
- 기능별 상태는 탭(모양·`확인 불가`·`연결 전`)이 말한다. 2026-11-18의 기능 행(옆 라벨 배치)은 없앴다.

**컨테이너의 첫 탭은 `개요`다**(G안 2026-11-29, `ContainerTabs`): 응답하지 않는 동안만 맨 위에 장애 카드(`IncidentCard`: `장애 지속` | 원인 `응답 없음: payment gateway timeout`·`멈춤: Exited (137) …`(서버 배너와 같은 `containerOutage`) | `재시작` | `장애 · 7일`), 그 아래 응답률 카드와 `CPU`·`메모리` 카드 두 장(`ContainerUsageCards`, 2027-01-01: 서버 개요의 `MetricCards`와 같은 모양이고 누르면 인프라 탭이다. 메모리 선에는 한도선을 긋는다. 지난 시간이면 그 시간의 평균과 `최대`다, §4.16)이 제목 없는 덩어리이고, 뒤 40px에 `API 요청`(2026-12-20: 요청 탭 맨 위와 같은 최근 10분 띠, 머리 오른쪽 `API 요청 보기`. 개요가 업타임과 체크 응답 시간만 말해 요청이 실패하는 컨테이너가 이상 없음으로 읽혔다. 지금이나 지난주 같은 10분에 요청이 있었던 컨테이너에만 둔다), 응답 시간(고른 기간에 든 장애는 진행 중이든 끝났든 모니터와 같은 `업타임 장애 · 12분` 띠이고 실패 횟수가 빨강이다. HTTP·TCP로 체크하는 컨테이너에만 둔다: 컨테이너 상태만 확인하는 체크는 응답 시간을 재지 않는다. 2026-12-25), 맨 아래 `최근 로그`(지난 시간이면 `고른 시간의 로그`. 마지막 여덟 줄, mono, `로그 보기`는 로그 탭) | `이벤트`(장애 시작·복구·배포, 새것부터 여덟, `AgentFailureHistory`. 장애 카드가 보이는 동안 그 장애의 `장애 시작`은 빼고, 남은 것이 없으면 `이번 장애 외에는 이벤트가 없습니다`다. `최근 N건`은 보이는 줄 수다. Collector의 `alert_sent`·`recovery_sent`는 상태 변화의 기록이고 알림은 Web이 따로 보내므로 `알림`이라 부르지 않는다(`containerEvent`, 2026-12-25). 까닭은 `containerOutage`의 말로 쓰고, 장애가 이어지는 동안 되풀이된 기록과 Collector 자신의 기록(시작, 하트비트, 등록·동기화, OTel 설정)은 서버가 뺀다. 까닭은 자르지 않는 흐린 둘째 줄 `type-caption-stack text-text-faint`다). 알림 발송만 보이던 `최근 알림 기록`(아이콘 타일 + 설명)을 대신한다. 마지막 탭은 `인프라`다(`ContainerInfraTab`, 2027-01-01): 묶음은 `이 컨테이너`(CPU·메모리)와 `서버 전체`(서버의 추이, 메타는 서버 이름) 둘이다. `이 컨테이너`는 한도를 기준선과 이름표(`한도 1 GB`, `한도 2코어`)로 늘 긋고, 메모리 차트에만 재시작을 `control-border` 세로 점선과 이름표(이미지가 바뀌었으면 `배포`)로 표시한다. 두 묶음은 표본 간격이 달라 hover를 함께 움직이지 않는다. `서버 전체`에서 70%를 넘은 사용률은 그 아래 `StatusLight`(`메모리 72.8%`)로 먼저 보이며 누르면 그 차트로 간다(휴대폰에서 메모리 차트는 첫 화면 밖이다). 서버의 컨테이너 탭에서는 같은 카드가 `컨테이너 응답률 · 90일`이다(전에는 `업타임`이라 위 탭 줄의 `업타임 연결 전`과 충돌했다). 이 이력 API는 날짜별 값만 주므로 24시간 보조 줄은 없다. 서버의 업타임 탭이 비었을 때의 제목은 `업타임 모니터를 추가하세요`다(Docker 서버에서 `이 서버의 업타임 모니터를…`가 컨테이너 장애의 조치처럼 읽혔다).

**서버 머리말**(G안): 이름(h1) → 설명 → 한 줄 메타 `상태 · 원인 | 연결 방식과 대상 수`(세로선으로 나눈다). 원인은 확인 필요·대기일 때만이다: 장애의 원인은 개요 배너 한 곳이다(위 장애 우선 배치). 대신 배너가 없는 탭에서는 상태 줄 끝에 `원인 보기 ›`(밑줄)가 있다(`causePath`): 장애가 하나면 그 모니터나 컨테이너의 페이지로, 여럿이면 개요의 배너로 간다. 원인 문장을 되풀이하지 않으면서 원인을 찾을 길을 남긴다. 배너가 있는 개요(와 Docker 서버의 컨테이너 탭)에서는 링크를 두지 않는다. Docker Collector 설치 전에는(모니터·앱도 없으면) 설정 가이드의 2단계가 수신 안내 없이 `설치 대기`다. 갱신 상태는 넓은 화면에서 상단 줄 오른쪽이다. 메타는 `md` 이상에서 줄을 바꾸지 않는 한 줄이다(넘치면 세로선이 다음 줄 맨 앞에 남았다): 원인 문구가 먼저 줄고(`md:truncate`) 잘리면 `Tooltip overflow`로 읽는다. `md` 미만은 항목마다 한 줄이다. 원인 링크의 누르는 높이는 줄 높이 대신 `before:`로 터치 44px·그 밖 24px을 만들어 상태 줄 간격이 고르다.

**대상이 없는 서버** — 개요 탭은 `EmptyState` 하나다: `아직 연결한 기능이 없습니다`, 주 버튼은 설치가 필요 없는 `업타임 모니터 추가`(그 탭으로 옮기면서 대화 상자를 연다)이고, Docker Collector가 없으면 `Docker Collector 설치`가 secondary로 옆에 있다. 나머지 네 기능은 바로 위 탭이 같은 일을 하므로 버튼을 두지 않고 설명이 `나머지 기능은 위 탭에서 연결합니다`라고 말한다(2026-12-18: 여섯 버튼이 휴대폰에서 3·2·1개 세 줄로 흩어져 Docker 설치가 마지막 줄에 홀로 남았다).

**연결 안내** (`ConnectPrompt`) — 연결되지 않은 탭의 본문이다. `EmptyState`(h2)에 그 기능의 아이콘(업타임 `Activity`, 인프라 `Cpu`, 로그 `ScrollText`, API 요청 `Globe`, 메트릭 `ChartLine`. 원 안의 ⊕는 쓰지 않는다)과 **무엇이 필요한지와 누른 뒤에 일어나는 일**을 적는다. 읽기 전용 계정에게는 버튼이 없으므로 `아직 {연결|추가}한 {대상}이 없습니다`와 `관리자가 {연결|추가}하면 여기에 보입니다.`다(업타임만 `추가`). 관리자에게 적는 것은 **무엇을 받는지와 설치할 것이 있는지 한 문장**이다(업타임은 설치할 것이 없다, 인프라는 OpenTelemetry Collector). 키·설정 파일·`한 번만 표시` 같은 발급 이야기는 대화 상자가 발급 전에 한다(2026-12-18: 빈 상태와 대화 상자가 같은 안내를 두 번 했고, 390px에서 가운데 정렬 문단이 네 줄이었다). 실제로 제공하는 동작만 말한다. 주 버튼은 탭 줄과 같은 문구(`connectAction`)이고 `primary`다. "개요로 돌아가기" 같은 버튼은 바로 위 탭 줄과 겹치므로 두지 않는다. 연결을 마치면 그 대상의 주소로 가서 포커스를 탭 패널로 옮기고 토스트로 알린다. Docker Collector가 있는 서버의 인프라 탭(연결 전)은 `이 서버에 설치된 Docker Collector로 인프라를 수집할 수 있습니다. 설정 가이드에서 추가하세요.`에 `설정 가이드 보기`와 `인프라 연결`을 둔다.

**위험 동작** — 서버 삭제와 다른 서버 합치기는 서버 설정 대화 상자의 입력란 아래, 저장 줄 위에 둔다. 저장 줄의 오른쪽 끝(주 액션 자리)에 파괴 조작이 오지 않게 한다. 표현은 §9.2(중립 표면에 앞에 하는 일을 적은 muted 문장과 버튼)다: `서버 삭제`는 `destructive`, `다른 서버 합치기`는 이 서버를 지우지 않으므로 `secondary`다. 확인 창의 규칙:
- 삭제 확인 창은 제목에 대상 이름을 넣는다(`edge-host-01 서버를 삭제할까요?`). 합치기 대화 상자의 제목은 `다른 서버 합치기`이고 고른 서버의 이름은 선택 목록이 보인다. 삭제 확정은 `danger`, 합치기 확정도 선택한 서버가 삭제되므로 `danger`다(§7).
- **함께 삭제되거나 옮겨질 대상을 종류와 개수로 보인다**(`TargetCountList`: `업타임 모니터 2개`, `앱 1개`, `인프라 1개`, 0개인 종류는 뺀다). 합치기는 삭제될 서버의 수도 적는다.
- **모르는 것을 단정하지 않는다.** 대상 목록을 불러오지 못했으면 "연결된 대상이 없다"고 쓰지 않고 확인하지 못했다고 쓴다. 이전에 불러온 목록이면 지금과 다를 수 있다고 적는다. 인프라 목록을 몰라 합치기의 충돌을 미리 확인하지 못했으면 그것도 적는다.
- 인프라는 서버마다 하나이므로 이미 리소스가 있는 서버는 합치기·옮기기의 선택지에서 비활성으로 두고 까닭을 적는다.
- **같은 호스트 합치기** (2026-11-22, ADR 0012): Docker 서버도 합친다. 다음 다섯 가지를 지킨다.
  - 서버에 Docker Collector는 하나다. Docker Collector가 있는 서버를 고르면 다른 Docker 서버는 `Docker Collector가 이미 있습니다`로 비활성이다(백엔드 409 `SERVER_HAS_TWO_DOCKER`).
  - 합친 서버의 Docker Collector가 호스트 메트릭을 모으고 OpenTelemetry Collector 리소스도 있으면, 창 안의 `인프라를 수집할 Collector`(라디오)에서 하나를 골라야 합친다. `서버 합치기`는 미리 끄지 않고(서버를 하나도 고르지 않았을 때만 비활성), 출처를 고르지 않고 제출하면 `인프라를 수집할 Collector를 선택하세요.`를 보이고 첫 선택지로 포커스를 옮긴다(§6 검증과 같다). `Docker Collector`를 고르면 OpenTelemetry 리소스의 연결을 중지하고(기록은 남는다), `OpenTelemetry Collector`를 고르면 Docker 프로필에서 인프라를 뺀 뒤 서버에서 실행할 `적용 명령` 창을 연다.
  - Docker Collector가 있는 서버는 삭제하지 않는다(서버 설정의 삭제 대신 안내 문장, `Docker Collector 관리` 메뉴의 `Docker Collector 연결 해제`). 합치기는 된다.
  - 합쳐서 사라진 Docker 서버의 주소(`/servers/<Collector ID>/…`)는 그 Collector가 지금 속한 서버의 같은 아래 경로로 간다(`useMergedServerRedirect`). 별도의 표가 필요 없다.
  - 이름이 같은 Docker 서버와 직접 연결 서버(` (2)` 같은 접미사 무시, `sameHostPairs`)는 개요의 `같은 호스트로 보이는 서버` 섹션(질문형 제목을 쓰지 않는다, §0)에 `서버 합치기`(secondary)·`다른 호스트로 표시`(quiet)로 제안한다. 접근 이름은 `web-01에 web-01 (2) 합치기`, `다른 호스트로 표시: a, b`이고, 제안 양쪽에 연결 방식을 적는다. 확인 없이 합치지 않는다. `서버 합치기`는 직접 연결 서버의 화면에서 Docker 서버를 고른 합치기 창을 열고(`state.mergeFrom`), `다른 호스트로 표시`는 포커스를 다음 제안의 `서버 합치기`로(남은 제안이 없으면 다음 섹션 제목으로) 옮기고 서버에 기록해 모든 브라우저·사용자에게 다시 보이지 않는다(`/same-host-dismissals`, migrateV60, 어느 서버든 지워지면 기록도 지워진다).
- 삭제한 뒤에는 사용자가 보던 검색 조건의 서버 목록으로 돌아간다.

**탭 본문의 진행 중·실패 상태** (2026-11-19)
- **배너를 겹치지 않는다.** 지금 탭이 그 실패를 탭 안에서 다시 시도하게 하면(업타임·인프라·앱·컨테이너 목록, `FAILURE_TABS`) 페이지 위의 `일부 정보를 불러오지 못했습니다` 배너를 두지 않는다. 서버를 처음부터 불러오지 못하면 `EmptyState` 제목이 h1이고, 불러오는 동안의 낭독은 `서버 정보를 불러오는 중…`이다. 30초 자동 갱신은 개요·컨테이너 탭의 장애 이력, 이벤트, 90일 기록, 최근 오류 로그도 다시 불러온다.
- **이전 목록에 대상이 없어도 연결 안내를 보이지 않는다.** 업타임·로그·API 요청·메트릭 탭은 목록이 이전 정보(`stale`)이고 대상이 0개이면 연결 안내 대신 처음부터 실패한 경우와 같은 `LoadErrorBanner inline`(`<기능> 정보를 불러오지 못했습니다` + 다시 시도)이다. 대상이 정말 없는지 모르기 때문이다(인프라 탭은 예외로 남아 있다).
- **알림 화면의 불러오는 중은 자리에 따라 둘이다.** 목록 세 탭(발송 이력·규칙·채널)은 `ListSkeleton`이고, 규칙 패널과 채널 추가·수정처럼 폼을 여는 자리는 `LoadingState`(`features/alerts/components/LoadingState.tsx`)다: `role="status" aria-busy`, 회전하는 `LoaderCircle` + `{대상} 불러오는 중…`이고 `appear-delayed`로 400ms 뒤에 나타난다. CSS 고리와 `로딩 중…`은 쓰지 않는다.
- **삭제나 이동을 시작한 화면은 화면이 바뀔 때까지 본문이 자리 표시다**(`PanelPlaceholder`, `role="status"` + `로딩 중…`). 끝난 뒤 다시 불러오는 동안 지운 대상의 패널이나 빈 탭의 연결 안내가 잠깐 보이지 않게 한다. 다른 화면으로 옮겨 가면(뒤로 가기로 같은 화면에 돌아와도) 잊는다.

**요청의 규칙** (2026-11-19, 화면이 보여 주는 정보의 정확성에 관한 것이라 여기 적는다)
- **대상 전체를 보내는 수정 요청은 실행 직전에 대상을 다시 조회해서 만든다**([`utils/readLatest.ts`](src/utils/readLatest.ts)). 화면의 객체(최대 한 주기 전, 다시 불러오기에 실패했으면 더 이전)로 만들면 그 사이의 변경(일시정지, 신호 연결 해제)을 조용히 되돌린다. 다른 서버로 옮기기, 모니터의 수정과 일시정지·재개가 그렇다. 다시 읽은 대상이 삭제되었으면(404) 요청을 보내지 않고 `대상이 삭제되어 <동작>할 수 없습니다`를 알린 뒤 서버 데이터를 다시 불러온다.
- **서버 데이터의 조회에서 화면이 쓰지 않는 무거운 조회는 그 화면에서 끈다.** `useServers({ logSummary: false })`: 개요는 오류 로그 건수를 보이지 않으므로 로그 요약을 30초마다 묻지 않는다. 끈 화면에서는 오류 로그 값을 만들지 않고 실패 목록에도 넣지 않는다.

### 4.8 개요 (2026-12-22, Linear 개정. 그전 2026-11-29 G안)

개요(`OverviewPage`)는 위에서 아래로 제목 줄 → **'지금 상태' 덩어리**(수치 카드 줄 → 주인공 줄) → 40px → 살펴볼 서버 | 최근 장애 → (같은 호스트 제안)이다. 판정은 서버 화면과 같은 서버 행이다(§5.4).

```
개요
┌진행 중 장애────────┐ ┌최저 업타임 · 90일──┐ ┌오류 로그 · 24시간─────┐   ← 수치 카드 셋, 사이 16px
└────────────────────┘ └────────────────────┘ └───────────────────────┘
┌Checkout API 체크 응답 시간 ─────────────┐ ┌업타임 모니터 9개   90일┐   ← 주인공 줄, 사이 16px
│응답 없음                    [1시간|6시간|24시간]│ │■ Checkout API   99.99%│
│21:05부터 6분째, 직전 382 ms            │ │  ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮│
│  주인공 선(강조색) + 중립 선 셋 + 장애 띠 │ │  24시간 전        지금│
└────────────────────────────────────────┘ └───────────────────────┘
                                                                        ← 40px
살펴볼 서버 5대                          최근 장애 7일
───────────────────────────────          ─────────────────────
■ edge-host-01  원인…            6분     ■ edge-host-01 / 메모리 80% 초과  발동 중 23분
```

- **제목 줄**: `개요` h1(28/500)뿐이다. 서버 수와 서버 목록으로 가는 길은 사이드바에 있다. 같은 호스트 제안(관리자만)을 모두 숨기면 포커스는 다음 섹션 제목으로, 없으면 본문으로 간다. 갱신 상태는 상단 줄 오른쪽이다(§3.4). 제목 줄에 기간을 적지 않는다(2026-12-05): 기간은 카드와 섹션마다 말한다.
- **수치 카드 줄**: 수치 하나가 카드 하나다(`StatCard`, §3.1·§4.1 `Stat`). 순서는 늘 **진행 중 장애 → 최저 업타임 · 90일 → 오류 로그 · 24시간**이고 상태에 따라 바뀌지 않는다. 사이드바가 있는 `lg`부터 셋이 한 줄이고, `xl`부터 셋째 카드가 아래 줄의 오른쪽 열(352px)과 같은 세로선에 선다. 사이드바가 없는 폭에서만 `정상 서버`가 둘째 칸에 들어와 2×2다. 카드 사이 16px.
  - 진행 중 장애: 값 `2건`(장애가 있으면 값이 `crit-text`), 보조 줄 `최장 12분 경과`. 0건이면 값 `0건`(`text`)이고 보조 줄을 비운다. 장애가 있는데 경과를 모르면 `경과 시간 확인 불가`다. 판정은 서버 상태 묶음(§3.4)의 `장애`와 같다.
  - 정상 서버(`lg` 미만만, 그 위로는 사이드바의 `서버 상태`가 같은 수를 말한다): 값 `6 / 13대`, 보조 줄 `장애 2대, 확인 필요 3대, 대기 2대`(0인 상태는 뺀다, 모두 0이면 `모두 정상`).
  - 최저 업타임 · 90일: 모니터 가운데 가장 낮은 90일 업타임(PR #366), 보조 줄은 그 모니터 이름과 24시간 업타임이고, 기록이 90일보다 짧으면 `기록 8/90일`을 덧붙인다(모니터 화면의 90일 띠와 같은 수). 선 그래프는 없다.
  - 오류 로그 · 24시간: 값 `196건`, 보조 줄 `최근 1시간 26건`. **시간별 막대는 없다**: 수치 카드에는 그림을 넣지 않고(§2.2), 정상 화면에서 유일한 빨강이 이 막대였다(진단 F3, 시안이 뺐다. 2026-12-08의 막대 색 결정은 막대와 함께 없어진다).
  - **카드 하나가 링크 하나다**(`StatCard`의 `to`, 2027-01-03). 진행 중 장애는 하나면 그 장애 화면(장애 기록이 없는 컨테이너는 그 페이지), 한 서버에 모여 있으면 그 서버의 개요, 여러 서버면 장애만 거른 서버 목록이다(`outagesPath`). 정상 서버는 서버 목록, 최저 업타임은 그 모니터, 오류 로그는 전체 로그다. 0건이거나 기록이 없으면 링크도 hover도 없다.
  - 일부 목록을 불러오지 못해도 확인된 장애는 수로 보이고 보조 줄에 `일부 확인 불가`를 붙인다(확인된 장애가 없을 때만 `-`).
- **주인공 줄**: 왼쪽 주인공 차트 카드(남는 폭), 오른쪽 업타임 모니터 카드(352px). `xl` 미만에서는 위아래로 쌓는다. 두 카드는 같은 줄의 높이로 늘인다.
  - **주인공 차트**는 지금 가장 나쁜 업타임 모니터의 체크 응답 시간이다: 진행 중 장애가 있으면 가장 오래된 장애의 모니터, 없으면 90일 업타임이 가장 낮은 모니터(동률이면 24시간 평균 응답 시간이 큰 것). 머리는 `{모니터} 체크 응답 시간`(카드 머리) → 대표 값(장애 중이면 `응답 없음`, 아니면 지금 값 `382 ms`) → 보조 줄(장애 중이면 `21:05부터 6분째`(`crit-text`)와 `직전 382 ms`, 아니면 `1시간 평균 210 ms`)이고 오른쪽에 기간 `1시간·6시간·24시간`(기본 1시간)이다. 플롯은 주인공 선(`accent`, 번짐 포함, §4.2)과 비교 선 최대 셋(응답 시간이 있는 다른 모니터 가운데 같은 기간 평균이 큰 순, §1.6의 1~3단 중립색)이고 모든 선에 이름표를 단다. 차트 폭이 560px 이상이면 이름표는 플롯 오른쪽에 따로 둔 자리(152px)에 선 끝 높이로 왼쪽 정렬해 선과 겹치지 않고, 값이 비슷한 선은 20px 간격으로 띄우며, 긴 이름은 말줄임 + 툴팁이다. 장애로 먼저 끊긴 주인공 선의 이름표만 선 끝 위에 둔다. 그보다 좁으면 플롯 안 선 옆이다(`placeLabels`, 2026-12-22). 장애 구간은 `incident-band` 띠 + 시작의 `crit` 파선 + 이름표 `장애`다. 모니터가 하나도 없으면 주인공 줄을 그리지 않는다.
  - **업타임 모니터 카드**: 머리는 `업타임 모니터 9개`(카드 머리) | 오른쪽 `90일`(숫자 열의 기간). 행은 상태 모양 · 이름(13/500) · 90일 업타임(오른쪽)이고, 그 아래 이름 열부터 24시간 체크 띠가 한 줄을 다 쓴다. 띠 아래 끝에 축 `24시간 전`·`지금`(12px `text-faint`) 한 줄을 둔다: 숫자 열은 머리의 `90일`이, 띠는 축이 기간을 말한다(§2.7 "띠와 숫자의 기간이 다르면 각각 말한다"). 장애가 먼저, 이름순. 여섯 개를 먼저 보이고 끝에 `N개 더 보기`(숨은 수, PR #366)로 제자리에서 펼치며, 펼친 뒤는 `접기`다. 띠를 불러오지 못하면 그 자리에 `기록 확인 불가`(글자는 muted, 색은 `RefreshCwOff` 아이콘에만)다.
  - **데이터와 상태**: 띠와 주인공 차트는 모니터마다 요청하지 않고 묶음 조회 `GET /metrics/history?range=&ids=a,b`(한 번에 500개까지, 응답은 `{id: 버킷[]}`) 하나를 쓴다(`useMonitorBuckets`, 2026-12-22. 그전에는 자동 갱신마다 모니터 수만큼 요청했다). 갱신마다 24시간 띠 한 번이고, 주인공 기간이 1·6시간이면 한 번 더한다(24시간이면 띠의 버킷을 그대로 쓴다). 차트는 꾸미지 않고 까닭을 말한다: 모두 일시정지면 대표 값 없이 `모든 모니터가 일시정지 중입니다`, 주인공의 성공한 체크 칸이 둘 미만이면(장애 중이 아닐 때) `{기간} 동안 체크 기록이 부족해 추이를 그릴 수 없습니다.`, 조회가 실패하면 카드 안 `응답 시간을 불러오지 못했습니다`(다시 시도)이고 띠는 모두 `기록 확인 불가`다. 모니터 목록을 모르면 주인공 자리에 `업타임 모니터를 불러오지 못해 응답 시간을 확인할 수 없음`이다. 장애 띠 이름표에는 경과를 붙이지 않는다: 바로 위 보조 줄이 말한다.
- **살펴볼 서버 | 최근 장애**: 카드 없이 바탕 위의 두 열(`minmax(0,1fr) 352px`, 사이 40px)이고, 첫 행의 위치가 같다(진단 F1: 열 머리 줄을 따로 두지 않는다). 두 목록 모두 열 이름 없이 한 줄 행 44px, 행마다 위 1px `border`다. `xl` 미만에서는 위아래로 쌓는다.
  - **살펴볼 서버**(2026-12-02, 이전 이름 `주의 필요`)는 서버 단위다: 장애 → 확인 필요 순, 같은 상태 안은 이름순. 대기 서버와 일시정지만 있는 서버는 넣지 않는다. 행은 상태 모양 · 이름(13/500) · 원인(`text-muted`, 그 서버의 이상을 `, `로 잇는다, 사용률은 `메모리 72.8%(기준 70%)`, ` · `는 담당(`담당자 박지호`, `담당자 없음`) 앞에만) · 경과(진행 중 장애가 있을 때, 오른쪽, `text-faint`)다. 상태 단어 열과 업타임 띠 열은 두지 않는다(2026-12-22, 시안): 상태는 모양과 그 접근 이름이, 업타임은 위 업타임 카드가 말한다. 행은 서버 화면으로 간다. 이름·원인은 자르지 않고 줄을 바꾼다. 목록 폭이 `@2xl`보다 좁으면 원인이 둘째 줄로 내려가고 경과는 괄호로 붙인다(`(6분째)`). 장애가 둘 이상인 서버는 넓어도 원인마다 괄호로 붙이고 경과 열을 비운다. 섹션 메타는 `5대`다(§3.4).
  - 장애·확인 필요가 없으면 `장애·확인 필요 서버 없음` 한 줄이다.
  - **최근 장애**(7일): 행은 상태 모양(진행 중은 그 상태, 끝난 장애는 `ResolvedMark`, §5.1) · `서버 / 대상`(13/500, 끝난 장애는 400 `text-muted`) · 오른쪽 `발동 중 23분`(규칙 위반)·`진행 중 6분`(`crit-text`·`attn-text`) 또는 `19:03, 8분`(`text-faint`, 12px 글자를 2px 내려 이름과 기준선을 맞춘다)이다(§2.7 `진행 중`/`복구`). 장애 메시지는 행에 쓰지 않고 행이 가는 대상 페이지가 말한다. 살펴볼 서버가 말하는 진행 중 장애는 빼고(규칙 위반과 살펴볼 서버에 없는 장애는 남는다), 진행 중인 것을 먼저, 그다음 최근 순으로 여섯 줄이다. 남는 것이 없으면 `진행 중인 장애 외에는 최근 7일 장애 없음`이다. 섹션 메타는 보이는 `7일`에 낭독 `7일간 N건`(한도면 `7일간 최근 6건`, 실패면 `7일, 확인 불가`)이다.
- **체크 띠(`UptimeStrip`)**: 24시간을 40분 칸 36개로 먼저 나누고, 모니터의 20분 버킷을 시각에 맞는 칸에 넣는다(`stripSlots`). 버킷이 없는 시간은 체크 없음이다. 2026-12-05 전에는 받은 버킷 수만큼 칸을 만들어 버킷 하나가 띠 전체를 초록으로 채웠고, 체크가 없는 띠도 `24시간 체크 모두 성공`으로 읽혔다. 접근 이름은 체크가 없으면 `24시간 체크 없음`, 아니면 실패·일부 실패·점검·체크 없는 구간 수다. **결과는 색과 높이 둘로 말한다**(2026-12-05, 소유자가 세 시안 가운데 고름): 칸은 아래 정렬이고 띠 높이 14px 안에서 모두 실패 `uptime-fail` 14px > 일부 실패 `attn` 11px > 모두 성공 `uptime-ok` 8px > 체크 없음 2px 바닥선(`wait`)이다. 높이는 띠에 대한 비율이라(`SLOT_CLASS`, `features/uptime/historyDays.ts`: 실패 `h-full`, 일부 실패 `h-11/14`, 정상·점검 `h-4/7`, 기록 없음 2px 고정) 28px인 90일 띠에서는 28 > 22 > 16 > 2px다. 24시간 띠, 90일 띠, 최근 체크 막대가 이 하나를 쓴다. 점검 `bg-maintenance`(§4.9)는 정상과 같은 8px이다. 칸 반경은 2px(`rounded-xs`)이다. 체크 없음은 `uptime-no-data`가 아니라 `wait`(대기·모름 채움, 바탕 위 3:1)다: `uptime-no-data`는 라이트에서 바탕과 1.3:1이라 2px 바닥선이 보이지 않는다. 서버 띠는 시간마다 가장 나쁜 모니터의 버킷이다(`worstBuckets`, 숫자와 같은 기준). **띠와 숫자의 기간이 다르면 둘 다 말한다**(2026-12-20, §2.7). 기간을 툴팁이나 화면 낭독 이름에만 두지 않는다.
- **상태 모양(`StatusShape`)**: 장애 네모, 확인 필요 세모, 정상 동그라미, 대기 점선 동그라미. 색이 없어도 갈린다.
- **불러오는 동안**의 뼈대도 같은 모양(수치 카드 줄, 주인공 줄의 두 카드)이고 깜빡이지 않는다. 늘 있는 `role="status"` 문단 하나가 글만 바꾼다: 불러오는 동안 `개요를 불러오는 중`, 뒤에는 `장애 N건, 살펴볼 서버 N개`(일부를 모르면 `, 일부 상태 확인 불가`), 서버 목록이 실패하면 `서버 상태 확인 불가`다.
- **조회가 일부 실패한 동안에는 건수를 단정하지 않는다**: 살펴볼 서버 제목 옆 개수, 정상 서버 수, 확인된 장애가 없을 때의 진행 중 장애 수를 숨기고(`-`, 확인된 장애는 수와 `일부 확인 불가`), 수치 카드의 보조 줄은 `확인 불가`다(0건·`진행 중 장애 없음`·`모니터 0개`로 쓰지 않는다). 빈 문구는 `불러온 정보에는 장애·확인 필요 서버 없음`이고, 서버 목록을 한 번도 불러오지 못했으면 섹션마다 `…불러오지 못해 확인할 수 없음`이다. 위에 배너와 다시 시도를 둔다. 제목과 문장은 서버 목록과 같다: 서버 목록이 실패하면 `서버 목록을 불러오지 못했습니다`·`서버 목록을 새로 불러오지 못했습니다` + 원인, 그 밖에는 `일부 정보를 불러오지 못했습니다` + 실패한 영역(`…정보는 빼고 보여 줍니다.`)이다. 배너는 첫 조회와 사람이 누른 새로고침·다시 시도에서만 새로 생기고(생기면 실패가 풀릴 때까지 남는다), 30초 자동 갱신의 실패는 머리말의 `갱신 실패`만 알린다. 배너 안에서 따로 낭독하지 않고 늘 있는 `role="status"` 문단이 맡는다. 장애 이력만 실패하면 그 섹션 안에 알리고(`장애 이력을 불러오지 못했습니다`, 다시 시도는 위 배너 하나가 맡는다), 이전에 불러온 기록이면 그렇다고 적는다. 주인공 차트의 응답 시간을 불러오지 못하면 카드 안의 `inline` `LoadErrorBanner`다.

Docker 서버 개요에는 컨테이너 응답률의 90일 대표 수치와 일별 띠를 둔다. 외부 모니터 업타임은 별도 카드로 보인다. 컨테이너 탭의 `배포 이력`은 컨테이너 상세와 같은 이벤트 행을 쓰고, 확인할 수 있는 컨테이너 이름을 상세에 연결한다. 표의 `재시작` 횟수(비정상 종료 뒤 Docker가 다시 시작한 것)는 이 목록에 들어오지 않으므로 이름에 `재시작`을 쓰지 않는다. 장애와 복구는 옆의 `장애 이력`이 말하므로 섞지 않고, 배너가 말하는 진행 중 장애는 이력에서 뺀다. 두 목록은 30일 치를 다섯 건씩 먼저 보인다. 설정을 마친 Docker Collector는 제목 옆에 필수 단계와 수신 수를 표시하고 설정 단계·호스트 정보는 펼쳐 확인한다. 업타임 모니터 추가 링크는 이 구역에 둔다.

### 4.9 점검 시간 (2026-12-01)

점검 시간(`features/maintenance`)은 환경 설정의 하위 페이지(`/settings/maintenance`)다. 머리말의 `점검 추가`는 다른 목록 화면(서버·사용자·API 토큰)처럼 제목 줄 오른쪽이다(`PageHeader compactActions`, 2026-12-08 전에는 설명 줄 아래에 따로 떠 있었다). 사이드바와 모바일 더보기에서 들어간다(§3.4). 크럼은 `환경 설정 / 점검 시간`. 하위 페이지의 머리말에는 설명 문장을 두지 않는다(2026-12-18, 다른 설정 목록과 같다). `점검 추가`는 관리자에게만 있다. 상태 탭은 불러오는 동안에도 개수 없이 서 있고, 탭 → 표는 다른 메뉴와 같은 24px이다.
- **목록**: `진행 중·예정 · 지난 점검` 상태 탭(서버 목록과 같은 밑줄 탭 `FilterChips variant="tabs"`, `전체` 없이 늘 하나가 선택, 개수는 흐린 숫자, 탭 줄 아래 1px 선)과 `ResourceTable`. 상태로 목록을 나누는 줄은 화면마다 이 탭 하나다(세그먼트는 값 하나를 고르는 설정에만 쓴다, 2026-12-18). 지난 탭 이름에 기간(`지난 30일`)을 넣으면 흐린 개수와 붙어 `지난 30일 1`로 읽혀, 기간은 빈 상태 문장(`지난 30일 동안 끝난 점검이 없습니다`)이 말한다. 열은 점검(대기 모양 + 이름, 둘째 줄 `진행 중, 02:00부터 (남은 시간 1시간 12분)` 또는 `12월 7일 03:00 시작`) · 대상(`web-01 (서버)` / 점검 중 꺼지는 알림 `서버의 모든 알림 끔`·`모니터 2개의 알림 끔`) · 일정(`12월 2일 02:00 ~ 04:00`, `매주 일요일 03:00 ~ 03:30`) · 더보기. 진행 중과 예정은 한 표이고 진행 중이 먼저다(2026-12-24, 두어 건을 탭 셋으로 나누면 비어 보였다). 상태는 모양과 둘째 줄이 말한다. 저장하면 창을 닫고 이 탭으로 옮긴 뒤 알린다: 지난 탭에서 만들면 새 점검이 보이지 않았다. 모니터 수(`서버의 모니터 3개`)는 적지 않는다: 서버는 모니터가 없어도 끌 알림이 있어 `모니터 0개`가 끌 것이 없다고 읽혔다. 알림을 보내는 점검은 그 자리가 `알림 켜짐`이다(`targetLines`). 진행 중인 점검의 모양은 깜빡이지 않는다. 둘째 줄의 `진행 중`이 말한다(펄스는 진행 중 장애의 머리말 하나뿐이다, §5.1). 남은 시간이 1분 미만이면 `(곧 끝남)`이다. 이름은 자르지 않고 줄을 바꾸며(`wrap-anywhere`), 상태 모양은 `flex h-5`로 첫 줄 가운데에 서고 이름과 `gap-3`이다. 좁으면 숨는 열을 이름 아래로 접는다: 대상 `@2xl`, 일정 `@lg`. 더보기 열(`w-16 @lg:w-20`, 사용자·API 토큰과 같은 폭)은 관리자에게만 둔다(읽기 전용 계정에게 빈 열을 남기지 않는다). 불러오는 동안은 `ResourceTableSkeleton`, 빈 상태는 제목만 표시한다. 다른 탭에 점검이 있으면 `EmptyState compact`를 쓴다. 대상이 모두 지워진 점검은 대상 칸이 `삭제된 대상`, 둘째 줄 `대상을 다시 선택하거나 점검을 삭제하세요`다(서버가 남은 대상만 내려 주어 붙일 ID가 없다). 목록은 1분마다, 그리고 탭이 다시 보일 때 새로 받는다(`useAutoRefresh`). 진행 중인 점검의 더보기 맨 위는 `지금 끝내기`이고 묻지 않는다: 기록이 `지난 점검`에 남고 매주 점검은 다음 회차부터 이어진다. 토스트는 `점검을 끝냈습니다`, 매주면 `다음 점검은 12월 27일 02:00에 시작합니다`를 붙인다. 끝낸 매주 점검과 일정을 바꾸기 전의 매주 점검도 `지난 점검`에 `매주 일요일 02:00 ~ 04:00`과 마지막 회차의 `12월 25일 끝남`으로 보인다. 지난 점검은 수정하지 않고 더보기의 `다시 만들기`(같은 대상과 길이, 다음 정각부터)만 있다. 삭제 확인은 제목 `{이름} 점검을 삭제할까요?`, 본문은 첫 문장(`deleteLead`: 한 번이면 진행 중 `진행 중인 점검이 지금 끝납니다.`, 예정 `예정된 점검이 취소됩니다.`, 매주면 예정 `매주 일요일 점검이 모두 없어집니다.`, 진행 중 `진행 중인 점검이 바로 끝나고 앞으로의 반복 일정도 모두 삭제됩니다. 이번 점검만 끝내려면 더보기에서 ‘지금 끝내기’를 선택하세요.`)과 `점검 중에 실행된 체크는 삭제한 뒤에도 업타임 계산에서 제외합니다. 되돌릴 수 없습니다.`, 확인 버튼 `점검 삭제`다.
- **추가 창**: 이름 · 반복(`한 번 / 매주`) · 한 번이면 `datetime-local` 둘, 매주면 요일 버튼(월~일, `aria-pressed`)과 `time` 둘 · 도움말 `Asia/Seoul, 2시간`(한 번이면 보는 사람의 시간대, 매주면 저장한 시간대와 `다음 점검 12월 7일 03:00`) · `점검 중 알림 끄기` 체크(기본 켬) · 대상(`서버 n` · `업타임 모니터 n` 그룹 전환으로 한 그룹씩 보이는 체크 목록, 서버는 이름만, 모니터는 주소를 mono로, 목록 아래 도움말 `점검 중 체크는 업타임 계산에서 제외합니다`). 시작을 옮기면 정해 둔 길이를 지켜 종료도 옮기고, 종료를 바꾸면 길이만 바뀐다(`moveStart`). 체크의 설명은 고른 대상에서 꺼지는 알림이다(`silenceScope`: 서버면 여섯 종류를 모두 적고, 모니터만이면 `선택한 업타임 모니터의 알림만 끕니다`). 범위의 정본은 백엔드 `alerter/silence.go`다. 대상 목록은 서버 수만큼 길어져 맨 뒤에 둔다: 시간과 알림 끄기가 창을 열었을 때 보인다. 날짜·시간은 브라우저 기본 입력이고 모양은 `Input`(field)이다. 반복은 둘뿐이다(매월·cron은 첫 버전에서 뺐다).
  - 창 제목은 연 버튼과 같다: `점검 추가`, `점검 수정`, `점검 다시 만들기`. 제출은 수정이면 `저장`, 그 밖에는 `Plus` + `추가`다. 부제는 두지 않는다.
  - 요일 버튼은 바로 위 `반복` 세그먼트와 같은 트랙(`selection-track bg-sunken p-0.5 gap-0.5 rounded-control`, §4.1 `SegmentedControl`)에 선택 칸 `SELECTED_CELL`(옅은 `edge` 선)이고, 44×44px(`sm` 이상 36×36px)다. 묶음은 `role="group"` `aria-label="요일"`이고, 오류면 트랙이 `border-crit` + `aria-invalid` + 오류 문장(`aria-describedby`)이다.
  - 대상 칸의 첫 줄은 그룹 전환(`SegmentedControl`, 두 그룹이 다 있을 때만)과 선택 요약(`type-label` 한 줄, `서버 2개 · 업타임 모니터 3개 선택`, 없으면 `선택한 대상 없음`, 고르지 않고 저장하면 그 자리에 오류 문장)이다. 고른 서버에 속한 모니터는 체크된 채 잠그고 주소 아래에 `edge-host-01에 포함`이라고 쓴다. 요약, 저장하는 값, 목록의 대상 칸에는 세지 않는다(`withoutIncluded`). 한 상자에 머리글로 이어 두었을 때는 390px 창에서 `업타임 모니터`가 서버 다섯 줄 아래 내부 스크롤에 숨었고, 다시 만들기로 미리 고른 모니터도 보이지 않았다(2026-12-18). 처음 그룹은 서버이고, 모니터만 미리 골랐으면 모니터다. 전환과 목록 사이는 8px(`space-y-label`)다. 목록 상자는 입력 컨트롤이라 `field` 경계이고 높이를 자르지 않아 대화 상자 본문 하나만 스크롤한다(§7). 256px로 자를 때는 본문 스크롤 안에 스크롤이 또 생겨 1440에서 `점검 중 알림 끄기`가 끝 표식에 덮였다(2026-12-18). 모니터 주소는 이름 아래 mono 줄(`type-caption-stack`, `wrap-anywhere`)이다. 대상 목록은 점검 목록과 따로 받아, 불러오는 중이면 `대상 목록을 불러오는 중…`, 실패하면 칸 안의 `LoadErrorBanner inline`(`대상 목록 다시 불러오기`)이고 점검 목록은 그대로 보인다. 고를 대상이 없으면 오류 대신 `점검을 걸 서버나 업타임 모니터가 없습니다`와 서버 추가 링크다. 대상 오류의 포커스는 이름과 오류 문장을 가진 묶음(`role="group"`, `tabIndex -1`)으로 간다.
  - 시작·종료는 창 안 `@container`가 좁으면(`@sm` 미만) 한 줄씩 쌓는다. 매주 도움말은 `Asia/Seoul, 30분. 다음 점검 12월 7일 03:00. 삭제할 때까지 매주 반복합니다.`이고, 칸이 비었거나 시작과 종료가 같으면 길이를 말하지 않고 시간대만 적는다. 검증 문구는 빈 칸만 짚는다: `시작 시각과 종료 시각을 입력하세요`, `종료 시각을 시작 시각보다 늦게 설정하세요`, `이미 지난 시각입니다. 종료 시각을 현재 시각 이후로 설정하세요`, `요일을 하나 이상 선택하세요`, `대상을 하나 이상 선택하세요`. 시간 오류의 테두리, 문장, 포커스는 고칠 칸 하나에만 둔다(시작이 비었으면 시작, 그 밖에는 종료). 첫 오류는 화면 순서(이름 → 요일 → 시작 → 종료 → 대상)로 찾고, 고를 대상이 없으면 `대상` 자리의 안내 문장으로 간다.
- **상태**: 점검 중인 모니터는 대기의 점선 동그라미에 단어만 `점검 중`이다(`uptimeState` → `maintenance`). 빨강을 쓰지 않고, 서버 상태를 합칠 때도 대기다. 모니터 상세 상태 줄은 `점검 중` 뒤에 `02:00 ~ 04:00, DB 엔진 업그레이드 점검 수정`(점검 수정 창으로 가는 링크. 링크 글자가 `점검 수정`이라 상태 줄의 `수정`과 겹치지 않는다)과 흐린 `알림 꺼짐`(알림을 끄지 않은 점검은 `알림 켜짐`, `alertsLabel`). 그 링크(`?edit=<id>`)로 창을 열 수 없으면 말없이 목록만 보이지 않고 까닭을 토스트로 알린다(`점검을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.`, `이미 끝난 점검은 수정할 수 없습니다. 지난 점검 탭의 더보기에서 다시 만들기를 선택하세요.`). 읽기 전용 계정에게는 `점검 수정` 링크가 없고, 주소로 와도 창 대신 `읽기 전용 계정은 점검을 수정할 수 없습니다. 관리자에게 요청하세요.`다.
- **서버의 점검 표시**(2026-12-24): 서버를 고른 점검은 그 서버의 모든 알림을 끄므로, 모니터가 없어도 서버 목록과 서버 상세 머리말이 점검 중임을 말한다(서버 응답의 `maintenance`). 그전에는 장애가 보이는데 알림이 오지 않는 까닭을 알 수 없었다. 서버 상태(장애·확인 필요·정상)를 대신하지 않고 더한다. 목록은 상태 열의 원인 아래(휴대폰은 이름 아래 원인 다음 줄)에 빗금 네모와 `점검 중, 04:00까지`(오늘이 아니면 날짜를 붙인다, `untilLabel`), 흐린 `알림 꺼짐`/`알림 켜짐`이고 열 폭과 원인 세 줄은 그대로다. 모니터만 고른 점검은 그 모니터에만 표시한다.
- **띠의 점검 칸(`bg-maintenance`)**: `wait` 색 2px 빗금(135°)을 `surface-hover` 위에 그린 무늬(빗금은 바탕 위 3:1. `uptime-no-data` 빗금은 1.1~1.8:1이라 보이지 않았다). 상태색 셋과 겹치지 않고 흑백에서도 갈린다. 칸의 색은 점검 중 체크를 빼고 남은 체크로 정한다: 실패가 있으면 그 색(`slotKind`·90일 띠의 `dayKind`), 없으면 빗금이다. 90일 띠 머리글은 `일부 실패 N일, 절반 이상 실패 N일, ▨ 점검 N일`(점검이 있을 때만), 점검일 툴팁은 `점검 02:00 ~ 04:00, DB 엔진 업그레이드. 그 밖의 시간 정상 288/288`, 점검 중 실패가 있으면 `점검 중 실패 4회는 업타임에 세지 않음`.
- **장애 이력**: 점검이 장애·실패와 같은 표에 행으로 섞인다. 상태 `점검`(대기 모양, 진행 중이면 `점검 중`), 지속은 끝났으면 길이, 진행 중이면 `진행 중`. 메시지 칸은 오류가 아니라 사람이 쓴 이름이라 mono가 아니고, 둘째 줄에 `점검 중 실패 7회, 업타임에 세지 않음`.

### 4.10 (삭제) 공개 상태 페이지

2026-12-01에 더한 공개 상태 페이지(`/status/:slug`), 편집기, 배지는 2026-12-02에 모두 삭제했다. EveryUp은 팀 안에서 쓰는 도구이고, 팀원은 읽기 전용 계정과 개요로 상태를 본다. 바깥 사람에게 상태를 보이는 화면은 두지 않는다. 다른 절의 번호가 바뀌지 않게 이 번호는 비워 둔다.

### 4.11 사용자와 읽기 전용 화면 (2026-12-02)

환경 설정 › 사용자(`/settings/users`)와 역할 둘(관리자·읽기 전용)이다. 권한은 서버의 `RoleGuard`가 지키고, 화면의 숨김은 안내일 뿐이다.
- **사용자 목록**: 점검 시간과 같은 `ResourceTable`. 열은 사용자(이니셜 원 · 이름 + `(나)` · 이메일) · 역할 · 마지막 로그인 · 상태 · 더보기(`w-20`)다. 역할·마지막 로그인은 `@2xl` 미만, 상태는 `@lg` 미만에서 이름 칸 아래로 접힌다(흐린 `{역할} · 마지막 로그인 …`, 그 아래 상태). 상태 칸은 두 줄이고 자르지 않는다: 모양 + 라벨, 아래 `CELL_SECONDARY` 줄에 라벨 글자에 맞춘 초대의 남은 시간(흐린 `3일 남음`, 하루 안이면 `attn-text`, 지나면 중립 `text-text-muted`의 `링크 만료됨`. 색은 API 토큰과 같은 `EXPIRY_TEXT`). 이메일 같은 기계 문자열은 `withWordBreaks`로 끊는다(§4.5 글자 열). 역할 설명은 `ROLE_DESCRIPTION` 한 곳이고 역할을 고르는 자리(초대, 역할 바꾸기)에만 있다: 목록 아래의 `역할별 권한` 표는 같은 말을 되풀이해 뺐다(2026-12-24). 자세한 권한은 문서에 둔다. 초대됨(링크 미사용)과 첫 로그인 전(임시 비밀번호)은 할 일이 달라 나눈다. 상태는 예외가 먼저 보인다(2026-12-24): 초대됨·첫 로그인 전·비활성은 `idle` 모양 + `font-medium text-text` 라벨(관리자가 막은 상태라 장애가 아니다, §1.4), 평범한 `활성`은 모양 없이 `text-text-faint` 글자다. 행마다 초록 점이 찍혀 예외보다 눈에 띄었다.
- **초대는 대화 상자**(`InviteDialog`, 2026-12-24, 그전 밀기 패널): 짧은 입력이라 토큰·점검 추가와 같다. 제출하면 목록에 `초대됨` 행이 바로 생기고 창은 결과(링크, 또는 접속 주소·이메일·임시 비밀번호 세 줄을 한 번만, 복사 버튼)로 바뀐다. 임시 비밀번호를 고르면 이름이 필수다(초대 링크는 받는 사람이 넣는다). 이메일 형식은 이 창만 확인하고, 서버와 로그인은 `admin` 같은 ID를 계속 받는다. 옛 주소 `/settings/users/new`는 목록으로 간다. 역할 바꾸기·재설정 링크도 `UserDialog`(max-w-lg), 비활성화·삭제는 `ConfirmDialog`다. 이미 보낸 초대·재설정 링크가 아직 유효하면 새로 만들기 전에 `초대 링크를 다시 만들까요?`(`primary`)로 묻는다. 읽기 전용으로 바꿀 때 만료되지 않은 쓰기 토큰이 있으면 역할 창이 몇 개가 읽기만 되는지 말한다. `UserDialog`는 첫 문단을 `description`으로 받아 `aria-describedby`로 잇고(`ConfirmDialog`와 같다), 처음 포커스는 `data-autofocus`가 붙은 칸이다(없으면 ✕가 포커스를 받아 툴팁이 떴다). ✕는 `-mr-2`로 글리프를 본문 글자 열 끝에 맞추고, 머리·바닥 줄은 `px-6 py-4`다.
- **라디오 선택지는 `RadioOption` 하나다**(역할, 초대 방식, 토큰 권한): 라벨 하나에 `radio` + `OptionText`, 이름은 제목만(`aria-labelledby`), 설명은 `aria-describedby`다. `radiogroup`을 겹쳐 두지 않고 감싸는 `fieldset`의 `legend`가 묶음 이름이다. hover는 `-mx-2 px-2 py-2 rounded-md hover:bg-surface-hover`, 높이는 `min-h-11`이고, 목록을 `-my-2`로 당겨 legend와의 간격을 지킨다.
- **복사할 값**(`components/common/SecretBox`): 한 번만 보이는 값과 다시 볼 수 있는 키·환경 변수 줄이 같은 상자다. 눌린 상자(`surface-sunken`, 반경 10px)에 값과 복사 버튼이다. 값은 `font-mono type-caption-stack whitespace-pre-wrap wrap-anywhere`로 줄을 바꾸고 가로로 스크롤하지 않는다(§3.9). 줄은 먼저 공백에서 바뀌고, 한 덩어리가 줄보다 길 때만 글자 사이에서 끊는다(`break-all`은 curl 명령의 `servers`를 `serve`/`rs`로 갈랐다). 이름은 상자의 `role="group" aria-label`에 단다(`code`에 `aria-label`을 달면 값이 가려졌다). 복사 버튼은 `IconButton sm`의 기본 `action` 톤이고(눌린 바탕 위에서 hover가 보이게) 상자에서 4px 들어와 `rounded-md`이다. 버튼이 상자 안에 있어 상자가 본문 폭을 채우고, 위아래 상자의 오른쪽 끝이 맞는다(버튼을 상자 밖에 붙이면 40px 어긋났다). 한 번 보기 창에서 같은 값을 바닥의 `SecretCopyButton`이 복사하면 상자 안 버튼은 뺀다(`copyable={false}`): 같은 이름의 버튼이 둘이 된다. 복사 실패 문구는 §7 표준(`복사하지 못했습니다. 내용을 직접 선택해 복사하세요.`)이다. 초대·재설정 링크와 임시 비밀번호의 접속 주소는 늘 전체 주소다(`linkCopy`, `loginInfoCopy`): `EVERYUP_PUBLIC_URL`이 있으면 그 주소, 없으면 관리자가 지금 연 주소를 브라우저에서 붙인다(서버는 요청의 Host를 믿고 링크를 만들지 않는다). 이 컴퓨터에서만 열리는 주소(`isLoopbackHost`)면 상자 바로 위에 주의 아이콘과 `이 컴퓨터에서만 열리는 주소입니다. 받는 사람이 접속할 주소로 바꿔 전달하세요.` 한 줄을 둔다. 설정 변수 이름은 문서에 둔다.
- **읽기 전용 화면의 규칙**: 목록의 추가 버튼·행 더보기·관리 섹션은 **숨긴다**(`AdminOnly`, `OverflowMenu`는 읽기 전용에게 스스로 null). 상세 머리말의 주 조작처럼 없으면 고장으로 보이는 자리만 **꺼진 채 두고 이유 툴팁**을 단다(`ViewerLock`: `읽기 전용 계정은 바꿀 수 없습니다. 관리자에게 요청하세요`). 누구에게 요청할지까지 말하고, 서버의 `READ_ONLY` 오류 문구와 같은 말이다. 줄지어 꺼진 버튼은 "내가 뭘 잘못했나"로 읽히므로 ViewerLock을 목록에 쓰지 않는다. **예외는 목록의 켜짐·꺼짐 스위치(`Toggle`)다**: 알림 규칙·채널의 스위치(데스크톱 표, 카드, 모바일)는 상태를 보이는 자리라 숨기지 않고 `ViewerLock`으로 꺼진 채 이유 툴팁을 단다. 같은 행의 수정·삭제·테스트는 `AdminOnly`로 숨기고, 빈 상태의 `규칙 추가`·`채널 추가`도 관리자에게만 보인다. 채널 표와 규칙 표의 `작업` 열은 읽기 전용 계정에게 없다(스위치는 `켜짐` 열에 있다, §4.1). 서버 상세 개요의 빈 상태 버튼 줄과 `연결할 수 있는 기능` 섹션도 관리자에게만 있다: 읽기 전용 계정의 빈 상태 설명은 `관리자가 기능을 연결하면 여기에 보입니다.`이고, Docker 설정 가이드는 설치·상세 수집 설정·기능 추가 버튼 없이 단계와 상태만 보인다. 환경 설정 첫 화면은 꺼진 조작 대신 값만 보이고, `모든 계정 삭제` 자리에 누구에게 요청할지 한 줄이 보인다(§3.12). 역할은 사이드바 계정 줄이 늘 말한다. 서버는 이 쓰기를 모두 `READ_ONLY`로 거절한다.
- **내 행의 잠금**: 사용자 목록의 내 행은 역할 바꾸기·비활성화·삭제가 꺼진 메뉴 항목이고 이유는 `내 역할과 상태는 다른 관리자만 바꿀 수 있습니다`, 재설정 링크는 `내 비밀번호는 환경 설정에서 변경하세요`다. 서버가 거절하면 `SELF_CHANGE` 문구(`내 역할과 상태는 바꿀 수 없습니다. 다른 관리자에게 요청하세요.`)다.
- **공개 링크 화면**(`/invite/:token`, `/reset/:token`)과 임시 비밀번호의 첫 로그인 화면은 로그인 화면과 같은 가운데 카드(26rem, `AuthCard`)다. 바깥 틀은 `<main>` + `min-h-dvh`이고, 가운데 정렬은 로고·제목·카드만 계산한다. 계정 복구처럼 카드 뒤에 붙는 것은 카드 줄 아래에 `absolute`로 놓여, 펼쳐도 카드와 토글이 제자리에 있고 문서 스크롤만 늘어난다. 카드 안과 폼은 `flex flex-col gap-heading`이다. 로더(`AuthLoader`)도 같은 틀에 `appear-delayed` 스피너와 `로그인 화면을 불러오는 중`·`링크를 확인하는 중` 상태 문구다. 링크 화면의 부제는 `<로그인 ID> · 역할`을 줄바꿈 없는 공백으로 이어 역할만 다음 줄에 남지 않게 한다.
- **인증 화면의 실패**: 폼 위의 실패는 `AuthAlert` 하나다(`role="alert"`, `surface-sunken px-3 py-2.5`, `icon-lead` `CircleAlert`에만 `crit-text`, 글자는 `type-body text-text`). 링크 조회가 연결·서버 오류로 실패하면 `LoadErrorBanner inline`(`링크를 확인하지 못했습니다` + `다시 시도`, 성공하면 포커스는 화면 제목)이다. 만료되었거나 이미 쓴 링크(`LINK_INVALID`)는 다시 시도해도 같으므로 제목이 상태를 말한다: `링크가 만료되었습니다`(`type-page-title`) + 흐린 부제 `관리자에게 새 링크를 요청하세요`이고 카드와 알림 상자를 두지 않는다(2026-12-18 점검 U: 제목이 `초대 수락` 그대로라 쓸 수 있는 링크처럼 읽혔고, 무효라는 말은 카드 안 회색 상자에 있었다). `로그인 화면으로 가기`는 재설정 화면에만 두고, 비밀번호가 아직 없는 초대 화면에는 두지 않는다. 초기 설정을 보냈는데 `ALREADY_SETUP`이면 설정 상태를 다시 받아 로그인 폼으로 바꾸고, 새 계정용으로 입력한 비밀번호를 지운다(`초기 설정이 이미 끝났습니다. 관리자 계정으로 로그인하세요.`).
- **계정 복구**: 로그인 화면의 토글은 `비밀번호를 잊었을 때`(글자에만 `link-underline`) + `ChevronDown`(펼치면 180°)이고 `aria-expanded`·`aria-controls`를 단다. 열면 패널의 제목만 `scrollIntoView({ block: 'nearest' })`로 화면 안에 들인다(패널 전체를 들이면 로그인 칸이 화면 밖으로 밀렸다). 복구 안내는 상자로 감싸지 않는다(두 번째 폼처럼 읽혔다). 간격은 방법 사이 24px(`group`), 방법 안 제목 → 내용 8px(`label`), 문단 ↔ 명령 16px(`heading`)이다. 첫 문장은 `관리자에게 비밀번호 재설정 링크를 요청하세요. 로그인할 수 있는 관리자가 없다면 EveryUp을 실행하는 호스트에서 아래 방법을 사용하세요.`다.
- **API 토큰**(`/settings/api-tokens`, 관리자만): 같은 `ResourceTable`. 열은 이름(이름 · `font-mono` 접두어 `eu_a1b2…9xyz`) · 권한(실제로 되는 권한. 쓰기 토큰을 만든 사람이 읽기 전용이 되면 `읽기`와 아래 흐린 줄 `만든 계정이 읽기 전용`. `@lg` 미만은 접두어 뒤로 접힘) · 만료(날짜, 7일 안이면 아래 `text-attn-text` `5일 남음`, 지나면 `text-text-muted` `만료됨`이고 이름·날짜가 흐려짐. 주의색은 만료 직전(7일 안)만 쓴다) · 마지막 사용(시각 + 흐린 IP, 쓴 적이 없으면 `사용 전`) · 만든 사람 · 더보기(`w-20`). 만료 열은 날짜를 자르지 않게 `w-36`이고, 넓으면(`@4xl`) 짧은 열들이 남는 폭을 나눠 갖는다(사용자 표도 같다). 마지막 사용·만든 사람은 `@3xl` 미만에서 이름 아래로 접히고, 접힌 줄은 `마지막 사용 …`·IP·`만든 사람 …` 세 사실을 가운뎃점 없이 간격(`flex flex-wrap gap-x-3`, §2.5)으로 나눈다. 남은 시간 문구는 초대 링크와 같은 `remainingLabel`이다. 목록 아래 접힌 `사용 예`(자리 표시자 `$EVERYUP_TOKEN`, 정적 호스트인 공개 데모의 주소는 `<EveryUp 주소>`)는 내용 폭 `max-w-3xl`에 `SecretBox`(curl) 하나와 한 문장(토큰을 만든 사람이 비활성화·삭제되면 함께 폐기된다)이고, 요약 줄에 캡션을 두지 않는다. `토큰 추가`는 칸이 셋이라 대화 상자(`UserDialog`)이고 권한 설명은 한 구절씩이다. 만료 7일 안과 만료된 토큰의 메뉴는 `다시 만들기`가 첫 항목이고, 창(`토큰 다시 만들기`, 주 버튼도 `토큰 다시 만들기`)의 첫 문장이 기존 토큰이 언제 끊기는지 말한다(`oldTokenNote`: 새로 만들어도 기존 토큰은 만료까지 남는다). 만료는 기존 토큰의 기간과 가장 가까운 선택지로 연다. 같은 이름의 토큰이 둘일 수 있어 폐기와 이름 바꾸기 창에는 접두어를 적는다. 결과 창은 같은 흐름의 둘째 장이고 토큰은 창에 한 번만 나온다(curl은 `사용 예`의 몫).
- **한 번만 보이는 값의 창**(API 토큰 결과, 초대 링크·임시 비밀번호, 재설정 링크, 인프라·직접 연결 앱의 API Key 연결·재발급 결과): 서버가 값을 다시 보여 주지 않는 창은 모두 같은 규약이다(§6 "닫기 경로"). 바닥의 주 버튼은 `{값} 복사`(`SecretCopyButton`: `토큰 복사`, `링크 복사`, `로그인 정보 복사`, `API Key 복사`, 앱을 터미널에서 시작하면 키가 든 `환경 변수 복사`, 키가 명령 안에 든 서비스·인프라 연결은 `설치 명령 복사`)이고 오른쪽 끝에 서며, 창을 열면 여기로 포커스가 온다. `닫기`·`완료`·`앱 보기`·`인프라 보기`는 그 앞의 `secondary`다. 값을 복사하기 전(버튼, 또는 직접 선택해 복사)에 ×·Escape·바깥 클릭·닫기 버튼 중 무엇으로 닫든 `{값}을/를 복사하지 않았습니다`(`이 창을 닫으면 API Key를 다시 볼 수 없습니다.`, `돌아가기` / `복사하지 않고 닫기`)로 한 번 묻는다(`useUncopiedKeyGuard(active, 값 이름)`). 값 상자는 `SecretBox copyable={false}`라 같은 이름의 복사 버튼이 둘이 되지 않는다. 키가 든 설정 블록(환경 변수, `otelcol-contrib.yaml`)의 복사도 값을 복사한 것으로 친다. 키 결과는 `지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.`(`type-label`, 주의 아이콘)를 키가 든 상자 바로 위에 둔다. 저장된 연결 주소가 없을 때만 주소 칸을 보인다. 인프라 API Key 재발급 결과 창의 제목은 `새 API Key를 발급했습니다`, 끝 버튼은 `닫기`다: 닫기만 하는 버튼에 `인프라 보기` 같은 이동 라벨을 달지 않는다. 대화 상자 본문의 `fieldset`은 `min-w-0`이다: 기본값(`min-width: min-content`)이면 줄바꿈 없는 긴 값이 창 전체를 가로로 밀었다.
- **다시 볼 수 있는 키의 창**(Docker 서버 더보기 › `API Key 보기`, `ApiKeyModal`): 서버가 키를 다시 보여 주므로 복사 확인이 없다. Docker Collector에 넣는 `EVERYUP_AGENT_API_KEY=…` 한 줄만 `SecretBox`로 보이고 라벨은 `Docker Collector 환경 변수`(`type-label text-text`)다. 바닥은 다른 대화 상자와 같은 틀이고 [`API Key 재발급` `secondary`] [`닫기` `primary`] 순서다: 재발급은 지금 키를 바로 무효화하므로 본문의 전체 폭 버튼으로 두지 않는다.
- **용어**: 수집용 키(Docker Collector·OTLP 앱이 데이터를 보낼 때)는 `API Key`, 사람·스크립트가 EveryUp API를 부르는 키는 `API 토큰`이다. 한 화면에 둘을 섞지 않는다.

### 4.12 감사 로그와 펼침 행 (2026-12-02)

환경 설정 › 감사 로그(`/settings/audit`, 관리자 로그인만).
- **목록**: `ResourceTable`. 열은 시각(`w-40`, `formatDateTime`, 연도까지 쓴 `formatFullDateTime`을 툴팁과 `sr-only` 둘 다로) · 사용자(`w-40 @4xl:w-48`) · 동작 · IP(`w-32`) · 펼침. IP는 밑줄 글자 버튼(`link-underline`)이고 누르면 그 주소가 검색 칸에 들어간다. 이미 그 주소로 찾는 중이면 글자만이다. 시각·사용자는 `@2xl` 미만에서, IP는 `@3xl` 미만에서 숨고 `동작` 아래 흐린 한 줄로 접힌다(§4.5). 사실이 셋이라 가운뎃점 대신 간격(`flex flex-wrap gap-x-3`, §2.5)으로 나눈다(`13:25  김민준  10.0.4.21`). `@2xl`~`@3xl` 사이에서는 IP만 접힌 줄에 남는다.
- **동작은 한 문장**: `{대상 종류} **{대상}** {동사} ({보충})`(`알림 규칙 **결제 API p95** 수정`). 대상만 `font-medium`, 보충은 `text-muted`. 실패·잠금·거부된 토큰 요청의 동사만 `text-crit-text`다. trace ID와 요청 경로처럼 기계 값인 대상은 `font-mono`이고 `withWordBreaks`로 `/`·`:` 뒤에서 줄을 바꾼다. 괄호 보충은 기록의 note로만 만든다. 예: 바디 열람은 `트레이스 **{ID 앞 12자}** 요청·응답 바디 열람 (n건)`, 업타임 모니터의 동사는 `일시정지`·`재개`(§2.7), 앱 삭제는 `삭제`, 앱의 신호 하나를 끊은 것은 `연결 해제 (로그 …)`, OTel 리소스의 종류 이름은 `인프라`다. 문장 규칙은 `features/audit/auditDisplay.ts` 한 곳에 있다.
- **사용자**: 사용자 이름은 `text`, `토큰 <이름>`은 아래 흐린 줄에 `만든 사람 …`(사용자 열이 접힌 폭에서는 접힌 줄에 이름 다음으로 붙는다). `시스템`과 로그인 실패에서 입력한 로그인 ID는 `text-faint`다: 확인된 사람이 아니라는 표시다.
- **펼침 행**(`ResourceTable renderDetails`): 행 끝의 꺾쇠 버튼(`ExpandToggle`, 이름은 `{대상} 바뀐 항목`으로 고정하고 펼침 여부는 `aria-expanded`만 말한다, `-my-1.5`로 행 높이를 늘리지 않는다)이 행 동작이다. 버튼에 `data-row-link`를 달면 행 어디를 눌러도 그 버튼이 눌린다(`tableRowLink`가 링크와 같은 규칙으로 버튼도 따른다). 펼친 내용은 다음 `<tr>` 한 칸이고, 그 칸은 **보이는 열 수만큼만** 걸친다(`ResourceTable`이 잰다). 숨은 열까지 걸치면 `table-fixed`가 폭 없는 숨은 열에 남는 폭을 나눠 줘, 좁은 화면에서 본문 열이 거의 0이 됐다. 펼칠 것이 없는 행에는 버튼을 두지 않는다.
- **바뀐 칸 표**: 항목 · 이전 · 이후 세 열, `type-body`, 최대 `max-w-3xl`. 항목 열(`w-1/4 @2xl:w-80 @4xl:w-88`)은 위 행의 시각·사용자 두 열 폭과 같아 이전 값이 `동작`과 같은 선에서 시작한다. **이름과 값은 그 값을 바꾸는 화면의 말이다**(2026-12-24): 코드는 라벨로(`weekly` → `매주`, `gte` → `이상`, `critical` → `심각`), 숫자는 단위와 함께(쿨다운 `5분`, 타임아웃 `5초`), 대상의 내부 ID는 지금 이름으로(`useAuditRefs`가 상세를 처음 펼치거나 검색할 때 한 번 받는다). 저장된 값은 바꾸지 않으므로 옛 기록도 같은 말로 읽힌다. 모르는 코드와 지운 대상의 ID는 저장된 그대로 보인다. 표는 `auditDisplay.ts`의 `FIELD_LABEL`·`VALUE_LABEL`·`NUMBER_LABEL`이고, 서버가 남길 수 있는 항목과 값의 목록은 서버 코드에서 뽑은 `auditCodes.json`이다: 서버에 항목이 늘면 Go 테스트(`TestAuditCodesMatchTheCode`)가, 번역이 빠지면 `auditCodes.test.ts`가 실패한다. 알림 규칙의 임계값·지속 시간은 규칙 폼의 단위를 붙인다(`800 ms → 500 ms`, `5분 → 3분`, 업타임은 `3회`): 기록은 바뀐 칸만 가져 지표를 모르므로, 화면이 규칙 목록에서 그 규칙을 찾는다(`formatRuleValue`). 로그 레벨의 임계값은 레벨 이름이다. 지표를 함께 바꿨으면 이전 값은 이전 지표의 단위이고(`ruleAt`), 견줄 값이 없는 지표 쪽의 연산자·임계값은 `-`다. 지운 규칙이면 숫자만이다. 이전 값은 `text-muted` + 취소선, 이후 값은 `text` 500. 값이 없으면 취소선 없이 `-`(§2.8), 비밀값은 `(바뀜)`. 바뀐 칸만 보이고 전체 스냅샷은 보이지 않는다.
- **`상세 기록 없음`**: 핸들러가 따로 기록하지 않은 쓰기는 미들웨어가 요청 그대로(`POST /same-host-dismissals`, mono) 남기고 보충에 이 말이 붙는다. 이런 줄이 보이면 그 핸들러에 기록을 더할 자리다.
- **거르기 줄**: 발송 이력과 같은 `ListToolbar`다(§4.1). 검색(자리 표시 `사용자, 동작, 대상, IP 검색`) · 사용자 `Select`(`@xl:w-44`, 첫 선택지 `전체 사용자·토큰`) · 종류 `Select`(`@xl:w-36`, 첫 선택지 `전체 종류`) · 기간 `Select`(`@xl:w-32`, `최근 7일`)가 모두 40px이고 사이는 12px(`gap-lead`)다. 기간은 24시간부터 1년까지 여섯 가지 중 **보존 기간까지만** 있다(`auditPeriods`, 2026-12-24: 1년을 보관해도 90일까지만 꺼낼 수 있었다. 여섯 칸은 세그먼트로 두기에 많다). **검색은 화면의 말로 된다**: 기록에는 `auth.login.failed` 같은 코드만 있어, `auditTerms`가 낱말마다 그 말로 보이는 코드(동작, 주체, 바뀐 칸, 보충)를 함께 보낸다. 낱말은 모두 맞아야 한다. 화면의 표(`VERBS`, `FIELD_LABEL`, `VALUE_LABEL`, 대상 이름)에서 뽑으므로 새 동작은 따로 할 일이 없고, 보충 문구를 더하면 `PART_TEXT`에도 더한다. 거르기는 주소 쿼리에 남는다. 목록 폭이 `@xl`보다 좁으면 검색 옆 `필터` 버튼(기본값이 아닌 필터 수, 기간 포함) 아래로 사용자·종류·기간이 접힌다.
- **건수 줄과 더 보기**: 건수 줄은 늘 있는 `role="status"`라 거르기 결과가 바뀌면 낭독하고, 목록 묶음은 불러오는 동안 `aria-busy`다. 다 보이지 못하면 `최근 7일 N건 중 M건 표시`와 `N건 더 보기`(quiet sm, 누르면 포커스가 건수 줄로)이고, 500건 상한에서는 `. 더 오래된 기록은 검색하거나 CSV로 내보내세요`를 붙인다. 빈 상태 아래에는 건수(`0건`)를 되풀이하지 않는다. 거른 빈 상태의 제목은 조건을 말하고(`최근 7일 동안 ‘결제’, 로그인·계정에 맞는 기록이 없습니다`), 버튼은 조건을 둔 채 보존 기간 안에서 가장 긴 기간으로 넓히는 `90일 보기`와 그 옆의 `필터 해제`다(더 넓힐 기간이 없으면 `필터 해제`만, 누른 뒤 포커스는 검색창). 거르지 않은 빈 상태는 `최근 7일 동안 기록이 없습니다` + `90일 보기`다. 조회가 실패하면 이전 목록을 지우고 배너와 다시 시도만 남는다.
- **지우는 길은 없다**: 행 메뉴·삭제 버튼을 두지 않는다. 주 조작은 `CSV 내보내기`(secondary) 하나이고 목록이 비면 꺼진다. 파일에는 거르기에 맞는 기록이 모두 들어가고(서버가 1,000건씩 읽어 보낸다), 건수는 `X-Audit-Count`로 온다. 새 열은 맨 뒤에 더한다. `비고` 열은 문장의 괄호 보충 가운데 다른 열에 없는 것이고, 서버(`auditNote`)와 화면(`describeAudit`)이 같은 말을 쓰는지 `auditNotes.json`으로 양쪽 테스트가 확인한다. 토스트는 `감사 로그 N건을 CSV로 내보냈습니다`다. 받는 도중 끊기면 파일을 저장하지 않고 `CSV를 끝까지 받지 못했습니다. 잠시 후 다시 시도하세요.`다. 실패는 401·403이면 사전 문구, 그 밖은 `CSV를 내보내지 못했습니다. 잠시 후 다시 시도하세요.`다.

알림 규칙은 발동 중·정상·꺼짐을 칩으로 고르고, 규칙·발송 목록의 유형은 선택 상자로 고른다. 채널의 실패 건수와 명시적으로 연결된 활성 규칙 수는 해당 채널로 거른 목록을 연다. 규칙의 기본 전달 대상은 `켜진 채널 전체`로 표시하고, 지정 채널이 하나면 이름을 표시한다. 시스템 규칙의 수정 범위는 잠금 아이콘의 툴팁으로 표시한다. 메트릭 조건은 메트릭 보드의 이름과 저장된 표시 단위를 쓴다.

### 4.13 확인 처리와 반복 알림 (2026-12-02)

진행 중 장애를 누가 맡았는지(확인 처리)와, 확인 처리할 때까지 다시 보내는 반복 알림이다. 목업 "장애 확인·반복 알림" A안(줄 안의 버튼, 메모는 2차).
- **확인 처리**(`AckControl`): 진행 중인 미확인 장애의 주 버튼은 모니터와 장애 상세 모두 제목 줄 오른쪽에 하나 둔다. 모니터의 `알림 규칙`은 앱·인프라 탭과 같이 늘 보조 버튼이다. 상태 줄은 `담당자 없음` 또는 확인한 사람·시각과 `확인 처리 취소`(본인·관리자)를 표시한다. 확인·해제 후에는 바뀐 위치의 버튼이나 상태 줄로 포커스를 옮긴다. 업타임 목록과 이력 행의 미확인 상태는 `ackNote`로 표시한다. 이력에 확인 기록이 있으면 이름·시각과 확인 경로를 표시한다. 장애 주소가 404면 발송 이력과 개요로 갈 수 있고, 다른 요청 실패는 다시 시도할 수 있다.
- **목록에는 버튼을 두지 않는다**: 개요의 살펴볼 서버 표는 원인 끝에 흐린 `· 담당자 없음` / `· 담당자 박지호`만 붙인다. 목록에서 실수로 누르는 것을 막는다. 2026-12-05 전에는 `· 확인 안 됨`이었는데, 바로 옆 상태 열의 `확인 필요`와 같은 상태로 읽혔다. 모니터 머리말도 같은 말(`담당자 없음`)을 쓴다.
- **읽기 전용도 누를 수 있는 쓰기**라 `ViewerLock`으로 감싸지 않는다.
- **반복 알림 상태**는 머리말 상태 줄 끝의 흐린 캡션 한 줄이다(`반복 알림: 10분마다, 2/6회 발송`, 멈추면 `, 확인 처리로 중지`). 장애 기록의 확인 처리 줄에는 반복을 켠 규칙의 알림이 있었던 장애만 `반복 알림 중지`를 붙인다(`hasRepeats`).
- **견줄 값이 없는 지표**(`체크 실패`, `수신 끊김`, `컨테이너 장애`, `DB 확인 필요`, `isOutageMetric`): 2단계는 시간·횟수 칸 하나와 알리지 않는 경우를 말하는 한 문장이다. 연산자·임계값·권장값·쿨다운 칸을 두지 않고, 목록의 조건도 `수신 끊김 · 5분 지속`처럼 지표 이름과 기간만 쓴다. 대상을 비우면 `모든 서버`·`모든 컨테이너`·`모든 DB`다. `DB 확인 필요`의 대상은 `서버`(그 서버의 모든 DB)와 `DB` 두 묶음이고, 기준은 화면의 `확인 필요`와 같아 고르지 않는다. `디스크 남은 시간`도 칸이 하나(`가득 찰 때까지 남은 시간`, 1~168시간)다: 연산자는 `이하`만 뜻이 있고 복구될 때까지 한 번만 알리므로 지속 시간·쿨다운이 없다. 목록의 조건은 `디스크 남은 시간 24시간 이하`이고, 위반의 화면은 남은 시간이 아니라 그 디스크의 사용률을 그린다(기본 6시간).
- **규칙 폼**: 3단계 `알림` 아래 접힌 `반복 알림`(§6 `Advanced`, 요약 `확인 처리할 때까지 10분마다, 최대 6회` / `끔`). 안은 `Toggle` + 주기(숫자 + 분·시간 `Select`, §6 시간 길이) + 최대 횟수(`0이면 복구될 때까지`). 업타임 규칙과 `DB 확인 필요` 규칙에만 있고(`canRepeat`), 나머지 인프라·API 요청 규칙에는 캡션 한 줄(`장애를 확인 처리하면 복구될 때까지 알림을 다시 보내지 않습니다.`)이다.
- **규칙 폼의 대상은 모르게 넓어지지 않는다**(2026-12-23): 고른 대상이 새 유형·지표와 맞지 않으면(컨테이너·TCP·Ping → `인증서 남은 기간`, 인프라 ↔ 다른 유형) `전체`가 아니라 `대상 선택`으로 돌리고, 고르지 않은 채 저장하면 필드 아래 `대상을 선택하세요`로 막는다(`targetUnset`). `전체`는 처음부터 전체였거나 사용자가 직접 고른 경우만이다. 미리보기도 고르기 전에는 전체라고 말하지 않는다. 선택지에 없는 대상(지워짐, 조회 실패)은 그 대상을 선택지로 보인다.
- **발송 이력의 비고**는 메시지 아래 `type-caption text-text-muted` 한 줄이다(`최초`, `Repeat` 아이콘 + `반복 2/6`, `확인 알림`, 멈춘 사유 `복구되어 반복 알림 중지`·`점검 시작으로 반복 알림 중지`·`박지호 님의 확인 처리로 반복 알림 중지`·`최대 횟수 도달`). 새 열을 만들지 않는다(표 폭이 늘지 않게).
- **이번 장애의 기록**(`features/incidents/IncidentTimeline.tsx`)은 알림 링크의 장애 화면(`IncidentAckPage`)에서 늘 펼쳐 둔 구역(`h2`)이고, 모니터에서는 장애 카드의 `기록 N건 보기`로 펼친다(`IncidentEventList`). 줄마다 시각(`type-caption tabular-nums`, 툴팁에 전체 시각) · 8px 상태 모양(시작 `error`, 확인·복구 `healthy`, 발송 `idle`) · 제목(`type-control`)과 둘째 줄(`type-caption text-text-muted`: 채널 · `실패: …` · 규칙). 마지막 줄은 흐린 `진행 중`이다. 원인은 두 화면 모두 위에서 말하므로 시작 행에 쓰지 않는다. 세로선이나 카드는 두지 않는다. 문구는 `ackText.ts`의 `timelineText`가 정한다. 모니터에서 펼친 기록은 장애 전후 비교(§4.7) 아래에 온다.
- **알림 링크가 여는 화면**(`/incidents/:id?ack=1`)은 진행 중인 업타임 장애면 확인한 뒤 모니터로 바로 보내고(머리말이 결과를 보인다), 인프라·API 요청 규칙 위반과 끝난 업타임 장애(복구 알림의 링크)는 다른 상세와 같은 머리말이다: `PageHeader` 제목은 대상 이름(24/600), `DetailMeta` 상태 줄은 상태 → 경과 → 시작 → 담당자 → 규칙 순이다(규칙 이름은 이 줄에만 적고, 추세의 띠 이름표는 `메모리 기준 초과 · 25분`처럼 지표로 말한다): `StatusLight` · `6분째`(상태색 글자, 모니터 상세와 같은 말. 복구됐으면 흐린 `지속 1시간`) · `시작 12:41` · `담당자 없음`/`김민준이 12:41에 확인` · `규칙 <이름>`(`incidentFacts`). 상태와 경과가 붙어 무엇이 얼마나 됐는지가 한 덩어리로 먼저 읽힌다(2026-12-20 전에는 경과가 흐린 12px로 맨 뒤였다). 속성 행은 `서버`(서버 개요로 가는 텍스트 링크, 대상이 곧 서버면 두지 않는다)와 `원인`(`message`)이다. 서버는 백엔드 `IncidentView.serverId`·`serverName`이다. 제목 줄 오른쪽에 `확인 처리`(primary)과 `모니터 보기`·`인프라 보기`·`앱 보기`(secondary)다. Docker Collector 전체에 건 API 요청 규칙은 서버의 API 요청 탭을 여는 `API 요청 보기`이고, EveryUp을 설치한 서버 자신(`local`)은 갈 화면이 없어 버튼이 없다. `모니터 보기`는 이 화면의 기간을 `?range=`로 넘긴다(`withRange`): 장애에 맞춘 1시간이 대상의 기본 6시간으로 바뀌었다.
- **상태는 심각도에서 고른다**(`incidentTone`, 2026-12-20): 업타임 장애와 심각 규칙의 위반은 `장애`(네모, 펄스), 경고 규칙의 위반은 `확인 필요`(세모, 펄스 없음), 복구됐으면 `복구됨`이다. 기록의 첫 줄도 같은 모양이다(경고는 `확인 필요 시작`). 심각도는 백엔드 `IncidentView.severity`(업타임 장애는 critical, 위반은 규칙의 심각도)다. 2026-12-20 전에는 경고 규칙의 메모리 초과가 이 화면에서만 빨간 펄스 `장애`였고 같은 서버가 차트와 개요에서는 `확인 필요`였다.
- **개요의 최근 장애에 규칙 위반도 든다**(백엔드 `GetTimeline`의 source `rule`): 행은 `서버 / 규칙 이름`(§4.8의 `서버 / 대상` 자리), 모양과 `발동 중` 글자색은 `incidentTone`이고 행은 그 장애 화면(`/incidents/b-N`)으로 간다. 규칙 위반을 확인하는 곳이 이 화면뿐인데 알림 메시지 말고는 들어올 길이 없었다. 수치 카드와 살펴볼 서버는 서버 판정이 이미 세므로 규칙 위반 기록을 다시 더하지 않는다. 머리말 아래는 모니터 상세와 같은 컴포넌트다: `이번 장애의 기록`(`IncidentTimeline`, 규칙 위반은 그 규칙의 발송 기록)과 추세(업타임 장애는 `MonitorResponseTimeChart`의 응답 시간과 장애 구간 띠, 자원 규칙 위반은 그 호스트의 `InfraTrends`, API 요청 규칙은 그 앱의 요청 추이와 오류 유형 표. Docker Collector 전체에 건 API 요청 규칙은 기록만). 추세가 기록보다 먼저다. 끝난 업타임 장애는 추세 앞에 장애 전후 비교(§4.7)를 모니터 화면과 같은 줄로 카드에 담는다: 복구 알림, 발송 이력, 모니터의 장애 이력에서 온 사람이 서버의 탭과 기간을 다시 고르지 않는다. 지속 시간과 원인은 머리말에 있어 카드에 다시 쓰지 않는다. 오류 유형의 행은 여기서도 그 자리에서 펼쳐지고, `모두 보기`가 그 오류로 거른 API 요청 탭을 같은 기간으로 열고 `전체 요청`에서 시작한다. 기간은 장애 시작이 들어가는 가장 짧은 기간(1·6·24시간)이 기본이다. 2026-12-18 1차 개편에서는 원인 한 줄 아래가 비어 있어 언제부터 어떻게 나빠졌는지 보려면 대상으로 한 번 더 가야 했다. 알림 섹션의 화면이라(`navSections` aliases `/incidents`) 경로는 `알림 / 장애`, 사이드바는 `알림`이다. 2026-12-18까지는 `EmptyState` 한 장이라 진행 중인 장애가 80px 회색 아이콘과 16px 제목으로만 보였다.

---

### 4.14 화면별 적용 (2026-12-22, Linear 개정)

§0·§1.8·§3.1의 규칙을 화면마다 어떻게 쓰는지 정한다. 화면 절(§4.7~§4.13)의 행동 규칙은 그대로이고 여기서는 면·카드·강조색·주인공만 정한다. 이 표에 없는 화면은 가장 가까운 줄을 따른다.

| 화면 | 카드 | 주인공·강조색 | 그 밖 |
|---|---|---|---|
| 개요 | 수치 카드 셋, 주인공 차트, 업타임 모니터 | 주인공 차트의 주인공 선 하나 | 살펴볼 서버·최근 장애는 카드 없는 선 목록(§4.8) |
| 서버 목록 | 없음 | 없음(정상 행에 색을 쓰지 않는다) | 상태 묶음 숫자는 수치 카드가 아니라 필터 칩 줄이다. 표는 바탕 위에 선으로 서고 행 44px |
| 서버 상세 개요 | 업타임 카드 한 줄 → 지표 카드 줄(`MetricCards`) → 표·로그의 한 열 | 카드 안 6시간 추이의 첫 선. 주인공 차트는 없다 | 장애 배너는 카드 면 + `crit-text` 제목, 컨테이너 표는 카드 없음 |
| 인프라 탭 | 2×2 차트 카드 | 카드마다 첫 선 + 상태 기준선(§1.6). 주인공 차트는 없다 | 상태 줄은 카드 위의 글 한 줄 |
| API 요청 탭 | 요청 추이 두 단 카드 하나, 엔드포인트 표는 카드 없음 | 지연 단의 p95가 주인공(§4.2 지연 백분위) | 요청 단의 막대는 `fill-neutral`, 5xx·4xx 구간만 상태색 |
| 메트릭 탭 | 문제가 있는 대상이나 하나뿐인 대상의 큰 패널 | 그래프마다 첫 시리즈 | 큰 그래프도 같은 순서다(§1.6) |
| 업타임 모니터 | 장애 카드, 업타임 카드, 인증서 카드, 응답 시간 차트 카드 | 응답 시간 차트의 평균 선 | 장애 이력 표는 카드 없음 |
| 로그 | 발생량 차트. 요약 수치 카드는 두지 않는다(2026-12-22), 패턴 목록은 카드 없음 | 없음 | 로그 줄 목록은 바탕 위 선 목록이고 펼친 줄 안의 원문은 `bg-sunken` 코드 블록. 레벨 색은 데이터 분류다(§1.4) |
| 알림 | 없음 | 없음 | 탭은 `text` 밑줄(§4.6) |
| 설정 | `내 계정` 하나. 모두에게 적용되는 값은 섹션 제목과 32px 간격, 행 사이 1px 선 | 없음 | 행은 이름 \| 지금 값(§3.12). 위험한 조작도 중립 섹션 + 붉은 글자 버튼(§9-2) |
| 폼 | 없음(밀기 패널·대화 상자가 이미 면이다) | 주 버튼 하나 | 입력 반경 10px, 고르는 카드는 `SELECTED_CELL`(§6) |
| 대화 상자 | 떠 있는 면 | 주 버튼 하나 | 반경 16px, `shadow-float`, 스크림 blur 없음(§7), 제목 `type-section-title`, 바닥 줄 위 1px `border` |
| 밀기 패널 | 카드 면(`bg-card`), 반경·그림자 없음 | 주 버튼 하나 | 왼쪽 1px `edge`, 머리 64px(§7) |
| 오버레이 패널·명령 팔레트 | 떠 있는 면 | 없음(팔레트의 선택 줄은 `SELECTED_CELL`) | 반경 16px, 줄 8px |
| 빈 상태 | 없음 | 연결·추가 버튼이 그 화면의 주 버튼이면 하나 | 카드·점선 상자로 감싸지 않는다. 카드 안의 빈 상태는 `EmptyState compact`(PR #369) |
| 툴팁 | 떠 있는 면 | 없음 | 반경 8px, 12/18 글자(§7) |
| 토스트 | 떠 있는 면 | 없음(상태는 아이콘 색) | 반경 10px |
| 메뉴·Select 목록 | 떠 있는 면 | 없음(고른 줄은 `Check`, hover는 `hover-fill`) | 반경 10px, 안쪽 4px, 줄 반경 6px |

## 5. 상태 표현 문법

### 5.1 대상의 상태 — 모양 + 라벨

```tsx
<StatusLight tone="error" label="장애" />        {/* ■ 장애 */}
<StatusShape tone="warn" label="확인 필요" />    {/* 라벨 없는 자리의 모양(role="img") */}
```

| 상태 | 모양 | 채움 | 글자 |
|---|---|---|---|
| 장애 | 네모(모서리 2) | `crit` | `crit-text` |
| 확인 필요 | 세모 | `attn` | `attn-text` |
| 정상 | 동그라미 | `ok` | 목록에서는 `text-muted`(정상은 덜 칠한다) |
| 대기·모름 | 점선 동그라미 | `wait` | `text-faint` |

**점선 동그라미는 `대기` 한 뜻이다**(2026-12-18). 같은 대기·정상 칸 안의 다른 사정은 `StatusShape`의 `mark`가 제 모양을 준다. 정렬·합치기는 여전히 `tone`으로 하고 모양만 바뀐다(`StatusMark`, `components/common/statusTone.ts`).

| 사정 | tone | mark | 모양 |
|---|---|---|---|
| 일시정지(모니터·컨테이너) | `idle` | `paused` | `wait` 두 막대 |
| 점검 중(모니터, 서버, 점검 시간 목록) | `idle` | `maintenance` | `wait` 빗금 네모 — 90일 띠의 점검 칸(`bg-maintenance`)과 같은 무늬 |
| 복구(메트릭) | `healthy` | `recovered` | `ok` 고리 + 가운데 점. 기준 이내(채운 동그라미)와 갈린다: 차트에 지난 초과가 남아 한 번 더 볼 상태다 |
| 끝난 장애(개요의 최근 장애, 컨테이너 탭의 장애 이력) | - | `ResolvedMark` | `text-faint` 빈 동그라미(선 1.4). 대기 점선이 아니다: 끝난 장애는 기다리는 것이 아니다(진단 D8) |

알림 발송(이번 장애의 기록의 `알림 발송`·`반복 알림`·`복구 알림 발송`)은 상태가 아니라 한 일이라 상태 모양을 쓰지 않고 12px 종 아이콘(`text-faint`)이다. 예정된 점검은 기다리는 것이라 대기 점선이고, 지난 점검은 빗금 네모를 흐리게(`muted`) 그린다. 이전에는 확인 대기·일시정지·점검·알림 발송이 모두 같은 점선 동그라미여서, 업타임 탭의 `확인 대기 0`과 `일시정지 0` 칩이 모양으로 갈리지 않았다.

모양이 색을 거든다: 색각이상이나 흑백에서도 장애와 정상이 갈린다. `StatusShape`(10px, 조밀한 자리 8px, `StatusLight` 안은 늘 8px)가 유일한 그리기 수단이고 `StatusLight`·탭·세그먼트·필터 칩이 이것을 쓴다. **깜빡이는 것은 하나다**: 진행 중 장애인 머리말의 상태만 깜빡인다. 서버 상세는 `StatusLight pulse`, 대상 상세는 업타임 모니터 머리말(`UptimeMonitorStatusBadge header`)과 컨테이너 머리말(`DockerUptimeStatus header`)이 응답 없음일 때다. 같은 컴포넌트라도 목록 칸에서는 깜빡이지 않는다. 깜빡임은 `animate-status-pulse`(2초씩 두 번, 4초)로 끝나고 멈춘다: 5초 넘게 움직이는 것은 멈출 수단이 있어야 한다(WCAG 2.2.2). `prefers-reduced-motion`에서는 처음부터 멈춘다. 배너, 로그 실시간 점, 점검 중인 행, 업타임 모니터 목록의 상태, Collector 대기 점, 뼈대(불러오는 자리)는 멈춘 모양이다. `animate-pulse`·`animate-ping`은 `pnpm lint`가 막는다. 끝없이 깜빡이는 것이 여럿이면 어느 것이 급한지 갈리지 않고, 반투명으로 깜빡이는 순간 모양의 대비가 3:1 아래로 떨어진다. 짧은 기다림의 로더는 400ms가 지나도 끝나지 않을 때만 나타난다(`appear-delayed`, §3.10). **표의 상태 칸에서는 상태 단어를 상태색으로 칠할 수 있다**(G안 목록의 `장애`·`확인 필요`, 위 표의 글자 열). 글자색은 `STATUS_TEXT`(`components/common/statusTone.ts`) 한 곳에서 고르고 화면마다 사본을 두지 않는다(서버 목록, 개요, 사용자). 정상은 칠하지 않는다. `StatusLight`의 라벨은 칠하지 않는다(`text-text`). 비활성 계정, 만료된 토큰, 사용자가 멈춘 앱은 장애가 아니라 대기 모양이다(§1.4).

**컨테이너의 상태 단어**: 받은 지 오래된 Docker 컨테이너는 상태 단어가 `확인 필요`이고 원인이 `수신 끊김`(`type-caption text-text-muted`)이다. `수신 끊김`을 상태 단어로 쓰지 않는다. 일시정지·확인 대기는 대기 모양이다(`DockerUptimeStatus`). 서버 상태를 합칠 때 컨테이너는 장애와 정상 둘뿐이다(§5.4 표).

**서비스 상태와 수집 상태는 섞지 않는다**(`CollectionStatusBadge`: 수집 중·부분 수집·수신 끊김·24시간 수신 없음·수신 대기·미설정, 문구와 tone은 `collectionStatus.ts`의 `COLLECTION_STATUS_LABEL`·`COLLECTION_STATUS_TONE`). `수신 끊김`(확인 필요)은 인프라 Collector·텔레메트리 수신이 기준 시간보다 오래 끊긴 실제 수집 문제에만 쓴다. 로그가 24시간 오지 않은 것은 경고가 아니라 중립색이다: 앱은 조용해도 정상이다(§5.4). 상태 표시는 읽기 전용이다. 일시정지·재개는 별도 `Button`이다.

### 5.1b 배지 — 표 컬럼의 고정 어휘 토큰

`badge`(12px 500, 최소 높이 24px, 4px 모서리)는 표 컬럼에 반복되는 고정 어휘에만 쓴다: 알림 severity(`SEVERITY_TONE`). 강조는 하나만: 옅은 바탕(`*-bg`) + 글자색. 배지 글자는 hover 행(`surface-hover`) 위에 합성해서도 4.5:1이고(§1.3), 틴트 배지를 틴트·hover 바탕 상자 안에 두지 않는다. 분류(span kind 등)는 배지가 아니라 색 없는 글자(`type-caption text-text-muted`)다: 상태색을 쓰면 `SERVER`가 정상, `PRODUCER`가 확인 필요로 읽혔다. 보더를 칠하지 않는다. 배지 모양을 손으로 만들지 않는다.

### 5.2 라벨 없는 모양

인접 문장이 상태를 말하면 모양은 장식이다(`aria-hidden`). 모양이 유일한 정보원이면 `StatusShape label`로 이름을 준다(WCAG 1.4.1).

**상태 모양은 임계·가용성 판정에만 쓴다. 평소와 견준 비교는 모양이 아니다.** API 요청의 `평소보다 높음`·`평소 수준`(지난주 같은 10분과 견줌)은 중립 아이콘(`TrendingUp`·`Equal`, muted)이다. **다만 API 오류율이 기준을 넘으면 그것은 임계 판정이라 `▲ 확인 필요`다**(오너 결정 2026-12-20). 기준은 하나다: 최근 10분 오류율 20% 이상, 표본 20건 이상(`ATTENTION_ERROR_RATE`·`MIN_RATE_REQUESTS`, `features/api-requests/requestInsights.ts`). 소스에 이미 있던 `오류율 높음` 판정(`ABSOLUTE_HIGH_ERROR_RATE` 20%)을 상태로 올린 값이다(알림 규칙의 기본값 5%는 규칙마다 바뀌는 값이라 쓰지 않는다). 지난주도 높았어도 확인 필요다. 서버 개요의 API 카드, API 요청 탭 최근 10분 띠의 오류율 칸, 앱 머리말의 상태 줄이 같은 기준·같은 낱말(`ATTENTION_STATUS`)이고, 서버 상태도 이 기준으로 확인 필요가 된다(§5.4, 2026-12-25). 전에는 41.1% 오류율인 앱이 머리말 `● 수집 중`과 판정 글 `평소보다 높음`만 가져 정상처럼 읽혔다.

### 5.3 색을 싣는 곳

**데이터(상태)와 위치에만 색을 싣는다.** 모양 · 상태 단어 · 원인 글자 · 기준을 넘은 막대 채움 · 체크 띠 · 차트 시리즈 = 색. 상자 바탕 · 상자 보더 · 섹션 제목 = 중립. 주 버튼은 강조색 하나로 칠한다(§1.4) — 상태색으로 칠하지 않는다. 장애 배너만 옅은 빨강 바탕이다.

**건수·사용률은 중립, 상태색은 행마다 한 번**(2026-12-20). 건수 숫자(로그 요약의 error·warn, 오류 유형의 건수)와 기준 안의 사용률 막대(`fill-neutral`)는 중립이다. 표의 한 행에서 상태색 글자는 상태를 말하는 칸 하나에만 싣는다(오류 유형은 상태 코드, Endpoint는 기준을 넘은 오류율, 서버 목록은 상태 단어와 기준을 넘은 수치). 추이 칸의 레벨 표지는 그림이라 이 셈에 들지 않는다. 빨강이 "0이 아님"을 뜻하면 진짜 급한 행을 색으로 고르지 못한다. 확인 필요 세모는 숫자 뒤가 아니라 라벨 옆에 단어와 함께 둔다(`성공률 (7일) ▲ 확인 필요`): 숫자 바로 뒤의 위 세모는 "올랐다"로 읽힌다.

**칩은 상태 전용이다.** 분류·출처 같은 라벨은 배경 없는 글자(`type-caption text-text-muted`)다. 분류에 강조색을 쓰지 않는다(선택됨으로 읽힌다).

### 5.4 서버의 상태 (2026-11-18)

**판정은 한 곳이다**: [`features/servers/serverStatus.ts`](src/features/servers/serverStatus.ts). 서버 목록, 서버 상세(머리말, 탭의 점, 개요 탭, 범위 줄, 패널의 상태 줄), 앱 페이지의 상태 줄, 개요의 살펴볼 서버가 같은 함수와 같은 값을 쓴다. 패널은 탭이 계산한 `PanelStatus`를 받는다(§4.1 서버 탭 안의 패널). 따로 계산하면 목록은 "정상"인데 개요는 "장애"인 대상이 생긴다.

**대상별 판정**

| 대상 | 장애 | 확인 필요 | 대기 | 정상 |
|---|---|---|---|---|
| 업타임 모니터 | 응답 없음(업타임 화면과 같은 `uptimeState`) | 없다 | 일시정지(마지막 상태와 무관), 점검 중, 확인 대기(하트비트는 첫 신호 전까지) | 응답 |
| 인프라 | 없다 | 수신이 없거나 끊김, 또는 CPU·메모리·디스크 중 하나가 `WARNING_PCT`(70%) 이상 | 연결 중지(`연결 중지됨`) | 데이터 유입 중 |
| DB | 없다 | 백엔드가 판정한 이유가 하나라도 있음(`attention`: 막힌 쿼리, 접속 수, 복제, 연결할 수 없음) | 첫 값 전(`수신 대기`) | 수집 중 |
| Docker Collector | 없다 | 수신이 2분 넘게 끊김(`Docker Collector 수신 끊김`) | 설치 대기 | 수집 중 |
| 컨테이너 | `멈춤`·`healthcheck 실패`·`재시작 반복`·`비정상`, HTTP·TCP 체크는 재시작 반복이 아니면 `응답 없음`(`healthy` 아님, 알림을 꺼도 장애) | 최근 10분의 API 오류율이 기준 이상(§5.2), 임계값을 넘은 지표. 컨테이너 표의 `상태` 열은 실행과 상태 확인만 말하므로 바뀌지 않는다 | 없다 | 응답 |
| 앱 | 없다 | 데이터가 한 번도 오지 않음(`수신 대기`), 최근 10분의 API 오류율이 기준 이상(`오류율 기준 초과`, §5.2), 임계값을 넘은 지표(`기준 초과`) | 연결 중지(`연결 중지됨`) | 받은 적 있음 |

- **리소스 사용률은 장애가 되지 않는다.** 기준은 70%(`WARNING_PCT`) 하나이고, 그 이상이면 확인 필요(`attn`)까지다. 85% 같은 위험 단계는 없다: 서버 목록의 사용률 막대, Docker 게이지, 수치 글자가 모두 같다. 화면은 값과 기준을 함께 적고(`메모리 84.6%(기준 70%)`), 색만으로 알리지 않는다(화면 낭독기에도 값과 기준을 읽힌다).
- **개요의 API 카드에 `확인 필요`가 뜨면 서버도 확인 필요다**(오너 결정 2026-12-25). 앱과 컨테이너마다 판정하고, 카드가 Docker Collector의 합계를 보이므로 기준을 넘은 컨테이너가 없어도 합계가 넘으면 확인 필요다. 모든 대상의 요청 수와 오류 수를 한 번에 받고(`/observed-services/request-counts`) 판정은 `judgeRecent`가 한다. 알림은 따로다: 알림 규칙이 있을 때만 간다.
- **앱은 조용해도 정상이다.** 로그와 트레이스는 사건이 있을 때만 오므로 마지막 수신이 오래된 것을 장애로 보지 않는다.

**서버 상태는 소속 대상의 상태를 합산한다**(`worst`): 장애 > 확인 필요 > **정상 > 대기**. 정상인 대상이 하나라도 있으면 대기가 아니다. 일시정지한 모니터 하나 때문에 서버 전체가 빈 서버처럼 보였다. 대상이 없으면 대기다. **목록의 정렬 순서(`STATE_ORDER`)는 이와 다르다**: 장애, 확인 필요, 대기, 정상 — 볼 것이 위에 온다.

**확인하지 못한 기능이 있는 서버** (2026-11-19). 확인한 대상들의 합산이 `장애`나 `확인 필요`이면 그대로 둔다. `정상`이나 `대기`인데 확인하지 못한 기능이 있으면 서버의 상태는 `대기`이고 원인은 링크 없는 `<기능> 확인 불가`다. 모르는 것을 정상이라고 말하지 않는다: 장애 중인 모니터의 목록만 불러오지 못한 서버가 남은 인프라 때문에 `정상`으로 보였다. "확인하지 못한 기능"은 목록 자체를 불러오지 못한 기능과, 다시 불러오지 못해 이전 목록에 대상이 남아 있는 기능이다. 정렬과 상태 요약 필터는 이 결과를 쓴다.

**원인 문구** — 서버 상태를 만든 대상 하나를 적는다. 같은 상태 안에서는 모니터, API 오류율(높은 순), 인프라, Docker Collector, 컨테이너, 앱 순이다. 증상을 원인보다 먼저 보인다.
- 모니터와 앱은 `대상 이름 + 문구`(`Checkout API 응답 없음, 6분째`, `billing-api 수신 대기`, `orders-api CPU 사용률 기준 초과 외 2개`, `orders-api API 오류율 41.1%(기준 20%)`). Docker Collector의 합계만 넘었으면 이름 없이 `API 오류율 41.1%(기준 20%)`다. API 오류율의 링크는 그 대상의 API 요청 탭이다. 응답하지 않는 컨테이너는 `{컨테이너} {장애 이름}, 12분째: {까닭}`이다(2026-12-23). 장애 이름은 알림·문서와 같은 말이고 `containerOutage`(`containerValues.ts`) 하나가 정한다(2026-12-25): `web 멈춤, 12분째: Exited (137) …`, `healthcheck 실패`, `재시작 반복, 12분째: 15분 동안 6번`, 그 밖(Restarting·Paused·Created)은 `비정상`. HTTP·TCP로 체크하는 컨테이너는 `재시작 반복`이 아니면 `응답 없음`이다. 까닭이 없으면 `{컨테이너} {장애 이름}, 12분째`, 체크 기록이 없어 시작을 모르면 경과를 뺀다. 경과는 컨테이너 상세의 `장애 지속`과 같은 시작에서 잰다. 개요 살펴볼 서버 표의 원인 칸에서는 장애 이름만이고 경과는 경과 열(좁은 폭은 괄호)이 말한다. 인프라는 문구만이다(`CPU 76.1%(기준 70%)`). 리소스 이름이 보통 서버 이름과 같다.
- 대상이 없거나 Docker Collector 설치를 기다리면 원인을 두지 않는다. 이름 아래 연결 줄(`serverText.ts`의 `connectionText`)이 `연결한 대상 없음`·`Docker Collector 설치 대기`라고 이미 말한다. 확인하지 못한 기능이 있고 확인한 대상에 장애·확인 필요가 없으면 `<기능> 확인 불가`(`업타임, 앱 확인 불가`)이고, 다른 대상이 정상인 서버에도 나온다. 확인하지 못한 것을 "대상 없음"이나 "정상"으로 단정하지 않는다.
- 서버 목록의 상태 칸과 서버 상세 머리말의 원인 링크는 같은 원인 하나(`cause`)를 쓴다. 머리말은 장애가 아닐 때만 원인을 쓴다(장애 원인은 개요 배너, §4.7 장애 우선 배치). 개요의 살펴볼 서버는 장애·확인 필요인 대상을 모두(`issues`) 같은 문구로 `, `로 잇는다. `issues`는 장애 → 확인 필요 순이고 같은 상태 안에서만 위의 순서다(2026-12-20: 종류 순이라 `메모리 72.8%(기준 70%), payment-worker 응답 없음`처럼 장애 까닭이 뒤였다). 한 앱의 API 오류율과 메트릭 임계값이 함께 넘으면 둘 다 적는다.

**기능별 문구** — 업타임과 인프라는 `장애, 확인 필요, 대기, 정상`이다. **로그, API 요청, 메트릭은 "정상"이라고 쓰지 않고** 수집 문구를 쓴다: `수집 중`, `수신 대기`, `연결 중지됨`. 오류 로그 건수 옆에 "정상"이 놓이면 안 된다. API 요청은 오류율이 기준을 넘으면 `오류율 기준 초과`(탭의 점 이름이고 컨테이너 페이지의 탭도 같다. 같은 신호를 쓰는 트레이스 탭과 수집 상태만 말하는 범위 줄에는 붙이지 않는다), 메트릭은 임계값을 넘은 지표가 있으면 `기준 초과`다. 탭의 점 이름, 개요 탭의 행, 패널의 상태 줄이 같은 문구다(`capabilityLabel`, `appCapabilityState`, 패널은 그것을 감싼 `appPanelStatus`). Docker Collector가 수집하는 로그·API 요청·메트릭은 Docker Collector의 상태를 더한다. 보고가 끊긴 것을 `수신 대기`(한 번도 오지 않음)와 같은 말로 쓰지 않는다.

**조회 실패의 표현** — 지금 불러온 목록으로만 상태를 정한다. 예외는 요청 수 하나다: 다시 불러오지 못하면 마지막으로 받은 값으로 판정하고 배너가 `API 오류율` 정보가 이전 것이라고 알린다. 한 번 실패할 때마다 상태가 확인 필요와 정상을 오가지 않게 한다. 처음부터 받지 못했으면 빼고 판정한다.
- 대상 목록 하나를 다시 불러오지 못하면 **이전 목록은 유지하되**(대상 이름과 개수는 보인다) 그 기능의 상태는 `확인 불가`다. 이전 상태를 지금의 상태처럼 보이지 않는다. 서버 상태, 원인, 수치에도 쓰지 않는다. 패널의 상태 줄도 `확인 불가`이고 `마지막 수집` 시각을 숨긴다. 이전 목록도 없거나 이전 목록에 대상이 없으면 그 탭은 불러오지 못했다는 안내(`LoadErrorBanner inline`)다(§4.7). Docker Collector 목록 자체를 모르면 그 서버에 Docker가 있는지 알 수 없으므로 컨테이너·API 요청·로그·메트릭 탭이 모두 `확인 불가`이고, `연결 전`이나 설치 안내를 보이지 않는다(2026-12-31).
- 서버 목록 자체를 다시 불러오지 못하면 이전 서버 목록과 새로 받은 대상 목록으로 행을 다시 만든다(§4.5 서버 목록).
- **`확인 불가`의 점은 중립색이다**(`StatusLight tone="idle"`, `wait`). 경고색이 아니다. 상태를 모르는 것이지 문제가 있다는 뜻이 아니고, 경고색이면 확인 필요와 구분되지 않는다. 탭에서는 점 없이 `확인 불가` 보조 문구만이다(§4.6). 개요 탭은 그 기능 행을 연결된 기능들 다음에 둔다.
- 수치가 없는 까닭이 조회 실패이면 칸은 `-`가 아니라 `확인 불가` 표시다(§2.7, §4.5 서버 목록).
- 상태 요약 필터(서버 목록, 업타임 탭, 알림 발송 이력)는 0건인 상태의 모양을 그대로 두고 색만 흐린 글자색(`text-faint`, `StatusShape muted`)으로 뺀다(2026-12-18). `FilterChips`가 개수로 정하므로 호출부는 원래 tone을 넘긴다. 0건인 장애를 빨간 네모로 보이지 않고, 이전처럼 점선 동그라미로 바꾸지도 않는다: 0건일 때 `장애`·`확인 필요`·`대기` 세 칩이 모두 대기처럼 보였다.

### 4.15 버전 (2026-12-27)

버전(`pages/versions/VersionsPage`)은 메뉴 첫 화면(`/versions`)이고 사이드바에서 `알림`과 `환경 설정` 사이다. 휴대폰은 더보기에 있다. 한 줄은 이름과 버전 하나이고 열은 이름, 버전, 쓰는 곳, 수집(`자동`/`직접 입력`)이다.

- **처음에는 주요 프로그램만, 검색하면 패키지까지**: 무엇이 주요인지는 서버의 `internal/inventory/programs.go`에서만 정한다. 목록 위 한 줄이 두 수를 말한다(`주요 프로그램 18개입니다. 검색하면 설치된 패키지 28개도 함께 찾습니다.`).
- **결과가 없다는 말을 설치되지 않았다는 말로 읽히게 하지 않는다**: 결과가 없으면 앱 안의 라이브러리는 목록에 없다고 말하고, 검색한 화면에는 늘 버전을 보내지 않는 서버와 패키지를 읽지 못한 서버·컨테이너를 결과 아래에 둔다.
- **쓰는 곳**(`VersionPlaces`)은 그 화면으로 가는 링크다. 다섯 곳부터는 셋만 보이고 `N곳 더 보기`로 편다. 하루 넘게 새 목록이 오지 않은 곳은 `(마지막 수집 …)`을 붙인다.
- **서버로 거른 값은 주소(`?server=`)에 둔다**: 서버 머리말의 `버전 보기`가 이 주소로 온다. 서버 화면에 목록을 또 두지 않는다.
- 위험 표시, 지원 종료 표시, 취약점 대조, 버전 알림은 두지 않는다(소유자 결정).

### 4.16 시간 고르기 (2027-01-01, 소유자 결정)

시간 축이 있는 화면은 모두 `TimeRangePicker`와 `useTimeRange` 하나를 쓴다. 화면마다 기간 상태를 두지 않는다. 사이드바의 `개요`는 지금을 보는 화면이라 두지 않는다.

- **자리**: 기간 버튼은 그 기간이 바꾸는 내용의 머리 줄 오른쪽 끝에 둔다. 탭이 있는 화면(서버, 앱, 컨테이너)은 탭 줄의 오른쪽 끝 하나이고(`TabRow`, 서버의 탭은 `TabRangePicker`), 탭을 옮겨도 자리가 같다. 기간을 쓰지 않는 탭에는 버튼이 없고, 탭 줄의 높이는 그대로다. 이름이 긴 지난 시간이 탭과 한 줄에 들어가지 않으면 탭 아래 오른쪽으로 내려간다. 탭이 없는 화면은 카드나 구역의 제목 줄이다(모니터의 응답 시간 카드, 장애 화면의 구역, 개요의 큰 그래프). 좁은 화면(`lg` 미만)은 앱·컨테이너의 머리말과 서버 탭의 범위 줄이다.
- **기본 기간**: 최근 6시간이고, 로그 탭은 서버·앱·컨테이너 어디서나 24시간이다(`LOG_RANGE`).
- **값과 주소**: 시간은 글자 하나(`GlobalTimeRange`)다. 최근은 `?range=6h`(`15m`·`7d`·`today`), 지난 시간은 `?from=`·`?to=`(RFC 3339, UTC)다. 바꿀 때마다 기록이 쌓이고 쪽 번호와 `?at=`은 지운다. 같은 대상의 탭과 이어지는 링크는 `withRange`·`writeRange`로 시간을 가져가고, 사이드바는 가져가지 않는다. 장애와 알림 링크는 `incidentRange`·`alertRange`를 쓴다.
- **고르는 칸**: `되돌리기`(지난 시간일 때만) `‹` `[1시간 | 6시간 | 24시간 | 7일 | 달력]` `›`. 최근을 보는 동안 `›`는 `aria-disabled`이고 `text-muted` 45%로 흐리다. 달력 칸은 그 밖의 시간을 골랐을 때만 이름을 보이고, 목록은 버튼에 있는 기간을 되풀이하지 않는다. 휴대폰은 `‹` `[달력]` `›`만 두고(앱 선택기와 한 줄) 버튼의 기간을 목록에 넣는다.
- **끌어서 확대**: `TimeZoom`이 셸에 하나 있고, 플롯에 `{...plotWindow([시작, 끝])}`을 주면 동작한다. 띠는 DOM에 직접 그려 차트를 다시 그리지 않는다. 끄는 그래프는 `text` 10%와 `control-border`, 다른 그래프는 6%다. 끄는 동안에는 hover의 세로선과 점을 숨긴다. 5px보다 적게 움직이면 누른 것이다. 마우스와 펜만 되고, 손가락은 스크롤이다. 말풍선의 `끌면 확대됩니다`는 한 번 써 볼 때까지만 보인다. 누르면 시각이 고정되는 그래프에서는 `누르면 로그로 갈 수 있고, 끌면 확대됩니다`(로그 링크가 없는 대상은 `누르면 시각이 고정되고, …`)이고, 해 본 쪽은 빠진다.
- **기다리는 동안**: 새 값이 올 때까지 앞의 그래프를 그 그래프의 창과 함께 그대로 둔다(`useHeldQuery`). 뼈대로 바꾸지 않는다.
- **지난 시간**: 지금 값과 지금 판정(`확인 필요`, `수신 끊김`)을 카드에서 빼고 `평균`과 `최대`를 보인다. 네트워크는 `수신 최대`·`송신 최대`다. 자동 갱신과 실시간 로그는 꺼지고, 켜면 같은 길이의 최근으로 돌아온다(`useRangeRefresh`). 머리말과 탭의 상태는 지금의 것이라 계속 갱신한다(`statusRefresh`).
- **원인까지 같은 시간**: 인프라 → `컨테이너별로 보기` → 컨테이너 → 로그가 한 시간으로 이어진다. 서버의 컨테이너 탭은 지금 상태를 보는 화면이라 고르는 칸과 자동 갱신을 바꾸지 않는다. 지난 시간이면 CPU와 메모리만 그 시간의 평균(크게)·`최대`(작게)·선·정렬이 되고, 제목 줄이 `CPU와 메모리는 1월 1일 06:14 ~ 07:18의 평균`과 `지금 값 보기`를 한 번 말한다. 서버의 로그 탭은 건수·추이·자주 발생한 오류·경고가 모두 고른 시간이다. `신규`는 하루 안쪽의 최근에만 붙인다. 컨테이너 개요는 CPU·메모리·API 요청·로그가 그 시간이고 90일 응답률은 그대로다.
- **시간의 이름**: 연도는 11개월보다 오래된 날짜에만 붙인다(`formatDateTimeRange`). 기록이 13개월까지라 더 가까운 날짜는 달과 날만으로 하나다.
- **축**: 하루가 넘으면 눈금과 말풍선에 날짜를 쓴다. 막대와 점의 간격은 서버의 `stepSeconds`를 따르고, 응답이 없을 때만 같은 규칙의 `stepOf`로 계산한다. 7일보다 긴 서버 자원은 평균(강조색)과 최대(회색 점선)이고 네트워크는 평균만이다.
- **기록이 없는 앞부분**은 0으로 그리지 않고 `useRetentionNote`가 이유를 한 화면에 한 번 말한다(`로그는 3일 동안 보관합니다`). DB 탭은 그래프가 13개월, 쿼리와 막힌 쿼리가 14일이라 그 두 목록의 제목 옆에서 말한다(`이 기록은 14일 동안 보관합니다`).
- `지난주 같은 시간` 비교는 7일까지다. 배포 이름표가 여섯을 넘으면 `배포 84회 · 재시작 16회` 하나로 합친다.

---

## 6. 폼

| 컴포넌트 | props | 용도 |
|----------|-------|------|
| **`Input`** | `invalid?` `warn?` `mono?` + 네이티브 | 폼 입력 전부. 기계 문자열을 받는 칸(서버 이름, EveryUp 주소, 토큰 이름, 이메일, 로그인 ID)은 `spellCheck={false}`이고(서버 이름은 `autoCapitalize="off"`도), `mono` 입력은 스스로 끈다 |
| **`Select`** | `size?`(`sm` 32px·12px / `md`) `wrapperClassName?` + 네이티브 `option` children + 기존 select props | 폼 셀렉트 (Input과 같은 셸) |
| **`SearchInput`** | `aria-label` `wrapperClassName?` `size?` `onClear?` `resultCount?` + 네이티브 | 아이콘 붙은 검색창. Astryx PowerSearch(meta/astryx) 참고: 경계는 래퍼가 갖고 돋보기·입력·결과 수·지우기(`IconButton sm`)가 한 줄로 흐른다. 바탕·경계·포커스는 다른 입력과 같은 `field`(아래 필드 모양)이고, 포커스는 래퍼의 `:focus-within`이 경계 + 후광으로 그린다(입력 자신의 외곽선은 끈다). 결과 수는 검색어가 있을 때만 보이고(`number`면 `N개`, 무엇을 셌는지 모호하면 문자열) `aria-live=polite`로 알린다. **URL(`?q=`)에 입력값을 직접 묶지 않는다**: react-router가 transition으로 반영해 한글 조합이 깨진다(`결제`→`ㄱ겨결결ㅈ제제`). 입력은 로컬 상태, URL은 사본이다 |

**클래스를 직접 쓰지 않는다.** Button과 같은 규칙이다.

**필드 모양** (2026-11-30, 소유자 선택: 입력·버튼 시안 B) — `Input`·`Textarea`·`SearchInput`·`Select` 트리거는 `index.css`의 `field` 유틸리티 하나로 바탕·경계·포커스를 그린다. `FIELD_SHELL`이 `field`를 품고 있으므로 새 입력도 `FIELD_SHELL`이나 위 컴포넌트를 쓰면 같은 모양이 된다. 경계 색을 손으로 쓰면(`border-control`) `pnpm lint`가 잡는다.

| 상태 | 바탕 | 경계 | 그 밖 |
|---|---|---|---|
| 쉼 | `surface` | `border-strong` | |
| hover | `surface` | `control-border` | 마우스가 있는 기기만(`hover: hover`) |
| 포커스 | `surface` | `focus` | `box-shadow: 0 0 0 3px var(--ring)`, 외곽선은 투명 |
| 검증 실패(`aria-invalid`) | `surface` | `crit` | hover에도 `crit`. 포커스는 위와 같은 `focus` 경계 + 후광 |
| 주의(`warn` → `data-warn`) | `surface` | `attn` | hover에도 `attn`. 포커스는 위와 같은 `focus` 경계 + 후광 |
| 비활성 | `surface-hover` | `border` | 글자는 `text-faint`(§1.2). 불투명도로 흐리게 하지 않는다 |

이전에는 검색창만 `surface`, 입력·선택 상자는 `surface-hover` 바탕이라 재질이 달라 보였고, 경계 `control-border`(3:1)에서 2px 띄운 포커스 외곽선이 이중 테두리처럼 읽혔다. 검증 실패·주의 칸도 2026-12-07까지는 포커스 때 `crit`·`attn` 경계에 같은 색 후광이었는데, 쉴 때와 거의 같아 포커스가 보이지 않았다. 오류는 칸 아래 문구가 계속 말하므로 포커스는 상태와 상관없이 같은 모양이다.

**쉴 때 경계는 3:1(WCAG 1.4.11)이 안 된다 — 의도한 예외다.** `border-strong`은 `surface` 위 여덟 테마에서 1.48~1.92:1이다(라이트 1.48:1, Mocha 1.92:1). 고대비 설정(`prefers-contrast: more`)에서는 쉴 때 경계도 `control-border`다. 입력은 라벨·placeholder·자리(폼 열, 툴바)로도 입력임을 알리고, 진한 경계가 화면마다 반복되면 표·카드의 헤어라인보다 무거워진다(GitHub·Vercel도 같은 선택이다). 소유자가 이 비용을 받아들였다(2026-11-30). 대신 지키는 선: hover 경계 `control-border`와 포커스 경계 `focus`는 `bg`·`surface` 위 3:1이고, 이는 `check-theme-contrast.mjs`가 잰다. 2026-11-15에 같은 방향을 시도했다가 hallmark gate 39a/40(쉴 때 대비·후광 대비)에 걸려 되돌린 적이 있다. 이번에는 포커스가 후광만이 아니라 3:1 이상의 `focus` 경계로도 바뀌므로 포커스 표시는 경계가 맡고, 후광은 덧붙는 신호다. hallmark·impeccable 점검이 쉴 때 경계를 지적하면 이 절을 근거로 넘긴다.

셸은 `Input.tsx`가 `FIELD_SHELL`(`field` + 폭·모서리·안쪽 여백·글자)·`FIELD_HEIGHT`로 export한다 — `Select`와 텍스트영역이 같은 상수를 쓴다. **높이는 `h-11 sm:h-10`(터치 44 / 그 외 40)으로 고정**한다(조밀한 자리의 `Select size="sm"`·`SearchInput size="sm"`만 sm 이상에서 32px)(Button과 같은 이유, `px/py` 조합 금지). `Select`는 보이는 trigger + portal listbox를 렌더하고, 네이티브 `<select>`는 폼 값과 기존 `onChange` 계약을 유지하는 숨김 요소다. 따라서 브라우저의 기본 option 메뉴가 노출되지 않는다. 목록은 트리거 아래에 열되, 아래 공간이 352px(데스크톱 36px 줄 9.5개)보다 좁고 위가 더 넓으면 위로 열고 높이를 남은 공간에 맞춘다(2026-11-30, 모달 아래쪽의 선택 상자 목록이 화면 밖으로 나갔다. 상한은 2026-12-18에 256px에서 올렸다: 감사 로그 종류 9개가 첫 화면에서 잘렸다).

**`Select`의 키보드는 APG의 select-only combobox다.** 트리거가 `role="combobox"`이고 포커스는 늘 트리거에 있다. 닫힌 상자에서 ↑↓·Enter·Space·Home·End·글자 입력은 목록을 열기만 하고 값은 그대로다. 열린 목록에서 ↑↓·Home·End·PageUp/PageDown(10칸)·글자 입력은 `aria-activedescendant`만 옮기고, Enter·Space·Alt+↑가 고른다. Escape는 목록만 닫고 전파를 멈춰 패널·대화 상자는 남는다. Tab은 고르지 않고 닫으며, 포커스가 떠나도 닫는다. 선택지는 `div role="option"`이고 키보드로 가리킨 것은 포커스 링(`outline-focus`), 포인터가 가리킨 것은 hover 채움이다(움직임 없는 `pointermove`는 무시한다). 목록 상자는 불투명한 바깥 표면(테두리·`bg-surface`·그림자) 안의 스크롤 영역(`role="listbox"`, `overscroll-contain` + `scroll-fade-y`)이고, 바깥 모서리 8px·안쪽 여백 4px에 선택지 모서리 4px이고, 열림 화살표는 하나가 180° 돈다. 높이가 자유로워야 하는 텍스트영역만 `FIELD_SHELL`에 자기 `py`를 덧붙인다.

**상태 표현**
- `invalid` — 검증 실패. `aria-invalid`를 세우면 `field`가 `crit` 경계로 바꾼다(`Select`도 `aria-invalid`를 받으면 같다). 메시지는 필드 아래 `type-body text-crit-text`(13/20)다
- `warn` — 제출은 막지 않는 주의(예: 원격에서 안 통할 주소). `data-warn`으로 `attn` 경계. `invalid`와 함께면 `invalid`가 이긴다

**폼 리듬** (2026-11-21, 전체 간격 점검) — #137의 세로 위계 6단을 폼에 그대로 쓴다. 이전에는 라벨 → 컨트롤 6, 컨트롤 → 도움말 6 / 오류 4로 오류가 뜨면 아래 글이 움직였고, 필드 사이가 대화 상자 16 / 드로어·채널 폼 20으로 갈렸으며, 체크박스·선택지의 제목과 설명이 0~2px로 붙어 있었다.

| 관계 | 값 | 단계 | 구현 |
|------|-----|------|------|
| 라벨 → 컨트롤 | 8px | V2 | `Field` 라벨 줄 `mb-label` |
| 컨트롤 → 도움말·오류 | 4px (같은 자리) | V1 | `Field` 도움말·오류 `mt-intra` |
| 필드 → 필드 | 16px | V3 | 대화 상자 본문·`FormStep`·서버 필드 모두 `space-y-heading` |
| 번호 단계(필드 묶음) 사이 | 32px + 선 | V6 | 규칙 드로어·채널 폼의 단계 |
| 선택지·체크박스 제목 → 설명 | 4px, 설명 12/18 | V1 | `OptionText`(`components/common`) — 업타임 모니터 추가의 `장애가 생기면 알림`, 대상 추가·서버 합치기·대상 옮기기의 선택지, 상세 수집의 바디 수집, Docker 사용자 지정 수집의 토글 행, 서버 추가의 `연결 방식` 라디오 |
| 제목 → 설명(단계 머리, 미리보기 머리, 설정 행) | 4px | V1 | `mt-intra` |
| 페이지 폼의 마지막 필드 → 버튼 | 24px | V5 | 대화 상자는 바닥 줄(구분선 + `px-6 py-4`) |

**단계 머리**: 번호는 `STEP_NUMBER`(24px `rounded-full bg-surface-hover type-caption tabular-nums text-text`, 강조색 없음, 설정 가이드의 번호와 같은 상수), 제목은 `type-card-title text-text` 제목 요소(밀기 패널 안 `h3`, 페이지 바로 아래 `h2`, `FormStep heading`), 부제는 `mt-intra type-body text-text-muted`다.

**고르는 카드·칩**(채널 유형, 규칙의 유형·지표·심각도, 채널 토글)은 `choiceClass` 한 모양이다: 가로 한 줄(아이콘 16px + 이름, `gap-2 px-3`), 높이는 입력과 같은 40px(터치 44px, 글자가 줄을 바꾸는 채널 이름만 늘어난다), `border rounded-control`(10px), 쉴 때 `border-border text-text-muted`(hover `border-border-strong text-text`), 선택은 `SELECTED_CELL`(올라온 면 + `control-border`, 글자 `text-text`, 2026-12-22. 그전 `border-accent bg-accent-bg`) + 강제 색상 `forced-colors:border-[Highlight]`. 테두리는 선택 전후 모두 1px라 글자가 움직이지 않는다(예전에는 2px 색 테두리 네 가지였다). 선택은 `aria-pressed`나 라디오 `checked`가 함께 말하고, 채널 유형은 `role="radiogroup" aria-label="채널 유형"`이다(단계 제목이 `채널 유형`이라 칸 이름은 따로 두지 않는다). 예전에는 유형 46·지표 38·심각도 42px였고 채널 유형은 아이콘·이름·부제를 세로로 쌓은 237×104px 카드였다(2026-12-18). 유형 다섯 개는 `auto-fit` 104px 칸으로 밀기 패널(579px)에서 한 줄이다.

**폼 안의 분할은 폼 폭을 따른다.** 나란한 칸과 미리보기의 분할은 화면 폭이 아니라 폼 폭(`<form className="@container">` + `@md:`·`@4xl:`)으로 정한다: 같은 폼이 페이지와 밀기 패널 양쪽에 서고, 320px 패널에서 `Telegr/am`처럼 끊겼다.

손으로 라벨과 입력을 쌓지 않는다(`space-y-1.5` + `<label>`): `Field`를 쓴다. 라벨만 있고 연결할 입력이 없는 묶음(세그먼트 선택 등)은 `type-label text-text-muted` 라벨 → 조작 → 고른 값의 설명 순이고 사이는 `space-y-label`(8px)이다(Docker 연결의 `수집 범위`). 라디오 묶음(서버 추가의 `연결 방식`)은 범례 → 첫 선택지 8px, 선택지 사이 16px, hover 채움 `rounded-md`이고, 하위 선택(Docker의 수집 범위)은 선택지 글자 열에 들여 쓴다(`ps-7`). 토글·라디오는 첫 줄에 맞추고(`items-start`, 20px 토글, `icon-lead` 라디오) 라디오의 이름은 제목(`aria-labelledby`), 설명은 `aria-describedby`다. 대화 상자의 바닥 버튼은 본문 안에 두지 않는다 — Docker 연결 모달만 구분선 없이 본문 안에 있었다.

**검증은 브라우저 말풍선이 아니라 필드 아래 문구다** (2026-11-20, UI/UX 점검 A5). 폼에 `noValidate`를 걸고 `required`·`pattern`·`min`·`max` 대신 제출할 때 직접 검사한다. 오류는 `Field`(`features/alerts/components/FormLayout.tsx`)의 `error`로 보이고, `Field`가 입력에 `aria-invalid`·`aria-describedby`를 잇는다. 첫 오류 칸으로 포커스를 옮기고, 그 칸을 고치면 오류를 지운다. 입력의 `title` 툴팁으로 규칙을 알리지 않는다. 칸에 속하지 않는 실패(저장 실패 등)는 대화 상자 맨 아래의 `role="alert"` 문단이다(`ToastLayer`가 그린다, §7 토스트). 필수 칸은 라벨 옆 `*`(`type-caption text-text-muted`, `aria-hidden`)이고 입력에 `aria-required`를 잇는다: 오류 전부터 장애 빨강을 깔지 않는다. **`* 필수` 범례는 두지 않는다**(2026-12-08 소유자 결정): 라벨 옆 `*`는 널리 쓰이는 표시이고 화면 낭독기에는 `aria-required`가 말하며, 범례를 두려면 폼 열한 곳에 같은 줄을 따로 붙여야 한다(§0 설명 문장을 두지 않는다). 빠뜨린 필수 칸은 제출할 때 칸 아래 문구가 말한다. 이전에는 알림 폼만 이 방식이었고 서버·업타임·텔레메트리·로그인 폼은 브라우저 말풍선을 써서, 말풍선이 몇 초 뒤 사라지고 `title` 툴팁이 그 위에 겹쳤다. 문구는 마침표 없이 `서버 이름을 입력하세요`, `1~65535 사이의 포트를 입력하세요`, `비밀번호를 8자 이상 입력하세요`, `비밀번호를 한 번 더 똑같이 입력하세요`처럼 할 일을 말한다.

보더는 선이라 채움 역할(§1.4)이다. 2026-11-13까지 `border-red-500`·`border-amber-400` primitive였고, `Textarea`의 기본 보더는 `border-strong`가 아니라 장식용 `border`(1.40:1)였다.

**입력의 글자는 `sm` 미만에서 16px다** (`Input`·`Textarea`·`SearchInput`·명령 팔레트, `max-sm:text-base`). 버튼인 `Select` 트리거는 확대와 무관해서 `FIELD_SHELL`에는 넣지 않는다. iOS Safari는 글자가 16px 미만인 입력에 포커스하면 화면을 확대하고, 입력을 마쳐도 원래 배율로 돌아오지 않는다. 뷰포트에 `maximum-scale=1`을 거는 우회는 사용자의 확대 자체를 막으므로 쓰지 않는다(WCAG 1.4.4).

보더 색은 `className`으로 넘기지 않는다. 상태는 `aria-invalid`·`data-warn`으로 알리고 색은 `field`가 고른다. `className`의 경계 유틸리티는 `field`보다 뒤에 생성될지 앞에 생성될지에 따라 이기기도 지기도 한다.

**포커스 링** — 버튼·링크·탭 등은 `index.css`의 전역 `:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }`가 처리한다. 텍스트 필드만 예외로, `field`가 외곽선을 투명하게 두고 `focus` 경계 + `ring` 후광으로 대신한다(위 필드 모양). 투명 외곽선은 강제 색상 모드에서 시스템 색으로 그려져 그림자가 지워지는 고대비 모드에서도 포커스가 보인다. 그 밖의 자리에서 `focus:outline-none` + 개별 `focus:ring-*`으로 덮어쓰지 않는다.

> Tailwind v4의 `transition-colors`는 **`outline-color`를 포함**한다. 그래서 `index.css`가 모든 요소의 `outline-color`를 처음부터 `focus`로 둔다(2026-12-05): 기본값 `currentColor`에서 출발하면 포커스 순간 링이 글자색·바탕색에서 파랑으로 150ms 동안 바뀌었고, 스크립트로 `.focus()` 직후 재면 링이 검게 잡혔다.

**폼의 접힘 영역(`고급`)** (2026-11-30, 업타임 모니터 폼) — 대부분 기본값으로 충분한 칸은 `<details className="group">`에 접어 둔다. `summary`는 `-mx-3 flex min-h-11 sm:min-h-9 … rounded-md px-3 hover:bg-hover-fill active:bg-surface-active`에 오른쪽 `ChevronDown`(`group-open:rotate-180`)이고(`AddServiceModal`의 설치 명령과 같은 모양, 브라우저 기본 ▶ 표지는 쓰지 않는다), 제목은 `type-label`이고, 라벨 바로 옆에 **기본값과 다른 설정만** `type-caption text-text-muted`로 요약한다(`키워드 포함, POST, 헤더 2개`, 같은 종류의 목록이라 `, `로 잇는다, §2.5). 접힌 채로도 무엇이 바뀌었는지 보이므로 열지 않고 확인할 수 있다. 검증 오류가 접힌 칸에 있으면 영역을 열고 그 칸에 포커스한다. 카드로 감싸지 않는다.

**목록 툴바 필터도 `Select`를 사용한다.** 같은 줄 검색창과 같은 `size`를 준다(서버 목록·감사 로그는 `sm` 32px, 그 밖은 40px, 터치 화면은 44px), 시각 라벨이 없으면 `aria-label`을 지정한다. 필터 폭은 `wrapperClassName`으로 바깥 래퍼에 지정한다. 조회 제어의 위치와 폭은 §4.1을 따른다.

**시간 길이는 숫자 + 단위 한 쌍이다** (2026-11-30, 하트비트). 하루·한 시간 단위가 흔한 값(작업 주기, 유예 시간)은 초로 받지 않고 숫자 `Input` 옆에 폭 `w-24`의 단위 `Select`(초·분·시간·일)를 둔다(`UptimeMonitorDialog`의 `DurationInput`). 라벨과 `Field`의 오류·도움말 연결은 숫자 입력이 받고, 단위 선택은 `aria-label="{라벨} 단위"`로 따로 이름을 갖는다. 저장할 때 초로 바꾸고, 열 때는 나누어떨어지는 가장 큰 단위로 되돌린다(`monitorKind.ts`의 `splitSeconds`, 5400 → `90`과 `분`). 표시는 `formatDuration`이다(`1시간 30분`). 5초 단위의 HTTP·TCP 주기처럼 초가 자연스러운 값은 그대로 초다. 입력 범위는 라벨에 둔다(`체크 주기 (초, 5 이상)`, `타임아웃 (초, 0.1 이상)`, `포트 (1~65535)`). 업타임 모니터를 수정할 때 꺼진 `방식`에는 도움말 `만든 뒤에는 바꿀 수 없습니다.`를 붙이고, 창 머리에는 부제 없이 제목만 둔다.

**텍스트영역**은 `Textarea`(`components/common/Textarea.tsx`)다. `FIELD_SHELL`에 자기 `py`와 `block`(inline-block이면 기준선 아래 여백이 붙어 입력 → 도움말이 10px이 된다)을 덧붙인다. 손으로 `<textarea>` 클래스를 조립하지 않는다(알림 규칙 폼의 두 곳이 그랬다).

**`Field`** (`features/alerts/components/FormLayout.tsx`) — 라벨 + 입력 + 오류/힌트 한 묶음. 도움말(`hint`)은 읽는 문장이라 `type-body text-text-muted`다. `text-faint`는 메타·placeholder 전용이다(§1.3). `htmlFor`를 줄 때만 `<label>`로, 없으면 `<span>` 캡션으로 렌더한다(자식이 버튼 그리드면 `<label>`이 첫 버튼을 눌러버린다). 오류·도움말 id는 `htmlFor`가 없어도 만든다(`useId`). `htmlFor`가 있으면 같은 id의 자식에, 없으면 묶음 자식(`role="group"`·`radiogroup`)에 `aria-describedby`·`aria-invalid`(오류 때)·`aria-required`(radiogroup만)를 잇는다. 자식이 가진 `aria-describedby`는 뒤에 이어 붙이고 값이 없는 키는 넘기지 않는다(자식의 `aria-invalid`를 지우지 않는다). 대상 선택·임계값·메트릭 이름 같은 감싸개 컴포넌트는 받은 aria를 안쪽 입력에 넘긴다. 한글 라벨·힌트에 `uppercase`·`italic`을 걸지 않는다 — 한글에는 대문자가 없어 자간만 벌어지고, 기울임 글리프가 없어 브라우저가 가짜 기울임을 만든다.

**펼친 내용은 바로 보인다** (2026-12-31). 접힘 줄(`<details>`, `aria-controls`가 있는 펼침 버튼)을 눌러 펼쳤는데 내용이 창이나 화면의 아래 끝에 가려지면 보일 만큼만 스크롤한다. 내용이 보이는 영역보다 길면 누른 줄을 맨 위에 맞춘다. `useRevealOpened`가 `MainLayout`에서 모든 접힘 줄을 맡으므로 화면마다 따로 처리하지 않는다. 오류 때문에 화면이 스스로 펼친 줄은 움직이지 않는다(포커스가 칸으로 간다).

**자주 바꾸지 않는 설정은 접는다** (2026-11-30, 알림 채널 폼). 대부분이 기본값으로 쓰는 칸(Webhook의 `인증 헤더`, 이메일의 `연결 보안`·포트)은 `<details>`로 접고, 요약 줄에 제목(`type-label`)과 지금 값(`type-caption text-text-muted`, 예: `STARTTLS · 포트 587`, `없음`)을 둔다. 펼치지 않아도 무엇이 정해져 있는지 읽힌다. 안의 칸에 검증 오류가 있으면 펼친다(접힌 칸의 오류는 보이지 않는다). 필수 칸은 접지 않는다. 구현은 `FormLayout.tsx`의 `Advanced`다(알림 채널 폼의 인증 헤더·연결 보안, 알림 규칙 폼의 반복 알림). 요약 줄 끝에 `FoldChevron`을 두고 브라우저 기본 ▶ 표지는 숨기며, 지금 값은 `ml-2 type-caption text-text-muted`, 안쪽은 `mt-4 space-y-heading`이다.

**저장하지 않은 입력은 떠나기 전에 묻는다** (2026-12-02). 사용자가 입력하고 직접 저장하는 폼은 `useLeaveGuard(dirty)`(`hooks/useLeaveGuard.tsx`)를 쓰고 `dialog`를 폼 안에 그린다. 입력이 처음 값과 다른 동안(`utils/hasChanges.ts`) 링크·navigate·브라우저 뒤로 가기는 `저장하지 않고 이동할까요?`(`계속 작성` / `저장하지 않고 이동`)로, 새로 고침·탭 닫기는 브라우저의 `beforeunload`로 막는다. 저장에 성공한 뒤 이동하거나 바닥의 `취소`로 직접 버릴 때는 이동 전에 `release()`를 부르고 바로 닫는다. **닫기 경로**(2026-12-18): 패널·대화 상자의 머리 ×, Escape, 스크림(바깥) 클릭은 같은 길(`dismiss`)이고, 입력이 처음 값과 다르면 셋 모두 `저장하지 않고 닫을까요?`(`입력한 내용이 사라집니다.`, `계속 작성` / `저장하지 않고 닫기`)로 묻는다. 예전에는 ×만 바로 닫아 같은 입력이 닫는 길에 따라 사라지기도 하고 남기도 했다. `취소`만 묻지 않는다: 버린다는 뜻이 이름에 있다. 한 번만 보이는 값의 창도 같은 세 길이 `useUncopiedKeyGuard`로 묻는다(§4.11). 환경 설정 첫 화면은 같은 창이고 본문과 왼쪽 버튼(`계속 수정`)만 다르다(§3.12). 디바운스로 자동 저장하는 화면을 만들면 저장 전·저장 중·저장 실패 동안만 쓴다. 지금 쓰는 곳: 서버 추가, 서버 설정, 서버 합치기, 대상 옮기기, 앱 연결, 인프라 연결, Docker Collector 설치, 업타임 모니터 추가·수정, 로그 수집 레벨, API 요청 제외 경로, 알림 규칙, 알림 채널, 점검 시간, API 토큰 추가·이름 바꾸기, 사용자 초대. 본문이나 머리말에 있는 폼은 그 폼이 남는 이동(기간, 필터)을 막지 않도록 `allow`를 준다(`withinTab`).

---

## 7. 오버레이

### 공통 툴팁

짧은 hover 힌트는 `Tooltip`을 쓴다. `Button`·`ButtonLink`·`CopyButton`·`Input`·`Select`·`Toggle`의 `title` prop과 `IconButton`의 `label`은 공통 툴팁으로 표시하며, DOM에 네이티브 `title`을 남기지 않는다. 요소에 직접 쓴 `title`은 `pnpm lint`(eslint `no-restricted-syntax`)가 막는다. 일반 요소는 `<Tooltip content="설명" focusable><span>값</span></Tooltip>`으로 연결한다. 독립된 읽기 전용 정보에는 `focusable`을 준다. 표 칸에서는 실패·빈 칸의 설명(`확인 불가`, `-`)에만 준다(§4.5). 버튼·링크 내부나 스파크라인의 각 막대에는 Tab 지점을 추가하지 않는다. 차트의 `ChartTooltip`은 데이터 탐색용으로 유지한다.

**차트 값 상자는 네 부분이다** (2026-12-20, shadcn S17·S18). 맨 위 label(시각) 한 줄, 그 아래 항목마다 indicator(견본) · name · value다. 상자의 수와 자리는 §4.2 "차트 값 상자는 하나, 카드 안이다"가 정한다.
- **indicator는 그림의 표지와 같은 모양이다** (`TooltipPayloadItem.indicator`: `dot`·`line`·`dashed`·`bar`·`none`). 막대는 막대 표지 견본(`mark`, `LevelBlock`: 5xx·error 채움, 4xx·warn 테두리, 2xx·info 옅은 채움, 빗금), 선은 실선, 파선 시리즈(`지난주`, 송신, 둘째 이후 메트릭 시리즈)는 파선, 점으로 그린 것만 점이다. `mark`가 있으면 `bar`, `dash` 키가 있으면 `line`(undefined)·`dashed`라 recharts가 넘긴 항목은 호출부가 시리즈 정의에서 `dash`·`mark`만 붙인다. 색은 시리즈 정의(차트 config)의 색 그대로다. 같은 파란 점이 `요청`과 `p95`를 함께 뜻하던 것, 테두리 막대 4xx와 파선 `지난주`가 점이던 것을 고쳤다.
- **합계 줄은 견본이 없다** (`none`). 항목이 하나인 상자도 견본 칸이 없다. 그림에 그 표지가 없는 값(요청 추이의 `요청`·`오류`)은 견본 칸 없이 왼쪽 끝에서 시작해 그 아래 분류의 머리로 읽힌다. 견본은 14px 칸 가운데라 견본이 있는 항목끼리는 이름의 시작이 맞는다.
- **묶음 사이는 헤어라인** (`divider`). 요청 추이는 `요청`·`오류`·상태 분류(5xx부터, 막대가 쌓인 위에서 아래 순)·`요청 · 지난주` | `p50`·`p95`·`p95 · 지난주`로 묶는다.
- **숫자는 천 단위 쉼표**(`1,032 ms`)다. 축·카드 머리와 같은 숫자다(`formatMetricValue`는 100 이상을 쉼표 정수로 쓴다).
- 커서를 나눠 가진 다른 카드에 그 시각의 값을 점 옆에 띄우지 않는다: 값 상자는 하나이고 나머지는 세로 기준선만이다(§4.2, 2026-12-20 소유자 지시).

**잘린 글자는 `overflow`로 되찾는다** (2026-12-05). `<Tooltip content={전체} overflow><span className="block truncate">…</span></Tooltip>`(`line-clamp-*`도 같다). 자식의 `scrollWidth`·`scrollHeight`를 크기 변화와 글꼴 로드 뒤마다 재서, 잘렸을 때만 힌트를 달고 그때만 Tab 지점을 더한다(링크·버튼은 자기 포커스로 연다). 다 보이는 이름에 같은 글자의 힌트가 뜨던 것(서버 목록 이름)과, 잘렸는데 키보드로 닿지 못하던 것(서버 설명, 감사 로그의 `사용자`)을 함께 없앴다. 먼저 줄바꿈을 고른다: 행·화면의 주인공 이름은 잘라 두지 않는다(§4.5 글자 열).

- **읽기 전용 글자는 `Truncate`다**: `<Truncate text lines?={1|2|3} as?>`가 한 줄이면 `block truncate`, 두세 줄이면 `line-clamp-n wrap-anywhere`로 자르고, 잘렸을 때만 힌트와 Tab 지점을 단다.
- **링크·버튼 자체가 잘리면** 그 링크를 `Tooltip overflow`로 감싼다(자기 포커스로 열린다).
- **링크·버튼 안의 일부 글자만 자를 때**는 잘리는 요소에 `data-overflow`를 달고 바깥 링크를 `Tooltip overflow`로 감싼다. 안쪽 글자에는 Tab 지점을 만들지 않는다.

- 표면은 떠 있는 면(`surface-float`·`text-text`, §1.8)이고 모서리는 8px(`rounded-lg`, §3.2)다. 힌트 글자는 여러 줄로 감기는 12px(`type-caption-stack`, 12/18)이고, 최대 폭은 320px(좁은 화면은 화면 폭에서 16px을 뺀 값), 최대 높이는 화면 높이에서 16px을 뺀 값이다. 넘치면 힌트 안에서 스크롤하고(`overscroll-contain`이라 끝에서 뒤 화면을 굴리지 않는다). 긴 문자열과 여러 줄을 허용한다.
- `TooltipProvider`가 최초 hover 400ms·닫기 100ms 지연을 공유한다. 키보드 포커스에서는 바로 표시한다. 터치에는 hover가 없으므로 Tab 지점인 읽기 전용 힌트(`focusable`, 잘린 `overflow`)는 탭으로 열고 다시 탭하면 닫는다(마우스 클릭은 hover가 맡아 무시한다). 힌트 위로 마우스를 옮겨도 유지하고 Escape·클릭·포커스 이탈로 닫는다.
- Floating UI로 위쪽 배치를 우선하고 화면 경계에서는 뒤집거나 옮긴다. portal과 `z-tooltip`(겹침 순서, 아래)으로 표·카드의 clipping을 피하며, 네이티브 `<dialog>` 안에서는 같은 dialog로 portal한다.
- `role="tooltip"`·`aria-describedby`로 연결하고 기존 설명 ID를 보존한다. 힌트 글자가 트리거의 이름(`aria-label`이나 글자)과 같으면 `aria-describedby`로 다시 잇지 않는다: 아이콘 버튼과 세그먼트의 아이콘 선택지가 같은 말을 두 번 읽혔다(e2e `tooltips.spec`). 포커스를 이동하거나 가두지 않으며 `useOverlay`를 사용하지 않는다. 첫 Escape는 툴팁만 닫고, 이후 Escape는 상위 모달이 처리한다. 모달(`<dialog>`, `aria-modal="true"`)이 열리며 옮겨 온 첫 포커스에서는 힌트를 열지 않는다: 그래야 첫 Escape가 힌트가 아니라 창을 닫는다. 창 안에서 Tab으로 옮긴 포커스에서는 그대로 연다.

| 종류 | 용도 | 구현 |
|------|------|------|
| **ConfirmDialog** | 파괴적 확인 | `components/common/ConfirmDialog` |
| **모달** | 짧은 단일 작업(연결, 업타임 모니터·점검 추가, 사용자·토큰) | 네이티브 `<dialog>` + `useModalDialog`(`*Dialog`, `AddServiceModal`, `InstrumentationOverrideModal`). 비네이티브 모달은 없다 |
| **사이드 패널** | 긴 폼·상세 (알림 규칙, 트레이스) | `FormSidePanel` / `TracePanel` |
| **밀기 패널** | 목록이 반응하는 것을 보면서 채우는 폼 (서버 추가, 사용자 초대) | `FormSidePanel mode="push"` |

**폭 단계 (2026-12-18)** — 겹치는 창의 폭은 아래 단계뿐이다. 같은 흐름에서 이어 여는 창(서버 설정 → 삭제 확인)이 폭과 머리 높이를 바꾸지 않게 한다.

| 창 | 폭 |
|---|---|
| 확인·설정 대화 상자(`ConfirmDialog`, 서버 설정·합치기·옮기기, 업타임·점검, 사용자, API Key) | 512px(`max-w-lg`). 머리 줄은 어느 창이든 65px이다: 확인 창의 아이콘 원은 32px이다(40px일 때 73px이었다). 본문 문단은 `text-pretty`로 마지막 낱말 하나만 다음 줄에 남지 않게 한다 |
| 명령·설치 대화 상자(연결 설정, Collector 설치, 상세 수집 설정, 키 재발급 결과) | 672px(`max-w-2xl`). 한 줄 명령이 덜 꺾인다 |
| 밀기 패널 | 1440에서 440px, `2xl`부터 560px(아래) |
| 오버레이 폼 패널 | `sm` 560 · `lg` 820 · `xl` 980px |
| 트레이스 패널 | `sm` 560 · `lg` 720 · `2xl` `min(960px, 50vw)`. 1920에서 시간축이 약 330px에서 470px로 넓어진다 |

**트레이스 패널** (`TracePanel`, 고르는 계산은 `features/traces/traceModel.ts`, 2026-12-31 소유자 결정) — §3.11의 차례(지금 상태 → 얼마나 → 원인 → 기록)를 따른다.
1. **머리**: 제목은 요청의 메서드와 경로(없으면 뿌리 span의 이름, 그것도 없으면 `트레이스`), 둘째 줄은 상태 코드 · 전체 시간 · 서비스 · 시작 시각이다. 트레이스 ID는 `트레이스 ID 복사`의 툴팁(`CopyButton hint`)에 있다. 긴 경로는 한 줄에서 자른다: 불러오는 동안과 머리 높이가 같다.
2. **첫 구역 하나**: `실패한 곳`(안쪽에 오류가 없는 오류 span 가운데 먼저 시작한 것, 여럿이면 `외 N곳`)의 이름, 걸린 시간, 전체에서 차지하는 비율, 원인 메시지. 오류 span 없이 요청에만 메시지가 있으면(4xx) `실패 원인`, 실패가 없으면 `가장 오래 걸린 곳`(안쪽 호출과 겹치는 시간을 뺀 길이, 안쪽 호출이 있으면 `자체 처리`)이다. span이 하나뿐인 성공에는 두지 않는다.
3. **`처리 과정`**: 표 하나. 이름(안쪽 호출은 12px씩 들여쓴다) · 시간축(0, 가운데, 끝의 눈금과 세로선) · 걸린 시간. 빨강과 `CircleAlert`(낭독 `실패`)는 실패가 시작된 행에만 있다. 이름이 메서드뿐인 HTTP 호출은 속성의 주소를 붙이고 쿼리 문자열과 계정 정보는 뺀다. 서비스 이름은 서비스가 둘 이상일 때만 보인다. 종류, 상태, 복사, Attribute, Event는 행을 펼쳐서 보고, 처음에는 모두 접혀 있다. `sm` 미만에서는 막대가 이름 아래로 내려간다.
4. **로그 → 헤더 → 요청·응답 바디**, 맨 아래에 `API 요청 목록에서 보기`. 요청의 값은 머리가 이미 말하므로 다시 보이지 않는다.

**공통 규약** — 겹침 `z-overlay`(아래 겹침 순서), 배경 클릭 닫기. ×·Escape·배경 클릭은 같은 길이다: 바뀐 입력이 있으면 셋 모두 `저장하지 않고 닫을까요?`로 먼저 묻고, 바닥의 `취소`만 바로 닫는다(§6 닫기 경로). 배경 클릭은 누름과 뗌이 모두 배경일 때만이다(창 안에서 끌어 밖에서 놓으면 닫지 않는다). 한 번만 보이는 값의 창은 복사하기 전에 닫으면 세 길 모두 한 번 묻는다(§4.11). 창은 화면 위쪽에 고정한다: `dialog:modal`의 위 여백이 `min(12vh, 6rem)`(`--dialog-top`, 1440×900에서 96px)이다. 가운데 정렬이면 내용이 늘고 줄 때 창이 위아래로 움직였다. 면은 `rounded-card surface-float`(§1.8)이고 제목은 `type-section-title`이다. 모달 `<dialog>`는 어느 폭에서도 양옆에 16px을 남긴다: `index.css`의 `dialog:modal` 규칙이 창마다의 `w-full`을 `calc(100% - 2rem)`으로 줄이고, 폭의 상한(`max-w-md` 등)은 창이 정한다(2026-12-05, 그전에는 390px에서 토큰 폐기 확인 창이 화면 양끝에 붙었다). 높이와 스크롤도 같은 규칙이 정하고 창은 정하지 않는다(창에 `max-h-*`·`overflow-*`를 쓰지 않는다): 창은 `calc(100dvh - var(--dialog-top) - 1rem)`을 넘지 않는 세로 기둥이고, 머리와 바닥 줄은 제자리이며, 본문에 붙인 **`modal-body`** 하나만 스크롤한다. 본문과 바닥 줄을 감싼 `form`도 같은 기둥이 된다. 스크롤은 `overscroll-behavior: contain`으로 창 안에서 끝난다. `fieldset`에는 `modal-body`를 붙이지 않고 감싸는 `div`에 붙인다(Chrome에서 fieldset은 줄어든 높이 밖으로 내용을 그려 바닥 줄을 덮었다). 본문 안에 둘째 세로 스크롤(`max-h-72` 목록, `max-h-80` 설정 블록)을 두지 않는다. `modal-body`가 없는 창은 창 전체가 스크롤한다(대비책일 뿐 쓰지 않는다). 본문은 4.5rem(확인 창 본문 한 줄) 아래로 줄지 않는다: 글자를 200%로 키운 375×667에서는 머리와 바닥 줄만으로 창이 차서 본문이 0px이 되었고, 그때는 창 전체가 스크롤한다. 2026-12-06까지 인프라 연결 창은 `overflow-hidden`이라 한 번만 보이는 실행 명령에 닿을 수 없었고, 업타임 창은 저장 줄이 창과 함께 스크롤되어 390px·200% 확대에서 화면 밖에 있었다. 등장 애니메이션은 없다 — 확인 대화 상자만 확대되며 떴다. 밀기 패널은 본문과 같은 층이라 이 규약 밖이다(아래).

**밀기 패널과 오버레이 패널 (2026-12-01)** — 사이드 패널 폼은 둘 중 하나로 연다.

| | 밀기(`mode="push"`) | 오버레이(기본) |
|---|---|---|
| 언제 | 폼을 채우는 동안 **옆 목록이 반응하는 것을 봐야 할 때**. 서버 추가: 만든 서버가 목록에 대기로 나타나고, 설치 명령을 실행하면 연결로 바뀐다. | **집중해서 채우는 여러 단계 폼**. 알림 규칙: 3단계 폼과 미리보기가 나란히 서려면 넓어야 하고(820·980px), 입력하는 동안 목록을 볼 까닭이 적다 |
| 자리 | `MainLayout`의 본문 옆 자리(`PanelSlotContext`, `display: contents`)에 portal. 사이드바 오른쪽, 위치 표시줄을 포함한 본문 기둥 옆에 위아래 끝까지 선다 | `fixed` 오른쪽, 스크림(`SCRIM_PANEL`) 위 |
| 폭 | 1440에서 440px(`xl:w-110`), `2xl`(1536)부터 560px(`2xl:w-140`). 2026-12-18까지는 어느 폭이든 560px이라 1440에서 목록이 648px로 줄어 서버 목록이 접힌 모드(행 4줄)가 되었는데, 패널 안 폼은 위쪽 300px 남짓만 썼다. 폭 전환 없이 한 번에 열고 닫고, 본문은 flex로 줄어든다. 2026-12-07까지는 0 → 560px을 220ms로 바꿨는데, 폭이 매 프레임 바뀌어 표가 프레임마다 다시 접히고 검색창이 다음 줄로 넘어갔다 | `sm` 560 · `lg` 820 · `xl` 980px |
| 본문 | 계속 쓴다: 스크롤, 검색·필터, 행 읽기와 이동. 표는 목록 폭 기준 열 우선순위(§4.5)로 접힌다. 1280px에서 본문 608px, 1440px에서 768px, 1920px에서 1128px이고 가로 스크롤이 없다(e2e `no-overflow`). 본문 틀(`data-page-frame`: 본문과 위치 표시줄)의 왼쪽 끝은 패널을 열어도 닫혔을 때 자리에 있고 오른쪽에서만 줄어든다(`index.css`, 2026-12-19). 가운데 정렬 그대로면 1920에서 패널을 여는 순간 목록이 왼쪽으로 256px 뛰어 보던 행을 놓쳤다 | 스크림 뒤라 쓰지 못한다. 스크림을 누르면 닫힌다(바뀐 입력이 있으면 먼저 묻는다) |
| 키보드 | 비모달(`useOverlay(…, { modal: false })`): 열면 첫 입력(`data-autofocus`)으로, 닫으면 연 버튼으로 포커스가 간다. Tab을 가두지 않는다. Escape는 포커스가 패널 안에 있을 때만 닫고, 바뀐 입력이 있으면 먼저 묻는다 | 모달: Tab을 가두고 Escape는 어디서든 닫는다(바뀐 입력이 있으면 먼저 묻는다) |
| 주소 | 패널이 열린 상태에 주소가 있다(`/servers/new` = 패널이 열린 서버 목록, 목록의 `?q=`·`?status=`는 그대로 간다). 북마크·새로 고침·옛 링크가 패널을 연다. 입력이 남은 채 그 화면 밖으로 가면 `useLeaveGuard`(§6)로 묻는다 | 화면 안의 상태 |
| xl(80rem) 미만 | 전면 시트(`fixed inset-0`, 모달). 밀지 않는다. 1024~1279px에서 밀면 목록이 잘렸다 | 전면 폭 |

두 패널의 공통 틀: 머리 줄은 셋 모두 64px(`h-16`)이다: 밀기 패널 머리가 상단 바 `AppHeader`(64px, 아래 선 없음)와 한 높이로 선다(2026-12-22, 그전 밀기 패널만 52px `xl:h-13`). 밀기 패널은 본문 오른쪽 가장자리에 붙은 면이라 반경과 그림자가 없고 왼쪽 1px `edge`로만 가른다. 바탕은 카드 면(`bg-card`)이다. 오버레이 패널과 대화 상자는 떠 있는 면(`surface-float`, 반경 16px)이다. 오버레이 패널은 오른쪽 가장자리에 붙으므로 왼쪽 두 모서리만 둥글고, 화면을 채우는 `sm` 미만에서는 둥글지 않다. 패널 제목도 `type-section-title`이다. 전면 시트(xl 미만)와 오버레이 패널은 `safe-sheet`(위·좌우 safe area)이고 바닥 줄은 `pb-safe-3`(홈 표시줄 위)이다. 시트일 때 본문은 560px(`max-w-140`)까지만 쓴다. 본문 스크롤은 `scroll-fade-y` + `overscroll-contain`이다. 모달일 때(xl 미만 시트, 오버레이)는 `#main-content`만 inert로 둔다: 셸 전체가 아니어서 명령 팔레트와 토스트는 그대로 쓴다. 오버레이 패널은 `document.body`로 portal해 본문(`page-stack`)의 간격 규칙을 물려받지 않는다. 닫기 ✕는 `-mr-3`으로 글자 열 끝에 맞춘다.

새 폼을 밀기로 열지는 "입력하는 동안 목록에서 무엇을 확인하는가"로 정한다. 답이 없으면 오버레이다. 밀기 패널을 열 화면은 표가 목록 폭을 따르는지(`ResourceTable`) 먼저 본다.

**겹침 순서** (2026-12-02, 2026-11-13의 z-index 단계를 대체). 순서는 `index.css` `@theme`의 `--z-index-*` 한 곳에서 정하고, 컴포넌트는 숫자(`z-50`, `z-[60]`) 대신 이름(`z-overlay`)을 쓴다. 숫자·임의값 z는 `pnpm lint`(check-design-rules)가 막는다. 아래로 갈수록 위에 그린다.

| 이름 | 값 | 자리 |
|---|---|---|
| `z-raised` | 10 | 폼 페이지 하단 고정 제출 바(`ChannelFormPage`). 컴포넌트 안의 국소 겹침이 생기면 이 층에 둔다 |
| `z-nav` | 30 | 모바일 헤더·하단 내비(`BottomNavMobile`) |
| `z-overlay` | 50 | 오버레이: 비네이티브 모달·사이드 패널(`FormSidePanel`, xl 미만의 밀기 시트)·`TracePanel`. 네트워크 상태 배너는 겹치지 않고 화면 맨 위에 자리를 차지한다(2026-12-22) |
| `z-popover` | 70 | `Select` 목록·`OverflowMenu`. 오버레이 안에서 열린다 |
| `z-tooltip` | 80 | 공통 툴팁 |
| `z-skip` | 90 | 스킵 링크(포커스됐을 때만 보임) |
| 맨 위 층 | — | 네이티브 `<dialog>`(`ConfirmDialog`, 명령 팔레트, 업타임·점검 대화 상자 등)는 z-index와 상관없이 브라우저의 맨 위 층(top layer)이라 위의 모든 층보다 위다. 확인 대화 상자와 명령 팔레트가 패널 위에 오는 이유다. 명령 팔레트는 `useModalDialog` + `backdropDismiss`로 열고, 배경은 패널과 같은 옅은 농도(`SCRIM_PANEL_DIALOG`)다 |
| `z-toast` | 100 | 토스트. 모든 것의 위다. `ToastLayer`가 토스트 묶음을 popover로 맨 위 층에 올리고 새 토스트마다 다시 올려, 그 사이 열린 `<dialog>`보다 위에 둔다. 열린 모달 대화 상자 안의 실패는 토스트가 아니라 창 안의 `role="alert"` 문단이다(아래 토스트). `z-toast`는 popover를 지원하지 않는 브라우저의 대비책이다 |

새 층이 필요하면 값을 컴포넌트에 쓰지 말고 이 표와 `@theme`에 이름을 더한다. 같은 이름의 두 층이 겹치면 DOM 순서가 정한다. 2026-12-02까지 명령 팔레트와 패널이 같은 `z-50`이라, 규칙 패널을 연 채 연 팔레트가 패널 아래에 그려져 포인터로 고를 수 없었다(그 뒤 `z-palette` 60을 거쳐 2026-12-07에 네이티브 대화 상자가 되었다). 네이티브 대화 상자에서 저장에 실패하면 오류 토스트가 대화 상자 배경 뒤에 숨었다. e2e `stacking.spec`이 이 순서를 잰다.

**푸터 규칙 (2026-09-23)** — 모달·다이얼로그·사이드 패널·폼 페이지가 전부 같다.

| 항목 | 규칙 |
|---|---|
| 정렬 | 우측 정렬. 모달은 위 구분선, 사이드 패널·폼 페이지는 하단 고정 바. 50:50 전체 폭 배치는 쓰지 않는다 |
| 순서 | [보조] [취소] [주 액션] — **주 액션은 항상 오른쪽 끝.** 이탈 버튼이 주 액션 자리에 오지 않는다 |
| 변형 | 취소 `secondary`, 주 액션 `primary`, 삭제 확인 `danger`. 정보만 보여주는 다이얼로그는 `닫기`(`quiet`) 하나다. 한 번만 보이는 값의 창은 `{값} 복사`가 `primary`이고 `닫기`·`완료`는 `secondary`다(§4.11) |
| 라벨 | 대상 + 동작이다(§4.1): 생성 `{대상} 추가`(`서버 추가`, `토큰 추가`), 장애 `확인 처리`. 편집 제출은 대상이 제목에 있으므로 `저장`이다. 진행 중은 `loading`: 라벨은 그대로 두고 스피너가 라벨 자리에 겹친다(폭이 그대로다, §4.1 상태) |
| 파괴 확인 | 제목은 대상과 결과를 말한다(`ci-deploy 토큰을 폐기할까요?`, `모든 계정을 삭제하고 초기 설정 화면으로 돌아갈까요?`). `정말 …하시겠습니까?`는 쓰지 않는다. 주 액션은 동사 + 대상(`토큰 폐기`, `모든 계정 삭제`)이다. 사용자가 지은 이름 뒤에는 조사를 바로 붙이지 않고 종류 명사(`토큰`, `서버`)에 붙인다: 받침을 모르는 이름에 `을(를)`을 쓰면 기계가 만든 문장처럼 읽힌다 |
| 아이콘 | 생성 버튼에만 `Plus`. 저장·확인에는 붙이지 않는다 |
| X 닫기 | `<IconButton icon={X} label="닫기" tone="quiet" />` — 모달 헤더는 `size="sm"` |

알림 규칙·채널 폼의 제출 바는 `FormActions`(`FormLayout.tsx`)가 이 규칙을 담고 있다. 같은 폼이 데스크톱에서는 사이드 패널, 모바일에서는 전용 페이지(`ChannelFormPage`)로 열려도 제출 바는 둘 다 하단 우측이다.

**비네이티브 오버레이는 [`useOverlay(open, onClose, overlayRef)`](src/hooks/useOverlay.ts)를 쓴다.** 직접 `keydown` 리스너를 달지 않는다. `overlayRef`를 넘겨 Escape, 최초 포커스, Tab 순환, 트리거 포커스 복귀를 함께 보장한다. Escape는 안쪽 층(열린 `Select` 등)이 `preventDefault`한 키를 무시한다: 목록을 닫으려던 Escape가 패널까지 닫았다. 배경 클릭은 `backdropDismiss`로 받는다(누름과 클릭이 모두 배경일 때만). 머리의 ×·스크림·Escape는 바뀐 입력이 있으면 `useLeaveGuard().dismiss`로 묻고, 바닥의 `취소`만 바로 닫는다(§6 닫기 경로). `FormSidePanel`은 `DismissGuardContext`로 안쪽 폼의 가드를 찾고, 바깥에서 가드를 쥔 화면은 `onDismiss`를 넘긴다. 밀기 패널처럼 옆 본문을 계속 쓰는 층은 `{ modal: false }`로 Tab 가두기를 끄고 Escape를 층 안의 포커스로 한정한다. 처음 포커스할 입력은 `data-autofocus`로 고른다. 네이티브 `<dialog>`는 `useModalDialog(open, dialogRef, initialFocusRef)`로 연다: `showModal()`, Tab 순환, 닫은 뒤 트리거로 포커스 복귀를 한다. `showModal()`을 직접 부르지 않는다.

**배경(scrim)은 상수를 쓴다.** 같은 파일이 export한다.

| 상수 | 값 | 쓰는 곳 |
|------|-----|--------|
| `SCRIM_MODAL` | `bg-scrim` + `SCRIM_FADE` | 모달·다이얼로그 |
| `SCRIM_PANEL` | `bg-scrim/70` + `SCRIM_FADE` | 사이드 패널(`FormSidePanel`)·`TracePanel` |
| `SCRIM_MODAL_DIALOG` | `backdrop:bg-scrim` | 네이티브 `<dialog>`의 `::backdrop` |
| `SCRIM_PANEL_DIALOG` | `backdrop:bg-scrim/70` | 명령 팔레트(네이티브 `<dialog>`)의 `::backdrop`. 패널과 같은 농도다 |

두 상수에는 `SCRIM_FADE`가 붙는다: 바탕만 220ms `ease-out`으로 들어오고(`starting:`), 창 자체는 움직이지 않는다.

**농도가 두 단인 이유** — 모달은 배경과 무관한 작업이라 맥락을 끊고, 사이드패널은 배경 목록을 보면서 상세를 확인하는 맥락이라 옅게 둔다.

**blur는 걸지 않는다**(2026-12-22, 유리 효과 금지 §1.8. 그전에는 `backdrop-blur-sm`을 함께 걸었다). 뒤 화면은 어둡게만 내려가고 글자가 비쳐도 괜찮다: 창은 떠 있는 면의 테두리와 그림자로 뒤와 갈린다. 농도 값은 그대로다. 구현 뒤 뒤 화면의 글자가 창의 글자와 겹쳐 읽히면 농도를 올리지 말고 그 창의 그림자부터 확인한다. `--scrim`은 테마마다 `tokens.css`에 있다: 밝은 테마는 35~40%, 어두운 테마는 60%이고, 패널은 그 70%다.

색은 테마의 가장 어두운 글자 계열이다(라이트 `rgba(24, 24, 27, .4)`, Latte·Solarized Light는 그 테마의 글자색 계열). 어두운 테마는 그 테마의 가장 어두운 바탕이나 검정을 60%로 깐다.

`SCRIM_MODAL_DIALOG`·`SCRIM_PANEL_DIALOG`가 따로 있는 이유는 `backdrop:` 접두가 유틸리티마다 필요한데 Tailwind JIT가 런타임 조합을 못 읽기 때문이다. **값을 바꿀 때 짝(`SCRIM_MODAL`↔`SCRIM_MODAL_DIALOG`, `SCRIM_PANEL`↔`SCRIM_PANEL_DIALOG`)을 함께 고칠 것.**

스크롤 잠금은 넣지 않았다. 이 앱은 `body`가 아니라 `MainLayout` 내부 컨테이너가 스크롤하는 구조라 `body` overflow를 잠가도 효과가 없고, 브라우저에서 실제 스크롤 누출이 재현되지 않았다. 누출이 확인되면 그때 잠글 대상을 정한다.

### 오류 문구 (2026-11-20)

사용자에게 보이는 오류 문구는 모두 `utils/errors.ts`의 `getErrorMessage`를 거친다 — 토스트, 조회 실패 배너의 설명, 폼 아래 문구. 서버의 원문 메시지(영어)와 브라우저 문구(`Failed to fetch`)는 그대로 보이지 않는다(UI/UX 점검 A2). 코드가 사전(`ERROR_MESSAGES`)에 있으면 그 문구, 서버에 닿지 못했으면 `EveryUp 서버에 연결하지 못했습니다…`, 15초 안에 응답이 없으면 `EveryUp 서버의 응답이 늦습니다. 잠시 후 다시 시도하세요.`(`TIMEOUT`)이고, 로그 검색이 13초를 넘으면 서버가 먼저 멈춰 `기록이 많아 검색을 끝내지 못했습니다. 기간이나 대상을 좁혀 보세요.`(`QUERY_TOO_LONG`, 자동 갱신은 같은 조건을 다시 보내지 않는다)이고, 코드 없이 5xx면 `EveryUp 서버에 오류가 생겼습니다…`(로그인 화면은 서버에 닿지 못하면 `EveryUp 서버에 연결하지 못했습니다. EveryUp 컨테이너가 실행 중인지 확인하세요.`다: 로그인 전에는 컨테이너가 꺼진 경우가 대부분이다), 나머지는 `처리하지 못했습니다. 문제가 계속되면 EveryUp 서버 로그를 확인하세요.`다. 앱이 직접 쓴 한국어 문구는 그대로 지난다. 알림 발송 실패(`SEND_ERROR`)만 예외로, 채널이 돌려준 거절 사유를 `describeDeliveryError`가 알아보면 `알림을 보내지 못했습니다. {사유}.`로 말한다(영어 원문은 여전히 보이지 않는다). 모르는 사유면 사전 문구다.

**오류 문구는 무엇이 실패했는지와 다음 행동을 함께 말한다**(2026-12-05). 이 앱에서 `서버`는 사용자가 모니터링하는 서버라, EveryUp 자신의 실패는 `EveryUp 서버`·`EveryUp 데이터베이스`로 주어를 밝힌다(`서버 오류가 발생했습니다`는 등록한 서버의 장애로 읽혔다). 다음 행동은 `잠시 후 다시 시도하세요`, `관리자에게 문의하세요`, `채널 설정을 확인한 뒤 다시 시도하세요`처럼 사용자가 할 수 있는 일이다.

이름을 찾지 못한 대상은 내부 ID만 맨 글자로 두지 않는다. `이름을 불러오지 못한 대상`(목록을 다 받지 못함) 또는 `삭제된 대상`(목록을 다 받았는데 없음) 뒤에 ID를 `text-text-faint`으로 붙인다(`RuleTargetName`). 한 줄로 말줄임하는 표 칸에서는 ID를 다음 줄에 둔다.

화면이 그려지지 못하면 `ErrorFallback`이다: 제목 `화면을 표시하지 못했습니다`, 설명 `문제가 계속되면 페이지를 새로고침하세요.`, 버튼 `개요로 가기`(하위 경로에 설치해도 `BASE_URL`로 간다). 404의 버튼도 `개요로 가기`다.

조회에 실패해 목록이 비었으면 오류 배너만 둔다. 빈 상태(연결 안내)나 `조건에 맞는 … 없습니다`를 함께 보이지 않는다 — 검색하지 않았고, 비었는지도 모른다(UI/UX 점검 A1).

### 토스트 (2026-11-13)

토스트는 **방금 한 작업의 결과**를 알리는 일시 피드백이다. 저장·삭제·복사의 성공, 서버가 거절한 작업의 실패가 여기에 해당한다. 설정은 `main.tsx`의 `ToastLayer`(react-hot-toast `Toaster`를 감싼다) 한 곳에 있다.

| 항목 | 규칙 |
|---|---|
| 위치 | **주 조작이 없는 자리**다(`ToastLayer`). 넓은 화면(lg)은 본문 왼쪽 아래(사이드바 다음), 하단 내비가 있는 lg 미만은 위 가운데. 주 액션은 언제나 오른쪽 끝(머리말, 대화 상자·패널의 바닥, 고정 제출 바, §7 푸터 규칙)이라 왼쪽 아래는 덮을 것이 없다. 2026-11-22에는 상단 바 아래 오른쪽(`top-20`)으로 옮겼는데 이번에는 머리말의 주 버튼을 덮었다(2026-12-05). 포인터가 올라가면 토스트가 멈춰서 덮은 버튼을 계속 가린다. 모달 `<dialog>`가 열려 있으면 새 토스트는 `ToastLayer`가 맨 위 창의 맨 아래 줄(`border-t px-6 py-3`) 문단으로 그린다: 실패는 `role="alert"`, 성공은 `role="status"`다. 같은 창에서 다시 생기면 지난 문단을 새 결과로 바꾸고 쌓지 않는다. 창이 닫히면 실패 문단은 함께 닫히고, 성공은 떠 있는 토스트로 남아 3초를 채운다(2026-12-24. 창이 열린 채 알리고 목록을 다시 받은 뒤 닫는 화면에서 성공이 0.2초 만에 사라졌다). 모달 바깥은 inert라 토스트가 보조 기술에 읽히지 않았고, 좁은 화면에서 창의 제목과 닫기를 덮었다. 비네이티브 모달 패널(`data-modal-panel`: `FormSidePanel` 오버레이와 xl 미만 시트, `TracePanel`)도 같다(2026-12-23): 그 안의 결과는 패널 맨 아래 문단(`px-5`)이고, 패널을 열기 전부터 떠 있던 실패는 패널이 열린 동안 숨었다가 닫으면 다시 보인다. 그전에는 닫을 때까지 남는 실패 토스트가 넓은 패널의 왼쪽 아래 입력 칸을 덮었다. 본문을 미는 패널(xl 이상)은 토스트 자리와 겹치지 않아 떠 있는 토스트를 그대로 쓴다 |
| 표면 | 떠 있는 면(`surface-float`), 반경 10px, 닫기 버튼 6px |
| 모양 | 글자 `type-body`. 아이콘은 Lucide `CircleCheck`(`ok-text`)·`CircleX`(`crit-text`). 한 번에 세 개까지 보인다 |
| 움직임 | 들어올 때 200ms(불투명도 + 아래에서 8px), 나갈 때 150ms. 감속 모드에서는 바로 바뀐다 |
| 낭독 | 늘 있는 `role="status"` 하나가 떠 있는 토스트의 글을 바꿔 가며 읽힌다. 토스트마다 실시간 영역을 새로 만들지 않는다 |
| 시간 | 성공 3초. 실패는 닫을 때까지 남고 메시지마다 닫기 버튼이 있다: 5초 뒤 사라지면 읽기 전에 없어진다(WCAG 2.2.1). 마우스를 올리면 멈춘다 |
| 문장부호 | 결과 알림은 능동형이다(`규칙을 추가했습니다`, `채널을 껐습니다`. `~되었습니다`를 쓰지 않는다). 작업이 끝났다는 한 문장의 결과 알림은 마침표 없이 끝낸다(`서버를 삭제했습니다`, `업타임 모니터 2개를 삭제했습니다`). 두 문장인 안내는 문장 사이와 끝에 마침표를 둔다(`복사하지 못했습니다. 내용을 직접 선택해 복사하세요.`). 2026-11-19에 다수(마침표 없음)로 맞췄다. 오류 문구 사전(`utils/errors.ts`의 `ERROR_MESSAGES`)은 마침표로 끝나 그대로 실패 토스트에 실린다 |

- **지속되는 상태는 토스트가 아니다.** 네트워크 끊김, 수신 끊김, 조회 실패처럼 사용자가 떠나 있다 돌아와도 알아야 하는 것은 그 자리의 배너다(`NetworkStatusBanner`, §4.1 `다시 시도` 배너). `NetworkStatusBanner`는 `role="alert"`이고 문구는 `인터넷 연결이 끊어졌습니다. 이 기기의 네트워크 연결을 확인하세요.`다: 브라우저가 알린 이 기기의 끊김이라 `서버`(모니터링 대상)라고 부르지 않고, 하지 않는 재연결을 약속하지 않는다. 깜빡이지 않는다.
- **그 자리가 이미 말하는 성공은 토스트로 되풀이하지 않는다.** 서버 추가 패널과 설치 대화 상자는 서버를 만든 뒤 다음 단계가, Collector 연결을 확인한 뒤 상태 상자(`Docker Collector 연결을 확인했습니다`, `role="status"`)가 결과를 말하므로 성공 토스트가 없다. 토스트가 패널 제목·닫기와 목록의 새 행을 덮었다(2026-12-07).
- **검증 실패를 토스트로만 알리지 않는다.** 필드 아래의 인라인 메시지(§6 `invalid`)가 정본이고, 토스트는 화면 밖 필드를 알리는 요약이다.
- **복사 실패 토스트는 `copyOrWarn`**(`hooks/useClipboardCopy.ts`) 한 문장이다(`복사하지 못했습니다. 내용을 직접 선택해 복사하세요.`). 복사 성공은 토스트 없이 `CopyButton`의 아이콘과 버튼 안의 상태 줄(`role="status"`, `복사했습니다`)이 말한다. 예전 `useClipboardCopy` 훅은 지웠다.
- **나중에 다시 봐야 할 정보를 담지 않는다.** API Key, 설치 명령처럼 복사해 쓸 값은 사라지면 다시 볼 수 없으므로 다이얼로그나 결과 화면에 둔다. 복사 실패 토스트는 "직접 선택해 복사"를 안내하되 값 자체는 화면에 남아 있어야 한다.

---

## 8. 접근성

- **층을 닫은 뒤 포커스**는 연 버튼으로 돌아간다. 그 버튼이 사라졌으면 열려 있는 아래 층으로, 그것도 없으면 본문 스크롤 영역으로 간다(`restoreFocus`). 포커스가 `body`에 남지 않는다.
- **전역 포커스 링** `:focus-visible` 2px `focus` + 2px offset. 개별 컴포넌트에서 재정의 금지. 링은 누르거나 입력할 수 있는 것과 링크로 옮겨 간 제목에 그리고, 포커스를 잠시 맡기만 하는 구역(`tabIndex={-1}`인 패널·탭 내용·페이지 틀, `dialog`)에는 `index.css`의 전역 규칙이 그리지 않는다. 컨트롤 중 예외는 텍스트 필드 하나다: `focus` 경계 + `ring` 후광이 링을 대신한다(§6 필드 모양). 2026-11-13까지 primary였는데, 다크 배경에서 3.38~3.62로 3:1 하한에 붙어 있었고 `surface` 위에서는 2.51로 미달이었다. `focus`는 테마마다 `bg`·`bg-subtle`·`surface` 위 3:1 이상이다(가장 낮은 Latte 4.0, 라이트 5.3~5.7, 다크 6.9~7.4)
- **잘라 내는 컨테이너 안의 포커스 링에는 여백을 둔다** (2026-11-19). 링은 요소 바깥 4px(2px + offset 2px)에 그려지므로 `overflow`가 걸린 스크롤 영역이나 화면 가장자리에 붙은 항목은 링이 잘린다. 그 안쪽에 링이 들어갈 여백을 둔다: 사이드바 블록의 `px-3 py-4`, 모바일 하단 내비의 `px-1 pt-1`, 탭 줄의 `scroll-strip`(안쪽 4px + 같은 음수 마진, §3.9·§4.6). 자리를 바꾸지 않으려면 같은 값의 음수 마진으로 끌어당긴다
- **네이티브 컨트롤도 테마를 따른다** — 테마 블록마다 `color-scheme`을 선언한다(밝은 테마 `light`, 어두운 테마 `dark`). 선언이 없던 때는 다크 모드에서도 체크박스(`accent-accent`)의 빈 칸, 자동완성 배경, 기본 스크롤바가 라이트로 그려졌다
- **강제 색상 모드(Windows 고대비)** — 브라우저가 배경색을 지워 상태 점·게이지·체크 띠가 사라진다. `index.css`가 상태 채움 클래스(`bg-ok`·`bg-attn`·`bg-crit`·`bg-wait`·`bg-uptime-*`·`bg-maintenance`)에 `forced-color-adjust: none`을 걸어 색을 남긴다. 라벨 없는 점(§5.2)은 그 색이 유일한 시각 정보다. 조작(`button`, `a`, `[role=button]`, `[role=switch]`)은 이 목록에서 빼서(`:not(…)`) 주 버튼·토글이 시스템 버튼 색을 따른다. 게이지·사용률 막대처럼 `bg-accent`·`bg-chart-1`·`bg-fill-neutral`로 그리는 채움(조작 제외)도 `index.css` 한 곳이 `CanvasText`로 칠한다: 요소마다 `forced-colors:bg-[CanvasText]`를 달지 않는다. 트랙은 요소의 `forced-colors:outline`으로 남긴다. 새 채움 토큰을 만들면 이 목록에 더한다: 2026-12-07까지 선택자가 옛 이름(`bg-status-*-fill`)을 가리켜 아무것도 잡지 못했다. 로그 레벨·요청 상태 표지(`LEVEL_MARK`)는 이 목록 대신 표지가 직접 칠한다(§1.5): 오류·경고는 원래 색, info의 옅은 채움과 빗금은 `CanvasText`이고, 옅은 채움은 같은 35% 몸통에 원색 윗변이라 진한 채움(오류)·테두리(경고)와 모양으로 갈린다
- **문장 안의 링크는 밑줄을 긋는다** — 링크 글자색은 본문과 같다(§1.4). 밑줄이 없으면 링크와 주변 글자가 갈리지 않는다(WCAG 1.4.1). `link-underline`(쉴 때 `text-faint` 밑줄, hover·포커스에서 글자색)을 쓰고, hover 변화는 `(hover: hover)` 안에만 둔다(터치에서 진한 밑줄이 남았다). 표 셀 제목, 내비, 아이콘이 붙은 독립 링크처럼 자리가 링크임을 말하는 곳은 예외다. 푸터, 데모 도움말 링크(`DemoHelpLinks`), 로그인 화면의 `사용자와 역할 문서`처럼 글자만 있는 링크는 독립해 있어도 밑줄을 긋는다(아이콘이 붙었으면 글자에만). 새 탭으로 여는 링크는 링크 안에 `sr-only`로 `(새 탭에서 열림)`을 넣는다
- **Skip link** `MainLayout`의 `#main-content` 스킵 링크
- **아이콘 전용 버튼**은 `aria-label` 필수 — Lucide 아이콘은 `aria-hidden="true"`라 아이콘만으로는 스크린리더에 아무것도 읽히지 않는다. 공통 툴팁은 이름을 대체하지 않는다. `IconButton`은 `label`로 접근 가능한 이름과 힌트를 함께 제공한다. `<span className="sr-only">`로 라벨을 넣는 것도 동등하게 유효하다
- **색만으로 정보를 전달하지 않는다** (WCAG 1.4.1) — 상태 점은 §5.2, 4개 초과 차트 시리즈는 §1.6 참조
- **클릭되는 것은 키보드로도 되어야 한다** — `<div onClick>`은 탭으로 도달할 수 없다. 네이티브 `<button>`/`<a>`로 바꿀 수 없는 자리(카드 안에 버튼이 중첩)는 [`activatable()`](src/utils/a11y.ts). **`<tr>`·`<th>`에는 쓰지 말 것** — `role="button"`이 테이블 시맨틱을 덮어써 행·열 관계를 잃는다. 정렬 헤더는 `<th>` 안에 `<button>` + `aria-sort`다. 선택 가능한 행(패널을 여는 트레이스·API 요청 행 포함)은 §4.5 상세 행과 같다: 첫 칸의 `Button`(`data-row-link`, 패널을 열면 `aria-haspopup="dialog"`) + 행에 `tableRowLinkHandlers`. `<tr tabIndex>`를 두지 않는다(키보드로 닿아도 버튼으로 읽히지 않았다).
- **폼 컨트롤에는 접근 가능한 이름을 준다** — 라벨이 붙는 자리는 `<label htmlFor>`, 툴바 필터 셀렉트처럼 시각 라벨이 없는 자리는 `aria-label`. `Field`는 `htmlFor`를 줄 때만 `<label>`로 렌더한다(§6) — 자식이 버튼 그리드면 `<label>`이 첫 버튼을 눌러버리므로 `<span>` 캡션 + 그룹에 `role="group"`이 맞다.
- **렌더 중 부작용 금지** — 렌더 본문에서 `navigate()`를 부르거나 ref를 갱신하지 않는다. React가 렌더를 버릴 수 있어 커밋되지 않은 상태가 샌다. 리다이렉트는 `<Navigate>`, ref 갱신은 effect에서.
- **Toggle** `role="switch"` + `aria-checked`
- **`prefers-reduced-motion`**: `index.css`가 `*, *::before, *::after`의 animation·transition을 0.01ms로 줄이고 반복을 1회로 하며, `scroll-behavior`를 `auto`로 둔다. 토스트의 들어옴·나감과 `CopyButton`의 아이콘 전환도 여기에 걸린다. 펄스는 하나뿐이지만(§5.1) 그것도 멈춘다. 예외는 불러오는 중 회전(`animate-spin`) 하나다: 1초 주기로 계속 돈다. 멈추면 진행 중인지 알 수 없고, 제자리에서 도는 것이라 화면이 움직이지 않는다
- **대비** 작은 메타·placeholder도 일반 텍스트 기준 4.5:1을 만족해야 한다. `text-text-faint`가 놓일 수 있는 면과 값은 §1.3이 정본이다. 그 밖의 면에서는 `text-text` 또는 `text-text-muted`를 쓴다.

---

## 9. 금지 사항

사용자 피드백에서 확정된 규칙이다. 근거까지 함께 적는다.

1. **카드 좌측 상태 보더 금지** — warn/crit 3px 세로 컬러 라인. *"AI 생성 디자인 같다."* 상태는 배지·아이콘·텍스트 색으로만.
2. **danger zone 스타일 금지** — 붉은 카드 보더, 붉은 섹션 제목, 앰버 경고 박스. 파괴적 액션은 **중립 카드 + `<Button variant="destructive">`**(채움 없는 `text-crit-text`). `text-red-600` 같은 기본 팔레트 글자는 `pnpm lint`가 막는다. 주의문은 앰버 박스 대신 muted 본문.
3. **파스텔 틴트 박스 금지** — `bg-emerald-50` / `bg-amber-50` / `bg-red-50` 계열 공지 박스. `bg-surface-hover + border-border` + 상태색 아이콘 악센트로 대체. (배지·게이지 채움·hover·장애 행 채움(§4.5 서버 목록)은 데이터 시맨틱이라 예외)
4. **`dark:` 이중 작성 금지** (§1.1) — `text-slate-500 dark:text-text-muted-dark` → `text-text-muted`
5. **상태색 primitive 직접 사용 금지** — `text-emerald-600 dark:text-emerald-400` → `text-ok-text` (§1.4). 대비·색각 조정이 index.css 한 곳에서 끝나야 한다. 점·막대·보더처럼 글자가 아닌 표시는 채움 토큰 `bg-ok`·`bg-attn`·`bg-crit`·`bg-wait`(§1.4)이다 — 글자 토큰을 단색 채움에 쓰지 않는다(`pnpm lint`가 센다)
6. **`text-[Npx]` 임의값 금지** (§2.2) — 스케일 토큰만
7. **버튼 클래스 직접 작성 금지** — `<button className="px-4 py-2 bg-accent …">` → `<Button>` (§4.1). 높이·radius·굵기가 화면마다 어긋나는 것을 막는다. 아이콘만 있는 액션은 `IconButton`이다 — `text-slate-400 hover:text-accent` 문자열을 손으로 쓰지 않는다
7a. **버튼 색을 `className`으로 덮어쓰기 금지** (§4.1) — variant로 고른다. Tailwind 유틸리티 순서 때문에 override가 조용히 무시된다
8. **`window.confirm()`·`confirm()` 금지** → `ConfirmDialog`
9. **recharts `<Legend>` 금지** → 선 끝 이름표(`ChartAnnotations ends`) / `ChartStats`(기간 합계) / `ChartStatsLegend`(큰 메트릭 그래프)
10. **차트 시리즈 색 하드코딩 금지** → `SERIES`(`var(--chart-N)`)
11. **텍스트 위계에 4단째(더 옅은 등급) 추가 금지** — `text-faint`가 4.5:1 하한선이다 (§1.3)
12. **대상의 상태를 배지로 표시 금지** (§5.1) — 정상/장애/수집 상태는 `StatusLight`(모양 + 라벨). 배지는 표 컬럼의 고정 어휘 토큰 전용이다. 배지 안에서도 보더·배경·텍스트 색 3중 적용 금지 — 강조 수단은 택1. *"초등학생 디자인 같다."* `/20` 보더는 대비 1.33~1.64라 보이지도 않으면서 스티커 테두리 느낌만 남긴다
13. **분류 축을 칩으로 만들지 않기** (§5.3) — 출처·종류 라벨은 배경 없는 `type-caption text-text-muted`. 칩은 상태 전용이다. 중립 칩도 안 되는 이유는 §5.3 참조(`status-idle`과 `text-muted`가 같은 색)
14. **카드 안에 좌측 기준선 2개 금지** (§4.1) — 부제·본문은 아이콘 거터가 아니라 카드 패딩에 정렬한다

15. **기술 용어를 한글로 번역하지 않기** — 사용자는 개발자다. 업계에서 영어로 부르는 말은 영어 그대로 쓴다(2026-09-24, *"개발자가 쓰는 용어를 쓰라고"*). `API Key`(수집 키·API 키 ✗) · `Docker Collector`·`OpenTelemetry Collector`(수집기·Agent ✗ — [ADR 0005](../../docs/adr/0005-docker-environment-and-collector-product-terminology.md). 둘 중 하나를 가리킬 때는 늘 앞말을 붙인다. 맨 `Collector`는 둘을 함께 가리킬 때만 쓴다, §9.17) · `attribute`(속성 ✗) · `Span`(스팬 ✗) · `Endpoint`(엔드포인트 ✗) · `Webhook`·`Bot Token`(웹훅·봇 토큰 ✗) · `URL`/`Host`(대상 ✗). 라벨·제목의 첫 영어 단어는 대문자(`Bot Token`), 문장 안의 일반명사는 소문자(`exporter`). **반대로, 영어로 옮겨도 어색한 OTel 개념어는 하는 일을 한국어로 말한다** — 원어도 번역어도 사용자에게 낯설기 때문이다: signal → `데이터`·`데이터 유형`(`Signals` 라벨은 `수집 데이터`), API tracing → `API 요청 수집`(메뉴명 `API 요청`과 같은 말), trace context propagation → `앱 간 트레이스 연결`(대상은 `서비스`가 아니라 `앱`이다, §4.7), distributed tracing → `분산 트레이싱`, 헤더·바디 instrumentation 주입 → `상세 수집`(`상세 수집 설정`·`상세 수집 적용 결과`). `계측`·`추적`·`신호`는 쓰지 않는다. 이미 한국어로 굳은 음차(로그·메트릭·트레이스·업타임)와 일반어(응답 시간·임계값·환경 변수·대상 목록)는 그대로 둔다. 외부 서비스 화면의 문구를 인용할 때(Discord의 `새 웹후크`)는 그 화면의 표기를 따른다.

16. **대문자 라벨·넓은 자간·가운뎃점 연쇄·UI 문구의 줄표·마침표 셋 금지** (§2.5) — Hallmark sloplint가 AI 생성 티로 잡는 조판 습관이다(2026-10-27, [ADR 0009](../../docs/adr/0009-hallmark-label-and-punctuation-rules.md)). `transition-all`도 금지다 — 바뀌는 속성을 `transition-colors`처럼 이름으로 고른다

17. **연결 문구를 화면마다 만들지 않기** (2026-11-22, 연결 진입점 정리) — 연결과 추가의 버튼·제목·결과 문구는 [`features/connections/connectCopy.ts`](src/features/connections/connectCopy.ts)에서만 만든다. 화면마다 이어 붙이면 같은 동작이 `로그 추가`·`로그 연결`·`데이터 추가`로 갈리고 조사도 틀린다(`트레이스을`).
    - **연결**은 밖에서 데이터가 들어오게 만드는 일이다(로그, API 요청, 메트릭, 인프라). **추가**는 EveryUp 안에서 설정만으로 만드는 대상이다(서버, 업타임 모니터, 알림 규칙). **설치**는 호스트에서 명령을 처음 실행하는 일, **적용**은 수집 설정을 바꾼 뒤 명령을 다시 실행하는 일, **발급**은 키를 만드는 일이다. 설치·적용·발급은 시작 버튼의 동사로 쓰지 않는다. 예외는 서버 단위의 `Docker Collector 설치`(`DOCKER_INSTALL`, ADR 0012)다.
    - 시작 버튼 = 대화 상자 제목(`앱 연결`, `업타임 모니터 추가`). 키나 명령을 받는 대화 상자의 제출은 `연결`, 대상만 만드는 대화 상자의 제출은 `{대상} 추가`, Docker 기능 연결의 제출은 `적용 명령 받기`다. 결과 제목은 `{대상}을/를 연결할 준비가 되었습니다`(있는 앱에 더했으면 `{앱}에 {대상}을/를 연결했습니다`), 완료 버튼은 `{대상} 보기`이고 그 데이터가 보이는 자리로 간다. 앱 연결의 완료 버튼은 `앱 보기`다.
    - OTel traces의 연결 단위는 `API 요청`이다. 맨 `API`나 `API 트레이스`라고 쓰지 않는다. `트레이스`는 탭 이름으로만 쓴다(트레이스는 API 요청과 함께 들어온다).
    - Docker 수집 범위의 `uptime` 기능은 `컨테이너 상태`다. 업타임은 응답 확인(업타임 모니터)만 뜻한다([ADR 0006](../../docs/adr/0006-uptime-shows-response-checks-not-container-liveness.md)).
    - 키는 모두 `API Key`다. 어디에 쓰는 키인지는 옆 문장이 말한다(`Collector API Key` ✗).
    - **Docker Collector 설치는 서버에서 시작한다** (2026-11-22, ADR 0012): `서버 추가`의 `연결 방식`(`직접 연결`·`Docker Collector 설치`)에서 Docker를 고르면 서버를 만든 뒤 같은 패널 안의 설치 단계(설치 명령, 자동 연결 확인, `useDockerInstall`)로 이어진다. 서버 추가 패널과 설치 대화 상자는 같은 설치 본문(`DockerInstallBody`)을 쓴다. 새로 설치할 때는 둘 다 Collector가 연결된 뒤에만 설정 가이드를 보인다: 연결 전에는 설치 명령이 먼저다. 이미 있는 Collector의 다시 설치·적용 명령에서는 처음부터 보이되, 할 일이 명령 실행이라 **설치(적용) 명령이 연결 상태 바로 아래**이고 그 아래 접힌 가이드다(2026-12-18 데스크톱 점검: 가이드를 다 펼친 아래에서는 `복사`가 창 밖이었다). 가이드는 설정이 끝났으면 서버 개요처럼 단계를 접는다(`foldWhenSettled`, `데이터 수신 n/m` · `설정 단계 보기`). 대기 상자는 새 설치의 `Docker Collector 연결을 기다리는 중`과 구분해 `설치 명령 실행을 기다리는 중`(적용이면 `적용 명령 …`)과 `기존 수집은 계속됩니다. 5초마다 자동으로 확인합니다.`다(2026-12-18: 재설치에서 명령과 복사가 휴대폰 첫 화면 밖이었다). 설치 진행 표시(`SetupProgress`)의 단계 이름은 `수집 범위 · 설치 · 기능 확인 · 상세 수집`이다(창 제목이 Docker Collector라 `설치`로 쓴다. `Docker Collector 설치`만 두 줄로 꺾였다). 놓인 폭이 28rem(`@md`) 미만이면 지금 단계만 이름을 보이고 나머지는 원과 선이다(이름은 `sr-only`). 완료 단계는 ` 완료`를 낭독하고, 지금 단계의 원은 강제 색상에서 `CanvasText` 테두리다. 설치 단계의 상태 상자(연결됨·대기)는 한 문법이다: 테두리 없는 `rounded-md bg-surface-hover p-4`(§3.1 서브블록), 제목 `type-label`, 4px 아래 설명 `type-body text-text-muted`이고, 대기도 강조색 틴트가 아니라 중립 바탕이다. 상태 확인에 실패하면 토스트 없이 같은 `role="status"` 자리에 `연결 상태를 확인하지 못했습니다. 5초 뒤 자동으로 다시 확인합니다.`(`text-crit-text`)다. 확인 버튼은 바닥의 `연결 확인`(secondary) 하나다(5초마다 자동으로 확인한다). 일회용 연결 코드의 타이머 아이콘은 늘 `text-muted`이고, 만료되면 한 자리(`role="status"`)에 `HH:MM에 만료됐습니다. 새 코드 받기를 누르세요.`를 `attn-text`로 보인다: 할 일이 남은 만료라 확인 필요 색이다(§1.4). 버튼은 `RefreshCw`가 붙은 `새 코드 받기`(ghost sm)다. Docker Collector가 없는 서버는 개요의 `연결할 수 있는 기능` 끝(빈 상태에서는 버튼 줄 끝)에 `Docker Collector 설치`가 있다. 설치 창은 이름을 묻지 않고 그 서버에 설치한다(새 서버를 만들지 않는다, `POST /agents serverId`).
    - **서버당 인프라를 수집할 Collector는 하나다** (2026-11-22, ADR 0012, 소유자 결정 4): Docker Collector와 OpenTelemetry Collector가 같은 호스트를 함께 모으게 되는 모든 흐름이 경고만 하지 않고 하나를 고르게 한다(`InfraSourceChoice`, 백엔드 409 `INFRASTRUCTURE_SOURCE_REQUIRED`). 합치기, OpenTelemetry Collector 인프라가 있는 서버에 Docker Collector 설치(호스트 메트릭을 모으는 수집 범위일 때), 이 서버의 Docker Collector가 이미 모으는데 `인프라 연결`(Docker Collector 유지면 아무것도 만들지 않고 닫는다), OpenTelemetry Collector가 있는 서버의 Docker Collector에 인프라 더하기(`Docker Collector로 바꾸고 적용 명령 받기`, 그대로 두려면 닫는다). Docker Collector를 남기면 OpenTelemetry 리소스는 연결을 중지하고(기록은 남는다), OpenTelemetry Collector를 남기면 Docker 프로필에서 인프라를 뺀다. 출처를 고르는 세 흐름(합치기, Docker Collector 설치, `인프라 연결`) 모두 제출 버튼을 미리 끄지 않고 제출할 때 검사한다: 고르지 않았으면 `InfraSourceChoice` 묶음 위에 `role="alert"` 오류 문장을 보이고 첫 선택지로 포커스를 옮긴다.
    - **연결은 데이터가 보일 자리에서 시작한다**: 서버의 기능 탭(빈 상태의 연결 안내와 탭 줄의 버튼), 앱 페이지의 `연결 전` 탭, Docker Collector가 있는 서버 개요의 설정 가이드. 한 단계 위 화면(서버 개요, 앱 연결 줄)은 같은 대화 상자를 열기만 한다. 다른 곳에 새 시작점을 만들지 않는다. 빈 탭의 안내는 연결하면 그 탭에 무엇이 보이는지 말한다.
    - **앱 연결은 한 창의 두 단계다** (2026-12-26, `AppConnectDialog`): 첫 단계는 앱 이름, 연결 방법, 받을 데이터(셋 다 켜짐)만 묻는다. 이 서버에 같은 이름의 앱이 있으면(앞뒤 공백·대소문자 무시) 새로 만들지 않고 `이 서버에 이미 있는 앱입니다`와 그 앱의 링크, 꺼진 데이터를 켜는 버튼을 보인다. 둘째 단계는 접지 않고 번호 순서로 쌓는다. 언어마다 다른 단계와 문구는 `features/telemetry/appSetups.ts`의 배열 한 곳에 있고, 선택지를 더할 때 화면을 고치지 않는다.
    - **서비스나 PM2로 실행하는 앱은 명령 하나로 연결한다** (2026-12-27, `AppSetupSteps`): (코드) → 실행 방법 → 설치 명령 → 수신 확인이다. 실행 방법은 Linux가 `systemd 서비스`·`PM2`·`터미널`, Windows가 `Windows 서비스`·`IIS`·`PM2`·`터미널`이고 처음 값은 첫 서비스다. 그 언어로 되지 않는 방법은 보이지 않는다(`IIS`는 .NET만, `PM2`는 Node.js만). 서비스 이름(IIS는 `응용 프로그램 풀 이름`, PM2는 `PM2 앱 이름`)을 입력하기 전에는 명령 대신 `서비스 이름을 입력하면 설치 명령이 표시됩니다.`를 보이고, 앱을 재시작한다는 것은 명령 앞에 적는다. 여러 줄 셸 명령은 두지 않는다. `터미널`을 고르면 설치 → 환경 변수 → 실행 → 수신 확인이다. 이렇게 연결한 앱(`setup`이 언어)은 API Key를 재발급하면 같은 단계를 새 키로 다시 보이고, 데이터를 추가하면 서비스에는 `변경 명령` 하나를, 터미널에는 지울 환경 변수를 보인다.
    - **앱을 고치지 않는 선택지는 `자동 수집`과 `로그 파일 · 시스템 로그` 둘이다** (2026-12-27): 데이터를 앱이 아니라 서버의 Collector가 보낸다. 받을 수 있는 데이터(`appSetups.ts`의 `only`)만 첫 단계에 보이고, 하나뿐이면 `받을 데이터`를 묻지 않는다. 이름만으로 알 수 없는 조건이나 다른 선택지는 `연결 방법` 바로 아래 한 문단(`about`)으로 말한다: `자동 수집`은 대상(Linux의 systemd 서비스, 언어 무관), 앱을 수정하거나 재시작하지 않는다는 것, 필요한 메모리이고, `Go`는 코드를 수정하지 않으려면 `자동 수집`을 고르라는 안내다. 이 방법으로 연결한 앱은 API Key를 재발급할 때도 같은 단계를 새 키로 보이고, 빈 탭과 거절 이유도 환경 변수가 아니라 설치 명령을 말한다. 앱의 OpenTelemetry로만 받는 데이터(메트릭)를 더하면 환경 변수를 따로 안내한다.
    - **`자동 수집`**(`AppSetupSteps`): 연결할 서비스(서비스 이름만) → 설치 명령 → 수신 확인이다. systemd뿐이라 운영체제와 실행 방법을 묻지 않는다. 앱을 재시작하지 않는다는 것은 명령 앞에 적는다. 데이터를 더할 때는 `변경 명령` 하나이고, 포트와 서버의 조건은 화면이 묻거나 추측하지 않고 명령이 확인한다.
    - **`로그 파일 · 시스템 로그`** (2026-12-26, `ServerLogSteps`): 수집할 로그(운영체제, 로그 종류, 이름) → 설치 명령 → 수신 확인이고, 수집할 로그를 입력하기 전에는 명령 대신 `수집할 로그를 입력하면 설치 명령이 표시됩니다.`를 보인다. 파일이 있는지, 읽을 수 있는지, 인코딩이 맞는지는 화면이 추측하지 않고 명령이 서버에서 확인해 알려 준다.
    - **운영체제는 창에서 한 번만 고른다**(`Linux · macOS`/`Windows`): 실행 방법, 설치 명령, 환경 변수, 확인 명령이 함께 바뀐다. 명령마다 탭을 두지 않는다. Linux에서만 되는 `자동 수집`에는 없다.
    - **수신 확인은 오지 않는 이유를 말한다** (2026-12-26, `TelemetryReceiptStatus`): 데이터마다 한 줄이고, 아직 오지 않은 줄에는 언제 오는지, 받지 않은 줄에는 이유(제목)와 할 일을 보인다. 켜지 않은 데이터가 오면 그 줄에 켜는 버튼을 둔다(관리자만). 어느 앱인지 모르는 거절(키가 틀리거나 없음)은 아무 데이터도 오지 않았을 때만 보낸 곳의 주소와 함께 관리자에게 보인다. 2분이 지나도 아무것도 오지 않으면 확인할 것 세 가지와 확인 명령을 보인다. 서버에서 명령을 실행하는 연결(서비스로 실행하는 앱, `자동 수집`, `로그 파일 · 시스템 로그`, 인프라)은 앱의 설정 대신 명령이 끝까지 실행됐는지, 서비스가 실행 중인지, EveryUp 주소에 접속되는지만 묻는다. 앱 연결, 연결 추가, API Key 재발급, 앱 페이지의 빈 탭, 인프라 연결이 같은 것을 쓴다. 이유의 문구는 `rejectionCopy.ts`에만 있다.
    - **대상을 고르는 연결 대화 상자는 본문 첫 줄에 적용 범위를 접어 둔다** (`ApplyScope`, `APPLY_SCOPE`, 2026-12-18): 접힌 줄은 `적용 범위`(`type-label`)와 짧은 요약(`type-caption text-text-muted`, `이 앱만 · 앱 재시작 필요`, `이 앱만 · 변경 명령 1회 실행`, `이 모니터만 · 설치 없음`)이라 무엇에 적용되고 서버나 앱에서 할 일을 열지 않고 비교한다. 새 앱을 만드는 `앱 연결`에는 두지 않는다: 할 일은 둘째 단계가 순서대로 보인다. 문장(`detail`)과 흐름마다 덧붙는 안내(상세 수집의 민감 헤더 마스킹)는 펼침 안이다. 모양은 폼의 접힘 영역(`고급`, §6)과 같다. **설명 문장을 늘 보이게 두지 않는다**: 대화 상자 머리의 부제, 회색 안내 상자, 입력마다의 도움말이 13px·12px로 이어져 390px에서 입력 하나에 앞뒤 설명이 10줄을 넘었다. 늘 보이는 문장은 **결과가 달라지는 한 문장**뿐이고 `type-label`(13/500)로 제출 버튼 바로 앞에 둔다: 키를 발급하는 흐름의 `API Key는 한 번만 표시됩니다.`(`KEY_SHOWN_ONCE`), Docker Collector에 인프라를 더하면 OpenTelemetry Collector 연결을 중지한다는 문장. 대상은 머리의 제목 옆 메타(`Docker Collector 설치 · staging-empty`, `메트릭 연결 · agent`)이거나, 앱 페이지에서 연 직접 연결처럼 정해져 있으면 고를 수 없는 선택 상자 대신 `대상 앱 · checkout-api` 한 줄이다.
    - **인프라를 수집할 Collector 선택지는 이름이 결과다**(`InfraSourceChoice current`): 지금 출처를 알면 선택지는 `{출처} 유지`·`{출처}로 변경`이고 아래 설명(`type-body`)은 고르면 생기는 결과 한 문장이다(`OpenTelemetry Collector 연결을 중지합니다. 수집한 데이터는 그대로 남습니다.`). 지금 출처가 없는 합치기는 Collector 이름 그대로다.
    - 앱 연결·인프라 대화 상자는 Docker Collector로 연결하라고 안내한다. 이 서버에 Docker Collector가 있으면 앱 연결의 첫 줄이 `컨테이너로 실행하는 앱은 상세 수집 설정에서 연결하세요.`와 그 창을 여는 `상세 수집 설정` 버튼이고, 인프라는 설정 가이드에서 더하라고 한다(`DockerHostNote`). 이름이 같은 다른 서버에 있으면 그 서버로 가는 링크와 함께 두 서버를 합치라고 한다. 둘 다 아니면(목록을 불러오지 못했어도) 아무것도 보이지 않는다: 가정형 일반 안내는 두지 않는다. 인프라 안내는 경로를 말로 설명하지 않고 `설정 가이드` 링크를 단다(Collector가 이미 호스트 메트릭을 모으면 안내하지 않고, 출처 선택은 대화 상자가 한다).
    - Docker Collector의 상태는 `environmentState` 하나로 정한다(Collector가 한 번도 보고하지 않았으면 `설치 대기`, 그 뒤는 `수집 중`·`수신 끊김`. 코드의 키는 `delayed`다). 머리말과 개요의 원인은 `Docker Collector 수신 끊김`, 설정 가이드의 단계 배지는 `수신 끊김`이다. 목록·머리말·설정 가이드가 같은 말을 한다.
    - **설정 가이드의 모양**: 단계는 상자에 담지 않고 열로 쌓는다(§3.1). 단계 원은 진행 표시와 같은 20px이다: 완료는 `bg-ok` 채움 + 체크, 확인 필요는 `attn` 테두리 + `!`, 대기·미선택은 `border-strong` 중립 테두리(강조색이 아니다). 상태 배지는 틴트 없이 글자색만 쓴다(완료 `ok-text`, 확인 필요 `attn-text`, 그 밖 `text-muted`). 진행 수 `필수 n/m`은 상자 없이 제목 옆 `type-caption`이고 기준선에 맞추며, 다 되면 `ok-text`다. 제목 단계는 서버 개요에서 h2 → 단계 h3, 패널·대화 상자에서 h3 → h4다. 기능을 못 쓰는 사유에는 할 일을 붙이고, 고칠 수 없는 사유는 무엇이 계속 되는지 말한다(`나머지 수집은 계속됩니다`). 필수 단계의 판정은 `features/services/setupGuide.ts` 하나이고, 설치 진행 표시의 `기능 확인`도 같은 판정을 쓴다. 기능 보고(`capabilities`)가 아직 없어도 그 데이터가 들어오고 있으면 그 단계는 완료다(2026-12-18: 수신 확인은 모두 `수집 중`인데 단계는 `확인 중`이라 가이드가 접히지 않았다). 설치 전의 `설치 명령 보기`는 서버 머리말 하나이고, 가이드 1단계의 버튼은 설치 뒤의 `다시 설치`뿐이다. 읽기 전용 계정에게는 버튼 없이 단계와 상태만 보인다(§4.11).
    - **수집 범위가 비면**: 사용자 지정 수집 범위에서 켠 기능이 없어도 제출 버튼을 끄지 않는다. 제출하면 토글 묶음 아래에 오류 문장 `수집할 기능을 하나 이상 켜세요`(`type-body text-crit-text`, `role="alert"`, 묶음의 `aria-describedby`)를 보이고 첫 스위치로 포커스를 옮긴다. 서버 추가 패널과 설치 대화 상자가 같다.
    - 직접 연결로 만든 대상은 `앱`, Docker Collector가 발견한 대상은 `서비스`다. 둘을 함께 가리킬 때는 `대상`이다.

18. **표시 없는 스크롤바 금지** (2026-11-29, §3.9) — 표의 고정 최소 폭(`min-w-[1180px]`) + 가로 스크롤, `overflow-x-auto`만 준 탭 줄, 본문 안의 고정 높이 스크롤 영역. 표는 열 역할·우선순위(§4.5), 탭 줄은 `scroll-strip`, 넓은 기계 문자열만 `data-scroll-x`. `pnpm lint`와 e2e `no-overflow.spec.ts`가 잡는다.

19. **같은 줄에서 어긋난 카드·플롯, 이름 없는 말줄임, 글자 단위로 쪼개진 낱말 금지** (2026-12-20 소유자 결정, §4.2) — e2e `no-overflow.spec.ts`가 넘침을 잰 같은 화면을 1440px로 넓혀 잰다(화면을 다시 열지 않는다). grid·flex-wrap 안에서 top이 같은 `data-layout-card`끼리 높이가 1px을 넘게 다르거나 상자가 겹치면, 그 카드들의 첫 `data-plot`의 top·높이가 1px을 넘게 다르면, 말줄임으로 실제 잘린 글자에 `title`·힌트(`Tooltip overflow`가 다는 `data-hint`)·링크/버튼 이름이 없으면, 4자 이상 글자가 글자 수/3보다 많은 줄로 쪼개지거나 폭이 1.5em보다 좁으면 실패한다. hover 때만 보이는 차트 값 상자는 앱 메트릭 탭의 시리즈 여럿인 차트 하나에서 한 번 잰다. 나란히 놓이는 공용 카드·타일에는 `data-layout-card`를 단다.
20. **생성되지 않는 Tailwind 클래스와 서로 덮어쓰는 클래스 쌍 금지** (2026-12-20) — `pnpm lint`의 `eslint-plugin-better-tailwindcss`(`no-unknown-classes`, `no-conflicting-classes`)가 `className`·`clsx`와 `*Class`·`*_CLASS` 상수의 클래스를 `src/index.css` 기준으로 본다. 없는 토큰(`text-text-secondary`)과 같은 속성을 두 번 정하는 쌍(`outline outline-1`)을 막는다. `index.css`가 손으로 쓴 클래스(`modal-body` 등)는 `eslint.config.js`의 예외 목록에 있다.

21. **유리 효과·색 번짐 금지** (2026-12-22, §1.8) — `backdrop-filter`, 반투명 면, 유채색 그림자, 색 테두리 빛. 예외는 주인공 차트의 주인공 선 번짐 하나다(§4.2).
22. **선택을 강조색으로 표시하기 금지** (2026-12-22, §1.4) — 사이드바 현재 위치, 세그먼트, 필터 칩, 고르는 카드, 탭 밑줄. 선택은 `SELECTED_CELL`이나 `text` 밑줄이다. 강조색은 주 버튼·켜진 토글·포커스 링·차트의 첫 선 네 자리다. 설치 단계의 현재 단계 원도 `SELECTED_CELL`이다(2026-12-22, §1.4에 따름. 그전 `bg-accent`).
23. **카드 안 카드, 표를 카드로 감싸기 금지** (2026-12-22, §3.1) — 카드 안의 묶음은 선과 간격으로 나눈다. 표·목록은 바탕 위에 선으로 선다.
24. **`rounded-2xl`과 크기 이름 그림자(`shadow-sm`·`shadow-md`·`shadow-lg`) 금지** (2026-12-22, §3.2·§3.5) — 반경은 `rounded-card`(16)·`rounded-control`(10)과 §3.2 표의 값, 그림자는 `shadow-card`·`shadow-raised`·`shadow-float`만 쓴다.
25. **`font-bold`(700) 금지** (2026-12-22, §2.4, 진단 D3) — 굵기는 400·500·600 세 단계다.
26. **수치 카드 안에 그림 넣기 금지** (2026-12-22, §2.2, 진단 F3) — 막대·스파크라인을 두지 않는다. 예외는 업타임 띠와 서버 개요 지표 카드의 6시간 선(§4.7)뿐이다.

21~26은 `pnpm lint`(`scripts/check-design-rules.mjs`)가 0건으로 막는다(2026-12-22). 23과 26은 한 파일 안의 JSX 중첩만 본다: 다른 파일의 컴포넌트가 카드 안에서 또 카드를 그리는 것은 화면으로 확인한다. 22는 상태 변형(`aria-pressed:border-accent`)과 `selected ? '…'` 꼴의 조건식을 본다.

1~3, 12~13, 21~23은 같은 취향의 계열이다: **색은 데이터와 액션에만, 컨테이너는 중립.**

---

## 10. 알려진 부채

`pnpm lint`(`scripts/check-design-rules.mjs`)가 금지 규칙을 0건으로, 부채 규칙을 래칫(현재 건수가 상한)으로 센다. 해결한 항목의 기록은 git 이력에 있다(2026-11-29 G안 재작성 전의 이 절).

- **Linear 개정 구현** (2026-12-22): 이 문서는 개정했지만 코드는 아직 옛 모양이다. 구현 순서는 ① `tokens.css` 파생 토큰(§1.8 표)과 `index.css` 유틸리티(`bg-card`·`bg-raised`·`bg-float`·`bg-sunken`, `rounded-card`·`rounded-control`, `shadow-card`·`shadow-raised`·`shadow-float`, `hover-fill`) + `check-theme-contrast.mjs`에 새 면 추가 → ② `SELECTED_CELL`·`Button secondary`·`SegmentedControl`·`Tabs`·`FilterChips`·`choiceClass` → ③ `StatCard`·`ChartCard`·장애 배너·`HistorySummary` → ④ 사이드바(서버 상태 묶음 공용 훅, 서버 수)·`AppHeader` → ⑤ 차트 주인공·중립 단계(`chartTheme`, 선 속성, 번짐 필터) → ⑥ 표 행 44px(`ResourceTable`, `cell`, `ListRow`) → ⑦ 개요 재배치(§4.8, 개요 PR에서 완료) → ⑧ 나머지 화면(§4.14) → ⑨ `pnpm lint` 규칙(§9-21~26)이다. 단계마다 8개 테마 캡처와 `pnpm lint`를 함께 본다. ①~③은 #372, ⑤·⑥은 공용 2 PR에서 들어갔다. ⑤의 화면 적용은 요청 추이·업타임 응답 시간·인프라 2×2까지이고, 메트릭 격자의 중립 단계와 개요 주인공 차트는 ⑦·⑧에서 `tierLine`으로 옮긴다.
- **차트 패널 크기**: G안 시안의 차트는 축을 줄인 120px 패널이지만 지금은 모든 차트가 `ChartCard`(220px, 요약·범례 포함)다. 차트를 가볍게 바꿀 때 한꺼번에 바꾼다(§4.2).
- **서버 단위 조작**: 시안의 `테스트 알림`·`장애 기록`·`일시 중지`(서버), `재시작`·`중지`(컨테이너)는 기능이 없어 두지 않았다.
- **docs 스크린샷은 손으로 따라간다**: 대표 수치·지표 띠·목록 열처럼 docs 이미지에 크게 찍히는 결정을 바꾸는 PR은 같은 PR에서 `pnpm screenshot`을 돌리고 `docs/`의 본문·대체 텍스트를 고친다(2026-12-20: 90일 대표 업타임 결정 뒤에도 docs가 24시간을 대표로 보였다). 이를 잡는 검사는 없다.
- **서버 단위 조작의 대안**: 서버를 잠시 쉬게 하는 일은 `점검 시간`(§4.9)이, 장애를 맡는 일은 업타임 모니터의 `확인 처리`(§4.13)이 대신한다.
- **차트 팔레트와 상태색**: `chart-2`·`chart-3`이 여러 테마에서 `ok`·`attn`과 같은 값이다(§1.6). 지금은 상태 뜻이 없는 시리즈(송신)만 `chart-5`로 옮겼고 다중 시리즈 순환에서 `crit`을 뺐다. 팔레트를 떼어 내는 일은 따로 승인받는다.
- **`accent-text` 이름**: 뜻은 "강조 채움 위 글자"인데 상태색의 `*-text`(글자 토큰)와 이름 모양이 같다. `on-accent`로 바꾸는 일은 전체 이전이 필요해 미뤘다.
- **빈 결과 문장의 따옴표**: 검색어를 감싸는 따옴표가 화면마다 다르다(업타임 `‘…’`, 서버 목록 `검색어 '…'`, 로그 `'…'`). 하나로 정하지 않았다.
- **세로 스크롤 표시 검사**: `pnpm lint`는 `overflow-auto`·`overflow-x-auto`만 보고, 본문 화면 코드의 `overflow-y-auto`에 `data-scroll-y`가 없는 것은 잡지 못한다(§3.9). 본문 안의 중첩 세로 스크롤이 이 틈으로 들어왔다.
- **768~1023px 구간**: 뷰 분기(`md`)와 셸 전환(`lg`)의 경계가 달라 이 폭에서는 알림이 데스크톱 표이면서 내비는 하단바다(§3.8). 의도로 정한 것이 아니다.
- **`SegmentedControl`의 역할**: 하나만 고르는 컨트롤이지만 `role="group"` + `aria-pressed` 버튼이다(§4.1). `radiogroup`으로 바꾸면 화살표 키 계약과 e2e(`getByRole('button', { pressed })`)가 함께 바뀌어 따로 한다.

### 10.1 문서의 시각 규칙

본문은 Pretendard, 코드와 명령은 Geist Mono를 쓴다. 표는 행 사이의 얇은 선으로 나누고, 코드 블록과 홈 설치 명령은 같은 중립 배경을 쓴다. 사이드바의 현재 항목은 옅은 파랑과 1px 안쪽 테두리로 표시한다. h2 아래에 문단이 다섯 개를 넘으면 주제별 h3를 두고, 단계가 가리키는 화면 부분만 해당 단계 아래에 넣는다.
