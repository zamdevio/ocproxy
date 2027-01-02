<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, nextTick, onMounted, ref, watch } from 'vue';

const { isDark } = useData();
const ready = ref(false);
const video = ref<HTMLVideoElement | null>(null);

const theme = computed<'dark' | 'light'>(() => (isDark.value ? 'dark' : 'light'));
const src = computed(() => `/demo/ocproxy.${theme.value}.mp4`);
const poster = computed(() => `/demo/ocproxy.${theme.value}.png`);

onMounted(() => {
  ready.value = true;
});

watch(theme, async (next, prev) => {
  if (!ready.value || next === prev) return;
  const el = video.value;
  if (!el) return;
  // Capture state before Vue swaps the src attribute and resets the element.
  const resumeAt = el.currentTime;
  const shouldPlay = !el.paused;
  await nextTick();
  const onMeta = () => {
    el.removeEventListener('loadedmetadata', onMeta);
    try {
      el.currentTime = resumeAt;
    } catch {
      // Ignore seek errors on a video that failed to load.
    }
    if (shouldPlay) el.play().catch(() => {});
  };
  el.addEventListener('loadedmetadata', onMeta);
  el.load();
});
</script>

<template>
  <video
    v-if="ready"
    ref="video"
    class="ocproxy-demo"
    :src="src"
    :poster="poster"
    autoplay
    muted
    loop
    playsinline
    controls
    preload="metadata"
    aria-label="ocproxy demo: add providers, mint scoped tokens, test in the Playground, enforce policies, and track usage"
  >
    Your browser cannot play this video. <a :href="src">Download the ocproxy demo</a>.
  </video>
  <div v-else class="ocproxy-demo ocproxy-demo-placeholder" aria-hidden="true" />
</template>
