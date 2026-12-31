// Shared by the scripts that drive the page. `native` asks the test app for real mouse and key events, menus and files.
const native = (op, more = {}) => webkit.messageHandlers.test.postMessage({ op, ...more });
const check = (name, ok, detail) => native('report', { name, ok: !!ok, detail: ok ? '' : JSON.stringify(detail) ?? 'undefined' });
const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)], wait = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const until = async (f, ms = 20000) => { for (const t = performance.now(); performance.now() - t < ms; await wait(25)) if (await f()) return true; return false; };
const checkUntil = async (name, f, detail) => check(name, await until(f), detail?.() ?? 'never happened');
const rect = el => (typeof el === 'string' ? q(el) : el).getBoundingClientRect();
const middle = el => { const r = rect(el); return [r.left + r.width / 2, r.top + r.height / 2]; };
const mouse = async (points, more = {}) => {             // waits until the page has seen the button go up
  const seen = [], ups = () => seen.filter(e => e.startsWith('pointerup')).length, n = more.clicks ?? 1, t0 = performance.now(), types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'blur'];
  const see = e => { seen.push(`${e.type} ${e.clientX},${e.clientY} b${e.buttons} ${Math.round(performance.now() - t0)}`); }; for (const t of types) addEventListener(t, see, true);
  await native('mouse', { points, ...more }); const sent = Math.round(performance.now() - t0);
  if (!more.right && !await until(() => ups() >= n, 2000)) await check('the mouse reaches the page', false, [points, more, sent, seen]);
  for (const t of types) removeEventListener(t, see, true); window.lastMouse = seen; await wait(more.right ? 150 : 50);
};
const click = (el, more) => mouse([middle(el)], more);
const KEYS = { Enter: [36, '\r'], Escape: [53, '\x1b'], ArrowLeft: [123, '\uF702'], ArrowRight: [124, '\uF703'], ArrowDown: [125, '\uF701'], ArrowUp: [126, '\uF700'] };
const key = async (k, more = {}) => {                    // waits until the page has seen the key go up; the menu bar takes Command keys
  let up = false; const see = () => { up = true; }; addEventListener('keyup', see, true);
  const used = await native('key', { code: KEYS[k]?.[0] ?? 0, text: KEYS[k]?.[1] ?? k, ...more });
  if (!more.mods?.includes('cmd') && !await until(() => up, 3000)) await check(`the ${k} key reaches the page`, false);
  removeEventListener('keyup', see, true); await wait(60); return used;
};
const menu = async title => { const found = await native('menu', { title }); await wait(80); return found; };
const set = async (k, v) => {                          // as a person would leave the control
  const el = q(`[data-k="${k}"]`);
  if (el.type === 'checkbox') { if (el.checked !== v) el.click(); }
  else { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }
  await wait(30);
};
const get = k => { const el = q(`[data-k="${k}"]`); return el.type === 'checkbox' ? el.checked : el.value; };

// Whether the system asks for less motion is up to the test, not the Mac it runs on
window.lessMotion = false;
{ const real = window.realMatches ??= Object.getOwnPropertyDescriptor(MediaQueryList.prototype, 'matches');
  Object.defineProperty(MediaQueryList.prototype, 'matches', { configurable: true, get() { return this.media.includes('reduced-motion') ? lessMotion : real.get.call(this); } }); }

// Pictures, read back from the canvas in screen points
const canvas = q('#canvas'), stageAt = (x, y) => [...canvas.getContext('2d').getImageData(Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio), 1, 1).data.slice(0, 3)];
const picture = () => canvas.toDataURL(), near = (a, b, e = 6) => a.every((v, i) => Math.abs(v - b[i]) <= e);
const changes = async (name, act) => { const before = picture(); await act(); await checkUntil(name, () => picture() !== before); };
const settled = async () => { let last; await until(async () => { const now = picture() + q('#histogram').toDataURL() + q('.divider')?.getBoundingClientRect().left; const ok = now === last && !testWorker.busy; last = now; if (!ok) await wait(150); return ok; }); };
const BLUE = [42, 167, 216], blue = () => { const d = canvas.getContext('2d').getImageData(canvas.width / 2 + 4, 0, canvas.width / 2 - 4, canvas.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (near(d.subarray(i, i + 3), BLUE, 3)) n++; return n; };
const right = (u, v) => { const w = canvas.clientWidth, h = canvas.clientHeight; return [w / 2 + w / 2 * u, h * v]; };          // a spot in the values half
const onPage = ([x, y]) => { const r = rect(canvas); return [r.left + x, r.top + y]; };
const tones = () => qa('#scale button').length, names = () => qa('#studies b').map(b => b.textContent), toast = () => q('#toast').hidden ? '' : q('#toast').textContent;
const markers = () => { const c = q('#histogram'), d = c.getContext('2d').getImageData(0, 2, c.width, 1).data, at = []; for (let x = 0; x < c.width; x++) if (d[x * 4 + 2] - d[x * 4] > 90) at.push(x / c.width); return at.filter((x, i) => !i || x - at[i - 1] > .006); };
const file = async (name, type) => new File([Uint8Array.from(atob(await native('photo', { name, type })), c => c.charCodeAt())], `${name}.${type === 'jpg' ? 'jpeg' : type}`, { type: type === 'heic' ? 'image/heic' : type === 'jpg' ? 'image/jpeg' : 'image/png' });
const transfer = files => { const t = new DataTransfer(); for (const f of files) t.items.add(f); return t; };
const drop = files => { const e = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer(files) }); if (!e.dataTransfer) Object.defineProperty(e, 'dataTransfer', { value: transfer(files) }); q('#stage').dispatchEvent(e); return e; };
const press = (el, k, more) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
const example = async () => { q('#example').click(); await ready(); await settled(); };
const ready = () => until(() => tones() > 0 && markers().length === tones() - 1);
