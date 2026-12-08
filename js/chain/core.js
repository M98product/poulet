// Kyanos chain core — shared by the browser devnet and the Node full node.
// Proof of Work (keccak-256), ML-DSA-65 (FIPS 204) signed transactions,
// account state, heaviest-chain fork choice.
import { ml_dsa65, keccak_256, bytesToHex, hexToBytes, utf8ToBytes, concatBytes, randomBytes } from '../vendor/noble.js';

export const PARAMS = {
  name: 'Kyanos',
  symbol: 'KYN',
  decimals: 18,
  txType: 0x4b,                       // KyanosPQTxV1
  txContext: 'KYANOS_PQ_TX_V1',
  targetBlockTime: 12,                // seconds
  minDifficulty: 50_000n,
  blockReward: 2n * 10n ** 18n,       // 2 KYN
  halvingInterval: 2_100_000,
  maxSupply: 8_400_000n * 10n ** 18n,
  minerFeeShare: 50n,                 // % of fees to the miner, rest burned
  maxTxPerBlock: 64,
  maxFutureDrift: 30,
};

export const NETWORKS = {
  devnet:  { chainId: 7740, label: 'devnet',  genesisDifficulty: 120_000n, genesisTime: 1765190400 },
  testnet: { chainId: 7741, label: 'testnet', genesisDifficulty: 400_000n, genesisTime: 1765190400 },
  mainnet: { chainId: 7742, label: 'mainnet', genesisDifficulty: 2_000_000n, genesisTime: 1765190400 },
};

const enc = (v) => utf8ToBytes(typeof v === 'string' ? v : JSON.stringify(v));
export const hex = (b) => '0x' + bytesToHex(b);
export const unhex = (h) => hexToBytes(h.startsWith('0x') ? h.slice(2) : h);
export const keccakHex = (b) => hex(keccak_256(b));
const ZERO32 = '0x' + '0'.repeat(64);
const TWO256 = 1n << 256n;

export function addressFromPubkey(pub) {
  const b = typeof pub === 'string' ? unhex(pub) : pub;
  return hex(keccak_256(b).slice(12));
}
export const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-f]{40}$/.test(a);
export const normAddr = (a) => (a || '').toLowerCase();

export function formatUnits(wei, dp = 4) {
  const v = BigInt(wei); const neg = v < 0n; const a = neg ? -v : v;
  const whole = a / 10n ** 18n; let frac = (a % 10n ** 18n).toString().padStart(18, '0').slice(0, dp).replace(/0+$/, '');
  return (neg ? '-' : '') + whole.toLocaleString('en-US') + (frac ? '.' + frac : '');
}
export function parseUnits(str) {
  const [w, f = ''] = String(str).trim().split('.');
  if (!/^\d*$/.test(w) || !/^\d*$/.test(f)) throw new Error('invalid amount');
  return BigInt(w || '0') * 10n ** 18n + BigInt((f + '0'.repeat(18)).slice(0, 18));
}

export function rewardAt(height) {
  const era = Math.floor(height / PARAMS.halvingInterval);
  return era > 63 ? 0n : PARAMS.blockReward >> BigInt(era);
}

// ---------- keys & transactions ----------
export function generateKey(seed) {
  const s = seed || randomBytes(32);
  const k = ml_dsa65.keygen(s);
  return { seed: hex(s), publicKey: hex(k.publicKey), secretKey: hex(k.secretKey), address: addressFromPubkey(k.publicKey) };
}
export function keyFromSeed(seedHex) { return generateKey(unhex(seedHex)); }

