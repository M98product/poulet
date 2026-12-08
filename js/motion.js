// Scroll & load animations: engravings that draw themselves, sections that rise
// into view, rules that extend, numbers that count, a scroll progress bar.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const REVEAL = [
  '.section-title', '.section-sub', '.constellation', 
  '.row', '.step', '.three > div', '.grid-cards > *', '.stat', '.kv', '.table', 'pre.code',
  '.split > *', '.card-inset', '.notice', '.log', 'section .heading', '.chips',
];

let io;
function observer() {
  if (io) return io;
  io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const el = e.target; io.unobserve(el);
      el.classList.add('in');
      if (el.classList.contains('art')) drawArt(el);
      if (el.matches('[data-count]')) countUp(el);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  return io;
}

export function scanReveal(root = document) {
  if (reduce) return;
  const o = observer();
  const groups = new Map();
  for (const el of root.querySelectorAll(REVEAL.join(','))) {
    if (el.closest('.hero-copy') || el.closest('.site-header') || el.closest('#site-footer') || el.dataset.rv || el.closest('[data-no-reveal]')) continue;
    if (el.parentElement && el.parentElement.closest('.reveal:not(.in)') && !el.matches('.row,.step,.stat,.three > div,.grid-cards > *')) continue;
    el.dataset.rv = '1'; el.classList.add('reveal');
    // stagger siblings
    const p = el.parentElement; const i = groups.get(p) || 0; groups.set(p, i + 1);
    el.style.setProperty('--d', `${Math.min(i, 6) * 0.08}s`);
    o.observe(el);
  }
  for (const el of root.querySelectorAll('.rows, .steps')) { if (!el.classList.contains('rule-draw')) { el.classList.add('rule-draw'); o.observe(el); } }
  for (const el of root.querySelectorAll('.footer-grid')) { if (!el.dataset.rv) { el.dataset.rv = '1'; el.classList.add('reveal'); o.observe(el); } }
}

// Engraving draw-in: every stroked shape traces itself, hatch fills fade in after.
export function prepareArt(el) {
  if (el.dataset.prepared) return;
  const svg = el.querySelector('svg'); if (!svg) return;
  el.dataset.prepared = '1';
  if (reduce) { el.classList.add('art-ready', 'drawn'); return; }
  const onLoad = el.classList.contains('hero-art') || el.classList.contains('page-art');
  const slow = el.classList.contains('hero-art') ? 0.85 : onLoad ? 0.7 : 0.8;          // the hero takes its time
  const shapes = [...svg.querySelectorAll('path, line, ellipse, rect, circle, polyline')].filter((s) => !s.closest('defs, pattern, .spark'));
  const stroked = shapes.filter((s) => s.getAttribute('stroke'));
  stroked.forEach((s, i) => {
    let len = 0; try { len = s.getTotalLength(); } catch {}
    if (!len) return;
    const k = i / stroked.length;
    s.dataset.d = '1';
    if ((s.getAttribute('fill') || '').startsWith('url(')) s.style.fillOpacity = '0';
    s.style.strokeDasharray = `${len} ${len}`; s.style.strokeDashoffset = `${len}`;
    s.style.setProperty('--d', `${(k * 1.4 * slow).toFixed(2)}s`);
    s.style.setProperty('--dur', `${(Math.min(2.4, 0.8 + len / 900) * slow).toFixed(2)}s`);
    s.style.setProperty('--fd', `${(k * 1.4 * slow + 0.9 * slow).toFixed(2)}s`);
  });
  for (const s of shapes) if (!s.getAttribute('stroke') && (s.getAttribute('fill') || '').startsWith('url(')) { s.classList.add('fill-in'); s.style.setProperty('--d', `${(1.6 * slow).toFixed(2)}s`); }
  const sparks = [...svg.querySelectorAll('.spark')];
  sparks.forEach((sp, i) => { sp.classList.add('spark-wait'); sp.dataset.delay = String(Math.round((1.9 * slow + i * 0.18) * 1000)); });
  svg.getBoundingClientRect();                                        // commit the "undrawn" state with no transition…
  for (const s of svg.querySelectorAll('[data-d]')) { s.classList.add('draw'); if (s.style.fillOpacity === '0') { s.style.fillOpacity = ''; s.classList.add('hatch'); } }
  svg.getBoundingClientRect();                                        // …then switch transitions on
  el.classList.add('art-ready');
  observer().observe(el);
}
function drawArt(el) {
  const svg = el.querySelector('svg'); if (!svg || el.classList.contains('drawn')) return;
  const go = () => {
    if (document.documentElement.classList.contains('pl')) { setTimeout(go, 80); return; }   // wait for the curtain
    for (const s of svg.querySelectorAll('.draw')) s.style.strokeDashoffset = '0';
    for (const sp of svg.querySelectorAll('.spark-wait')) setTimeout(() => sp.classList.replace('spark-wait', 'spark-pop'), +sp.dataset.delay);
    el.classList.add('drawn');
  };
  // two frames so the browser paints the empty state first; the hero waits for the title
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go, el.classList.contains('hero-art') || el.classList.contains('page-art') ? 200 : 0)));
}

