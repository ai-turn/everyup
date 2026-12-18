<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'

// 히어로 제목 위의 한 줄 소식. 홈 frontmatter의 news(label·text·link)이고, 릴리스할 때 손으로 고친다.
// 배너가 아니라 작은 링크 한 줄이다. 없으면 그리지 않는다.
const { frontmatter } = useData()
const news = computed<{ label: string; text: string; link: string } | undefined>(() => frontmatter.value.news)
</script>

<template>
  <a v-if="news" class="home-news" :href="news.link" target="_blank" rel="noopener">
    <span class="home-news-label">{{ news.label }}</span>
    <span class="home-news-text">{{ news.text }}</span>
    <!-- lucide arrow-up-right: 새 탭으로 연다 (히어로 데모 보기 버튼과 같은 표시, custom.css). 낭독기에는 a11y.ts가 "새 탭에서 열림"을 붙인다 -->
    <svg class="home-news-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10" /><path d="M7 17 17 7" /></svg>
  </a>
</template>

<style scoped>
/* 히어로 .main 안의 글줄(inline)로 두면 줄 높이만큼 아래 간격이 4px 늘었다. 블록으로 두고 가운데에 놓는다 */
.home-news {
  display: flex;
  width: fit-content;
  margin-inline: auto;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  margin-bottom: var(--home-gap-sm); /* 홈 간격 체계 (custom.css) */
  padding: 4px 12px 4px 4px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  font-size: var(--home-text-caption);
  line-height: 1.55;
  color: var(--vp-c-text-2);
}
@media (hover: hover) {
  .home-news:hover {
    border-color: var(--vp-c-brand-1);
    color: var(--vp-c-text-1);
  }
}
.home-news-label {
  flex: none;
  padding: 0 8px;
  border-radius: 999px;
  background-color: var(--vp-c-brand-soft);
  font-weight: 600;
  color: var(--vp-c-brand-1);
}
.home-news-text {
  min-width: 0;
  text-align: left;
  text-wrap: balance;
}
/* 휴대폰에서는 두세 줄로 늘어 핵심 제목을 밀어냈다. 한 줄로 자른다: 버전이 맨 앞이고, 전문은 링크한 릴리스 노트에 있다 */
@media (max-width: 639px) {
  .home-news-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
.home-news-arrow {
  flex: none;
  width: 16px;
  height: 16px;
}
</style>
