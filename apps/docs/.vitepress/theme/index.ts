import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import { h } from 'vue';

import './custom.css';
import { registerDocsSidebar } from './sidebar';

function layoutTextures() {
  return h('div', { class: 'ocp-docs-textures', 'aria-hidden': 'true' }, [
    h('div', { class: 'ocp-docs-textures__dots' }),
    h('div', { class: 'ocp-docs-textures__glow' }),
    h('div', { class: 'ocp-docs-textures__grain' }),
  ]);
}

export default {
  extends: DefaultTheme,
  enhanceApp() {
    if (typeof window === 'undefined') return;
    registerDocsSidebar();
  },
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'layout-top': layoutTextures,
    }),
} satisfies Theme;
