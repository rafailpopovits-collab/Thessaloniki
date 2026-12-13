/* Runs before the page is drawn, so a saved theme never flashes the default one. */
(() => {
  'use strict';
  const KEY = 'thessaloniki-trip:theme';
  const THEMES = [
    ['starry', 'Starry Night', '#14213d'],
    ['olive', 'Olive grove', '#1c2618'],
    ['byzantine', 'Byzantine', '#261a30'],
    ['dusk', 'Waterfront dusk', '#2a1f2b'],
    ['graphite', 'Graphite', '#161718'],
    ['bougatsa', 'Bougatsa (light)', '#f6edda'],
  ];
  let current = 'starry';

  const meta = (name, value) => {
    const el = document.querySelector(`meta[name="${name}"]`);
    if (el) el.setAttribute('content', value);
  };

  function apply(id) {
    const theme = THEMES.find((t) => t[0] === id) || THEMES[0];
    const light = theme[0] === 'bougatsa';
    current = theme[0];
    document.documentElement.dataset.theme = current;
    meta('theme-color', theme[2]);
    meta('color-scheme', light ? 'light' : 'dark');
    meta('apple-mobile-web-app-status-bar-style', light ? 'default' : 'black-translucent');
  }

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* private tab */ }
  apply(saved);

  window.tripTheme = {
    list: THEMES,
    get current() { return current; },
    set(id, keep) {
      apply(id);
      if (keep) try { localStorage.setItem(KEY, current); } catch (e) { /* private tab */ }
    },
  };
})();
