// Browser miner: pulls jobs from the client (node or local devnet), runs N workers.
export class Miner extends EventTarget {
  constructor(client) { super(); this.client = client; this.workers = []; this.running = false; this.job = null; this.counts = 0; this.found = 0; this.rate = 0; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  async start(address, threads) {
    this.stop(); this.address = address; this.threads = threads; this.running = true;
    this.workers = Array.from({ length: threads }, () => {
      const w = new Worker(new URL('./miner-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this.onMsg(e.data); return w;
    });
    this.rateTimer = setInterval(() => { this.rate = this.counts / 2; this.counts = 0; this.emit('rate', this.rate); }, 2000);
    this.pollTimer = setInterval(() => this.refresh(), 2500);
    await this.refresh(true);
  }
  stop() { this.running = false; for (const w of this.workers) w.terminate(); this.workers = []; clearInterval(this.rateTimer); clearInterval(this.pollTimer); this.job = null; this.emit('state', false); }
  async refresh(force) {
    if (!this.running) return;
    try {
      const w = await this.client.getWork(this.address);
      if (!force && this.job && this.job.parentHash === w.parentHash && this.job.txs === w.txs) return;
      this.job = w; this.emit('job', w);
      const base = Math.floor(Math.random() * 2 ** 40);
      this.workers.forEach((wk, i) => wk.postMessage({ cmd: 'start', seal: w.seal || w.job, job: w.job, difficulty: w.difficulty, start: base + i, step: this.workers.length }));
      this.emit('state', true);
    } catch (e) { this.emit('log', '✘ ' + e.message); }
  }
  async onMsg(m) {
    if (m.count) this.counts += m.count;
    if (m.found !== undefined && this.job && m.job === this.job.job) {
      for (const w of this.workers) w.postMessage({ cmd: 'stop' });
      const r = await this.client.submitWork(m.job, m.found).catch((e) => ({ accepted: false, error: e.message }));
      if (r.accepted) { this.found++; this.emit('found', r); }
      else if (/stale|first|moved on/i.test(r.error || '')) this.emit('log', '↻ another miner sealed this block first, switching to the next one');
      else this.emit('log', '✘ ' + r.error);
      this.job = null; this.refresh(true);
    }
  }
}
