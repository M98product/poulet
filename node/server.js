#!/usr/bin/env node
// Kyanos full node: holds the chain, serves JSON-RPC, hands out Proof-of-Work
// jobs to any miner (permissionless), syncs with peers by heaviest chain.
//
//   node node/server.js --network devnet --port 8545 [--peers http://a:8545,http://b:8545] [--data ./data]
//
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chain, NETWORKS, PARAMS, isAddress, normAddr } from '../js/chain/core.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : acc), []));
const NETWORK = args.network || process.env.KYANOS_NETWORK || 'devnet';
const PORT = Number(args.port || process.env.PORT || 8545);
const DATA = path.resolve(args.data || process.env.KYANOS_DATA || path.join(here, '..', 'data'));
const PEERS = String(args.peers || process.env.KYANOS_PEERS || '').split(',').map((s) => s.trim()).filter(Boolean);
const SERVE_SITE = !args['no-site'];
const VERSION = 'kyanos-node/0.1.0';
if (!NETWORKS[NETWORK]) { console.error('unknown network', NETWORK); process.exit(1); }

fs.mkdirSync(DATA, { recursive: true });
const FILE = path.join(DATA, `${NETWORK}.json`);
let chain;
try { chain = Chain.import(JSON.parse(fs.readFileSync(FILE, 'utf8')), NETWORK); console.log(`[chain] loaded ${NETWORK} at height ${chain.height}`); }
catch { chain = new Chain(NETWORK); console.log(`[chain] new ${NETWORK} chain, genesis ${chain.tip.hash}`); }

let saveTimer = null;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.writeFile(FILE + '.tmp', JSON.stringify(chain.export()), (e) => { if (!e) fs.rename(FILE + '.tmp', FILE, () => {}); }), 500); };
chain.on((ev, d) => { if (ev === 'block' || ev === 'reorg') { save(); console.log(`[${ev}] #${d.number} ${d.hash.slice(0, 18)}… miner ${d.miner.slice(0, 10)}… txs ${d.transactions.length} diff ${d.difficulty}`); broadcast(d); } if (ev === 'tx') save(); });

// ---- mining jobs (stateless for miners: job id = seal hash) ----
const jobs = new Map(); // seal -> template
function getWork(miner) {
  if (!isAddress(normAddr(miner))) throw rpcErr(-32602, 'miner must be a 0x address (40 hex chars)');
  const tpl = chain.buildTemplate(miner);
  jobs.set(tpl.seal, { tpl, at: Date.now() });
  for (const [k, v] of jobs) if (Date.now() - v.at > 120_000 || v.tpl.header.number <= chain.height) jobs.delete(k);
  return { job: tpl.seal, seal: tpl.seal, number: tpl.header.number, difficulty: tpl.header.difficulty, parentHash: tpl.header.parentHash, timestamp: tpl.header.timestamp, txs: tpl.transactions.length };
}
const shares = new Map(); // miner -> { submitted, accepted, lastAt }
function submitWork(job, nonce) {
  const j = jobs.get(job); if (!j) return { accepted: false, error: 'stale or unknown job' };
  const block = chain.sealTemplate(j.tpl, Number(nonce));
  const r = chain.addBlock(block);
  const m = j.tpl.header.miner; const s = shares.get(m) || { submitted: 0, accepted: 0 }; s.submitted++; s.lastAt = Date.now();
  if (r.ok) { s.accepted++; jobs.delete(job); }
  shares.set(m, s);
  return r.ok ? { accepted: true, number: r.block.number, hash: r.block.hash } : { accepted: false, error: r.error };
}

// ---- eth-style formatting ----
const qty = (n) => '0x' + BigInt(n).toString(16);
function ethBlock(b, full) {
  if (!b) return null;
  return { number: qty(b.number), hash: b.hash, parentHash: b.parentHash, timestamp: qty(b.timestamp), miner: b.miner, difficulty: qty(b.difficulty), nonce: '0x' + BigInt(b.nonce).toString(16).padStart(16, '0'), transactionsRoot: b.txRoot, size: qty(JSON.stringify(b).length), transactions: full ? b.transactions : b.transactions.map((t) => t.hash), reward: b.reward };
}
function rpcErr(code, message) { const e = new Error(message); e.code = code; return e; }

