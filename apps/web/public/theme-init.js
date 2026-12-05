// Runs before first paint to avoid a flash of the wrong theme. Keep in sync with src/lib/theme.ts.
(function () {
  var stored = null;
  try {
    stored = localStorage.getItem('hort.theme');
  } catch (e) {
    // Storage may be unavailable (privacy mode); fall back to the system preference.
  }
  var dark =
    stored === 'dark' ||
    (stored !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  // Accent color and contrast (src/lib/appearance.ts).
  var accent = null;
  var contrast = null;
  try {
    accent = localStorage.getItem('hort.accent');
    contrast = localStorage.getItem('hort.contrast');
  } catch (e) {
    // Storage unavailable: defaults.
  }
  if (accent && /^(amber|blue|green|purple|rose)$/.test(accent)) {
    document.documentElement.setAttribute('data-accent', accent);
  }
  if (contrast === 'more') document.documentElement.setAttribute('data-contrast', 'more');
})();