// numbers count up the first time they scroll into view (and when they first get a value)
export function watchCount(el) {
  if (reduce) return;
  el.setAttribute('data-count', '');
  new MutationObserver(() => { if (el._self) return; el._final = el.textContent; if (el.classList.contains('in') && !el.dataset.counted) countUp(el); })
    .observe(el, { childList: true, characterData: true, subtree: true });
  observer().observe(el);
}
function countUp(el) {
  if (el.dataset.counted) return;
  const target = el._final ?? el.textContent; const m = target.match(/^([\d,]+(?:\.\d+)?)(.*)$/); if (!m) return;
  el.dataset.counted = '1';
  const end = parseFloat(m[1].replace(/,/g, '')); const dec = (m[1].split('.')[1] || '').length; const suffix = m[2];
  const t0 = performance.now(); const dur = 1300; el.classList.add('counting');
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur); const v = end * (1 - Math.pow(1 - k, 3));
    el._self = true;
    el.textContent = k < 1 ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suffix : (el._final ?? target);
    el._self = false;
    if (k < 1) requestAnimationFrame(step); else el.classList.remove('counting');
  };
  requestAnimationFrame(step);
}

function heroIntro() {
  const h1 = document.querySelector('.hero h1, .page-head h1');
  if (h1 && !h1.dataset.split && !reduce) {
    h1.dataset.split = '1';
    const parts = h1.innerHTML.split(/<br\s*\/?>/i);
    h1.innerHTML = parts.map((p, i) => `<span class="line-mask"><span style="--d:${0.1 + i * 0.12}s">${p.trim()}</span></span>`).join('');
    const rest = h1.parentElement.querySelectorAll(':scope > p, :scope > .btn-row, :scope > div');
    rest.forEach((el, i) => { el.classList.add('fade-load'); el.style.setProperty('--d', `${0.35 + i * 0.12}s`); });
  }
}

function scrollFx() {
  const bar = document.createElement('div'); bar.className = 'scroll-progress'; document.body.appendChild(bar);
  const head = document.getElementById('site-header');
  const hero = document.querySelector('.hero-art');
  let ticking = false;
  const update = () => {
    ticking = false;
    const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    head?.classList.toggle('scrolled', y > 8);
    if (hero && !reduce && y < 1200) hero.style.transform = `translateY(${y * 0.12}px)`;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}

export function initMotion() {
  document.getElementById('site-header')?.classList.add('site-header-wrap');
  heroIntro(); scrollFx(); scanReveal();
  for (const el of document.querySelectorAll('.stat .num, .big-num')) if (!el.children.length) watchCount(el);
}