const methods = {
  web3_clientVersion: () => VERSION,
  net_version: () => String(chain.net.chainId),
  net_peerCount: () => qty(peerState.filter((p) => p.ok).length),
  net_listening: () => true,
  eth_chainId: () => qty(chain.net.chainId),
  eth_blockNumber: () => qty(chain.height),
  eth_mining: () => true,
  eth_hashrate: () => qty(Math.round(chain.stats().hashrate)),
  eth_getBlockByNumber: ([n, full]) => ethBlock(chain.getBlock(n === 'latest' || n === 'pending' ? 'latest' : n === 'earliest' ? 0 : parseInt(n, 16)), full),
  eth_getBlockByHash: ([h, full]) => ethBlock(chain.getBlock(h), full),
  eth_getBalance: ([a]) => qty(chain.account(a).balance),
  eth_getTransactionCount: ([a, tag]) => qty(tag === 'pending' ? chain.pendingNonce(a) : chain.account(a).nonce),
  eth_getTransactionByHash: ([h]) => chain.getTx(h),
  eth_sendRawTransaction: () => { throw rpcErr(-32000, `legacy transaction types are rejected; send a KyanosPQTxV1 (type 0x${PARAMS.txType.toString(16)}) with kyn_sendTransaction`); },
  kyn_info: () => ({ ...chain.stats(), client: VERSION, peers: peerState, miners: shares.size, params: { ...PARAMS, blockReward: String(PARAMS.blockReward), maxSupply: String(PARAMS.maxSupply), minDifficulty: String(PARAMS.minDifficulty) } }),
  kyn_getBlocks: ([from, count = 20]) => { const out = []; const end = Math.min(chain.height, from + Math.min(count, 200) - 1); for (let i = from; i <= end; i++) out.push(chain.blocks[i]); return out; },
  kyn_getLatestBlocks: ([count = 10]) => chain.blocks.slice(-Math.min(count, 100)).reverse().map((b) => ({ ...b, transactions: b.transactions.map((t) => ({ hash: t.hash, from: t.from, to: t.to, value: t.value, fee: t.fee })) })),
  kyn_getBlock: ([id]) => chain.getBlock(id),
  kyn_getTransaction: ([h]) => chain.getTx(h),
  kyn_getAccount: ([a]) => chain.getAccount(a),
  kyn_getMempool: () => [...chain.mempool.values()].map((t) => ({ hash: t.hash, from: t.from, to: t.to, value: t.value, fee: t.fee, nonce: t.nonce })),
  kyn_sendTransaction: ([tx]) => { const r = chain.addTx(tx); if (!r.ok) throw rpcErr(-32000, r.error); relayTx(tx); return r.hash; },
  kyn_getWork: ([miner]) => getWork(miner),
  kyn_submitWork: ([job, nonce]) => submitWork(job, nonce),
  kyn_minerStats: ([a]) => ({ address: normAddr(a), ...(shares.get(normAddr(a)) || { submitted: 0, accepted: 0 }), balance: String(chain.account(a).balance), blocksMined: chain.blocks.filter((b) => b.miner === normAddr(a)).length }),
  kyn_submitBlock: ([b]) => { const r = chain.addBlock(b); if (!r.ok && r.error !== 'known block') { scheduleSync(); } return { ok: r.ok, error: r.error }; },
  kyn_genesis: () => chain.blocks[0],
};

async function handleRpc(req) {
  if (Array.isArray(req)) return Promise.all(req.map(handleRpc));
  const { id = null, method, params = [] } = req || {};
  const fn = methods[method];
  if (!fn) return { jsonrpc: '2.0', id, error: { code: -32601, message: `method ${method} not found` } };
  try { return { jsonrpc: '2.0', id, result: await fn(params) }; }
  catch (e) { return { jsonrpc: '2.0', id, error: { code: e.code || -32000, message: e.message } }; }
}

// ---- peers: push new blocks, pull heavier chains ----
const peerState = PEERS.map((url) => ({ url, ok: false, height: null }));
async function call(url, method, params = []) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
function broadcast(b) { for (const p of PEERS) call(p, 'kyn_submitBlock', [b]).catch(() => {}); }
function relayTx(tx) { for (const p of PEERS) call(p, 'kyn_sendTransaction', [tx]).catch(() => {}); }
let syncing = false; let syncTimer = null;
const scheduleSync = () => { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1000); };
async function sync() {
  if (syncing) return; syncing = true;
  try {
    for (const p of peerState) {
      try {
        const info = await call(p.url, 'kyn_info');
        Object.assign(p, { ok: true, height: info.height, chainId: info.chainId });
        if (info.chainId !== chain.net.chainId || BigInt(info.totalDifficulty) <= chain.totalDifficulty) continue;
        // find common ancestor
        let h = Math.min(chain.height, info.height);
        while (h > 0) { const pb = await call(p.url, 'kyn_getBlock', [h]); if (pb && pb.hash === chain.blocks[h].hash) break; h--; }
        const blocks = []; for (let from = h + 1; from <= info.height; from += 200) blocks.push(...(await call(p.url, 'kyn_getBlocks', [from, 200])));
        if (h === chain.height) { for (const b of blocks) { const r = chain.addBlock(b); if (!r.ok) break; } }
        else { const r = chain.tryReorg(blocks, h); console.log('[sync] reorg from', p.url, r); }
      } catch (e) { p.ok = false; p.error = e.message; }
    }
  } finally { syncing = false; }
}
if (PEERS.length) { sync(); setInterval(sync, 15_000); }

// ---- http ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const SITE = path.resolve(here, '..');
const server = http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && (url.pathname === '/' || url.pathname === '/rpc' || url.pathname === '/api/rpc')) {
    let body = ''; for await (const c of req) { body += c; if (body.length > 4_000_000) return res.writeHead(413).end(); }
    let parsed; try { parsed = JSON.parse(body); } catch { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })); }
    const out = await handleRpc(parsed);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  }
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, network: NETWORK, height: chain.height })); }
  if (url.pathname === '/genesis.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ network: NETWORK, chainId: chain.net.chainId, genesis: chain.blocks[0] }, null, 2)); }
  if (!SERVE_SITE || req.method !== 'GET') return res.writeHead(404).end();
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  let f = path.join(SITE, p);
  if (!f.startsWith(SITE) || /[/\\](node|data|\.git)([/\\]|$)/.test(f.slice(SITE.length))) return res.writeHead(404).end();
  if (!path.extname(f) && fs.existsSync(f + '.html')) f += '.html';
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
});
server.listen(PORT, () => console.log(`[rpc] ${VERSION} · ${NETWORK} (chain ${chain.net.chainId}) · http://0.0.0.0:${PORT}/rpc${SERVE_SITE ? ' · site on /' : ''}${PEERS.length ? ' · peers ' + PEERS.join(', ') : ''}`));
