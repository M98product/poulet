import { CONFIG } from './config.js';
import { formatUnits } from './chain/core.js';
import { initMotion, prepareArt, scanReveal } from './motion.js';
import { revealPage } from './transitions.js';
export { scanReveal };

const NAV = [['Network', 'network.html'], ['Mine', 'mine.html'], ['Wallet', 'wallet.html'], ['Explorer', 'explorer.html'], ['Docs', 'docs.html']];
const sun = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const moon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const menu = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

export function applyTheme() {
  let t = null; try { t = localStorage.getItem('kyanos.theme'); } catch {}
  if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', t === 'dark');
}
applyTheme();

export function mountChrome() {
  const here = location.pathname.split('/').pop() || 'index.html';
  const h = document.getElementById('site-header');
  if (h) {
    h.innerHTML = `<header class="site-header wrap">
      <a class="brand" href="index.html" aria-label="${CONFIG.name} home"><img src="brand/emblem-256.png" alt=""><span>${CONFIG.name.toLowerCase()}</span></a>
      <nav class="nav" aria-label="Site">${NAV.map(([l, u]) => `<a href="${u}" class="${u === here ? 'active' : ''}">${l}</a>`).join('')}</nav>
      <div class="header-actions">
        ${caBox('nav')}
        <button class="icon-btn" id="theme-btn" aria-label="Toggle theme"></button>
        <button class="icon-btn menu-btn" id="menu-btn" aria-label="Menu">${menu}</button>
        <a class="btn btn-spark sm" href="mine.html">Start mining</a>
      </div></header>
      <div class="wrap"><nav class="mobile-nav" id="mobile-nav">${NAV.map(([l, u]) => `<a href="${u}">${l}</a>`).join('')}</nav></div>`;
    const tb = document.getElementById('theme-btn');
    const paint = () => { tb.innerHTML = document.documentElement.classList.contains('dark') ? sun : moon; };
    paint();
    tb.onclick = () => { const d = !document.documentElement.classList.contains('dark'); const root = document.documentElement; root.classList.add('theme-fade'); root.classList.toggle('dark', d); setTimeout(() => root.classList.remove('theme-fade'), 450); try { localStorage.setItem('kyanos.theme', d ? 'dark' : 'light'); } catch {} paint(); };
    document.getElementById('menu-btn').onclick = () => document.getElementById('mobile-nav').classList.toggle('open');
  }
  const f = document.getElementById('site-footer');
  if (f) {
    f.innerHTML = `<footer class="site-footer wrap"><div class="card-inset footer-grid pad">
      <img src="brand/emblem-256.png" alt="${CONFIG.name} emblem">
      <div><div class="name">${CONFIG.name.toLowerCase()}</div>
        <div class="muted" style="font-size:14px;margin-top:6px">Independent Proof-of-Work Layer 1. Permissionless mining, EVM smart contracts, post-quantum keys.</div>
        <div style="margin-top:14px">${caBox()}</div></div>
      <div class="footer-links"><a href="network.html">Network</a><a href="docs.html">Docs</a><a href="mine.html">Mine</a><a href="explorer.html">Explorer</a><a href="wallet.html">Wallet</a><a href="${CONFIG.links.github}" target="_blank" rel="noopener">GitHub</a></div>
    </div><p class="disclaimer">A mineable Layer 1 under active development. Nothing on this site is an offer or financial advice.</p></footer>`;
  }
  initMotion();
  loadArt();
  loadCA();
  revealPage();
}

// ---- contract address (edit ca.json on GitHub to set it) ----
const copyIcon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const okIcon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
export function caBox(extra = '') {
  return `<div class="ca-box ${extra}" data-ca><span class="ca-label">CA</span><span class="ca-value">loading…</span><button class="ca-copy" type="button" aria-label="Copy contract address" disabled>${copyIcon}<span>Copy</span></button></div>`;
}
let caValue = null;
export async function loadCA() {
  if (caValue === null) {
    try { const r = await fetch('ca.json?t=' + Date.now(), { cache: 'no-store' }); caValue = String((await r.json()).ca || '').trim(); }
    catch { caValue = String(CONFIG.contract || '').trim(); }
  }
  for (const box of document.querySelectorAll('[data-ca]')) {
    const v = box.querySelector('.ca-value'), b = box.querySelector('.ca-copy');
    if (caValue) {
      v.textContent = box.classList.contains('nav') && caValue.length > 16 ? caValue.slice(0, 6) + '…' + caValue.slice(-4) : caValue;
      v.title = caValue; b.disabled = false; box.classList.add('live');
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(caValue); }
        catch { const t = document.createElement('textarea'); t.value = caValue; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
        b.innerHTML = okIcon + '<span>Copied</span>'; box.classList.add('copied'); toast('Contract address copied');
        setTimeout(() => { b.innerHTML = copyIcon + '<span>Copy</span>'; box.classList.remove('copied'); }, 1600);
      };
    } else { v.textContent = box.classList.contains('nav') ? 'Soon' : 'Coming soon'; box.classList.add('soon'); }
  }
}

export async function loadArt() {
  for (const el of document.querySelectorAll('[data-art]')) {
    if (el.dataset.loaded) continue; el.dataset.loaded = '1';
    try { el.innerHTML = await (await fetch(`art/${el.dataset.art}.svg`)).text(); prepareArt(el); } catch {}
  }
}

export const short = (h, a = 6, b = 4) => (h ? `${h.slice(0, a)}…${h.slice(-b)}` : '—');
export const fmtKyn = (wei, dp = 4) => formatUnits(wei || 0, dp);
export function fmtNum(n, d = 0) { return n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }); }
export function fmtHash(h) { if (!h) return '0 H/s'; const u = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s']; let i = 0; while (h >= 1000 && i < u.length - 1) { h /= 1000; i++; } return `${h.toFixed(h >= 100 ? 0 : h >= 10 ? 1 : 2)} ${u[i]}`; }
export function fmtDiff(d) { const n = Number(d); if (n >= 1e9) return (n / 1e9).toFixed(2) + ' G'; if (n >= 1e6) return (n / 1e6).toFixed(2) + ' M'; if (n >= 1e3) return (n / 1e3).toFixed(1) + ' k'; return String(n); }
export function ago(ts) { const s = Math.max(0, Math.floor(Date.now() / 1000 - ts)); if (s < 5) return 'just now'; if (s < 60) return s + 's ago'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return Math.floor(s / 86400) + 'd ago'; }
export function toast(msg) { let t = document.querySelector('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); } t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 1800); }
export async function copy(v) { try { await navigator.clipboard.writeText(v); toast('Copied'); } catch { toast('Copy failed'); } }
document.addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy); });
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function modeBadge(client) {
  return client.mode === 'remote'
    ? `<span class="pill"><span class="dot live"></span>Connected · ${esc(client.label)} · chain ${client.chainId}</span>`
    : `<span class="pill"><span class="dot live"></span>Devnet running in your browser · chain ${client.chainId}</span>`;
}
export const cubeSvg = '<svg class="cube" viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M17 3 30 10 17 17 4 10Z" fill="var(--background)"/><path d="M4 10 17 17 17 31 4 24Z"/><path d="M30 10 17 17 17 31 30 24Z"/><path d="M8 14.5v7M11 16v7M24 15.5v7M27 14v7" stroke-width=".8"/></svg>';
