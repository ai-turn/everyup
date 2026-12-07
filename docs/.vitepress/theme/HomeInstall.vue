<script setup lang="ts">
import { computed, ref } from 'vue'
import { useData, withBase } from 'vitepress'

// 히어로 버튼 아래의 설치 명령 한 줄. web/docker-compose.yml과 같은 구성(이미지·포트·볼륨·재시작)이다.
// Compose 파일이 바뀌면 함께 고친다. 외부 접속 주소(EVERYUP_PUBLIC_URL)는 선택이라 뺐다.
const CMD = 'docker run -d --name everyup --restart unless-stopped -p 3001:3001 -v everyup-data:/app/data aiturn/everyup'

const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const state = ref<'idle' | 'copied' | 'failed'>('idle')
const code = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  clearTimeout(timer)
  state.value = 'idle'
  try {
    await navigator.clipboard.writeText(CMD)
    state.value = 'copied'
    timer = setTimeout(() => (state.value = 'idle'), 2000)
  } catch {
    // 권한이 없으면(http, 막힌 iframe) 명령을 선택해 두고 직접 복사하게 한다. 실패 안내는 다시 누를 때까지 남는다
    state.value = 'failed'
    const sel = window.getSelection()
    if (sel && code.value) sel.selectAllChildren(code.value)
  }
}

const status = computed(() => {
  if (state.value === 'copied') return ko.value ? '복사했습니다' : 'Copied'
  if (state.value === 'failed') return ko.value ? '복사하지 못했습니다. 선택된 명령을 Ctrl+C로 복사하세요.' : 'Could not copy. Press Ctrl+C to copy the selected command.'
  return ''
})
</script>

<template>
  <div class="home-install">
    <div class="home-install-line">
      <!-- 좁으면 인자 사이(공백)에서만 줄을 바꾼다: 그냥 두면 unless-stopped가 하이픈에서 꺾였다 -->
      <code ref="code"><template v-for="(arg, i) in CMD.split(' ')" :key="i">{{ i ? ' ' : '' }}<span class="home-install-arg">{{ arg }}</span></template></code>
      <button type="button" class="home-install-copy" :aria-label="ko ? '설치 명령 복사' : 'Copy the install command'" @click="copy">
        <!-- lucide copy / check: 겹쳐 두고 엇갈려 바꾼다(custom.css) -->
        <span class="home-install-icons" aria-hidden="true">
          <svg :class="{ 'is-hidden': state === 'copied' }" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>
          <svg :class="{ 'is-hidden': state !== 'copied' }" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
        </span>
      </button>
    </div>
    <!-- 성공은 낭독만, 실패는 화면에도 보인다 -->
    <p v-if="state === 'failed'" class="home-install-fail" role="alert">{{ status }}</p>
    <span class="visually-hidden" role="status">{{ state === 'copied' ? status : '' }}</span>
    <p class="home-install-note">
      <a :href="withBase((ko ? '' : '/en') + '/guide/quickstart')">{{ ko ? 'Compose로 설치하기' : 'Install with Compose' }}</a>
      <template v-if="!ko"> · The dashboard UI is in Korean.</template>
    </p>
  </div>
</template>
