import { h, onMounted, watch } from 'vue'
import { useData } from 'vitepress'
import { setupA11y } from './a11y'
// 본문 폰트는 아래에서 싣는 Pretendard만 쓴다. 기본 테마의 Inter는 받기만 하고 화면에 쓰이지 않았다.
import DefaultTheme from 'vitepress/theme-without-fonts'
// 공개 API가 아니라 내부 컴포넌트다(vitepress가 ./dist/*를 export). 버전을 올릴 때 경로를 확인할 것.
import VPNavBarMenu from 'vitepress/dist/client/theme-default/components/VPNavBarMenu.vue'
import HomeCarousel from './HomeCarousel.vue'
import HomeClosing from './HomeClosing.vue'
import HomeFaq from './HomeFaq.vue'
import HomeFeatures from './HomeFeatures.vue'
import HomeInstall from './HomeInstall.vue'
import HomeNews from './HomeNews.vue'
import Topology from './Topology.vue'
// 코드 글꼴(custom.css의 --vp-font-family-mono). 제품과 같은 패키지이고, unicode-range라 화면에 있는 글자의 subset만 받는다.
import '@fontsource-variable/jetbrains-mono'
// 본문 글꼴(--vp-font-family-base). 제품과 같은 Pretendard 동적 서브셋: 화면에 나온 글자가 든 조각만 받는다.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './custom.css'

function openHashTarget() {
  const el = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)))
  if (el instanceof HTMLDetailsElement) el.open = true
}

export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      // 상단 바: 기본 DOM 순서는 검색 → 메뉴라서, 메뉴를 왼쪽에 보여 주면 키보드 순서가 화면과 어긋난다.
      // 메뉴를 검색 앞에 다시 그리고 원래 메뉴는 custom.css에서 숨긴다.
      'nav-bar-content-before': () => h(VPNavBarMenu, { class: 'menu-lead' }),
      // 홈: 히어로 바로 아래에 제품 화면 캐러셀, 기능 카드 아래에 구성도와 마무리 섹션 (기본 레이아웃에는 이 자리가 없다)
      // 홈 구성도는 섹션 제목과 한 줄 설명만 두고, 아래 설명문(caption)은 뺀다: 핵심 사실(인바운드 포트 불필요)은 히어로 부제가 말한다
      // 히어로 버튼 바로 아래에 설치 명령 한 줄
      // 히어로 제목 위의 릴리스 소식 한 줄 (frontmatter news)
      'home-hero-info-before': () => h(HomeNews),
      'home-hero-actions-after': () => h(HomeInstall),
      'home-hero-after': () => h(HomeCarousel),
      // 기능 카드는 frontmatter cards를 HomeFeatures가 그린다: 기본 features 카드는 카드 전체가 링크라 제목에 화면 전환 버튼을 넣을 수 없다
      // 홈 섹션은 모두 .home-section(custom.css의 홈 레이아웃 체계)으로 폭·여백·간격을 맞춘다
      'home-features-before': () => h(HomeFeatures),
      'home-features-after': () => [
        h('div', { class: 'home-section home-topology' }, [h(Topology, { noCaption: true, heading: true })]),
        h(HomeFaq),
        h(HomeClosing),
      ],
    }),
  // 소개 페이지 마크다운에서 <Topology />로 쓴다
  enhanceApp({ app, router }) {
    app.component('Topology', Topology)
    if (typeof window === 'undefined') return
    // 선택 설정처럼 접어 둔 펼침(details)을 가리키는 링크(#public-url)로 오면 그 펼침을 연다
    window.addEventListener('hashchange', openHashTarget)
    const after = router.onAfterRouteChange
    router.onAfterRouteChange = async (to) => {
      await after?.(to)
      openHashTarget()
    }
    // 감속 모드: 라우터·목차의 window.scrollTo({ behavior: 'smooth' })는 CSS의 scroll-behavior 재설정을 따르지 않는다
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const scrollTo = window.scrollTo.bind(window) as (...a: unknown[]) => void
    window.scrollTo = ((...a: unknown[]) => {
      if (reduce.matches && a[0] && typeof a[0] === 'object') a[0] = { ...a[0], behavior: 'auto' }
      scrollTo(...a)
    }) as typeof window.scrollTo
  },
  setup() {
    const { isDark } = useData()
    onMounted(() => {
      setupA11y()
      openHashTarget()
      // 주소창 색은 OS 설정이 아니라 사이트의 테마 전환을 따른다(config.mts의 theme-color는 첫 그림용)
      watch(isDark, (dark) => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0a0b' : '#ffffff'), { immediate: true })
    })
  },
}
