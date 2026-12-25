// Runs before the first paint so the page never flashes in the wrong theme.
(function () {
  var theme = 'dark';
  try {
    theme = localStorage.getItem('atlas:theme') || 'dark';
  } catch (error) {
    // Storage can be blocked. Dark is fine then.
  }
  if (theme === 'system') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#fafaf7' : '#08090a';
})();
