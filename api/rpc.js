// Kyanos public node as a Vercel serverless function.
// The chain lives in Redis (Upstash / Vercel KV): one append-only list of blocks,
// a hash for the mempool, short-lived mining jobs. Every function instance keeps
// a warm copy of the chain in memory and only fetches the new blocks.
// Blocks are appended with an atomic compare-and-append, so two miners racing on
// the same height can never both win.
import { Chain, PARAMS, isAddress, normAddr, sealHash, hex, txRootOf, nextDifficulty } from '../js/chain/core.js';

const NETWORK = process.env.KYANOS_NETWORK || 'testnet';
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const K = { blocks: `kyn:${NETWORK}:blocks`, pool: `kyn:${NETWORK}:mempool`, job: (s) => `kyn:${NETWORK}:job:${s}`, miners: `kyn:${NETWORK}:miners` };
const VERSION = 'kyanos-node/0.2.0 (vercel)';
const APPEND = "if redis.call('LLEN', KEYS[1]) == tonumber(ARGV[1]) then redis.call('RPUSH', KEYS[1], ARGV[2]) return 1 else return 0 end";

async function redis(...cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json(); if (j.error) throw new Error('storage: ' + j.error); return j.result;
}

let chain = null;
let lastSync = 0, lastPool = 0, minersCache = { n: 0, at: 0 };
// Each warm function instance re-checks storage at most every 1.5 s; block submission
// is still safe because the append is an atomic compare-and-append on the height.
async function sync(force = false) {
  if (!force && chain && Date.now() - lastSync < 1500) return chain;
  lastSync = Date.now();
  const n = Number(await redis('LLEN', K.blocks));
  if (!chain || n < chain.height) chain = new Chain(NETWORK);
  if (n > chain.height) {
    for (let from = chain.height; from < n; from += 500) {
      const rows = await redis('LRANGE', K.blocks, from, Math.min(n, from + 500) - 1);
      for (const row of rows) { const r = chain.addBlock(JSON.parse(row), { quiet: true, trusted: true }); if (!r.ok) { chain = null; throw new Error('stored chain inconsistent at ' + (from + 1) + ': ' + r.error); } }
    }
  }
  return chain;
}
async function loadPool(force = false) {
  if (!force && Date.now() - lastPool < 2000) return;
  lastPool = Date.now();
  const flat = (await redis('HGETALL', K.pool)) || [];
  chain.mempool.clear(); const stale = [];
  for (let i = 0; i < flat.length; i += 2) { const t = JSON.parse(flat[i + 1]); if (chain.txIndex.has(t.hash) || t.nonce < chain.account(t.from).nonce) stale.push(t.hash); else chain.mempool.set(t.hash, t); }
  if (stale.length) await redis('HDEL', K.pool, ...stale);
}

const qty = (n) => '0x' + BigInt(n).toString(16);
const err = (code, message) => Object.assign(new Error(message), { code });
function ethBlock(b, full) {
  if (!b) return null;
  return { number: qty(b.number), hash: b.hash, parentHash: b.parentHash, timestamp: qty(b.timestamp), miner: b.miner, difficulty: qty(b.difficulty), nonce: '0x' + BigInt(b.nonce).toString(16).padStart(16, '0'), transactionsRoot: b.txRoot, transactions: full ? b.transactions : b.transactions.map((t) => t.hash), reward: b.reward };
}
const lite = (b) => ({ ...b, transactions: b.transactions.map((t) => ({ hash: t.hash, from: t.from, to: t.to, value: t.value, fee: t.fee })) });

