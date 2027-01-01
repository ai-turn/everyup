<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onServerPrefetch, ref } from 'vue'
import { useData, withBase } from 'vitepress'
import { glue } from './glue'

// 홈 "서버에서 EveryUp까지": 서버 한 대를 층으로 벌리고, 층마다 읽은 데이터가 Collector를 지나 EveryUp 화면이 되는 그림.
// 그림은 docs/scripts/home-figure.py가 만든다. 넓은 화면은 가로 그림(HTML에 넣은 SVG), 좁은 화면은 README와 같은 세로 그림(<img>)이다.
// 이름표는 그림 밖의 HTML이다: 링크가 걸리고, 휴대폰에서는 그림 아래의 목록이 된다.
// 그림이 절반 보이면 한 번만 재생하고, 장면 버튼을 누르면 재생을 멈추고 그 장면을 보여 준다.
const PLAY = 6600 // home-figure.py의 PLAY
const SCENES = [
  { id: 'shut', at: 0, ko: '조립', en: 'Assembled' },
  { id: 'open', at: 460, ko: '분해', en: 'Exploded' },
  { id: 'cause', at: 2070, ko: '원인', en: 'Cause' },
  { id: 'collect', at: 3150, ko: '수집', en: 'Collection' },
  { id: 'everyup', at: 4680, ko: 'EveryUp', en: 'EveryUp' },
]

const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const link = (path: string) => withBase((ko.value ? '' : '/en') + path)

const t = computed(() =>
  ko.value
    ? {
        title: '서버에서 EveryUp까지',
        lede: '앱 코드는 그대로 두고 서버에 Collector만 설치합니다. 장애가 나면 어느 컨테이너가 왜 멈췄는지 맨 위에 보입니다.',
        scenes: '그림의 장면',
        alt: '서버 한 대를 여섯 층으로 벌려 놓은 그림. 장애가 난 컨테이너, 실패한 요청, 오류 로그가 빨간 선으로 이어지고, 이 선이 서버의 Collector를 지나 EveryUp 화면 맨 위의 장애 줄에서 끝납니다.',
      }
    : {
        title: 'From your server to EveryUp',
        lede: 'Leave your app code as it is and install a Collector on the server. When something breaks, the top of the screen shows which container stopped and why.',
        scenes: 'Scenes in the figure',
        alt: 'One server pulled apart into six layers. A red line joins the failed container, the failed request, and the error log, then runs through the Collector on the server to the outage banner at the top of the EveryUp screen.',
      },
)

// at: 그림에서의 자리(home-figure.py가 .hf-<at>으로 좌표를 준다). down: 장애
const labels = computed(() =>
  (ko.value
    ? [
        { at: 'l5', name: '서버', value: '장애', down: true },
        { at: 'l4', name: '로그', value: 'Payment gateway timeout', down: true, to: '/reference/collector#logs' },
        { at: 'l3', name: 'API 요청 · 트레이스', value: 'POST /api/v1/payments 503', down: true, to: '/guide/ebpf-observer' },
        { at: 'l2', name: '컨테이너', value: 'payment-worker 장애', down: true, to: '/guide/notifications#container-down' },
        { at: 'l1', name: 'DB', value: '초당 쿼리 501', to: '/guide/databases#find' },
        { at: 'l0', name: 'CPU · 메모리 · 디스크', value: '47.6% · 58.4% · 41.2%', to: '/guide/monitoring-setup#host-metrics-source' },
        { at: 'col', name: 'Collector', to: '/guide/introduction#docker-collector' },
        { at: 'out', name: '나가는 연결만', value: '서버 포트를 열지 않아도 됩니다' },
        { at: 'ev', name: 'EveryUp', value: '원인까지 한 화면에' },
      ]
    : [
        { at: 'l5', name: 'Server', value: 'Down', down: true },
        { at: 'l4', name: 'Logs', value: 'Payment gateway timeout', down: true, to: '/reference/collector#logs' },
        { at: 'l3', name: 'API requests · traces', value: 'POST /api/v1/payments 503', down: true, to: '/guide/ebpf-observer' },
        { at: 'l2', name: 'Containers', value: 'payment-worker down', down: true, to: '/guide/notifications#container-down' },
        { at: 'l1', name: 'Databases', value: '501 queries/s', to: '/guide/databases#find' },
        { at: 'l0', name: 'CPU · memory · disk', value: '47.6% · 58.4% · 41.2%', to: '/guide/monitoring-setup#host-metrics-source' },
        { at: 'col', name: 'Collector', to: '/guide/introduction#docker-collector' },
        { at: 'out', name: 'Outbound only', value: 'No server ports to open' },
        { at: 'ev', name: 'EveryUp', value: 'Down to the cause, on one screen' },
      ]
  ).map((l) => ({ ...l, name: glue(l.name), value: l.value && glue(l.value) })),
)

// 이름표는 그림 속의 짝(안내선, 경계선)과 같은 클래스로 함께 나타난다 (home-figure.py의 tracks)
const FADE = (at: string) => (at === 'ev' ? '' : at.startsWith('l') ? `B${at[1]}` : 'zo')

const tall = (theme: 'light' | 'dark') => withBase(`/images/home/figure-${ko.value ? 'ko' : 'en'}-${theme}.svg`)

