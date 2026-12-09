// Kovan Wallet — app
'use strict';
(() => {
const { ethers } = window;

// ---------------------------------------------------------------- config
const CHAIN_ID = 99901;
const RPC_URL = 'https://rpc.elysium.kinetiq.xyz';
const EXPLORER = 'https://elysium.kinetiq.xyz';
const PRICE_API = 'https://api.hyperliquid.xyz/info';
const PATH = "m/44'/60'/0'/0/0";
const LS = { hist: 'kovan.history.v1', fails: 'kovan.fails.v1', prefs: 'kovan.prefs.v1' };

const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, batchMaxCount: 1 });

// ---------------------------------------------------------------- state
const S = {
  address: null,          // set when unlocked (signature 1)
  tab: 'wallet',
  balance: null,          // bigint wei
  block: null,
  chainOk: null,
  latency: null,
  price: null, prevPx: null,
  pending: null,          // onboarding: { payload, address }
  replace: false,
  draft: null,            // send draft
  lastActive: Date.now(),
  timers: [],
};
const prefs = Object.assign({ autolock: 5 }, readJSON(LS.prefs, {}));

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = () => $('#root');
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function readJSON(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const short = (a) => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function fmtHype(wei, max = 6) {
  if (wei == null) return '—';
  const s = ethers.formatEther(wei);
  const [i, f = ''] = s.split('.');
  const ff = f.slice(0, max).replace(/0+$/, '');
  return Number(i).toLocaleString('en-US') + (ff ? '.' + ff : '');
}
function fmtUsd(n) {
  if (n == null || !isFinite(n)) return '—';
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const weiToUsd = (wei) => (S.price == null || wei == null) ? null : Number(ethers.formatEther(wei)) * S.price;

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200);
}
async function copySecure(text, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label + ' · clipboard clears in 60 s');
    setTimeout(async () => { try { if (document.hasFocus()) await navigator.clipboard.writeText(''); } catch {} }, 60000);
  } catch { toast('Copy failed'); }
}

const I = {
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 9l13-4"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>',
  recv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M17 7 7 17M16 17H7V8"/></svg>',
  hist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  words: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h4M7 13h10M7 17h6"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>',
  left: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="m15 6-6 6 6 6"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  ext: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 17 17 7M8 7h9v9"/></svg>',
};
const cross = (p) => `<svg class="cross ${p}" viewBox="0 0 11 11"><path d="M5.5 0v11M0 5.5h11" stroke="currentColor"/></svg>`;
const alertBox = (kind, html) => `<div class="alert ${kind}">${kind === 'info' || kind === 'ok' ? I.info : I.warn}<div>${html}</div></div>`;

// ---------------------------------------------------------------- brute-force throttle
function failState() { return readJSON(LS.fails, { n: 0, until: 0 }); }
function failWait() { const f = failState(); return Math.max(0, f.until - Date.now()); }
function registerFail() {
  const f = failState(); f.n += 1;
  if (f.n >= 5) f.until = Date.now() + Math.min(30000 * 2 ** (f.n - 5), 30 * 60000);
  writeJSON(LS.fails, f);
}
function clearFails() { writeJSON(LS.fails, { n: 0, until: 0 }); }

// ---------------------------------------------------------------- network
async function checkChain() {
  const t0 = performance.now();
  try {
    const id = await provider.send('eth_chainId', []);
    S.latency = Math.round(performance.now() - t0);
    S.chainOk = parseInt(id, 16) === CHAIN_ID;
  } catch { S.chainOk = null; S.latency = null; }
  return S.chainOk;
}
async function refreshChain() {
  if (!S.address) return;
  try {
    const [bal, block] = await Promise.all([provider.getBalance(S.address), provider.getBlockNumber()]);
    S.balance = bal; S.block = block;
  } catch {}
  await checkChain();
  paintLive();
}
async function refreshPrice() {
  try {
    const r = await fetch(PRICE_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }), referrerPolicy: 'no-referrer' });
    const [meta, ctxs] = await r.json();
    const i = meta.universe.findIndex(u => u.name === 'HYPE');
    if (i >= 0) { S.price = Number(ctxs[i].markPx); S.prevPx = Number(ctxs[i].prevDayPx); }
  } catch {}
  paintLive();
}
function startLoops() {
  stopLoops();
  refreshChain(); refreshPrice();
  S.timers.push(setInterval(() => { if (!document.hidden) refreshChain(); }, 8000));
  S.timers.push(setInterval(() => { if (!document.hidden) refreshPrice(); }, 30000));
  S.timers.push(setInterval(autoLockTick, 1000));
}
function stopLoops() { S.timers.forEach(clearInterval); S.timers = []; }