const methods = {
  web3_clientVersion: () => VERSION,
  net_version: () => String(chain.net.chainId),
  net_peerCount: () => '0x0',
  net_listening: () => true,
  eth_chainId: () => qty(chain.net.chainId),
  eth_blockNumber: () => qty(chain.height),
  eth_mining: () => true,
  eth_hashrate: () => qty(Math.round(chain.stats().hashrate)),
  eth_getBlockByNumber: ([n, full]) => ethBlock(chain.getBlock(n === 'latest' || n === 'pending' ? 'latest' : n === 'earliest' ? 0 : parseInt(n, 16)), full),
  eth_getBlockByHash: ([h, full]) => ethBlock(chain.getBlock(h), full),
  eth_getBalance: ([a]) => qty(chain.account(a).balance),
  eth_getTransactionCount: async ([a, tag]) => { if (tag === 'pending') { await loadPool(); return qty(chain.pendingNonce(a)); } return qty(chain.account(a).nonce); },
  eth_getTransactionByHash: async ([h]) => { await loadPool(); return chain.getTx(h); },
  eth_sendRawTransaction: () => { throw err(-32000, `legacy transaction types are rejected; send a KyanosPQTxV1 (type 0x${PARAMS.txType.toString(16)}) with kyn_sendTransaction`); },
  kyn_info: async () => { await loadPool(); if (Date.now() - minersCache.at > 15000) minersCache = { n: Number(await redis('HLEN', K.miners)) || 0, at: Date.now() }; const miners = minersCache.n; return { ...chain.stats(), client: VERSION, peers: [], miners, params: { ...PARAMS, blockReward: String(PARAMS.blockReward), maxSupply: String(PARAMS.maxSupply), minDifficulty: String(PARAMS.minDifficulty) } }; },
  kyn_getBlocks: ([from, count = 20]) => { const out = []; const end = Math.min(chain.height, from + Math.min(count, 200) - 1); for (let i = from; i <= end; i++) out.push(chain.blocks[i]); return out; },
  kyn_getLatestBlocks: ([count = 10]) => chain.blocks.slice(-Math.min(count, 100)).reverse().map(lite),
  kyn_getBlock: ([id]) => chain.getBlock(id),
  kyn_getTransaction: async ([h]) => { await loadPool(); return chain.getTx(h); },
  kyn_getAccount: async ([a]) => { await loadPool(); return chain.getAccount(a); },
  kyn_getMempool: async () => { await loadPool(); return [...chain.mempool.values()].map((t) => ({ hash: t.hash, from: t.from, to: t.to, value: t.value, fee: t.fee, nonce: t.nonce })); },
  kyn_sendTransaction: async ([tx]) => {
    await loadPool(true);
    const r = chain.addTx(tx); if (!r.ok) throw err(-32000, r.error);
    await redis('HSET', K.pool, r.hash, JSON.stringify(chain.mempool.get(r.hash)));
    return r.hash;
  },
  kyn_getWork: async ([miner]) => {
    if (!isAddress(normAddr(miner))) throw err(-32602, 'miner must be a 0x address (40 hex chars)');
    await loadPool();
    const tpl = chain.buildTemplate(miner);
    let job = tpl.seal;
    if (tpl.transactions.length) await redis('SET', K.job(tpl.seal), JSON.stringify(tpl), 'EX', 180);
    else job = `${tpl.seal}.${tpl.header.timestamp}.${tpl.header.miner}`;      // stateless: rebuilt on submit
    return { job, seal: tpl.seal, number: tpl.header.number, difficulty: tpl.header.difficulty, parentHash: tpl.header.parentHash, timestamp: tpl.header.timestamp, txs: tpl.transactions.length };
  },
  kyn_submitWork: async ([job, nonce]) => {
    await sync(true);
    let tpl;
    const parts = String(job).split('.');
    if (parts.length === 3) {
      const [seal, ts, miner] = parts; const parent = chain.tip; const timestamp = Number(ts);
      const header = { chainId: chain.net.chainId, number: parent.number + 1, parentHash: parent.hash, timestamp, miner: normAddr(miner), txRoot: txRootOf([]), difficulty: String(nextDifficulty(parent, timestamp)) };
      if (hex(sealHash(header)) !== seal) return { accepted: false, error: 'stale job: chain moved on' };
      tpl = { header, transactions: [], seal };
    } else {
      const raw = await redis('GET', K.job(String(job)));
      if (!raw) return { accepted: false, error: 'stale or unknown job' };
      tpl = JSON.parse(raw);
    }
    if (tpl.header.parentHash !== chain.tip.hash) return { accepted: false, error: 'stale job: chain moved on' };
    const block = chain.sealTemplate(tpl, Number(nonce));
    const before = chain.height;
    const r = chain.addBlock(block, { quiet: true });
    if (!r.ok) return { accepted: false, error: r.error };
    const { reward, ...stored } = r.block;
    const ok = Number(await redis('EVAL', APPEND, 1, K.blocks, before, JSON.stringify(stored)));
    if (!ok) { chain = null; return { accepted: false, error: 'another miner sealed this height first' }; }
    lastSync = Date.now();
    if (r.block.transactions.length) { await redis('DEL', K.job(String(job))); await redis('HDEL', K.pool, ...r.block.transactions.map((t) => t.hash)); lastPool = 0; }
    await redis('HSET', K.miners, r.block.miner, String(Date.now()));
    return { accepted: true, number: r.block.number, hash: r.block.hash };
  },
  kyn_minerStats: ([a]) => ({ address: normAddr(a), balance: String(chain.account(a).balance), blocksMined: chain.blocks.filter((b) => b.miner === normAddr(a)).length }),
  kyn_genesis: () => chain.blocks[0],
};

async function handle(req) {
  if (Array.isArray(req)) { const out = []; for (const r of req) out.push(await handle(r)); return out; }
  const { id = null, method, params = [] } = req || {};
  const fn = methods[method];
  if (!fn) return { jsonrpc: '2.0', id, error: { code: -32601, message: `method ${method} not found` } };
  try { return { jsonrpc: '2.0', id, result: await fn(params) }; }
  catch (e) { return { jsonrpc: '2.0', id, error: { code: e.code || -32000, message: e.message } }; }
}

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
  res.setHeader('cache-control', 'no-store');
  const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj, (k, v) => (typeof v === 'bigint' ? v.toString() : v))); };
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (!URL_ || !TOKEN) return send(503, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'storage not configured: connect Upstash Redis (KV) to this Vercel project' } });
  if (req.method === 'GET') { try { await sync(); return send(200, { ok: true, network: NETWORK, chainId: chain.net.chainId, height: chain.height, tip: chain.tip.hash }); } catch (e) { return send(500, { ok: false, error: e.message }); } }
  let body = req.body;
  if (body === undefined || typeof body === 'string') {
    let raw = typeof body === 'string' ? body : '';
    if (!raw) for await (const c of req) raw += c;
    try { body = JSON.parse(raw); } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  }
  try { await sync(); } catch (e) { return send(500, { jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32002, message: e.message } }); }
  return send(200, await handle(body));
}
