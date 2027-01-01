import { execSync } from 'node:child_process'
import { defineConfig } from 'vitepress'
import { glueDeep } from './theme/glue'

const GH = 'https://github.com/ai-turn/everyup'
// 데모는 같은 Pages 사이트의 /demo/에 따로 배포된다. 같은 origin이라 절대 URL이어도 문서 라우터가 가로챌 수 있다.
// 메뉴·히어로 버튼은 VitePress가 외부 링크에 target="_blank"를 붙여 라우터를 건너뛴다. 직접 쓰는 <a>에도 target이 필요하다.
const DEMO = 'https://ai-turn.github.io/everyup/demo/'
const SITE = 'https://ai-turn.github.io/everyup/'
// 상단 메뉴 끝의 버전 = 빌드한 커밋에서 가장 가까운 태그라 손으로 고칠 일이 없다. 배포 워크플로는 전체 이력(fetch-depth: 0)을 받는다.
// 태그가 없는 얕은 checkout(CI의 docs 빌드)에서는 버전 없이 릴리스 목록 링크만 둔다. 작게 보이는 스타일은 custom.css.
let VERSION = ''
try {
  VERSION = execSync('git describe --tags --abbrev=0', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
} catch {}
const RELEASES = `${GH}/releases`
const versionNav = (all: string) =>
  VERSION ? { text: VERSION, link: `${RELEASES}/tag/${VERSION}`, noIcon: true } : { text: all, link: RELEASES, noIcon: true }
const LICENSE = `${GH}/blob/main/LICENSE`
// 홈 등 사이드바 없는 페이지의 푸터 한 줄. message는 HTML 그대로 들어가 base를 붙이지 않으므로 가이드 경로에 /everyup/을 직접 쓴다.
// 변경 내역은 릴리스 목록이다(docs/CHANGELOG.md는 사이트에 올리지 않는다).
// 항목 사이는 가운뎃점이 아니라 간격이다(custom.css .VPFooter .message): 한 줄에 띄어 쓴 가운뎃점은 하나까지다(DESIGN.md).
const footer = (guide: string, guideText: string, changes: string, issues: string, license: string) =>
  [`<a href="${guide}">${guideText}</a>`, `<a href="${RELEASES}">${changes}</a>`, `<a href="${GH}/issues">${issues}</a>`, `<a href="${LICENSE}">${license}</a>`, '<span>©&nbsp;2026&nbsp;ai-turn</span>'].join('')

export default defineConfig({
  base: '/everyup/',
  title: 'EveryUp',
  cleanUrls: true,
  // 페이지마다 마지막 수정일(git 커밋 시각)을 보여준다. 배포 워크플로가 전체 이력을 받아야 정확하다.
  lastUpdated: true,
  // docs/에는 사이트에 올리지 않는 내부 문서도 함께 있다.
  srcExclude: ['adr/**', 'agents/**', 'CHANGELOG.md', 'monitoring-capability-release-gate.md'],
  // 기본 github-light/dark는 빨강·초록·주석이 4.5:1 미만이다. *-default 팔레트는 두 테마 모두 AA를 넘는다.
  markdown: {
    theme: { light: 'github-light-default', dark: 'github-dark-default' },
    // 본문 스크린샷은 대부분 화면 아래쪽에 있다. width/height는 마크다운 속성({width=… height=…})으로 준다.
    image: { lazyLoading: true },
    // 코드 복사 버튼의 title과 제목 앵커의 aria-label은 VitePress가 영어로 고정해 렌더한다. 한국어 페이지만 바꾼다.
    // ponytail: 렌더 결과의 문자열 치환이라 VitePress가 문구를 바꾸면 영어로 돌아간다(깨지지는 않음). 업그레이드 때 확인할 것.
    config(md) {
      const render = md.render.bind(md)
      md.render = (src, env) => {
        const html = render(src, env)
        // 제목 뒤의 사용자 지정 앵커({#notes})가 앵커 이름에 그대로 들어가 "참고 {#notes}"로 읽혔다
        const named = html.replace(/(aria-label="Permalink to &quot;.*?)\s*\{#[^}]*\}(&quot;")/g, '$1$2')
        if (env?.relativePath?.startsWith('en/')) return named
        return named
          .replaceAll('title="Copy Code"', 'title="코드 복사"')
          .replace(/aria-label="Permalink to &quot;(.*?)&quot;"/g, 'aria-label="&quot;$1&quot; 섹션 링크"')
      }
    },
  },
  sitemap: { hostname: SITE },
  // 홈 frontmatter의 문구에서 가운뎃점이 줄 맨 앞에 오지 않게 한다 (theme/glue.ts)
  transformPageData(pageData) {
    const fm = pageData.frontmatter
    if (fm.layout !== 'home') return
    for (const key of ['hero', 'news', 'cards'] as const) if (fm[key]) fm[key] = glueDeep(fm[key])
  },
  // 링크 미리보기와 검색엔진용: 페이지별 og 태그, ko/en 짝 페이지(hreflang). 두 언어의 페이지 구성은 1:1이다.
  transformHead({ pageData, title, description }) {
    const path = pageData.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
    const isEn = path.startsWith('en/')
    const ko = path.replace(/^en\//, '')
    return [
      ['link', { rel: 'canonical', href: SITE + path }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: SITE + path }],
      ['meta', { property: 'og:locale', content: isEn ? 'en_US' : 'ko_KR' }],
      // 1200×630 카드, 언어별 (web/frontend/scripts/capture-screenshots.mjs가 만든다). 링크 미리보기는 절대 URL만 받는다
      ['meta', { property: 'og:image', content: `${SITE}images/og-${isEn ? 'en' : 'ko'}.png` }],
      ['meta', { property: 'og:image:width', content: '1200' }],
      ['meta', { property: 'og:image:height', content: '630' }],
      ['link', { rel: 'alternate', hreflang: 'ko', href: SITE + ko }],
      ['link', { rel: 'alternate', hreflang: 'en', href: SITE + 'en/' + ko }],
      ['link', { rel: 'alternate', hreflang: 'x-default', href: SITE + ko }],
    ]
  },
  head: [
    ['link', { rel: 'icon', href: '/everyup/images/logo.webp' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    // 모바일 브라우저 주소창 색 = 페이지 바탕(custom.css --vp-c-bg). 사이트의 테마 전환을 따르도록 theme/index.ts가 바꾼다
    ['meta', { name: 'theme-color', content: '#ffffff' }],
    // 한국어는 어절 단위로 줄바꿈 ("모니터/링" 방지). 영어 문서도 한국어 화면 이름을 함께 적으므로 두 언어 모두에 건다
    ['style', {}, 'html { word-break: keep-all; }'],
  ],

  themeConfig: {
    logo: '/images/logo-mark.webp',
    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: '검색', buttonAriaLabel: '검색' },
              modal: {
                noResultsText: '결과가 없습니다',
                resetButtonTitle: '지우기',
                backButtonTitle: '검색 닫기',
                displayDetails: '상세 목록 표시',
                footer: {
                  selectText: '선택',
                  selectKeyAriaLabel: 'Enter 키',
                  navigateText: '이동',
                  navigateUpKeyAriaLabel: '위쪽 화살표',
                  navigateDownKeyAriaLabel: '아래쪽 화살표',
                  closeText: '닫기',
                  closeKeyAriaLabel: 'Esc 키',
                },
              },
            },
          },
        },
      },
    },
  },

  locales: {
    root: {
      label: '한국어',
      lang: 'ko',
      description: '업타임·로그·API 응답 시간·서버 자원을 한 화면에서 보고, 설정한 규칙에 따라 알림을 받는 팀용 셀프호스팅 모니터링 도구입니다.',
      themeConfig: {
        nav: [
          // activeMatch: 가이드·레퍼런스의 어느 쪽에서든 상단 메뉴가 현재 위치를 표시한다(기본은 링크한 첫 쪽에서만)
          { text: '가이드', link: '/guide/introduction', activeMatch: '^/guide/' },
          { text: '레퍼런스', link: '/reference/web', activeMatch: '^/reference/' },
          { text: '데모', link: DEMO },
          versionNav('릴리스'),
        ],
        sidebar: [
          {
            text: '시작하기',
            items: [
              { text: '소개', link: '/guide/introduction' },
              { text: '빠른 시작', link: '/guide/quickstart' },
              { text: '처음 연결하기 전에 정할 것', link: '/guide/before-connecting' },
              { text: '모니터링 설정', link: '/guide/monitoring-setup' },
            ],
          },
          {
            text: '모니터링',
            items: [
              { text: '업타임 모니터', link: '/guide/uptime-monitors' },
              { text: 'API 요청 자동 수집', link: '/guide/ebpf-observer' },
              { text: '헤더·바디 상세 수집', link: '/guide/otel-instrumentation' },
              { text: 'DB', link: '/guide/databases' },
              { text: '알림', link: '/guide/notifications' },
              { text: '점검 시간', link: '/guide/maintenance-windows' },
              { text: '버전', link: '/guide/versions' },
            ],
          },
          {
            text: '팀 관리',
            items: [
              { text: '사용자와 역할', link: '/guide/users-roles' },
              { text: 'API 토큰', link: '/guide/api-tokens' },
              { text: '감사 로그', link: '/guide/audit-log' },
            ],
          },
          {
            text: '운영',
            items: [
              { text: '업그레이드·제거', link: '/guide/upgrade-uninstall' },
              { text: '리버스 프록시', link: '/guide/reverse-proxy' },
              { text: '백업·복원', link: '/guide/backup-restore' },
              { text: '문제 해결', link: '/guide/troubleshooting' },
            ],
          },
          {
            text: '레퍼런스',
            items: [
              { text: 'Web 설정', link: '/reference/web' },
              { text: 'Docker Collector 설정', link: '/reference/collector' },
              { text: 'Docker socket proxy (영문)', link: `${GH}/blob/main/agent/docs/docker-socket-proxy.md` },
              { text: 'Docker Collector 동작 방식 (영문)', link: `${GH}/tree/main/agent/docs` },
            ],
          },
        ],
        editLink: { pattern: `${GH}/edit/main/docs/:path`, text: 'GitHub에서 이 페이지 편집' },
        outline: { label: '이 페이지에서', level: [2, 3] },
        docFooter: { prev: '이전', next: '다음' },
        darkModeSwitchLabel: '테마',
        // 스위치(role=switch)의 이름은 상태와 함께 바뀌면 안 된다: "다크 테마, 켜짐/꺼짐"으로 읽힌다
        darkModeSwitchTitle: '다크 테마',
        lightModeSwitchTitle: '다크 테마',
        skipToContentLabel: '본문으로 건너뛰기',
        // 기본 형식은 '26. 10. 4. 오후 8:09'처럼 연도가 두 자리라 모호하다. forceLocale: 없으면 문서 언어가 아니라 브라우저 언어로 쓴다
        lastUpdated: { text: '마지막 수정', formatOptions: { dateStyle: 'long', forceLocale: true } },
        // 아이콘 링크의 이름. 기본값은 영어 'github'
        socialLinks: [{ icon: 'github', link: GH, ariaLabel: 'GitHub 저장소' }],
        sidebarMenuLabel: '메뉴',
        returnToTopLabel: '맨 위로',
        langMenuLabel: '언어',
        notFound: { title: '페이지를 찾을 수 없습니다', quote: '', linkText: '홈으로', linkLabel: '홈으로' },
        // 사이드바가 없는 페이지(홈)에만 보인다
        footer: { message: footer('/everyup/guide/introduction', '가이드', '변경 내역', 'GitHub 이슈', 'MIT 라이선스') },
      },
    },
    en: {
      label: 'English',
      lang: 'en',
      link: '/en/',
      description: 'Self-hosted monitoring for uptime, logs, API response times, and server resources, with alerts based on the rules you configure',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/en/guide/introduction', activeMatch: '^/en/guide/' },
          { text: 'Reference', link: '/en/reference/web', activeMatch: '^/en/reference/' },
          { text: 'Demo', link: DEMO },
          versionNav('Releases'),
        ],
        sidebar: [
          {
            text: 'Getting started',
            items: [
              { text: 'Introduction', link: '/en/guide/introduction' },
              { text: 'Quick Start', link: '/en/guide/quickstart' },
              { text: 'Decide before you connect servers', link: '/en/guide/before-connecting' },
              { text: 'Monitoring setup', link: '/en/guide/monitoring-setup' },
            ],
          },
          {
            text: 'Monitoring',
            items: [
              { text: 'Uptime monitors', link: '/en/guide/uptime-monitors' },
              { text: 'Automatic eBPF Observer', link: '/en/guide/ebpf-observer' },
              { text: 'Header & body capture', link: '/en/guide/otel-instrumentation' },
              { text: 'Databases', link: '/en/guide/databases' },
              { text: 'Notifications', link: '/en/guide/notifications' },
              { text: 'Maintenance windows', link: '/en/guide/maintenance-windows' },
              { text: 'Versions', link: '/en/guide/versions' },
            ],
          },
          {
            text: 'Team management',
            items: [
              { text: 'Users and roles', link: '/en/guide/users-roles' },
              { text: 'API tokens', link: '/en/guide/api-tokens' },
              { text: 'Audit log', link: '/en/guide/audit-log' },
            ],
          },
          {
            text: 'Operations',
            items: [
              { text: 'Upgrade and uninstall', link: '/en/guide/upgrade-uninstall' },
              { text: 'Reverse proxy', link: '/en/guide/reverse-proxy' },
              { text: 'Backup and restore', link: '/en/guide/backup-restore' },
              { text: 'Troubleshooting', link: '/en/guide/troubleshooting' },
            ],
          },
          {
            text: 'Reference',
            items: [
              { text: 'Web configuration', link: '/en/reference/web' },
              { text: 'Docker Collector configuration', link: '/en/reference/collector' },
              { text: 'Docker socket proxy', link: `${GH}/blob/main/agent/docs/docker-socket-proxy.md` },
              { text: 'How the Collector works', link: `${GH}/tree/main/agent/docs` },
            ],
          },
        ],
        editLink: { pattern: `${GH}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
        outline: { level: [2, 3] },
        darkModeSwitchTitle: 'Dark theme',
        lightModeSwitchTitle: 'Dark theme',
        lastUpdated: { formatOptions: { dateStyle: 'long', forceLocale: true } },
        socialLinks: [{ icon: 'github', link: GH, ariaLabel: 'GitHub repository' }],
        footer: { message: footer('/everyup/en/guide/introduction', 'Guide', 'Changelog', 'GitHub Issues', 'MIT License') },
      },
    },
  },
})
