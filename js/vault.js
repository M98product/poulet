// Kovan vault — two-layer encryption with two independent factors.
//
//  K1 = PBKDF2-SHA256(password, salt1, 600 000)            (signature 1)
//  K2 = passkey PRF output  |  PBKDF2(signing code, salt2)  (signature 2)
//
//  outer layer  : AES-256-GCM, key = HKDF(K1,       saltO, "kovan/outer/v1")
//                 holds the address and the inner ciphertext
//  inner layer  : AES-256-GCM, key = HKDF(K1 || K2, saltI, "kovan/inner/v1")
//                 holds the recovery phrase / private key
//
//  Opening the wallet needs the password only (to show balance).
//  Signing needs the password AND the second factor, every time.
'use strict';

const Vault = (() => {
  const STORE = 'kovan.vault.v1';
  const ITER = 600000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const subtle = crypto.subtle;

  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const b64 = (u8) => { let s = ''; u8.forEach(b => s += String.fromCharCode(b)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const wipe = (u8) => { if (u8 && u8.fill) u8.fill(0); };

  async function pbkdf2(secret, salt) {
    const base = await subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, 256));
  }
  async function hkdfAes(ikm, salt, info) {
    const base = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(key, obj, aad) {
    const iv = rand(12);
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(obj))));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function open(key, box, aad) {
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode(aad) }, key, unb64(box.ct));
    const out = JSON.parse(dec.decode(pt));
    wipe(new Uint8Array(pt));
    return out;
  }
  const concat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };

  // ---------- passkey (WebAuthn PRF) ----------
  const passkeySupported = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);

  async function passkeyRegister(label) {
    if (!passkeySupported()) throw new Error('Passkeys are not available in this browser.');
    const prfSalt = rand(32);
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { name: 'Kovan Wallet', id: location.hostname },
      user: { id: rand(16), name: label, displayName: label },
      challenge: rand(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      timeout: 120000,
      extensions: { prf: { eval: { first: prfSalt } } },
    }});
    const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
    if (!ext.prf || ext.prf.enabled === false) throw new Error('NO_PRF');
    const credId = new Uint8Array(cred.rawId);
    // Some authenticators return the PRF output at creation, others only on get().
    let secret = ext.prf.results && ext.prf.results.first ? new Uint8Array(ext.prf.results.first) : null;
    if (!secret) secret = await passkeySecret(b64(credId), b64(prfSalt));
    return { credId: b64(credId), prfSalt: b64(prfSalt), secret };
  }

  async function passkeySecret(credIdB64, prfSaltB64) {
    if (!passkeySupported()) throw new Error('Passkeys are not available in this browser.');
    const a = await navigator.credentials.get({ publicKey: {
      challenge: rand(32),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(credIdB64) }],
      userVerification: 'required',
      timeout: 120000,
      extensions: { prf: { eval: { first: unb64(prfSaltB64) } } },
    }});
    const ext = a.getClientExtensionResults ? a.getClientExtensionResults() : {};
    if (!ext.prf || !ext.prf.results || !ext.prf.results.first) throw new Error('NO_PRF');
    return new Uint8Array(ext.prf.results.first);
  }

  // ---------- vault ----------
  function load() { try { const s = localStorage.getItem(STORE); return s ? JSON.parse(s) : null; } catch { return null; } }
  function exists() { return !!load(); }
  function destroy() { localStorage.removeItem(STORE); }

  // f2: { type:'passkey', credId, prfSalt, secret } | { type:'code', code }
  async function create({ payload, address, password, f2 }) {
    const salt1 = rand(16), saltO = rand(16), saltI = rand(16);
    const k1 = await pbkdf2(password, salt1);
    let k2, f2meta;
    if (f2.type === 'passkey') { k2 = f2.secret; f2meta = { type: 'passkey', credId: f2.credId, prfSalt: f2.prfSalt }; }
    else { const salt2 = rand(16); k2 = await pbkdf2(f2.code, salt2); f2meta = { type: 'code', salt2: b64(salt2) }; }
    const innerKey = await hkdfAes(concat(k1, k2), saltI, 'kovan/inner/v1');
    const inner = await seal(innerKey, payload, 'kovan/inner/' + address.toLowerCase());
    const outerKey = await hkdfAes(k1, saltO, 'kovan/outer/v1');
    const outer = await seal(outerKey, { address, inner }, 'kovan/outer/v1');
    wipe(k1); wipe(k2);
    const v = { v: 1, chainId: 99901, kdf: { alg: 'PBKDF2-SHA256', iter: ITER, salt1: b64(salt1) }, f2: f2meta,
      saltO: b64(saltO), saltI: b64(saltI), outer, kind: payload.type, created: Date.now() };
    localStorage.setItem(STORE, JSON.stringify(v));
    return v;
  }

  // Signature 1 — returns the public part of the vault (address + still-encrypted inner box)
  async function unlockOuter(password) {
    const v = load(); if (!v) throw new Error('No wallet');
    const k1 = await pbkdf2(password, unb64(v.kdf.salt1));
    try {
      const outerKey = await hkdfAes(k1, unb64(v.saltO), 'kovan/outer/v1');
      return await open(outerKey, v.outer, 'kovan/outer/v1');
    } catch { throw new Error('WRONG_PASSWORD'); }
    finally { wipe(k1); }
  }

  // Signatures 1 + 2 — returns the secret payload. Caller must drop it right after use.
  async function unlockInner(password, f2input) {
    const v = load(); if (!v) throw new Error('No wallet');
    const k1 = await pbkdf2(password, unb64(v.kdf.salt1));
    let address, inner;
    try {
      const outerKey = await hkdfAes(k1, unb64(v.saltO), 'kovan/outer/v1');
      ({ address, inner } = await open(outerKey, v.outer, 'kovan/outer/v1'));
    } catch { wipe(k1); throw new Error('WRONG_PASSWORD'); }
    let k2;
    try {
      if (v.f2.type === 'passkey') k2 = await passkeySecret(v.f2.credId, v.f2.prfSalt);
      else k2 = await pbkdf2(f2input || '', unb64(v.f2.salt2));
    } catch (e) { wipe(k1); throw e.message === 'NO_PRF' ? e : new Error('PASSKEY_CANCELLED'); }
    try {
      const innerKey = await hkdfAes(concat(k1, k2), unb64(v.saltI), 'kovan/inner/v1');
      return { address, payload: await open(innerKey, inner, 'kovan/inner/' + address.toLowerCase()) };
    } catch { throw new Error('WRONG_SECOND'); }
    finally { wipe(k1); wipe(k2); }
  }

  return { load, exists, destroy, create, unlockOuter, unlockInner, passkeyRegister, passkeySupported };
})();
