<script setup>
import { withBase } from 'vitepress'

defineProps({
  chapter: { type: String, required: true },
})
</script>

<template>
  <img
    class="chapter-thumbnail"
    :src="withBase('/screens/chapter-openers/' + chapter + '.webp')"
    alt=""
    loading="lazy"
    decoding="async"
  >
</template>

<style scoped>
img.chapter-thumbnail {
  display: block;
  width: 96px;
  max-width: 100%;
  height: 60px;
  object-fit: contain;
  border-radius: 6px;
}
</style>