function txPayload(tx) {
  return keccak_256(enc([PARAMS.txType, tx.chainId, tx.nonce, normAddr(tx.to), String(tx.value), String(tx.fee), tx.data || '0x', keccakHex(unhex(tx.pubkey))]));
}
export function signTx(fields, key) {
  const tx = { type: PARAMS.txType, chainId: fields.chainId, nonce: fields.nonce, to: normAddr(fields.to), value: String(fields.value), fee: String(fields.fee), data: fields.data || '0x', pubkey: key.publicKey };
  const sig = ml_dsa65.sign(txPayload(tx), unhex(key.secretKey), { context: enc(PARAMS.txContext) });
  tx.sig = hex(sig);
  tx.from = addressFromPubkey(key.publicKey);
  tx.hash = txHash(tx);
  return tx;
}
export function txHash(tx) { return keccakHex(concatBytes(txPayload(tx), unhex(tx.sig))); }
export function verifyTxSignature(tx) {
  try {
    if (tx.type !== PARAMS.txType) return false;
    const pub = unhex(tx.pubkey); const sig = unhex(tx.sig);
    if (pub.length !== 1952 || sig.length !== 3309) return false;
    return ml_dsa65.verify(sig, txPayload(tx), pub, { context: enc(PARAMS.txContext) });
  } catch { return false; }
}
export function cleanTx(t) {
  const tx = { type: t.type, chainId: t.chainId, nonce: t.nonce, to: normAddr(t.to), value: String(t.value), fee: String(t.fee), data: t.data || '0x', pubkey: t.pubkey, sig: t.sig };
  tx.from = addressFromPubkey(tx.pubkey); tx.hash = txHash(tx); return tx;
}

// ---------- blocks & proof of work ----------
export function sealHash(h) {
  return keccak_256(enc([h.chainId, h.number, h.parentHash, h.timestamp, normAddr(h.miner), h.txRoot, String(h.difficulty)]));
}
export function nonceBytes(n) {
  const b = new Uint8Array(8); let v = BigInt(n);
  for (let i = 7; i >= 0; i--) { b[i] = Number(v & 0xffn); v >>= 8n; }
  return b;
}
export function powHash(seal, nonce) { return keccak_256(concatBytes(seal, nonceBytes(nonce))); }
export const targetOf = (difficulty) => TWO256 / BigInt(difficulty);
export function meetsTarget(hashBytes, difficulty) { return BigInt(hex(hashBytes)) <= targetOf(difficulty); }
export const txRootOf = (txs) => keccakHex(enc(txs.map((t) => t.hash)));

export function nextDifficulty(parent, timestamp) {
  const dt = Math.max(1, timestamp - parent.timestamp);
  const pd = BigInt(parent.difficulty);
  // ratio = target / dt, clamped to [0.75, 1.33], applied with 1/4 damping
  let ratio = PARAMS.targetBlockTime / dt; ratio = Math.min(1.33, Math.max(0.75, ratio));
  const factor = 1 + (ratio - 1) / 4;
  let nd = (pd * BigInt(Math.round(factor * 1e6))) / 1_000_000n;
  if (nd < PARAMS.minDifficulty) nd = PARAMS.minDifficulty;
  return nd;
}

export function makeGenesis(net) {
  const h = { chainId: net.chainId, number: 0, parentHash: ZERO32, timestamp: net.genesisTime, miner: '0x' + '0'.repeat(40), txRoot: txRootOf([]), difficulty: String(net.genesisDifficulty), nonce: 0 };
  return { ...h, hash: keccakHex(concatBytes(sealHash(h), nonceBytes(0))), transactions: [] };
}

