<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, nextTick, onMounted, ref, watch } from 'vue';

const { isDark } = useData();
const ready = ref(false);
const reduceMotion = ref(false);
const darkVideo = ref<HTMLVideoElement | null>(null);
const lightVideo = ref<HTMLVideoElement | null>(null);

const sources = {
  dark: { src: '/demo/ocproxy.dark.mp4', poster: '/demo/ocproxy.dark.png' },
  light: { src: '/demo/ocproxy.light.mp4', poster: '/demo/ocproxy.light.png' },
} as const;

type Theme = keyof typeof sources;
const active = computed<Theme>(() => (isDark.value ? 'dark' : 'light'));

let started = false;

function videoFor(theme: Theme): HTMLVideoElement | null {
  return theme === 'dark' ? darkVideo.value : lightVideo.value;
}

function otherFor(theme: Theme): HTMLVideoElement | null {
  return videoFor(theme === 'dark' ? 'light' : 'dark');
}

function waitReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('loadeddata', done);
      resolve();
    };
    video.addEventListener('loadeddata', done);
    setTimeout(done, 4000);
  });
}

// Both masters have the same duration and audio. Keep them playing in lockstep
// and only swap which one is visible, so theme changes never restart the video.
async function startBoth() {
  if (started || reduceMotion.value) return;
  const videos = [darkVideo.value, lightVideo.value].filter(Boolean) as HTMLVideoElement[];
  if (videos.length < 2) return;
  started = true;
  await Promise.all(videos.map(waitReady));
  for (const video of videos) {
    if (video.muted !== true) video.muted = true;
  }
  await Promise.all(videos.map((video) => video.play().catch(() => {})));
}

onMounted(() => {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion.value = media.matches;
  media.addEventListener('change', (event) => {
    reduceMotion.value = event.matches;
    if (event.matches) {
      for (const video of [darkVideo.value, lightVideo.value]) video?.pause();
    } else {
      startBoth();
    }
  });
  ready.value = true;
  nextTick(startBoth);
});

watch(active, (next, prev) => {
  if (!ready.value || next === prev) return;
  const from = videoFor(prev);
  const to = videoFor(next);
  if (!from || !to) return;
  const playing = !from.paused;
  if (!from.muted) {
    to.volume = from.volume;
    to.muted = false;
    from.muted = true;
  }
  if (to.playbackRate !== from.playbackRate) to.playbackRate = from.playbackRate;
  if (playing && to.paused) to.play().catch(() => {});
  if (!playing && !to.paused) to.pause();
});

function onPlay(theme: Theme) {
  if (theme !== active.value) return;
  const other = otherFor(theme);
  if (other?.paused) other.play().catch(() => {});
}

function onPause(theme: Theme) {
  if (theme !== active.value) return;
  otherFor(theme)?.pause();
}

function onSeeked(theme: Theme) {
  if (theme !== active.value) return;
  const source = videoFor(theme);
  const other = otherFor(theme);
  if (source && other && Math.abs(other.currentTime - source.currentTime) > 0.05) {
    try {
      other.currentTime = source.currentTime;
    } catch {
      // Ignore seek errors if the hidden stream is not seekable yet.
    }
  }
}
</script>

<template>
  <div v-if="ready" class="ocproxy-demo-shell">
    <video
      ref="darkVideo"
      class="ocproxy-demo"
      :class="{ 'is-active': active === 'dark' }"
      :src="sources.dark.src"
      :poster="sources.dark.poster"
      :controls="active === 'dark'"
      :tabindex="active === 'dark' ? 0 : -1"
      :aria-hidden="active !== 'dark'"
      muted
      loop
      playsinline
      preload="auto"
      aria-label="ocproxy demo: add providers, mint scoped tokens, test in the Playground, enforce policies, and track usage"
      @play="onPlay('dark')"
      @pause="onPause('dark')"
      @seeked="onSeeked('dark')"
    >
      Your browser cannot play this video. <a :href="sources.dark.src">Download the ocproxy demo</a>.
    </video>
    <video
      ref="lightVideo"
      class="ocproxy-demo"
      :class="{ 'is-active': active === 'light' }"
      :src="sources.light.src"
      :poster="sources.light.poster"
      :controls="active === 'light'"
      :tabindex="active === 'light' ? 0 : -1"
      :aria-hidden="active !== 'light'"
      muted
      loop
      playsinline
      preload="auto"
      aria-label="ocproxy demo: add providers, mint scoped tokens, test in the Playground, enforce policies, and track usage"
      @play="onPlay('light')"
      @pause="onPause('light')"
      @seeked="onSeeked('light')"
    >
      Your browser cannot play this video. <a :href="sources.light.src">Download the ocproxy demo</a>.
    </video>
  </div>
  <div v-else class="ocproxy-demo ocproxy-demo-placeholder" aria-hidden="true" />
</template>
