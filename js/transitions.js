// Loading curtain + page-to-page transitions + hover prefetch.
const d = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const t0 = performance.now();

export function revealPage() {
  const min = d.classList.contains('pl-first') && !reduce ? 900 : 0;   // let the first-visit loader breathe
  const ready = Promise.all([document.fonts ? document.fonts.ready : null, new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))]);
  ready.then(() => setTimeout(() => {
    d.classList.remove('pl', 'pl-first', 'pl-nav', 'leaving');
    setTimeout(() => d.classList.add('loaded'), 120);                      // intro animations start as the curtain lifts
  }, Math.max(0, min - (performance.now() - t0))));
}

function internal(a) {
  if (!a || a.target === '_blank' || a.hasAttribute('download')) return false;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return false;
  if (u.pathname === location.pathname && u.hash) return false;            // same-page anchor / explorer routes
  return /\.html$|\/$|^[^.]*$/.test(u.pathname.split('/').pop() || '/');
}

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]'); if (!internal(a)) return;
  e.preventDefault();
  d.classList.add('leaving');
  setTimeout(() => { location.href = a.href; }, reduce ? 0 : 260);
});
// coming back with the back button (bfcache): drop the curtain
addEventListener('pageshow', (e) => { if (e.persisted) { d.classList.remove('pl', 'pl-first', 'pl-nav', 'leaving'); d.classList.add('loaded'); } });

// prefetch pages on hover so the next one is instant
const seen = new Set();
document.addEventListener('pointerover', (e) => {
  const a = e.target.closest && e.target.closest('a[href]'); if (!internal(a)) return;
  const u = new URL(a.href, location.href); u.hash = '';
  if (seen.has(u.href)) return; seen.add(u.href);
  const l = document.createElement('link'); l.rel = 'prefetch'; l.href = u.href; document.head.appendChild(l);
});