// ---------- chain ----------
export class Chain {
  constructor(netName = 'devnet', opts = {}) {
    this.net = { ...NETWORKS[netName], ...(opts.net || {}) };
    this.netName = netName;
    this.reset();
  }
  reset() {
    this.blocks = [makeGenesis(this.net)];
    this.byHash = new Map([[this.blocks[0].hash, 0]]);
    this.txIndex = new Map();
    this.accounts = new Map();
    this.addrTxs = new Map();
    this.mempool = new Map();
    this.totalDifficulty = BigInt(this.blocks[0].difficulty);
    this.burned = 0n; this.issued = 0n;
    this.listeners = new Set();
  }
  get tip() { return this.blocks[this.blocks.length - 1]; }
  get height() { return this.tip.number; }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev, data) { for (const fn of this.listeners) try { fn(ev, data); } catch {} }

  account(a) { return this.accounts.get(normAddr(a)) || { balance: 0n, nonce: 0 }; }
  pendingNonce(a) {
    let n = this.account(a).nonce;
    for (const t of this.mempool.values()) if (t.from === normAddr(a) && t.nonce >= n) n = t.nonce + 1;
    return n;
  }

  // validate a tx against a state snapshot (Map) — returns error string or null
  checkTx(tx, state, skipSig = false) {
    if (tx.chainId !== this.net.chainId) return 'wrong chain id';
    if (!isAddress(tx.to)) return 'bad recipient';
    let value, fee; try { value = BigInt(tx.value); fee = BigInt(tx.fee); } catch { return 'bad amounts'; }
    if (value < 0n || fee < 0n) return 'negative amount';
    if (!skipSig && !verifyTxSignature(tx)) return 'invalid ML-DSA-65 signature';
    const acc = state.get(tx.from) || { balance: 0n, nonce: 0 };
    if (tx.nonce !== acc.nonce) return `bad nonce (expected ${acc.nonce})`;
    if (acc.balance < value + fee) return 'insufficient balance';
    return null;
  }
  applyTx(tx, state) {
    const from = state.get(tx.from) || { balance: 0n, nonce: 0 };
    const to = state.get(tx.to) || { balance: 0n, nonce: 0 };
    const v = BigInt(tx.value), f = BigInt(tx.fee);
    state.set(tx.from, { balance: from.balance - v - f, nonce: from.nonce + 1 });
    const to2 = tx.to === tx.from ? state.get(tx.from) : to;
    state.set(tx.to, { ...to2, balance: to2.balance + v });
  }

  validateHeader(b, parent) {
    if (b.chainId !== this.net.chainId) return 'wrong chain id';
    if (b.number !== parent.number + 1) return 'bad number';
    if (b.parentHash !== parent.hash) return 'bad parent';
    if (!(b.timestamp > parent.timestamp)) return 'timestamp not after parent';
    if (b.timestamp > Math.floor(Date.now() / 1000) + PARAMS.maxFutureDrift) return 'timestamp too far in future';
    if (String(nextDifficulty(parent, b.timestamp)) !== String(b.difficulty)) return 'bad difficulty';
    if (!isAddress(b.miner)) return 'bad miner';
    if ((b.transactions || []).length > PARAMS.maxTxPerBlock) return 'too many transactions';
    if (txRootOf(b.transactions) !== b.txRoot) return 'bad tx root';
    const ph = powHash(sealHash(b), b.nonce);
    if (hex(ph) !== b.hash) return 'bad hash';
    if (!meetsTarget(ph, b.difficulty)) return 'insufficient proof of work';
    return null;
  }

  addBlock(raw, { quiet = false, trusted = false } = {}) {
    const b = { chainId: raw.chainId, number: raw.number, parentHash: raw.parentHash, timestamp: raw.timestamp, miner: normAddr(raw.miner), txRoot: raw.txRoot, difficulty: String(raw.difficulty), nonce: Number(raw.nonce), hash: raw.hash, transactions: (raw.transactions || []).map(cleanTx) };
    if (this.byHash.has(b.hash)) return { ok: false, error: 'known block' };
    const err = trusted ? (b.parentHash !== this.tip.hash ? 'bad parent' : null) : this.validateHeader(b, this.tip);
    if (err) return { ok: false, error: err };
    const state = new Map();
    const proxy = new Map(); // state view with fallthrough
    proxy.get = (k) => (state.has(k) ? state.get(k) : this.accounts.get(k));
    proxy.set = (k, v) => state.set(k, v);
    let fees = 0n;
    for (const tx of b.transactions) {
      const e = this.checkTx(tx, proxy, trusted);
      if (e) return { ok: false, error: `tx ${tx.hash.slice(0, 10)}: ${e}` };
      this.applyTx(tx, proxy); fees += BigInt(tx.fee);
    }
    let reward = rewardAt(b.number);
    if (this.issued + reward > PARAMS.maxSupply) reward = PARAMS.maxSupply - this.issued;
    const minerFee = (fees * PARAMS.minerFeeShare) / 100n;
    const m = proxy.get(b.miner) || { balance: 0n, nonce: 0 };
    proxy.set(b.miner, { ...m, balance: m.balance + reward + minerFee });
    for (const [k, v] of state) this.accounts.set(k, v);
    this.issued += reward; this.burned += fees - minerFee;
    b.reward = String(reward + minerFee);
    this.blocks.push(b); this.byHash.set(b.hash, b.number);
    this.totalDifficulty += BigInt(b.difficulty);
    for (const tx of b.transactions) {
      this.txIndex.set(tx.hash, b.number); this.mempool.delete(tx.hash);
      for (const a of new Set([tx.from, tx.to])) { if (!this.addrTxs.has(a)) this.addrTxs.set(a, []); this.addrTxs.get(a).push(tx.hash); }
    }
    if (!this.addrTxs.has(b.miner)) this.addrTxs.set(b.miner, []);
    // drop mempool txs made stale by this block
    if (!trusted) { const pool = [...this.mempool.values()].sort((x, y) => x.nonce - y.nonce); this.mempool.clear(); for (const t of pool) this.addTx(t, { quiet: true }); }
    else for (const tx of b.transactions) this.mempool.delete(tx.hash);
    if (!quiet) this.emit('block', b);
    return { ok: true, block: b };
  }

  addTx(raw, { quiet = false } = {}) {
    let tx; try { tx = cleanTx(raw); } catch { return { ok: false, error: 'malformed transaction' }; }
    if (this.mempool.has(tx.hash) || this.txIndex.has(tx.hash)) return { ok: false, error: 'known transaction' };
    // allow sequential nonces in mempool: simulate pending txs from the same sender
    const state = new Map(); const proxy = new Map();
    proxy.get = (k) => (state.has(k) ? state.get(k) : this.accounts.get(k)); proxy.set = (k, v) => state.set(k, v);
    const pend = [...this.mempool.values()].filter((t) => t.from === tx.from).sort((a, b) => a.nonce - b.nonce);
    for (const p of pend) if (!this.checkTx(p, proxy)) this.applyTx(p, proxy);
    const e = this.checkTx(tx, proxy);
    if (e) return { ok: false, error: e };
    this.mempool.set(tx.hash, tx); if (!quiet) this.emit('tx', tx);
    return { ok: true, hash: tx.hash };
  }

  buildTemplate(miner, now = Math.floor(Date.now() / 1000)) {
    const parent = this.tip; const timestamp = Math.max(parent.timestamp + 1, now);
    const state = new Map(); const proxy = new Map();
    proxy.get = (k) => (state.has(k) ? state.get(k) : this.accounts.get(k)); proxy.set = (k, v) => state.set(k, v);
    const txs = [];
    const pending = [...this.mempool.values()].sort((a, b) => (BigInt(b.fee) > BigInt(a.fee) ? 1 : -1) || a.nonce - b.nonce);
    let progress = true;
    while (progress && txs.length < PARAMS.maxTxPerBlock) {
      progress = false;
      for (const t of pending) {
        if (txs.includes(t) || txs.length >= PARAMS.maxTxPerBlock) continue;
        if (!this.checkTx(t, proxy)) { this.applyTx(t, proxy); txs.push(t); progress = true; }
      }
    }
    const h = { chainId: this.net.chainId, number: parent.number + 1, parentHash: parent.hash, timestamp, miner: normAddr(miner), txRoot: txRootOf(txs), difficulty: String(nextDifficulty(parent, timestamp)) };
    return { header: h, transactions: txs, seal: hex(sealHash(h)) };
  }
  sealTemplate(tpl, nonce) {
    const ph = powHash(unhex(tpl.seal), nonce);
    return { ...tpl.header, nonce: Number(nonce), hash: hex(ph), transactions: tpl.transactions };
  }

  // stats
  stats(window = 30) {
    const n = this.height; const from = Math.max(1, n - window); // genesis time is not a mining time
    const a = this.blocks[from], b = this.tip; const cnt = n - from;
    const interval = cnt > 0 && a ? (b.timestamp - a.timestamp) / cnt : null;
    const hashrate = interval ? Number(BigInt(b.difficulty)) / Math.max(interval, 1) : 0;
    return {
      network: this.netName, chainId: this.net.chainId, height: n, tip: b.hash, difficulty: b.difficulty,
      totalDifficulty: String(this.totalDifficulty), avgBlockTime: interval, hashrate,
      issued: String(this.issued), burned: String(this.burned), mempool: this.mempool.size,
      reward: String(rewardAt(n + 1)), timestamp: b.timestamp, genesis: this.blocks[0].hash,
    };
  }
  getBlock(id) {
    if (typeof id === 'string' && id.startsWith('0x') && id.length === 66) { const n = this.byHash.get(id); return n === undefined ? null : this.blocks[n]; }
    const n = id === 'latest' ? this.height : Number(id);
    return this.blocks[n] || null;
  }
  getTx(hash) {
    if (this.mempool.has(hash)) return { ...this.mempool.get(hash), status: 'pending' };
    const n = this.txIndex.get(hash); if (n === undefined) return null;
    const tx = this.blocks[n].transactions.find((t) => t.hash === hash);
    return { ...tx, status: 'confirmed', blockNumber: n, blockHash: this.blocks[n].hash, timestamp: this.blocks[n].timestamp };
  }
  getAccount(addr) {
    const a = normAddr(addr); const acc = this.account(a);
    const hashes = (this.addrTxs.get(a) || []).slice(-50).reverse();
    const mined = this.blocks.filter((b) => b.miner === a).length;
    const pending = [...this.mempool.values()].filter((t) => t.from === a || t.to === a).map((t) => ({ ...t, status: 'pending' }));
    return { address: a, balance: String(acc.balance), nonce: acc.nonce, pendingNonce: this.pendingNonce(a), blocksMined: mined, transactions: [...pending, ...hashes.map((h) => this.getTx(h))] };
  }

  export() { return { network: this.netName, blocks: this.blocks.slice(1).map(({ reward, ...b }) => b), mempool: [...this.mempool.values()] }; }
  static import(data, netName) {
    const c = new Chain(netName || data.network || 'devnet');
    for (const b of data.blocks || []) { const r = c.addBlock(b, { quiet: true, trusted: true }); if (!r.ok) break; }
    for (const t of data.mempool || []) c.addTx(t);
    return c;
  }
  // heaviest-chain switch: try to adopt `blocks` (from a common ancestor at height `from`)
  tryReorg(blocksFromAncestor, ancestorHeight) {
    const candidate = new Chain(this.netName);
    for (let i = 1; i <= ancestorHeight; i++) { const r = candidate.addBlock(this.blocks[i], { quiet: true }); if (!r.ok) return { ok: false, error: r.error }; }
    for (const b of blocksFromAncestor) { const r = candidate.addBlock(b, { quiet: true }); if (!r.ok) return { ok: false, error: r.error }; }
    if (candidate.totalDifficulty <= this.totalDifficulty) return { ok: false, error: 'not heavier' };
    const listeners = this.listeners; const pool = [...this.mempool.values()];
    Object.assign(this, candidate); this.listeners = listeners;
    for (const t of pool) this.addTx(t);
    this.emit('reorg', this.tip);
    return { ok: true };
  }
}