// 서버 렌더링은 그림을 HTML에 넣는다. 브라우저는 그 HTML을 그대로 쓰므로 같은 그림을 JS로 또 받지 않고,
// 다른 쪽에서 링크로 넘어와 그림이 없을 때만 받는다.
const loadArt = async () => (await import('./home-figure-art')).default
const ssr = import.meta.env.SSR
const ssrArt = ref('')
const art = ref<HTMLElement | null>(null)
const ready = ref(true)
onServerPrefetch(async () => {
  ssrArt.value = await loadArt()
})

const stage = ref<HTMLElement | null>(null)
const tablist = ref<HTMLElement | null>(null)
// 재생하기 전에는 비어 있다: 그때의 모습(조립, 움직임을 줄였으면 완성)은 CSS가 정한다
const scene = ref<string>()
const selected = ref('shut')
let timers: ReturnType<typeof setTimeout>[] = []
let seen: IntersectionObserver | undefined

function stop() {
  seen?.disconnect()
  timers.forEach(clearTimeout)
}

function show(id: string) {
  stop()
  scene.value = selected.value = id
}

function play() {
  stop()
  scene.value = 'play'
  timers = SCENES.map((s) => setTimeout(() => (selected.value = s.id), s.at))
  timers.push(setTimeout(() => show('everyup'), PLAY))
}

function onKey(e: KeyboardEvent) {
  const i = SCENES.findIndex((s) => s.id === selected.value)
  const n = SCENES.length
  const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  show(SCENES[to].id)
  ;(tablist.value?.children[to] as HTMLElement | undefined)?.focus()
}

onMounted(async () => {
  // CSS가 조립된 모습에서 시작하는 조건(home-figure.py)과 같다
  if (!matchMedia('(scripting: enabled) and (prefers-reduced-motion: no-preference)').matches) show('everyup')
  if (art.value && !art.value.firstChild) {
    ready.value = false
    art.value.innerHTML = await loadArt()
    ready.value = true
  }
  if (scene.value || !stage.value) return
  seen = new IntersectionObserver(([e]) => e.isIntersecting && play(), { threshold: 0.5 })
  seen.observe(stage.value)
})
onBeforeUnmount(stop)
</script>

<template>
  <section class="home-section home-figure" aria-labelledby="home-figure-heading">
    <div class="home-head">
      <h2 id="home-figure-heading" class="home-h2">{{ t.title }}</h2>
      <p class="home-lede">{{ t.lede }}</p>
    </div>
    <div v-show="ready" ref="tablist" class="home-carousel-tabs hf-tabs" role="tablist" :aria-label="t.scenes" @keydown="onKey">
      <button
        v-for="s in SCENES"
        :id="`home-scene-${s.id}`"
        :key="s.id"
        type="button"
        role="tab"
        class="home-carousel-tab"
        :aria-selected="s.id === selected"
        aria-controls="home-figure-stage"
        :tabindex="s.id === selected ? 0 : -1"
        @click="show(s.id)"
      >{{ ko ? s.ko : s.en }}</button>
    </div>
    <div id="home-figure-stage" ref="stage" class="hf" role="tabpanel" :aria-labelledby="`home-scene-${selected}`" :data-scene="scene" :style="ready ? undefined : 'aspect-ratio: 1440 / 914'">
      <!-- 그림만 role="img"로 묶는다: 이름표까지 묶으면 안쪽 링크가 스크린 리더에서 사라진다 -->
      <div v-if="ssr" class="hf-wide" role="img" :aria-label="t.alt" v-html="ssrArt" />
      <!-- 브라우저에서는 v-html을 쓰지 않는다: 이어받을 때 innerHTML을 다시 써서 서버가 넣은 그림을 지운다 -->
      <div v-else ref="art" class="hf-wide" role="img" :aria-label="t.alt" />
      <img v-show="ready" class="hf-tall only-light" :src="tall('light')" width="1395" height="1690" :alt="t.alt" loading="lazy" decoding="async" />
      <img v-show="ready" class="hf-tall only-dark" :src="tall('dark')" width="1395" height="1690" :alt="t.alt" loading="lazy" decoding="async" />
      <ul v-show="ready" class="hf-labels">
        <li v-for="l in labels" :key="l.at" :class="[`hf-${l.at}`, FADE(l.at), { 'is-down': l.down }]">
          <a v-if="l.to" :href="link(l.to)">{{ l.name }}</a>
          <strong v-else>{{ l.name }}</strong>
          <span v-if="l.value">{{ l.value }}</span>
        </li>
      </ul>
    </div>
    <p class="hf-caption">
      <template v-if="ko">
        Docker를 쓰는 서버에는 <a :href="link('/guide/monitoring-setup#collector-guide')">Docker Collector</a>를, 그 밖의 Linux와 Windows 서버에는
        <a :href="link('/guide/monitoring-setup#linux-server')">OpenTelemetry Collector</a>를 설치합니다.
      </template>
      <template v-else>
        Install the <a :href="link('/guide/monitoring-setup#collector-guide')">Docker Collector</a> on servers that run Docker, and the
        <a :href="link('/guide/monitoring-setup#linux-server')">OpenTelemetry Collector</a> on other Linux and Windows servers.
      </template>
    </p>
  </section>
</template>
