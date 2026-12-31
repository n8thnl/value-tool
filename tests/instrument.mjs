// Copies web/ to the given folder with coverage counters added, and a way to read them from the page and its worker.
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createInstrumenter } from 'istanbul-lib-instrument';

const out = process.argv[2];
cpSync('web', out, { recursive: true });
for (const f of readdirSync('web').filter(f => f.endsWith('.js'))) {
  const code = readFileSync(`web/${f}`, 'utf8');
  const tool = createInstrumenter({ esModules: /^(import|export|await) /m.test(code), compact: false });
  let done = tool.instrumentSync(code, `web/${f}`);
  if (f === 'engine.js') done = `if (typeof WorkerGlobalScope !== 'undefined') addEventListener('message', e => {
  if (e.data !== 'coverage') return; e.stopImmediatePropagation(); postMessage({ coverage: globalThis.__coverage__ });
});\n${done}`;
  writeFileSync(`${out}/${f}`, done);
}
const page = readFileSync(`${out}/index.html`, 'utf8');
writeFileSync(`${out}/index.html`, page.replace('<head>', `<head><script>
  window.Worker = class extends Worker {
    constructor(...a) { super(...a); window.testWorker = this; this.busy = 0; this.addEventListener('message', e => { if (e.data.coverage) { e.stopImmediatePropagation(); this.answer(e.data.coverage); } else this.busy--; }); }
    postMessage(m, ...a) { if (m !== 'coverage') this.busy++; super.postMessage(m, ...a); }
    counters() { return new Promise(ok => { this.answer = ok; this.postMessage('coverage'); }); }
  };
  if (sessionStorage.slow) Object.defineProperty(IDBOpenDBRequest.prototype, 'onsuccess', { set(f) { this.addEventListener('success', e => setTimeout(() => f.call(this, e), 1000)); } });
  if (sessionStorage.newer) indexedDB.open('value-study', 9).onsuccess = e => e.target.result.close();     // as left by a later version
  window.readCoverage = async () => JSON.stringify([window.__coverage__, await window.testWorker?.counters()].filter(Boolean));
</script>`));
