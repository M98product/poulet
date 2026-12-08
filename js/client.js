// One API for the pages, two back-ends: a remote Kyanos node (JSON-RPC) or
// a full Kyanos devnet running in this browser tab (same consensus code).
import { CONFIG } from './config.js';
import { Chain } from './chain/core.js';

const LS_RPC = 'kyanos.rpc';
const LS_CHAIN = 'kyanos.devnet.v1';

export function getCustomRpc() { try { return localStorage.getItem(LS_RPC) || ''; } catch { return ''; } }
export function setCustomRpc(v) { try { v ? localStorage.setItem(LS_RPC, v) : localStorage.removeItem(LS_RPC); } catch {} }

class RemoteClient {
  constructor(url) { this.mode = 'remote'; this.url = url; this.id = 0; }
  async call(method, params = [], timeout = 10000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }), signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
    } finally { clearTimeout(t); }
  }
  info() { return this.call('kyn_info'); }
  latestBlocks(n = 10) { return this.call('kyn_getLatestBlocks', [n]); }
  getBlock(id) { return this.call('kyn_getBlock', [id]); }
  getTx(h) { return this.call('kyn_getTransaction', [h]); }
  getAccount(a) { return this.call('kyn_getAccount', [a]); }
  getWork(a) { return this.call('kyn_getWork', [a]); }
  submitWork(job, nonce) { return this.call('kyn_submitWork', [job, nonce]); }
  async sendTx(tx) { return this.call('kyn_sendTransaction', [tx]); }
  mempool() { return this.call('kyn_getMempool'); }
  get label() { return this.url.replace(/^https?:\/\//, ''); }
}

class LocalClient {
  constructor() {
    this.mode = 'local';
    let data = null; try { data = JSON.parse(localStorage.getItem(LS_CHAIN) || 'null'); } catch {}
    this.chain = data ? Chain.import(data, CONFIG.network === 'mainnet' ? 'devnet' : 'devnet') : new Chain('devnet');
    this.jobs = new Map();
    this.chain.on(() => this.save());
    window.addEventListener('pagehide', () => this.flush());
    window.addEventListener('storage', (e) => { if (e.key === LS_CHAIN && e.newValue) this.reload(e.newValue); });
  }
  reload(json) { try { const c = Chain.import(JSON.parse(json), 'devnet'); if (c.totalDifficulty > this.chain.totalDifficulty) { const l = this.chain.listeners; this.chain = c; this.chain.listeners = l; this.chain.on(() => this.save()); } } catch {} }
  flush() { clearTimeout(this._t); try { localStorage.setItem(LS_CHAIN, JSON.stringify(this.chain.export())); } catch {} }
  save() { clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 300); }
  async info() { return { ...this.chain.stats(), client: 'in-browser devnet', peers: [], miners: 1 }; }
  async latestBlocks(n = 10) { return this.chain.blocks.slice(-n).reverse(); }
  async getBlock(id) { return this.chain.getBlock(id); }
  async getTx(h) { return this.chain.getTx(h); }
  async getAccount(a) { return this.chain.getAccount(a); }
  async getWork(a) {
    const tpl = this.chain.buildTemplate(a); this.jobs.set(tpl.seal, tpl);
    if (this.jobs.size > 50) this.jobs.delete(this.jobs.keys().next().value);
    return { job: tpl.seal, seal: tpl.seal, number: tpl.header.number, difficulty: tpl.header.difficulty, parentHash: tpl.header.parentHash, timestamp: tpl.header.timestamp, txs: tpl.transactions.length };
  }
  async submitWork(job, nonce) {
    const tpl = this.jobs.get(job); if (!tpl) return { accepted: false, error: 'stale job' };
    const r = this.chain.addBlock(this.chain.sealTemplate(tpl, nonce));
    return r.ok ? { accepted: true, number: r.block.number, hash: r.block.hash } : { accepted: false, error: r.error };
  }
  async sendTx(tx) { const r = this.chain.addTx(tx); if (!r.ok) throw new Error(r.error); return r.hash; }
  async mempool() { return [...this.chain.mempool.values()]; }
  resetChain() { localStorage.removeItem(LS_CHAIN); this.chain.reset(); this.chain.on(() => this.save()); }
  get label() { return 'devnet in this browser'; }
}

let clientPromise = null;
export function getClient() {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const candidates = [getCustomRpc()].filter(Boolean);
    if (location.protocol.startsWith('http')) candidates.push(location.origin + '/api/rpc');   // Vercel public node
    candidates.push(...(CONFIG.rpc || []));
    if (location.protocol.startsWith('http')) candidates.push(location.origin + '/rpc');       // site served by node/server.js
    for (const url of [...new Set(candidates)]) {
      const c = new RemoteClient(url);
      try { const i = await c.call('kyn_info', [], 3500); if (i && i.chainId) { c.chainId = i.chainId; return c; } } catch {}
    }
    const l = new LocalClient(); l.chainId = l.chain.net.chainId; return l;
  })();
  return clientPromise;
}
