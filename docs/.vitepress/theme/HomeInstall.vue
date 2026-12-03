<script setup lang="ts">
import { computed, ref } from 'vue'
import { useData, withBase } from 'vitepress'

// 히어로 버튼 아래의 설치 명령 한 줄. web/docker-compose.yml과 같은 구성(이미지·포트·볼륨·재시작)이다.
// Compose 파일이 바뀌면 함께 고친다. 외부 접속 주소(EVERYUP_PUBLIC_URL)는 선택이라 뺐다.
const CMD = 'docker run -d --name everyup --restart unless-stopped -p 3001:3001 -v everyup-data:/app/data aiturn/everyup'

const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  try {
    await navigator.clipboard.writeText(CMD)
  } catch {
    return // 권한이 없으면 명령을 직접 선택해 복사할 수 있다
  }
  copied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div class="home-install">
    <div class="home-install-line">
      <code>{{ CMD }}</code>
      <button type="button" class="home-install-copy" :aria-label="ko ? '설치 명령 복사' : 'Copy the install command'" @click="copy">
        <!-- lucide copy / check -->
        <svg v-if="!copied" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg>
        <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
      </button>
      <span class="home-install-status" role="status">{{ copied ? (ko ? '복사했습니다' : 'Copied') : '' }}</span>
    </div>
    <p class="home-install-note">
      <a :href="withBase((ko ? '' : '/en') + '/guide/quickstart')">{{ ko ? 'Compose로 설치하기' : 'Install with Compose' }}</a>
      <template v-if="!ko"> · The dashboard UI is in Korean.</template>
    </p>
  </div>
</template>
