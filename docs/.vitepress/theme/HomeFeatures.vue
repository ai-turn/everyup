<script lang="ts">
// HomeCarousel.vue가 듣는 이벤트 이름. detail은 carousel 항목의 image 값이다.
export const SHOW_SCREEN = 'everyup:show-screen'
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

// 홈 기능 카드. 홈 frontmatter의 cards 항목이다.
// 카드마다 행동은 둘로 나눠 섞이지 않게 한다: 제목(옅은 실선 밑줄 + 모니터 아이콘)은 위쪽 캐러셀에서 그 화면을 열고,
// 아래 파란 글자 링크 하나가 가이드로 간다. 예전에는 바닥에 링크와 "↑ 화면 보기"가 나란히 있어
// 둘이 경쟁했고 위 화살표는 "맨 위로"처럼 읽혔다.
// VitePress 기본 기능 카드는 카드 전체가 링크라 그 안에 버튼을 둘 수 없어 직접 그린다. 격자는 기본 VPFeatures(1·2·3열)와 같다.
interface Card {
  icon: string
  title: string
  details: string
  link: string
  linkText: string
  screen?: string // carousel 항목의 image. 있으면 제목이 그 화면을 여는 버튼이 된다
}

const { frontmatter, lang } = useData()
const cards = computed<Card[]>(() => frontmatter.value.cards ?? [])
const ko = computed(() => lang.value === 'ko')
const screenTitle = (image: string) =>
  (frontmatter.value.carousel ?? []).find((s: { image: string }) => s.image === image)?.title ?? ''

// 링크 글의 마지막 낱말과 화살표를 한 덩어리(nowrap)로 묶는다: 링크가 두 줄이 되면 화살표만 홀로 다음 줄로 떨어졌다
const lastWord = (text: string) => {
  const i = text.lastIndexOf(' ')
  return i < 0 ? ['', text] : [text.slice(0, i + 1), text.slice(i + 1)]
}

const show = (image: string) => window.dispatchEvent(new CustomEvent(SHOW_SCREEN, { detail: image }))
</script>

<template>
  <section v-if="cards.length" class="home-section home-features" aria-labelledby="home-features-heading">
    <!-- 섹션 제목은 화면에 보이지 않는다(카드가 바로 말한다). 제목 목록에서 카드 제목(h3)이 다른 섹션(h2)과 대등하게 나열되지 않게 둔다 -->
    <h2 id="home-features-heading" class="visually-hidden">{{ ko ? '주요 기능' : 'Features' }}</h2>
    <ul class="home-features-grid">
      <li v-for="c in cards" :key="c.title" class="home-feature">
        <div class="home-feature-icon" v-html="c.icon" />
        <h3 class="home-feature-title">
          <!-- 보이는 글자(제목)로 시작하는 이름에 무엇을 하는지 덧붙인다 (WCAG 2.5.3) -->
          <button
            v-if="c.screen"
            type="button"
            class="home-feature-show"
            :aria-label="ko ? `${c.title}, ${screenTitle(c.screen)} 화면 보기` : `${c.title}, see the ${screenTitle(c.screen)} screen`"
            @click="show(c.screen)"
          >
            {{ c.title }}
            <!-- lucide monitor: 화면 보기 -->
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="3" rx="2" /><path d="M8 21h8" /><path d="M12 17v4" /></svg>
          </button>
          <template v-else>{{ c.title }}</template>
        </h3>
        <p class="home-feature-details">{{ c.details }}</p>
        <a :href="withBase(c.link)" class="home-feature-link">{{ lastWord(c.linkText)[0] }}<span class="home-feature-link-end">{{ lastWord(c.linkText)[1] }}<!-- lucide arrow-right --><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg></span></a>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* 폭·좌우 여백·위 간격은 .home-section (custom.css) */
.home-features-grid {
  display: grid;
  gap: var(--home-gap-sm);
  padding: 0;
  list-style: none;
}
@media (min-width: 640px) {
  .home-features-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
/* 3열은 960px부터: 768px에서는 카드 폭이 200px 남짓이라 제목과 설명이 몇 글자마다 꺾였다 */
@media (min-width: 960px) {
  .home-features-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
/* 표면은 구성도 노드와 같은 bg-alt + 헤어라인. 아래 여백 12px + 링크 높이 44px */
.home-feature {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 24px 24px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px; /* 제품 상자와 같다(DESIGN.md §3.2) */
  background-color: var(--vp-c-bg-alt);
}
.home-feature-icon {
  display: flex;
  height: 24px;
  margin-bottom: 14px;
  color: var(--vp-c-text-2); /* 장식이라 강조색(파랑)을 쓰지 않는다: 파랑은 누를 수 있는 것 */
}
.home-feature-title {
  margin: 0;
  font-size: var(--home-text-lede);
  line-height: 1.5;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
/* 제목 버튼: 옅은 밑줄이 쉴 때도 누를 수 있다는 것을 보이고(터치에는 hover가 없다), 모니터 아이콘이 "화면이 열린다"를 알린다.
   점선은 용어 풀이(툴팁)처럼 읽혀 쓰지 않는다. 아래 가이드 링크(파랑)와는 글자색과 아이콘으로 구분한다. hover하면 강조색 */
.home-feature-show {
  display: inline;
  padding: 0;
  font: inherit;
  text-align: left;
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--vp-c-text-3);
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;
  cursor: pointer;
}
.home-feature-show svg {
  display: inline-block;
  margin-left: 6px;
  vertical-align: -2px;
  color: var(--vp-c-text-2);
}
@media (hover: hover) {
  .home-feature-show:hover,
  .home-feature-show:hover svg {
    color: var(--vp-c-brand-1);
    text-decoration-color: currentColor;
  }
  .home-feature-link:hover {
    color: var(--vp-c-brand-2);
  }
}
.home-feature-details {
  flex-grow: 1;
  padding-top: 8px;
  font-size: var(--home-text-body);
  line-height: var(--home-leading-body);
  font-weight: 400;
  color: var(--vp-c-text-2);
  text-wrap: pretty;
}
.home-feature-link {
  /* 글줄(inline-block)로 두어 링크가 두 줄로 꺾여도 화살표가 마지막 낱말 뒤에 붙는다.
     inline-flex였을 때는 글이 꺾이면 화살표가 카드 오른쪽 끝으로 떨어졌다. 한 줄일 때 높이 44px (10 + 24 + 10) */
  display: inline-block;
  margin-top: var(--home-gap-xs);
  padding: 10px 0;
  font-size: var(--home-text-ui);
  line-height: 24px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
  text-decoration: underline; /* 다른 홈 링크와 같다: 링크는 밑줄로 드러낸다 */
  text-underline-offset: 2px;
}
.home-feature-link-end {
  white-space: nowrap;
}
.home-feature-link svg {
  display: inline-block;
  margin-left: 6px;
  vertical-align: -3px;
}
/* 링은 custom.css의 공통 포커스 규칙 */
.home-feature-link:focus-visible,
.home-feature-show:focus-visible {
  border-radius: 4px;
}
</style>