// ---------------------------------------------------------------- auto lock
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev => addEventListener(ev, () => { S.lastActive = Date.now(); }, { passive: true }));
function autoLockTick() {
  if (!S.address) return;
  const left = prefs.autolock * 60000 - (Date.now() - S.lastActive);
  const el = $('[data-live="autolock"]');
  if (el) { const s = Math.max(0, Math.ceil(left / 1000)); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  if (left <= 0) lock('Locked after inactivity');
}
function lock(msg) {
  S.address = null; S.balance = null; S.draft = null;
  stopLoops(); closeModal();
  renderUnlock();
  if (msg) toast(msg);
}

// ---------------------------------------------------------------- history / contacts
function history() { return readJSON(LS.hist, []).filter(h => S.address && h.from === S.address); }
function addHistory(h) { const all = readJSON(LS.hist, []); all.unshift(h); writeJSON(LS.hist, all.slice(0, 200)); }
function updateHistory(hash, patch) { const all = readJSON(LS.hist, []); const h = all.find(x => x.hash === hash); if (h) Object.assign(h, patch); writeJSON(LS.hist, all); }
function knownRecipients() { return [...new Set(history().map(h => h.to))]; }

// =================================================================== ONBOARDING
function obShell(inner, top = '') {
  root().innerHTML = `
  <div class="ob">
    <div class="ob-sky" aria-hidden="true"><img src="/img/hero.svg" alt=""></div>
    <div class="ob-top"><a class="brand" href="/"><img src="/img/logo.svg" alt="" width="22" height="22">Kovan</a>${top}</div>
    <div class="ob-center">${inner}</div>
  </div>`;
}

function renderWelcome() {
  S.pending = null;
  obShell(`
  <div class="sheet">
    <div class="sheet-logo"><img src="/img/logo.svg" alt=""></div>
    <div class="sheet-h center"><h1>Kovan Wallet</h1><p>Self-custody on Elysium. Two signatures on every transaction.</p></div>
    <div class="sheet-b">
      ${S.replace ? alertBox('warn', 'Restoring will <b>replace the wallet saved in this browser</b>. Make sure you have its recovery phrase.') : ''}
      <button class="opt" data-go="create"><span class="ic">${I.plus}</span><span><b>Create a new wallet</b><span class="s">New 12-word recovery phrase</span></span><span class="chev">${I.chev}</span></button>
      <button class="opt" data-go="import-phrase"><span class="ic">${I.words}</span><span><b>Import recovery phrase</b><span class="s">12 or 24 words</span></span><span class="chev">${I.chev}</span></button>
      <button class="opt" data-go="import-key"><span class="ic">${I.key}</span><span><b>Import private key</b><span class="s">64 hexadecimal characters</span></span><span class="chev">${I.chev}</span></button>
      ${S.replace ? `<button class="back" data-go="unlock">${I.left} Back to unlock</button>` : ''}
      <p class="hint center">Elysium mainnet · chain 99901 · your keys never leave this browser</p>
    </div>
  </div>`);
  $$('[data-go]').forEach(b => b.onclick = () => {
    const g = b.dataset.go;
    if (g === 'create') renderCreate();
    if (g === 'import-phrase') renderImportPhrase();
    if (g === 'import-key') renderImportKey();
    if (g === 'unlock') { S.replace = false; renderUnlock(); }
  });
}

function renderCreate() {
  const w = ethers.Wallet.createRandom();
  const phrase = w.mnemonic.phrase;
  S.pending = { payload: { type: 'mnemonic', phrase, path: PATH }, address: w.address };
  const words = phrase.split(' ');
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><button class="back" id="bk">${I.left} Back</button><div class="k" style="margin-top:14px">STEP 1 OF 3</div><h1>Your recovery phrase</h1><p>These 12 words are the wallet. Write them on paper, in order. Anyone who has them can take everything.</p></div>
    <div class="sheet-b">
      <div class="words blur" id="words">
        ${words.map((x, i) => `<div class="word"><i>${i + 1}</i><span>${esc(x)}</span></div>`).join('')}
        <div class="words-cover" id="cover"><button id="reveal">${I.eye} Reveal phrase</button></div>
      </div>
      ${alertBox('warn', 'Never type these words into a website, a chat or a screenshot. Kovan will never ask you for them.')}
      <label class="check"><input type="checkbox" id="ok1"> I wrote the 12 words on paper and kept them somewhere safe.</label>
      <button class="btn btn-ink btn-lg btn-block" id="next" disabled>Continue</button>
    </div>
  </div>`);
  $('#bk').onclick = renderWelcome;
  let revealed = false;
  $('#reveal').onclick = () => { $('#words').classList.remove('blur'); $('#cover').remove(); revealed = true; upd(); };
  const upd = () => { $('#next').disabled = !($('#ok1').checked && revealed); };
  $('#ok1').onchange = upd;
  $('#next').onclick = () => renderVerify(words);
}

function renderVerify(words) {
  const idx = []; while (idx.length < 3) { const r = crypto.getRandomValues(new Uint32Array(1))[0] % 12; if (!idx.includes(r)) idx.push(r); }
  idx.sort((a, b) => a - b);
  const wl = ethers.wordlists.en;
  const choices = idx.map(i => {
    const set = new Set([words[i]]);
    while (set.size < 6) set.add(Math.random() < .5 ? words[crypto.getRandomValues(new Uint32Array(1))[0] % 12] : wl.getWord(crypto.getRandomValues(new Uint32Array(1))[0] % 2048));
    return [...set].sort(() => Math.random() - .5);
  });
  const picked = [null, null, null];
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><button class="back" id="bk">${I.left} Back</button><div class="k" style="margin-top:14px">STEP 1 OF 3</div><h1>Check your copy</h1><p>Pick the right word for each position, from your paper.</p></div>
    <div class="sheet-b">
      ${idx.map((i, q) => `<div><div class="vq">Word <b>#${i + 1}</b></div><div class="vchips">${choices[q].map(c => `<button class="vchip" data-q="${q}" data-w="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>`).join('')}
      <button class="btn btn-ink btn-lg btn-block" id="next" disabled>Continue</button>
    </div>
  </div>`);
  $('#bk').onclick = () => { renderCreateKeep(words); };
  $$('.vchip').forEach(b => b.onclick = () => {
    const q = +b.dataset.q;
    $$(`.vchip[data-q="${q}"]`).forEach(x => x.classList.remove('sel', 'wrong'));
    if (b.dataset.w === words[idx[q]]) { b.classList.add('sel'); picked[q] = true; }
    else { b.classList.add('wrong'); picked[q] = false; }
    $('#next').disabled = !picked.every(Boolean);
  });
  $('#next').onclick = renderPassword;
}
function renderCreateKeep(words) {
  // go back to the same phrase (do not regenerate)
  const p = S.pending; renderCreate(); S.pending = p;
  $$('#words .word span').forEach((s, i) => s.textContent = words[i]);
}

function renderImportPhrase() {
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><button class="back" id="bk">${I.left} Back</button><h1 style="margin-top:14px">Import recovery phrase</h1><p>Type your 12 or 24 words, separated by spaces.</p></div>
    <div class="sheet-b">
      <textarea class="input mono" id="ph" rows="4" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="word word word …"></textarea>
      <div class="err" id="err"></div>
      <div id="prev"></div>
      <button class="btn btn-ink btn-lg btn-block" id="next" disabled>Continue</button>
    </div>
  </div>`);
  $('#bk').onclick = renderWelcome;
  const ta = $('#ph');
  ta.oninput = () => {
    const ph = ta.value.trim().toLowerCase().split(/\s+/).join(' ');
    const n = ph ? ph.split(' ').length : 0;
    $('#err').textContent = ''; $('#prev').innerHTML = ''; $('#next').disabled = true; S.pending = null;
    if (![12, 15, 18, 21, 24].includes(n)) return;
    if (!ethers.Mnemonic.isValidMnemonic(ph)) { $('#err').textContent = 'This phrase is not valid. Check the spelling and the order.'; return; }
    const w = ethers.HDNodeWallet.fromPhrase(ph, undefined, PATH);
    S.pending = { payload: { type: 'mnemonic', phrase: ph, path: PATH }, address: w.address };
    $('#prev').innerHTML = alertBox('ok', `Wallet found: <span class="mono">${short(w.address)}</span>`);
    $('#next').disabled = false;
  };
  $('#next').onclick = renderPassword;
}

