// Runs before the app so the first paint is already light or dark, in your colors.
// Kept as a file because the page's security policy blocks inline scripts.
try {
  var a = localStorage.getItem('caddy-appearance') || 'auto'
  var dark = a === 'dark' || (a === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  if (dark) document.querySelector('meta[name="theme-color"]').setAttribute('content', '#000000')
  document.documentElement.dataset.scheme = localStorage.getItem('caddy-scheme') || 'green'
} catch {
  // Storage blocked: the app sets the theme itself once it loads.
}
