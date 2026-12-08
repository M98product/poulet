// Runs before first paint (classic blocking script in <head>): picks the theme
// so the page never flashes the wrong colours, and raises the loading curtain.
(function () {
  var d = document.documentElement, t = null;
  try { t = localStorage.getItem('kyanos.theme'); } catch (e) {}
  if (!t) t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (t === 'dark') d.classList.add('dark');
  var first = true; try { first = !sessionStorage.getItem('kyanos.seen'); sessionStorage.setItem('kyanos.seen', '1'); } catch (e) {}
  d.classList.add('pl', first ? 'pl-first' : 'pl-nav');
  // safety: never keep the curtain more than 4 s
  setTimeout(function () { d.classList.remove('pl', 'pl-first', 'pl-nav', 'leaving'); }, 4000);
})();