function renderImportKey() {
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><button class="back" id="bk">${I.left} Back</button><h1 style="margin-top:14px">Import private key</h1><p>Paste the 64-character key of an EVM wallet.</p></div>
    <div class="sheet-b">
      <input class="input mono" id="pk" type="password" autocomplete="off" spellcheck="false" placeholder="0x…">
      <div class="err" id="err"></div>
      <div id="prev"></div>
      <button class="btn btn-ink btn-lg btn-block" id="next" disabled>Continue</button>
    </div>
  </div>`);
  $('#bk').onclick = renderWelcome;
  $('#pk').oninput = (e) => {
    let v = e.target.value.trim(); if (v && !v.startsWith('0x')) v = '0x' + v;
    $('#err').textContent = ''; $('#prev').innerHTML = ''; $('#next').disabled = true; S.pending = null;
    if (!v) return;
    if (!/^0x[0-9a-fA-F]{64}$/.test(v)) { if (v.length > 66) $('#err').textContent = 'Too long for a private key.'; return; }
    try {
      const w = new ethers.Wallet(v);
      S.pending = { payload: { type: 'key', privateKey: w.privateKey }, address: w.address };
      $('#prev').innerHTML = alertBox('ok', `Wallet found: <span class="mono">${short(w.address)}</span>`);
      $('#next').disabled = false;
    } catch { $('#err').textContent = 'This key is not valid.'; }
  };
  $('#next').onclick = renderPassword;
}

function strength(p) {
  let s = 0; if (p.length >= 10) s++; if (p.length >= 14) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++; if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return p.length < 10 ? Math.min(s, 1) : Math.max(1, Math.min(4, s));
}

function renderPassword() {
  if (!S.pending) return renderWelcome();
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><div class="k">STEP 2 OF 3 · SIGNATURE 1</div><h1>Choose a password</h1><p>It opens the wallet and is the first of your two signatures. At least 10 characters.</p></div>
    <div class="sheet-b">
      <label class="field"><span class="field-label">Password</span><input class="input" id="p1" type="password" autocomplete="new-password"><div class="meter" id="m"><i></i><i></i><i></i><i></i></div></label>
      <label class="field"><span class="field-label">Repeat password</span><input class="input" id="p2" type="password" autocomplete="new-password"></label>
      <div class="err" id="err"></div>
      <button class="btn btn-ink btn-lg btn-block" id="next" disabled>Continue</button>
    </div>
  </div>`);
  const upd = () => {
    const a = $('#p1').value, b = $('#p2').value;
    $('#m').dataset.s = a ? strength(a) : 0;
    $('#err').textContent = b && a !== b ? 'The two passwords do not match.' : '';
    $('#next').disabled = !(a.length >= 10 && a === b);
  };
  $('#p1').oninput = upd; $('#p2').oninput = upd;
  $('#next').onclick = () => renderFactor2($('#p1').value);
  $('#p1').focus();
}

function renderFactor2(password, forceCode = false, note = '') {
  const pk = Vault.passkeySupported() && !forceCode;
  obShell(`
  <div class="sheet">
    <div class="sheet-h"><div class="k">STEP 3 OF 3 · SIGNATURE 2</div><h1>${pk ? 'Add your passkey' : 'Choose a signing code'}</h1>
      <p>${pk ? 'Your phone or laptop will confirm every transaction with Face ID, Touch ID, Windows Hello or your screen lock. Its secret never leaves the device.' : 'A second secret, different from your password. Kovan asks for it, with your password, each time you send.'}</p></div>
    <div class="sheet-b">
      ${note}
      ${pk ? `
        <button class="btn btn-ink btn-lg btn-block" id="mk">${I.lock} Create passkey</button>
        <div class="err" id="err"></div>
        <button class="back" id="alt" style="justify-content:center">Use a signing code instead</button>
      ` : `
        <label class="field"><span class="field-label">Signing code</span><input class="input" id="c1" type="password" autocomplete="off"><div class="hint">At least 8 characters, not your password.</div></label>
        <label class="field"><span class="field-label">Repeat signing code</span><input class="input" id="c2" type="password" autocomplete="off"></label>
        <div class="err" id="err"></div>
        <button class="btn btn-ink btn-lg btn-block" id="mk" disabled>Create wallet</button>
        ${Vault.passkeySupported() && forceCode ? `<button class="back" id="alt" style="justify-content:center">Use a passkey instead</button>` : ''}
      `}
    </div>
  </div>`);
  const alt = $('#alt'); if (alt) alt.onclick = () => renderFactor2(password, !forceCode);
  if (pk) {
    $('#mk').onclick = async () => {
      const b = $('#mk'); b.disabled = true; b.innerHTML = '<span class="spin"></span> Waiting for your device…';
      try {
        const reg = await Vault.passkeyRegister('Kovan ' + short(S.pending.address));
        await finishCreate(password, { type: 'passkey', ...reg });
      } catch (e) {
        if (e.message === 'NO_PRF') return renderFactor2(password, true, alertBox('warn', 'Your device made a passkey but cannot produce the secret Kovan needs (PRF). Use a signing code instead.'));
        b.disabled = false; b.innerHTML = `${I.lock} Create passkey`;
        $('#err').textContent = e.name === 'NotAllowedError' ? 'The passkey was cancelled or timed out. Try again.' : (e.message || 'Passkey failed.');
      }
    };
  } else {
    const upd = () => {
      const a = $('#c1').value, b = $('#c2').value;
      let err = '';
      if (a && a === password) err = 'The signing code must be different from your password.';
      else if (b && a !== b) err = 'The two codes do not match.';
      $('#err').textContent = err;
      $('#mk').disabled = !(a.length >= 8 && a === b && a !== password);
    };
    $('#c1').oninput = upd; $('#c2').oninput = upd;
    $('#mk').onclick = async () => {
      const b = $('#mk'); b.disabled = true; b.innerHTML = '<span class="spin"></span> Encrypting…';
      await finishCreate(password, { type: 'code', code: $('#c1').value });
    };
  }
}

async function finishCreate(password, f2) {
  const { payload, address } = S.pending;
  if (S.replace) { Vault.destroy(); S.replace = false; }
  await Vault.create({ payload, address, password, f2 });
  S.pending = null; clearFails();
  obShell(`
  <div class="sheet">
    <div class="sheet-b center" style="padding-top:30px">
      <div class="big-ok">${I.check}</div>
      <h1 style="margin:14px 0 0;font-size:26px;font-weight:500;letter-spacing:-.03em">Wallet ready</h1>
      <p style="margin:6px 0 0;color:var(--ink-2);font-size:14px">Locked twice: password and ${f2.type === 'passkey' ? 'passkey' : 'signing code'}.</p>
      <div class="line-kv" style="text-align:left;margin-top:8px">
        <div><dt>Address</dt><dd class="mono">${short(address)}</dd></div>
        <div><dt>Network</dt><dd>Elysium · 99901</dd></div>
      </div>
      <button class="btn btn-ink btn-lg btn-block" id="go">Open wallet</button>
    </div>
  </div>`);
  $('#go').onclick = () => { S.address = address; enterApp(); };
}

