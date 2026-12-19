<script setup lang="ts">
import { computed, ref } from 'vue'
import { useData, withBase } from 'vitepress'

// 홈 히어로 아래의 제품 화면 캐러셀. 슬라이드는 홈 frontmatter의 carousel 항목이고,
// 이미지는 /images/home/slide-<image>-light.webp 와 -dark.webp 짝 (데모 빌드 1152x720 창을 2배로 찍은 2304w)이고,
// 1:1 -1152.webp·좁은 화면용 -720.webp 사본과, 휴대폰(640px 미만)용 앱 휴대폰 화면 -m.webp(780×1040)가 함께 있다.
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
const shotSet = (image: string, theme: 'light' | 'dark') => `${shot(image, theme, '-720')} 720w, ${shot(image, theme, '-1152')} 1152w, ${shot(image, theme)} 2304w`

function select(i: number) {
  index.value = i
  loadedUpTo.value = Math.max(loadedUpTo.value, i + 1)
}

// 탭으로 고르면 바로 그 화면으로 간다. 부드럽게 넘기면 첫 탭에서 끝 탭으로 갈 때 중간 화면들이 줄지어 지나가
// 고른 탭과 보이는 화면이 잠시 어긋났다
function go(i: number, focus = false) {
  const el = track.value
  if (!el) return
  const n = slides.value.length
  const target = ((i % n) + n) % n
  select(target)
  el.scrollTo({ left: target * el.clientWidth, behavior: 'instant' })
  if (focus) (tablist.value?.children[target] as HTMLElement | undefined)?.focus()
}

// 터치로 밀어서 넘긴 경우에만 탭을 따라 바꾼다
function onScroll() {
  const el = track.value
  if (!el) return
  const at = Math.round(el.scrollLeft / el.clientWidth)
  if (at !== index.value) select(at)
}

function onKey(e: KeyboardEvent) {
  const to = { ArrowRight: index.value + 1, ArrowLeft: index.value - 1, Home: 0, End: slides.value.length - 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  go(to, true)
}
</script>

<template>
  <!-- 이름은 탭 목록이 말한다: 영역과 탭 목록이 같은 이름이면 두 번 읽혔다 -->
  <section
    v-if="slides.length"
    class="home-section home-carousel"
  >
    <div ref="tablist" class="home-carousel-tabs" :style="{ '--tab-cols': Math.ceil(slides.length / 2) }" role="tablist" :aria-label="ko ? '제품 화면' : 'Product screens'" @keydown="onKey">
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
      <!-- 가로 스크롤 영역은 브라우저가 이름 없는 탭 정지로 만든다. 키보드는 탭과 고른 화면(tabpanel)으로 다닌다 -->
      <div ref="track" class="home-carousel-track" tabindex="-1" @scroll.passive="onScroll">
        <div
          v-for="(s, i) in slides"
          :id="`home-slide-${s.image}`"
          :key="s.image"
          class="home-carousel-slide"
          role="tabpanel"
          :aria-labelledby="`home-tab-${s.image}`"
          :aria-hidden="i === index ? undefined : 'true'"
          :tabindex="i === index ? 0 : undefined"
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
                width="1152"
                height="720"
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
                width="1152"
                height="720"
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
