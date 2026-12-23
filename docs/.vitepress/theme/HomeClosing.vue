<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
// vitepress/theme에서 가져오면 기본 테마의 Inter 글꼴(@font-face·preload 68KB)이 함께 실린다
import { VPButton } from 'vitepress/theme-without-fonts'

// 홈 마지막 섹션: 히어로의 주 행동(시작하기)을 같은 문구·같은 버튼으로 한 번 더 두고,
// Docker가 아닌 대상으로 시작하는 사람을 위한 링크를 함께 둔다 (히어로 행동은 두 개까지).
const { lang } = useData()
const ko = computed(() => lang.value === 'ko')
const link = (path: string) => withBase((ko.value ? '' : '/en') + path)
</script>

<template>
  <section class="home-section home-closing">
    <h2 class="home-h2">{{ ko ? '서버 한 대로 시작해 보세요' : 'Start with one server' }}</h2>
    <p class="home-lede">
      {{
        ko
          ? 'Web만 실행해도 업타임 모니터는 바로 추가할 수 있습니다. Docker Collector는 나중에 설치해도 됩니다.'
          : 'Run Web alone and you can add uptime monitors right away. You can install the Docker Collector later.'
      }}
    </p>
    <!-- VPButton은 href에 base를 직접 붙인다: withBase를 거친 link()를 넘기면 /everyup/everyup/이 된다 -->
    <VPButton tag="a" size="medium" theme="brand" :text="ko ? '시작하기' : 'Get started'" :href="(ko ? '' : '/en') + '/guide/quickstart'" />
    <nav class="home-closing-links" :aria-label="ko ? '모니터링할 서버에 Docker가 없을 때' : 'No Docker on the monitored server'">
      <span>{{ ko ? '모니터링할 서버에 Docker가 없다면:' : 'No Docker on the monitored server:' }}</span>
      <a :href="link('/guide/uptime-monitors')">{{ ko ? '공개 URL·TCP 포트 체크' : 'Public URLs and TCP ports' }}</a>
      <a :href="link('/guide/monitoring-setup') + '#direct-otel'">{{ ko ? 'Docker 밖의 앱 연결' : 'Apps outside Docker' }}</a>
    </nav>
  </section>
</template>

<style scoped>
/* 폭·좌우 여백·위 간격은 .home-section, 제목·설명은 .home-h2·.home-lede (custom.css).
   마지막 섹션이라 푸터 앞에도 섹션 간격 하나를 둔다. 제목 → 설명 → 버튼 → 링크 간격은 xs → md → xs */
.home-closing {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-bottom: var(--home-gap);
  text-align: center;
}
.home-closing .home-lede {
  max-width: 560px;
  margin-bottom: var(--home-gap-md);
}
.home-closing-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0 16px;
  margin-top: var(--home-gap-xs);
  font-size: var(--home-text-ui);
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
/* 휴대폰에서는 "모니터링할 서버에 Docker가 없다면:"을 한 줄로 두고 링크 둘을 그 아래 한 줄에 둔다 (링크 하나만 홀로 다음 줄로 떨어졌다) */
@media (max-width: 639px) {
  .home-closing-links > span {
    flex-basis: 100%;
  }
}
.home-closing-links a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--vp-c-brand-1);
  text-decoration: underline;
  text-underline-offset: 2px;
}
@media (hover: hover) {
  .home-closing-links a:hover {
    color: var(--vp-c-brand-2);
  }
}
</style>