// =================================================================== UNLOCK
function renderUnlock() {
  if (!Vault.exists()) return renderWelcome();
  obShell(`
  <div class="sheet">
    <div class="sheet-logo"><img src="/img/logo.svg" alt=""></div>
    <div class="sheet-h center"><h1>Welcome back</h1><p>Enter your password to open the wallet.</p></div>
    <div class="sheet-b">
      <input class="input" id="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password">
      <div class="err" id="err"></div>
      <button class="btn btn-ink btn-lg btn-block" id="go">Unlock</button>
      <button class="back" id="restore" style="justify-content:center">Forgot it? Restore with your recovery phrase</button>
    </div>
  </div>`);
  const go = async () => {
    const w = failWait();
    if (w) { $('#err').textContent = `Too many attempts. Try again in ${Math.ceil(w / 1000)} s.`; return; }
    const b = $('#go'); b.disabled = true; b.innerHTML = '<span class="spin"></span>';
    try {
      const { address } = await Vault.unlockOuter($('#pw').value);
      clearFails(); S.address = address; enterApp();
    } catch {
      registerFail(); b.disabled = false; b.textContent = 'Unlock';
      $('#err').textContent = 'Wrong password.'; $('#pw').select();
    }
  };
  $('#go').onclick = go;
  $('#pw').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  $('#restore').onclick = () => { S.replace = true; renderWelcome(); };
  $('#pw').focus();
}

// =================================================================== APP SHELL
function enterApp() { S.tab = 'wallet'; S.lastActive = Date.now(); renderShell(); startLoops(); }

function renderShell() {
  const v = Vault.load();
  const tabs = [['wallet', 'Wallet', I.wallet], ['send', 'Send', I.send], ['receive', 'Receive', I.recv], ['activity', 'Activity', I.hist], ['security', 'Security', I.shield]];
  root().innerHTML = `
  <div class="shell">
    <aside class="side">
      <a class="brand" href="/"><img src="/img/logo.svg" alt="" width="20" height="20">Kovan</a>
      <ul class="side-nav">${tabs.map(([k, l, ic]) => `<li><button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ic}<span>${l}</span></button></li>`).join('')}</ul>
      <div class="side-foot"><div class="netcard">
        <div class="r"><span>Network</span><b data-live="net">Elysium</b></div>
        <div class="r"><span>Block</span><b class="tnum" data-live="block">—</b></div>
        <div class="r"><span>Locks in</span><b class="tnum" data-live="autolock">—</b></div>
      </div></div>
    </aside>
    <main class="main">
      <div class="topbar"><h2 id="title"></h2>
        <button class="acct" id="acct" title="Copy address">${short(S.address)} ${I.copy}</button>
        <button class="btn btn-line btn-sm" id="lockbtn" title="Lock">${I.lock.replace('<svg', '<svg width="14" height="14"')}<span class="hide-sm">Lock</span></button>
      </div>
      <div class="content" id="view"></div>
    </main>
    <aside class="rpanel">
      <h3>Where your keys are</h3>
      <dl class="kv">
        <div><dt>Our servers</dt><dd>Nothing</dd></div>
        <div><dt>This browser</dt><dd>Encrypted vault</dd></div>
        <div><dt>Signature 1</dt><dd>Password</dd></div>
        <div><dt>Signature 2</dt><dd>${v.f2.type === 'passkey' ? 'Passkey' : 'Signing code'}</dd></div>
      </dl>
      <h3 style="border-top:0">Network</h3>
      <dl class="kv">
        <div><dt>Chain</dt><dd>Elysium · 99901</dd></div>
        <div><dt>Chain check</dt><dd data-live="chk">…</dd></div>
        <div><dt>RPC</dt><dd class="mono" style="font-size:11px">rpc.elysium.kinetiq.xyz</dd></div>
        <div><dt>Latency</dt><dd class="tnum" data-live="lat">—</dd></div>
        <div><dt>Block</dt><dd class="tnum" data-live="block">—</dd></div>
      </dl>
      <div class="rp-sec"><p>Kovan checks the chain ID before every signature and refuses anything that is not 99901.</p></div>
    </aside>
  </div>`;
  $$('[data-tab]').forEach(b => b.onclick = () => go(b.dataset.tab));
  $('#acct').onclick = () => copySecure(S.address, 'Address copied');
  $('#lockbtn').onclick = () => lock('Wallet locked');
  renderView();
}
function go(tab) {
  S.tab = tab; if (tab !== 'send') S.draft = null;
  $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  renderView(); window.scrollTo(0, 0);
}
function renderView() {
  const titles = { wallet: 'Wallet', send: 'Send HYPE', receive: 'Receive', activity: 'Activity', security: 'Security' };
  $('#title').textContent = titles[S.tab];
  ({ wallet: viewWallet, send: viewSend, receive: viewReceive, activity: viewActivity, security: viewSecurity })[S.tab]();
  paintLive();
}

function paintLive() {
  const set = (k, v) => $$(`[data-live="${k}"]`).forEach(e => { if (e.textContent !== v) e.textContent = v; });
  set('block', S.block != null ? S.block.toLocaleString('en-US') : '—');
  set('lat', S.latency != null ? S.latency + ' ms' : '—');
  $$('[data-live="chk"]').forEach(e => { e.innerHTML = S.chainOk === true ? '<span class="ok-t">99901 ✓</span>' : S.chainOk === false ? '<span class="bad-t">Wrong chain</span>' : '<span class="warn-t">Unreachable</span>'; });
  $$('[data-live="net"]').forEach(e => { e.innerHTML = `<span class="dot ${S.chainOk === true ? 'ok' : S.chainOk === false ? 'bad' : 'warn'}"></span> Elysium`; });
  set('bal', S.balance != null ? fmtHype(S.balance, 6) : '—');
  const usd = weiToUsd(S.balance);
  set('usd', usd != null ? '≈ ' + fmtUsd(usd) : '');
  set('px', S.price != null ? fmtUsd(S.price) : '—');
  $$('[data-live="chg"]').forEach(e => {
    if (S.price == null || !S.prevPx) { e.textContent = ''; return; }
    const c = (S.price / S.prevPx - 1) * 100;
    e.className = 'chg ' + (c >= 0 ? 'up' : 'down'); e.textContent = (c >= 0 ? '+' : '') + c.toFixed(2) + '%';
  });
  if (S.tab === 'send') updateSendMeta();
}

