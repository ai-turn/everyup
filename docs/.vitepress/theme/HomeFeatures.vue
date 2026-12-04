<script lang="ts">
// HomeCarousel.vue가 듣는 이벤트 이름. detail은 carousel 항목의 image 값이다.
export const SHOW_SCREEN = 'everyup:show-screen'
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

// 홈 기능 카드. 홈 frontmatter의 cards 항목이다.
// VitePress 기본 기능 카드는 카드 전체가 링크라 그 안에 다른 버튼을 둘 수 없다. 그래서 가이드 링크와
// "화면 보기" 버튼을 나란히 두는 카드를 직접 그린다. 격자와 크기는 기본 VPFeatures(1·2·3열)와 같다.
interface Card {
  icon: string
  title: string
  details: string
  link: string
  linkText: string
  screen?: string // carousel 항목의 image. 있으면 그 화면을 여는 버튼을 둔다
}

const { frontmatter, lang } = useData()
const cards = computed<Card[]>(() => frontmatter.value.cards ?? [])
const ko = computed(() => lang.value === 'ko')
const screenTitle = (image: string) =>
  (frontmatter.value.carousel ?? []).find((s: { image: string }) => s.image === image)?.title ?? ''

const show = (image: string) => window.dispatchEvent(new CustomEvent(SHOW_SCREEN, { detail: image }))
</script>

<template>
  <div v-if="cards.length" class="home-features">
    <ul class="home-features-grid">
      <li v-for="c in cards" :key="c.title" class="home-feature">
        <div class="home-feature-icon" v-html="c.icon" />
        <h2 class="home-feature-title">{{ c.title }}</h2>
        <p class="home-feature-details">{{ c.details }}</p>
        <div class="home-feature-actions">
          <a :href="withBase(c.link)" class="home-feature-link">{{ c.linkText }}<span class="vpi-arrow-right" aria-hidden="true" /></a>
          <!-- 보이는 글자는 "화면 보기"뿐이라, 스크린 리더가 버튼 목록에서 구분하도록 화면 이름을 붙인다 (보이는 글자를 포함: WCAG 2.5.3) -->
          <button
            v-if="c.screen"
            type="button"
            class="home-feature-screen"
            :aria-label="ko ? `${screenTitle(c.screen)} 화면 보기` : `See the ${screenTitle(c.screen)} screen`"
            @click="show(c.screen)"
          >
            <!-- lucide arrow-up: 화면은 위쪽 캐러셀에 있다 -->
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 7-7 7 7" /><path d="M12 19V5" /></svg>
            {{ ko ? '화면 보기' : 'See screen' }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.home-features {
  padding: 0 24px;
}
.home-features-grid {
  display: grid;
  gap: 16px;
  margin: 0 auto;
  padding: 0;
  max-width: 1152px;
  list-style: none;
}
@media (min-width: 640px) {
  .home-features {
    padding: 0 48px;
  }
  .home-features-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 768px) {
  .home-features-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (min-width: 960px) {
  .home-features {
    padding: 0 64px;
  }
}
/* 표면은 구성도 노드와 같은 bg-alt + 헤어라인 */
.home-feature {
  display: flex;
  flex-direction: column;
  padding: 24px 24px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background-color: var(--vp-c-bg-alt);
}
.home-feature-icon {
  display: flex;
  height: 24px;
  margin-bottom: 14px;
  color: var(--vp-c-brand-1);
}
.home-feature-title {
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
.home-feature-details {
  flex-grow: 1;
  padding-top: 8px;
  font-size: 14px;
  line-height: 24px;
  font-weight: 500;
  color: var(--vp-c-text-2);
}
.home-feature-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 16px;
  margin-top: 4px;
}
.home-feature-link,
.home-feature-screen {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 14px;
  font-weight: 500;
}
.home-feature-link {
  gap: 6px;
  color: var(--vp-c-brand-1);
}
.home-feature-link:hover {
  color: var(--vp-c-brand-2);
}
.home-feature-screen {
  gap: 4px;
  color: var(--vp-c-text-2);
}
.home-feature-screen:hover {
  color: var(--vp-c-text-1);
}
.home-feature-link:focus-visible,
.home-feature-screen:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
  border-radius: 4px;
}
</style>
