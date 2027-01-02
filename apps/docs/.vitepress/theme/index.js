import DefaultTheme from 'vitepress/theme';
import './custom.css';
import DemoVideo from './DemoVideo.vue';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('DemoVideo', DemoVideo);
  },
  setup() {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      for (const video of document.querySelectorAll('video.ocproxy-demo')) {
        const element = video;
        if (media.matches) {
          element.removeAttribute('autoplay');
          element.pause();
        }
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', apply, { once: true });
    } else {
      apply();
    }
    media.addEventListener('change', apply);
  },
};