// ---------------------------------------------------------------- views
function viewWallet() {
  const h = history().slice(0, 4);
  $('#view').innerHTML = `
  <div class="fadein">
    <div class="bal tnum"><span data-live="bal">—</span><span class="u">HYPE</span></div>
    <div class="bal-sub tnum"><span data-live="usd"></span></div>
    <div class="acts">
      <button class="act" data-to="send">${I.send}Send</button>
      <button class="act" data-to="receive">${I.recv}Receive</button>
      <button class="act" data-to="activity">${I.hist}Activity</button>
    </div>
    <div class="box">
      <div class="box-h"><span>Assets</span><span>Elysium</span></div>
      <div class="row"><span class="tok hype">H</span><span class="grow"><span class="t">HYPE</span><br><span class="s">Native gas token · <span data-live="px">—</span> <span data-live="chg"></span></span></span><span class="r"><span class="t tnum" data-live="bal">—</span><br><span class="s tnum" data-live="usd"></span></span></div>
    </div>
    <div class="box">
      <div class="box-h"><span>Recent</span><a href="#" data-to="activity">See all</a></div>
      ${h.length ? h.map(txRow).join('') : `<div class="empty">No transactions sent from this browser yet.</div>`}
    </div>
  </div>`;
  $$('[data-to]').forEach(b => b.onclick = (e) => { e.preventDefault(); go(b.dataset.to); });
}

function txRow(t) {
  const st = t.status === 'confirmed' ? '<span class="s ok-t">Confirmed</span>' : t.status === 'failed' ? '<span class="s bad-t">Failed</span>' : '<span class="s warn-t">Pending</span>';
  return `<a class="row" href="${EXPLORER}/tx/${t.hash}" target="_blank" rel="noopener noreferrer">
    <span class="tok tx">${I.send}</span>
    <span class="grow"><span class="t">Sent ${esc(t.amount)} HYPE</span><br><span class="s">to ${short(t.to)} · ${new Date(t.time).toLocaleString()}</span></span>
    <span class="r">${st}</span></a>`;
}

// ---------------- send
function viewSend() {
  const d = S.draft || { to: '', amount: '' };
  $('#view').innerHTML = `
  <div class="stack fadein">
    <label class="field"><span class="field-label">Recipient address</span>
      <input class="input mono" id="to" value="${esc(d.to)}" placeholder="0x…" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
    <div id="to-info"></div>
    <label class="field"><span class="field-label">Amount</span>
      <div class="amt-wrap"><input class="input tnum" id="amt" value="${esc(d.amount)}" inputmode="decimal" placeholder="0.00" autocomplete="off">
      <div class="amt-tools"><span>HYPE</span><button class="mini" id="max">Max</button></div></div>
      <div class="hint tnum" id="amt-info">Available: <span data-live="bal">—</span> HYPE</div></label>
    <dl class="line-kv">
      <div><dt>Network</dt><dd>Elysium · 99901</dd></div>
      <div><dt>Network fee</dt><dd class="tnum" id="fee">—</dd></div>
    </dl>
    <div class="err" id="err"></div>
    <button class="btn btn-ink btn-lg btn-block" id="review" disabled>Review</button>
  </div>`;
  $('#to').oninput = () => { onSendInput(); };
  $('#amt').oninput = () => { const el = $('#amt'); el.value = el.value.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'); onSendInput(); };
  $('#max').onclick = async () => {
    const fee = await estimateFee(validTo() || S.address, 0n);
    if (S.balance == null || fee == null) return toast('Balance not loaded yet');
    const max = S.balance - fee.total * 12n / 10n; // 20% headroom on the fee
    $('#amt').value = max > 0n ? ethers.formatEther(max) : '0';
    onSendInput();
  };
  $('#review').onclick = buildReview;
  onSendInput();
}
function validTo() {
  const v = ($('#to')?.value || '').trim();
  try { return ethers.getAddress(v); } catch { return null; }
}
let feeT, lastFee = null;
async function estimateFee(to, value) {
  try {
    const [gas, fd] = await Promise.all([
      provider.estimateGas({ from: S.address, to, value }).catch(() => 21000n),
      provider.getFeeData(),
    ]);
    const gasLimit = gas * 12n / 10n;
    const maxFee = fd.maxFeePerGas ?? fd.gasPrice;
    return { gasLimit, maxFee, prio: fd.maxPriorityFeePerGas ?? 0n, legacy: fd.maxFeePerGas == null, total: gasLimit * maxFee };
  } catch { return null; }
}
function onSendInput() {
  const raw = $('#to').value.trim(), amt = $('#amt').value.trim();
  S.draft = { to: raw, amount: amt };
  const info = $('#to-info'); let err = '';
  let to = null;
  if (raw) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) err = 'This is not an Elysium (EVM) address.';
    else { try { to = ethers.getAddress(raw); } catch { err = 'The capital letters of this address do not match its checksum. It may have been altered.'; } }
  }
  if (to && to === ethers.ZeroAddress) { err = 'Sending to the zero address burns the funds.'; to = null; }
  info.innerHTML = to ? `<div class="addr-big">${hl(to)}</div>` : '';
  let value = null;
  if (amt) { try { value = ethers.parseEther(amt); } catch { err = err || 'Invalid amount.'; } }
  if (value != null && value <= 0n) value = null;
  if (value != null && S.balance != null && value > S.balance) err = err || 'Amount is higher than your balance.';
  $('#err').textContent = err;
  $('#review').disabled = !(to && value && !err);
  clearTimeout(feeT);
  if (to) feeT = setTimeout(async () => { lastFee = await estimateFee(to, value || 0n); updateSendMeta(); }, 350);
  updateSendMeta();
}
function updateSendMeta() {
  const f = $('#fee'); if (!f) return;
  f.textContent = lastFee ? `${fmtHype(lastFee.total, 8)} HYPE max` + (S.price ? ` · ${fmtUsd(weiToUsd(lastFee.total))}` : '') : '—';
}
function hl(a) { return `<b>${a.slice(0, 6)}</b><span>${a.slice(6, -6)}</span><b>${a.slice(-6)}</b>`; }

