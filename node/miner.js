#!/usr/bin/env node
// Permissionless CPU miner: asks any Kyanos node for work, searches nonces on
// all cores, submits solutions. No registration, no key needed to mine —
// rewards go to the address you pass (create one in the web wallet).
//
//   node node/miner.js --rpc http://127.0.0.1:8545/rpc --address 0xYOURADDRESS [--threads 4]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { powHash, meetsTarget, unhex } from '../js/chain/core.js';

if (!isMainThread) {
  const { seal, difficulty, start, step } = workerData; const s = unhex(seal);
  let n = start, count = 0, last = Date.now();
  for (;;) {
    if (meetsTarget(powHash(s, n), difficulty)) { parentPort.postMessage({ found: n, count }); break; }
    n += step; count++;
    if ((count & 4095) === 0 && Date.now() - last > 1000) { parentPort.postMessage({ count }); count = 0; last = Date.now(); }
  }
} else {
  const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, arr) => (x.startsWith('--') ? [...acc, [x.slice(2), arr[i + 1]]] : acc), []));
  const RPC = a.rpc || 'http://127.0.0.1:8545/rpc'; const ADDR = (a.address || '').toLowerCase();
  const THREADS = Number(a.threads || Math.max(1, os.cpus().length - 1));
  if (!/^0x[0-9a-f]{40}$/.test(ADDR)) { console.error('usage: node node/miner.js --rpc URL --address 0x… [--threads N]'); process.exit(1); }
  const rpc = async (method, params = []) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
  let workers = [], hashes = 0, job = null, found = 0;
  const stop = () => { for (const w of workers) w.terminate(); workers = []; };
  async function newJob() {
    try {
      const w = await rpc('kyn_getWork', [ADDR]); if (job && w.job === job.job) return; job = w; stop();
      const base = Math.floor(Math.random() * 2 ** 40);
      for (let i = 0; i < THREADS; i++) {
        const wk = new Worker(new URL(import.meta.url), { workerData: { seal: w.seal || w.job, difficulty: w.difficulty, start: base + i, step: THREADS } });
        wk.on('message', async (m) => { hashes += m.count || 0; if (m.found !== undefined) { stop(); const r = await rpc('kyn_submitWork', [w.job, m.found]).catch((e) => ({ accepted: false, error: e.message })); if (r.accepted) found++; console.log(r.accepted ? `✔ block #${r.number} ${r.hash.slice(0, 18)}…` : `✘ ${r.error}`); job = null; newJob(); } });
        workers.push(wk);
      }
    } catch (e) { console.error('rpc error:', e.message); setTimeout(newJob, 3000); }
  }
  setInterval(newJob, 2000);
  setInterval(() => { console.log(`⛏  ${(hashes / 10 / 1000).toFixed(1)} kH/s · job #${job?.number ?? '-'} diff ${job?.difficulty ?? '-'} · found ${found}`); hashes = 0; }, 10000);
  console.log(`Kyanos miner · ${THREADS} threads · ${RPC} · reward → ${ADDR}`); newJob();
}
