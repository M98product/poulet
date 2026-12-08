// Proof-of-Work search loop (keccak-256). One worker per CPU thread.
import { powHash, meetsTarget, unhex } from './chain/core.js';
let run = 0;
self.onmessage = (e) => {
  const m = e.data;
  if (m.cmd === 'stop') { run++; return; }
  if (m.cmd === 'start') {
    const my = ++run; const seal = unhex(m.seal); const diff = m.difficulty;
    let n = m.start, count = 0, last = performance.now();
    const loop = () => {
      if (my !== run) return;
      const end = performance.now() + 60;
      while (performance.now() < end) {
        for (let i = 0; i < 400; i++) {
          if (meetsTarget(powHash(seal, n), diff)) { self.postMessage({ found: n, job: m.job || m.seal, count }); run++; return; }
          n += m.step; count++;
        }
      }
      const now = performance.now();
      if (now - last > 500) { self.postMessage({ count, job: m.job || m.seal }); count = 0; last = now; }
      setTimeout(loop, 0);
    };
    loop();
  }
};