async function buildReview() {
  const to = validTo(); const value = ethers.parseEther($('#amt').value.trim());
  const b = $('#review'); b.disabled = true; b.innerHTML = '<span class="spin"></span> Checking…';
  const [code, fee, ok] = await Promise.all([provider.getCode(to).catch(() => '0x'), estimateFee(to, value), checkChain()]);
  b.disabled = false; b.textContent = 'Review';
  if (ok !== true) { $('#err').textContent = ok === false ? 'The RPC is not on Elysium (99901). Kovan refuses to sign.' : 'Elysium RPC unreachable. Try again in a moment.'; return; }
  if (!fee) { $('#err').textContent = 'Could not estimate the network fee. Try again.'; return; }
  if (S.balance != null && value + fee.total > S.balance) { $('#err').textContent = 'Not enough HYPE to cover the amount plus the network fee.'; return; }

  const known = knownRecipients();
  const isKnown = known.includes(to);
  const twin = !isKnown && known.find(k => k.slice(2, 6).toLowerCase() === to.slice(2, 6).toLowerCase() && k.slice(-4).toLowerCase() === to.slice(-4).toLowerCase());
  const warns = [];
  if (twin) warns.push(alertBox('bad', `<b>Look-alike address.</b> It starts and ends like one you sent to before, but the middle is different. This is how address-poisoning scams work.<div class="compare" style="margin-top:8px"><div><em>Used before</em>${hl(twin)}</div><div><em>This one</em>${hl(to)}</div></div>`));
  else if (!isKnown) warns.push(alertBox('warn', 'First time sending to this address. Check every character with the person you are paying.'));
  if (to === S.address) warns.push(alertBox('info', 'This is your own address.'));
  if (code && code !== '0x') warns.push(alertBox('info', 'This address is a smart contract. Make sure it accepts HYPE.'));

  S.draft = { ...S.draft, review: { to, value, fee } };
  const usd = weiToUsd(value);
  $('#view').innerHTML = `
  <div class="stack fadein">
    <button class="back" id="bk">${I.left} Edit</button>
    <div><div class="field-label">You send</div><div class="bal tnum" style="font-size:40px">${fmtHype(value, 8)}<span class="u">HYPE</span></div>${usd != null ? `<div class="bal-sub tnum">≈ ${fmtUsd(usd)}</div>` : ''}</div>
    <dl class="line-kv">
      <div><dt>From</dt><dd class="mono" style="font-size:13px">${short(S.address)}</dd></div>
      <div><dt>To</dt><dd><div class="addr-big" style="text-align:right">${hl(to)}</div></dd></div>
      <div><dt>Network</dt><dd>Elysium · chain 99901 <span class="ok-t">✓</span></dd></div>
      <div><dt>Network fee (max)</dt><dd class="tnum">${fmtHype(fee.total, 8)} HYPE</dd></div>
      <div><dt>Total (max)</dt><dd class="tnum">${fmtHype(value + fee.total, 8)} HYPE</dd></div>
      <div><dt>Signatures</dt><dd>2 of 2 required</dd></div>
    </dl>
    ${warns.join('')}
    ${twin ? `<label class="check"><input type="checkbox" id="ack"> I compared every character and I am sure this is the right address.</label>` : ''}
    <button class="btn btn-ink btn-lg btn-block" id="sign" ${twin ? 'disabled' : ''}>Sign and send</button>
  </div>`;
  $('#bk').onclick = () => viewSend();
  if (twin) $('#ack').onchange = (e) => { $('#sign').disabled = !e.target.checked; };
  $('#sign').onclick = () => signModal({ title: `Send ${fmtHype(value, 8)} HYPE`, action: (payload) => sendTx(payload, to, value) });
}

// ---------------- signing modal (2 signatures)
function closeModal() { $('#modal-root').innerHTML = ''; }
function signModal({ title, action, actionLabel = 'Sign' }) {
  const v = Vault.load();
  const isPk = v.f2.type === 'passkey';
  $('#modal-root').innerHTML = `
  <div class="modal" id="mdl"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="mt">
    <div class="sheet-h"><div class="k">DOUBLE SIGNATURE</div><h1 id="mt" style="font-size:22px">${esc(title)}</h1></div>
    <div class="sheet-b" id="mb">
      <div class="sig-steps"><div class="sig-step cur" id="s1"><span class="n">1</span>Password</div><div class="sig-step" id="s2"><span class="n">2</span>${isPk ? 'Passkey' : 'Signing code'}</div></div>
      <div id="st1"><input class="input" id="mpw" type="password" autocomplete="current-password" placeholder="Password"></div>
      <div id="st2" class="hidden">${isPk ? `<p style="margin:0;font-size:14px;color:var(--ink-2)">Confirm with your device: Face ID, Touch ID, Windows Hello or screen lock.</p>` : `<input class="input" id="mcode" type="password" autocomplete="off" placeholder="Signing code">`}</div>
      <div class="err" id="merr"></div>
      <div style="display:flex;gap:8px"><button class="btn btn-line btn-lg" id="mcancel">Cancel</button><button class="btn btn-ink btn-lg" style="flex:1" id="mok">Sign 1 of 2</button></div>
    </div></div></div>`;
  let pw = null, busy = false;
  const err = (m) => { $('#merr').textContent = m; };
  $('#mcancel').onclick = () => { if (!busy) closeModal(); };
  $('#mdl').onclick = (e) => { if (e.target.id === 'mdl' && !busy) closeModal(); };
  const step1 = async () => {
    const w = failWait(); if (w) return err(`Too many attempts. Try again in ${Math.ceil(w / 1000)} s.`);
    busy = true; $('#mok').disabled = true; $('#mok').innerHTML = '<span class="spin"></span>';
    try {
      await Vault.unlockOuter($('#mpw').value);
      pw = $('#mpw').value; clearFails(); err('');
      $('#s1').classList.replace('cur', 'done'); $('#s2').classList.add('cur');
      $('#st1').classList.add('hidden'); $('#st2').classList.remove('hidden');
      $('#mok').textContent = isPk ? 'Sign 2 of 2 with passkey' : 'Sign 2 of 2';
      if (!isPk) $('#mcode').focus();
    } catch { registerFail(); err('Wrong password.'); $('#mok').textContent = 'Sign 1 of 2'; }
    busy = false; $('#mok').disabled = false;
  };
  const step2 = async () => {
    const w = failWait(); if (w) return err(`Too many attempts. Try again in ${Math.ceil(w / 1000)} s.`);
    busy = true; $('#mok').disabled = true; $('#mcancel').disabled = true; $('#mok').innerHTML = '<span class="spin"></span> ' + (isPk ? 'Waiting for your device…' : 'Checking…');
    let res;
    try { res = await Vault.unlockInner(pw, isPk ? null : $('#mcode').value); }
    catch (e) {
      busy = false; $('#mok').disabled = false; $('#mcancel').disabled = false;
      $('#mok').textContent = isPk ? 'Sign 2 of 2 with passkey' : 'Sign 2 of 2';
      if (e.message === 'WRONG_SECOND') { registerFail(); return err(isPk ? 'This passkey does not match the wallet.' : 'Wrong signing code.'); }
      if (e.message === 'PASSKEY_CANCELLED') return err('Passkey cancelled. Try again.');
      return err(e.message || 'Signature failed.');
    }
    clearFails(); pw = null;
    $('#s2').classList.replace('cur', 'done');
    try { await action(res.payload); }
    finally { res.payload = null; res = null; }
  };
  $('#mok').onclick = () => (pw == null ? step1() : step2());
  $('#mpw').onkeydown = (e) => { if (e.key === 'Enter') step1(); };
  const mc = $('#mcode'); if (mc) mc.onkeydown = (e) => { if (e.key === 'Enter') step2(); };
  $('#mpw').focus();
}

