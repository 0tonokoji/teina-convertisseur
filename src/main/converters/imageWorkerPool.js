const { Worker } = require('worker_threads');
const path = require('path');

// When packaged inside app.asar, worker_threads must load from app.asar.unpacked
const WORKER_FILE = path
  .join(__dirname, 'imageWorker.js')
  .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

class WorkerPool {
  constructor(size = 2) {
    this.size = Math.max(1, size);
    this.workers = [];
    this.queue = [];
    this.nextId = 1;
    this.inFlight = new Map();
  }

  _spawnWorker() {
    const worker = new Worker(WORKER_FILE);
    const slot = { worker, busy: false, currentId: null };

    worker.on('message', ({ id, ok, result, error }) => {
      slot.busy = false;
      slot.currentId = null;
      const pending = this.inFlight.get(id);
      this.inFlight.delete(id);

      if (pending) {
        if (ok) pending.resolve(result);
        else pending.reject(new Error(error));
      }
      this._drain();
    });

    worker.on('error', (err) => {
      const id = slot.currentId;
      slot.busy = false;
      slot.currentId = null;
      if (id != null && this.inFlight.has(id)) {
        this.inFlight.get(id).reject(err);
        this.inFlight.delete(id);
      }
      // Replace crashed worker cleanly
      const idx = this.workers.indexOf(slot);
      if (idx !== -1) this.workers.splice(idx, 1);
      this._drain();
    });

    worker.on('exit', () => {
      const idx = this.workers.indexOf(slot);
      if (idx !== -1) this.workers.splice(idx, 1);
    });

    this.workers.push(slot);
    return slot;
  }

  _drain() {
    if (!this.queue.length) return;

    let slot = this.workers.find((w) => !w.busy);
    if (!slot && this.workers.length < this.size) {
      slot = this._spawnWorker();
    }
    if (!slot) return;

    const job = this.queue.shift();
    slot.busy = true;
    slot.currentId = job.id;
    this.inFlight.set(job.id, job);
    slot.worker.postMessage({ id: job.id, task: job.task, payload: job.payload });
  }

  run(task, payload, { priority = false } = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const job = { id, task, payload, resolve, reject };
      if (priority) {
        this.queue.unshift(job);
      } else {
        this.queue.push(job);
      }
      this._drain();
    });
  }

  clearQueue() {
    while (this.queue.length) {
      const job = this.queue.shift();
      job.resolve(null);
    }
  }

  async destroy() {
    this.clearQueue();
    await Promise.all(this.workers.map((s) => s.worker.terminate().catch(() => {})));
    this.workers = [];
  }
}

// Separate pools so background thumbnails NEVER block active conversions or previews
const conversionPool = new WorkerPool(2);
const previewPool = new WorkerPool(1);

module.exports = {
  conversionPool,
  previewPool
};
