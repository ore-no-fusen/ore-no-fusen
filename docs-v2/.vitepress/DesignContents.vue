<script setup>
import { withBase } from 'vitepress'
import ChapterThumbnail from './ChapterThumbnail.vue'
import { designNavigation } from './design-navigation.mjs'

const values = [
  { text: 'すぐ書ける', id: 'concept-write' },
  { text: '強調できる', id: 'concept-emphasize' },
  { text: 'そこにある', id: 'concept-available' },
]
</script>

<template>
  <nav class="design-tree" aria-label="設計書の目次">
    <p class="tree-root">俺の付箋 設計書</p>
    <ul class="product-values" aria-label="最上位の製品価値">
      <li v-for="value in values" :key="value.id">
        <a :href="withBase('/000_FEATURE_TREE.html#' + value.id)">{{ value.text }}</a>
      </li>
    </ul>
    <p class="realization">↓ 価値を実現する画面と機能</p>
    <ul class="tree-branches">
      <li v-for="group in designNavigation" :key="group.text" class="tree-branch">
        <h3>{{ group.text }}</h3>
        <ul class="tree-pages">
          <li v-for="item in group.items" :key="item.link">
            <a :href="withBase(item.link + '.html')">
              <ChapterThumbnail :chapter="item.text.slice(0, 3)" />
              <span>{{ item.text }}</span>
            </a>
          </li>
        </ul>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.design-tree .tree-root {
  width: fit-content;
  margin: 0 auto 10px;
  padding: 8px 20px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-brand-soft);
  font-weight: 700;
}
.design-tree ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.design-tree li { margin: 0; }
.design-tree .product-values {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  max-width: 500px;
  margin: 0 auto;
  text-align: center;
}
.product-values a {
  display: block;
  padding: 7px 2px;
  border-radius: 6px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.product-values a:hover, .product-values a:focus-visible { color: var(--vp-c-bg); }
.design-tree .realization {
  margin: 6px 0 24px;
  text-align: center;
  font-weight: 600;
}
.tree-branches {
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.tree-branches::before {
  position: absolute;
  top: -11px;
  right: 10%;
  left: 10%;
  border-top: 1px solid var(--vp-c-divider);
  content: '';
}
.tree-branches::after {
  position: absolute;
  top: -22px;
  left: 50%;
  height: 11px;
  border-left: 1px solid var(--vp-c-divider);
  content: '';
}
.tree-branch h3 {
  position: relative;
  display: grid;
  align-items: center;
  min-height: 68px;
  margin: 0 0 8px;
  padding: 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-brand-soft);
  font-size: 1rem;
  text-align: center;
}
.tree-branch h3::before {
  position: absolute;
  top: -12px;
  left: 50%;
  height: 11px;
  border-left: 1px solid var(--vp-c-divider);
  content: '';
}
.tree-pages li {
  margin-left: 8px;
  padding: 3px 0 3px 8px;
  border-left: 1px solid var(--vp-c-divider);
}
.tree-pages a {
  display: grid;
  justify-items: start;
  align-items: center;
  gap: 4px;
  padding: 6px;
  border-radius: 6px;
  background: var(--vp-c-bg-soft);
  font-size: 0.875rem;
  line-height: 1.5;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.tree-pages a:hover, .tree-pages a:focus-visible { background: var(--vp-c-brand-soft); }
@media (max-width: 1000px) {
  .tree-branches { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tree-branches::before, .tree-branches::after, .tree-branch h3::before { display: none; }
  .tree-branch h3 { min-height: 0; text-align: left; }
}
@media (max-width: 520px) {
  .tree-branches { grid-template-columns: 1fr; }
  .tree-pages a { grid-template-columns: 96px minmax(0, 1fr); gap: 10px; }
}
</style>