function walletFrom(payload) {
  const w = payload.type === 'mnemonic' ? ethers.HDNodeWallet.fromPhrase(payload.phrase, undefined, payload.path || PATH) : new ethers.Wallet(payload.privateKey);
  if (w.address !== S.address) throw new Error('Key does not match this wallet.');
  return w;
}

async function sendTx(payload, to, value) {
  const mb = $('#mb');
  const progress = (t) => { mb.innerHTML = `<div class="center" style="padding:18px 0"><span class="spin" style="width:26px;height:26px;color:var(--accent)"></span><p style="margin:14px 0 0;color:var(--ink-2)">${t}</p></div>`; };
  progress('Signing…');
  let signed, wallet;
  try {
    wallet = walletFrom(payload);
    if (await checkChain() !== true) throw new Error('The RPC is not on Elysium (99901). Nothing was signed.');
    const [nonce, fee] = await Promise.all([provider.getTransactionCount(S.address, 'pending'), estimateFee(to, value)]);
    if (!fee) throw new Error('Could not read network fees.');
    const tx = fee.legacy
      ? { type: 0, chainId: CHAIN_ID, nonce, to, value, gasLimit: fee.gasLimit, gasPrice: fee.maxFee }
      : { type: 2, chainId: CHAIN_ID, nonce, to, value, gasLimit: fee.gasLimit, maxFeePerGas: fee.maxFee, maxPriorityFeePerGas: fee.prio };
    signed = await wallet.signTransaction(tx);
  } catch (e) {
    wallet = null;
    return finishModal(false, e.shortMessage || e.message || 'Signing failed.');
  }
  wallet = null; // drop the key
  progress('Sending to Elysium…');
  let hash;
  try {
    const r = await provider.broadcastTransaction(signed);
    hash = r.hash;
  } catch (e) { return finishModal(false, e.shortMessage || e.message || 'The network rejected the transaction.'); }
  const amount = fmtHype(value, 8);
  addHistory({ hash, from: S.address, to, amount, time: Date.now(), status: 'pending' });
  S.draft = null;
  mb.innerHTML = `
    <div class="center"><div class="big-ok">${I.check}</div>
    <p style="margin:12px 0 0;font-weight:500">Sent ${amount} HYPE</p>
    <p class="hint" id="cst"><span class="spin" style="width:11px;height:11px;vertical-align:-1px"></span> Waiting for confirmation…</p></div>
    <dl class="line-kv"><div><dt>To</dt><dd class="mono" style="font-size:13px">${short(to)}</dd></div><div><dt>Transaction</dt><dd><a class="mono" style="font-size:13px" href="${EXPLORER}/tx/${hash}" target="_blank" rel="noopener noreferrer">${short(hash)} ↗</a></dd></div></dl>
    <button class="btn btn-ink btn-lg btn-block" id="mdone">Done</button>`;
  $('#mdone').onclick = () => { closeModal(); go('wallet'); };
  try {
    const rc = await provider.waitForTransaction(hash, 1, 120000);
    const ok = rc && rc.status === 1;
    updateHistory(hash, { status: ok ? 'confirmed' : 'failed' });
    const c = $('#cst'); if (c) c.innerHTML = ok ? `<span class="ok-t">Confirmed in block ${rc.blockNumber.toLocaleString('en-US')}</span>` : '<span class="bad-t">The transaction failed on-chain.</span>';
    refreshChain();
  } catch { const c = $('#cst'); if (c) c.textContent = 'Still pending. Check the explorer.'; }
}
function finishModal(ok, msg) {
  $('#mb').innerHTML = `${alertBox(ok ? 'ok' : 'bad', esc(msg))}<button class="btn btn-ink btn-lg btn-block" id="mdone">Close</button>`;
  $('#mdone').onclick = closeModal;
}

// ---------------- receive
function viewReceive() {
  const qr = qrcode(0, 'H'); qr.addData(S.address); qr.make();
  $('#view').innerHTML = `
  <div class="stack fadein">
    <div class="qr"><div>${qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true })}</div><div class="qlogo"><img src="/img/logo.svg" alt=""></div></div>
    <div class="addr-big center">${hl(S.address)}</div>
    <button class="btn btn-ink btn-lg btn-block" id="cp">${I.copy.replace('<svg', '<svg width="15" height="15"')} Copy address</button>
    ${alertBox('info', 'Send only <b>HYPE on Elysium</b> (chain 99901) to this address. Funds sent from another network may not arrive here.')}
    <a class="btn btn-line btn-block" href="${EXPLORER}/address/${S.address}" target="_blank" rel="noopener noreferrer">View on Elysium explorer ${I.ext}</a>
  </div>`;
  $('#cp').onclick = () => copySecure(S.address, 'Address copied');
}

// ---------------- activity
function viewActivity() {
  const h = history();
  $('#view').innerHTML = `
  <div class="fadein">
    <div class="box" style="margin-top:0">
      <div class="box-h"><span>Sent from this browser</span><a href="${EXPLORER}/address/${S.address}" target="_blank" rel="noopener noreferrer">Full history on explorer ↗</a></div>
      ${h.length ? h.map(txRow).join('') : `<div class="empty">Nothing sent yet. Incoming transfers appear on the explorer.</div>`}
    </div>
  </div>`;
  // refresh pending ones
  h.filter(t => t.status === 'pending').forEach(async t => {
    try { const rc = await provider.getTransactionReceipt(t.hash); if (rc) { updateHistory(t.hash, { status: rc.status === 1 ? 'confirmed' : 'failed' }); if (S.tab === 'activity') viewActivity(); } } catch {}
  });
}

