<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useData, withBase } from 'vitepress'
import { SHOW_SCREEN } from './HomeFeatures.vue'

// 홈 히어로 아래의 제품 화면 캐러셀. 슬라이드는 홈 frontmatter의 carousel 항목이고,
// 이미지는 /images/home/slide-<image>-light.webp 와 -dark.webp 짝 (데모 빌드 1440x900 캡처)이고,
// 좁은 화면용 -720.webp 사본과, 휴대폰(640px 미만)용 앱 휴대폰 화면 -m.webp(780×1040)가 함께 있다.
// 자동 넘김은 넣지 않는다 (읽는 중에 화면이 바뀌면 안 된다).
// 화면 이름 탭은 스크린샷 위에 둔다: 첫 화면에서 다른 화면이 있다는 것이 보이고, 이름 → 화면 순서로 읽힌다.
// 키보드는 WAI-ARIA 탭 패턴(좌우·Home·End로 이동하며 바로 선택), 휴대폰은 스크린샷을 밀어서 넘긴다.
interface Slide {
  title: string
  image: string
  alt: string
}

const { frontmatter, lang } = useData()
const slides = computed<Slide[]>(() => frontmatter.value.carousel ?? [])
const ko = computed(() => lang.value === 'ko')
const track = ref<HTMLElement | null>(null)
const tablist = ref<HTMLElement | null>(null)
const index = ref(0)
// 이미지를 받은 슬라이드의 끝. 지금 화면과 바로 다음 화면만 받는다:
// lazy만으로는 가로 스크롤 안의 근처 슬라이드를 첫 화면에서 여러 장 받았다.
const loadedUpTo = ref(1)

const shot = (image: string, theme: 'light' | 'dark', suffix = '') => withBase(`/images/home/slide-${image}-${theme}${suffix}.webp`)
const shotSet = (image: string, theme: 'light' | 'dark') => `${shot(image, theme, '-720')} 720w, ${shot(image, theme)} 1440w`

// 버튼으로 넘길 때의 목적지. 부드러운 스크롤 도중에 다시 누르면 지나가는 중간 위치가 아니라
// 이 목적지를 기준으로 한 칸 더 간다 (없으면 빠르게 연달아 누를 때 같은 슬라이드에 멈춘다).
let pending: number | null = null
let pendingTimer: ReturnType<typeof setTimeout> | undefined

function select(i: number) {
  index.value = i
  loadedUpTo.value = Math.max(loadedUpTo.value, i + 1)
  // 휴대폰에서 탭 줄이 가로로 밀리므로 선택한 탭이 보이게 한다 (페이지 세로 스크롤은 건드리지 않는다)
  const list = tablist.value
  const tab = list?.children[i] as HTMLElement | undefined
  if (list && tab) {
    if (tab.offsetLeft < list.scrollLeft) list.scrollLeft = tab.offsetLeft
    else if (tab.offsetLeft + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = tab.offsetLeft + tab.offsetWidth - list.clientWidth
  }
}

function go(i: number, focus = false) {
  const el = track.value
  if (!el) return
  const n = slides.value.length
  const target = ((i % n) + n) % n
  pending = target
  select(target)
  clearTimeout(pendingTimer)
  pendingTimer = setTimeout(() => { pending = null }, 1000) // 스크롤이 중간에 끊겨도 풀리게
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollTo({ left: target * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' })
  if (focus) (tablist.value?.children[target] as HTMLElement | undefined)?.focus()
}

function onScroll() {
  const el = track.value
  if (!el) return
  const at = Math.round(el.scrollLeft / el.clientWidth)
  if (pending !== null) {
    if (at === pending) pending = null
    return
  }
  if (at !== index.value) select(at) // 터치로 밀어서 넘긴 경우
}

// 기능 카드의 제목 버튼(HomeFeatures.vue)이 보내는 요청: 그 화면 탭을 고르고 캐러셀로 스크롤한 뒤 탭에 초점을 둔다.
// 초점이 탭으로 오므로 스크린 리더는 고른 탭 이름을 읽고, 키보드 사용자는 바로 좌우 키로 다른 화면을 볼 수 있다.
const section = ref<HTMLElement | null>(null)
function onShowScreen(e: Event) {
  const i = slides.value.findIndex((s) => s.image === (e as CustomEvent<string>).detail)
  if (i < 0) return
  go(i)
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  section.value?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  ;(tablist.value?.children[i] as HTMLElement | undefined)?.focus({ preventScroll: true })
}
onMounted(() => window.addEventListener(SHOW_SCREEN, onShowScreen))
onBeforeUnmount(() => window.removeEventListener(SHOW_SCREEN, onShowScreen))

function onKey(e: KeyboardEvent) {
  const to = { ArrowRight: index.value + 1, ArrowLeft: index.value - 1, Home: 0, End: slides.value.length - 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  go(to, true)
}
</script>

<template>
  <section
    v-if="slides.length"
    ref="section"
    class="home-section home-carousel"
    :aria-label="ko ? '제품 화면' : 'Product screens'"
  >
    <div ref="tablist" class="home-carousel-tabs" role="tablist" :aria-label="ko ? '제품 화면' : 'Product screens'" @keydown="onKey">
      <button
        v-for="(s, i) in slides"
        :id="`home-tab-${s.image}`"
        :key="s.image"
        type="button"
        role="tab"
        class="home-carousel-tab"
        :aria-selected="i === index"
        :aria-controls="`home-slide-${s.image}`"
        :tabindex="i === index ? 0 : -1"
        @click="go(i)"
      >{{ s.title }}</button>
    </div>
    <div class="home-carousel-stage">
      <div ref="track" class="home-carousel-track" @scroll.passive="onScroll">
        <div
          v-for="(s, i) in slides"
          :id="`home-slide-${s.image}`"
          :key="s.image"
          class="home-carousel-slide"
          role="tabpanel"
          :aria-labelledby="`home-tab-${s.image}`"
          :aria-hidden="i === index ? undefined : 'true'"
        >
          <!-- 첫 장도 lazy로 둔다: eager면 display:none인 반대 테마 사본까지 받는다(테마는 SSR에서 알 수 없다).
               화면 안의 lazy 이미지는 레이아웃 직후 받고 fetchpriority가 순서를 앞당긴다. -->
          <template v-if="i <= loadedUpTo">
            <picture class="only-light">
              <source media="(max-width: 639px)" :srcset="shot(s.image, 'light', '-m')" width="780" height="1040" />
              <img
                :src="shot(s.image, 'light')"
                :srcset="shotSet(s.image, 'light')"
                sizes="(max-width: 1152px) 100vw, 1152px"
                width="1440"
                height="900"
                :alt="s.alt"
                loading="lazy"
                :fetchpriority="i === 0 ? 'high' : undefined"
                decoding="async"
              />
            </picture>
            <picture class="only-dark">
              <source media="(max-width: 639px)" :srcset="shot(s.image, 'dark', '-m')" width="780" height="1040" />
              <img
                :src="shot(s.image, 'dark')"
                :srcset="shotSet(s.image, 'dark')"
                sizes="(max-width: 1152px) 100vw, 1152px"
                width="1440"
                height="900"
                :alt="s.alt"
                loading="lazy"
                :fetchpriority="i === 0 ? 'high' : undefined"
                decoding="async"
              />
            </picture>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>