// ---------------- security
function viewSecurity() {
  const v = Vault.load();
  $('#view').innerHTML = `
  <div class="stack fadein">
    <div class="box" style="margin-top:0">
      <div class="box-h"><span>Signatures</span><span>2 of 2 on every transaction</span></div>
      <div class="row"><span class="tok tx">1</span><span class="grow"><span class="t">Password</span><br><span class="s">PBKDF2-SHA256 · 600,000 rounds</span></span><span class="s ok-t">Active</span></div>
      <div class="row"><span class="tok tx">2</span><span class="grow"><span class="t">${v.f2.type === 'passkey' ? 'Passkey' : 'Signing code'}</span><br><span class="s">${v.f2.type === 'passkey' ? 'WebAuthn PRF · bound to kovanwallet.com' : 'PBKDF2-SHA256 · 600,000 rounds'}</span></span><span class="s ok-t">Active</span></div>
    </div>
    <div class="box">
      <div class="box-h"><span>Session</span></div>
      <div class="row"><span class="grow"><span class="t">Auto-lock</span><br><span class="s">Locks the wallet when you are inactive</span></span>
        <select class="input" id="al" style="width:120px;height:36px">${[1, 5, 15, 30].map(m => `<option value="${m}" ${prefs.autolock === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
    </div>
    <div class="box sec-list">
      <div class="box-h"><span>Backup</span></div>
      ${v.kind === 'mnemonic'
        ? `<div class="row" id="rv"><span class="tok tx">${I.words.replace('<svg', '<svg width="15" height="15"')}</span><span class="grow"><span class="t">Show recovery phrase</span><br><span class="s">Needs both signatures</span></span><span class="chev">${I.chev}</span></div>`
        : ''}
      <div class="row" id="ek"><span class="tok tx">${I.key.replace('<svg', '<svg width="15" height="15"')}</span><span class="grow"><span class="t">Export private key</span><br><span class="s">Needs both signatures</span></span><span class="chev">${I.chev}</span></div>
    </div>
    <div class="box sec-list">
      <div class="box-h"><span>This browser</span></div>
      <div class="row" id="lk"><span class="grow"><span class="t">Lock now</span></span><span class="chev">${I.chev}</span></div>
      <div class="row" id="rm"><span class="grow"><span class="t bad-t">Remove wallet from this browser</span><br><span class="s">Only your recovery phrase can bring it back</span></span><span class="chev">${I.chev}</span></div>
    </div>
  </div>`;
  $('#al').onchange = (e) => { prefs.autolock = +e.target.value; writeJSON(LS.prefs, prefs); S.lastActive = Date.now(); toast('Auto-lock set to ' + prefs.autolock + ' min'); };
  $('#lk').onclick = () => lock('Wallet locked');
  const rv = $('#rv'); if (rv) rv.onclick = () => signModal({ title: 'Show recovery phrase', action: async (p) => showSecret('phrase', p.phrase) });
  $('#ek').onclick = () => signModal({ title: 'Export private key', action: async (p) => { const w = walletFrom(p); showSecret('key', w.privateKey); } });
  $('#rm').onclick = removeWallet;
}

function showSecret(kind, secret) {
  const mb = $('#mb');
  const body = kind === 'phrase'
    ? `<div class="words blur" id="sw">${secret.split(' ').map((x, i) => `<div class="word"><i>${i + 1}</i><span>${esc(x)}</span></div>`).join('')}<div class="words-cover" id="cov"><button id="rev">${I.eye} Reveal</button></div></div>`
    : `<div class="words blur" id="sw" style="display:block"><div class="word" style="height:auto;padding:10px;word-break:break-all"><span class="mono" style="font-size:12px">${esc(secret)}</span></div><div class="words-cover" id="cov"><button id="rev">${I.eye} Reveal</button></div></div>`;
  mb.innerHTML = `
    ${alertBox('bad', `<b>Never share this with anyone.</b> Kovan, Elysium and support teams will never ask for it. Whoever sees it can take everything.`)}
    ${body}
    <p class="hint center" id="tm">Hidden automatically in 60 s</p>
    ${kind === 'key' ? `<button class="btn btn-line btn-block" id="cpk">${I.copy.replace('<svg', '<svg width="14" height="14"')} Copy without showing</button>` : ''}
    <button class="btn btn-ink btn-lg btn-block" id="mdone">Done</button>`;
  $('#rev').onclick = () => { $('#sw').classList.remove('blur'); $('#cov').remove(); };
  const cpk = $('#cpk'); if (cpk) cpk.onclick = () => copySecure(secret, 'Private key copied');
  let n = 60; const t = setInterval(() => { n--; const e = $('#tm'); if (!e || n <= 0) { clearInterval(t); closeModal(); return; } e.textContent = `Hidden automatically in ${n} s`; }, 1000);
  $('#mdone').onclick = () => { clearInterval(t); closeModal(); };
  secret = null;
}

function removeWallet() {
  $('#modal-root').innerHTML = `
  <div class="modal" id="mdl"><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-h"><h1 style="font-size:22px">Remove this wallet?</h1><p>The encrypted vault is deleted from this browser. Funds stay on Elysium, but only your recovery phrase or private key can open them again.</p></div>
    <div class="sheet-b">
      <label class="field"><span class="field-label">Type REMOVE to confirm</span><input class="input" id="cf" autocomplete="off"></label>
      <input class="input" id="pw" type="password" placeholder="Password" autocomplete="current-password">
      <div class="err" id="merr"></div>
      <div style="display:flex;gap:8px"><button class="btn btn-line btn-lg" id="mcancel">Cancel</button><button class="btn btn-danger btn-lg" style="flex:1" id="mok" disabled>Remove wallet</button></div>
    </div></div></div>`;
  $('#mcancel').onclick = closeModal;
  $('#cf').oninput = (e) => { $('#mok').disabled = e.target.value !== 'REMOVE'; };
  $('#mok').onclick = async () => {
    try { await Vault.unlockOuter($('#pw').value); }
    catch { registerFail(); $('#merr').textContent = 'Wrong password.'; return; }
    Vault.destroy();
    const all = readJSON(LS.hist, []).filter(h => h.from !== S.address); writeJSON(LS.hist, all);
    S.address = null; stopLoops(); closeModal(); renderWelcome(); toast('Wallet removed from this browser');
  };
}

// ---------------------------------------------------------------- boot
function boot() {
  if (!window.crypto || !crypto.subtle) {
    root().innerHTML = '<p style="padding:24px">Kovan needs a secure (HTTPS) connection and a modern browser.</p>'; return;
  }
  if (window.top !== window.self) { root().innerHTML = '<p style="padding:24px">For your safety, Kovan cannot run inside a frame.</p>'; return; }
  Vault.exists() ? renderUnlock() : renderWelcome();
}
addEventListener('visibilitychange', () => { if (!document.hidden && S.address) { autoLockTick(); refreshChain(); } });
boot();
})();
