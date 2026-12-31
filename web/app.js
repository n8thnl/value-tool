const $ = s => document.querySelector(s);
const APP = 'Value Tool', MAX = 1100, HIGHLIGHT = '#2aa7d8', MARGIN = 26, PANE_GAP = 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PALETTES = {
  'Grey': [[0, 0, 0], [255, 255, 255]],
  'Sepia': [[38, 24, 14], [150, 108, 70], [250, 240, 220]],
  'Indigo': [[14, 18, 48], [82, 104, 168], [238, 243, 252]],
  'Verdaccio': [[28, 34, 24], [118, 128, 94], [240, 240, 218]],
  'Sanguine': [[58, 14, 10], [182, 84, 58], [253, 236, 222]],
  'Warm Light, Cool Shadow': [[20, 30, 62], [124, 110, 132], [255, 232, 178]],
};
const GRID_COLOURS = { White: '#fff', Black: '#000', Red: '#eb3329', Cyan: '#1abfe6', Yellow: '#ffd91a' };
const stage = $('#canvas'), hist = $('#histogram');

// split: 'auto' lets the engine place the steps, 'even' spaces them equally, 'custom' uses thresholds.
const defaults = () => ({
  levels: 3, split: 'auto', thresholds: [], simplify: 0.3, edges: 'Curved', palette: 'Grey', outlines: false,
  grid: { on: false, columns: 4, square: true, rows: 5, diagonals: false, labels: true, colour: 'White', width: 1.5, action: 'Zoom' },
});

let studies = [], current = null, settings = defaults();
let base = null, result = null;                        // photo at working size, last render
let highlight = null, focus = null, zoom = 1, pan = { x: 0, y: 0 };

// ---------- Storage: files on disk in the Mac app, IndexedDB in a browser ----------
const mac = globalThis.webkit?.messageHandlers?.mac;   // present only inside the Mac app
const base64 = blob => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob);
});
const dbReady = mac ? null : new Promise((ok, no) => {
  const q = indexedDB.open('value-study', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('studies', { keyPath: 'id' });
  q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
});
async function store(mode, fn) {
  const tx = (await dbReady).transaction('studies', mode), req = fn(tx.objectStore('studies'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
async function save(s) {
  if (!mac) return store('readwrite', o => o.put(s));
  const photo = s.saved ? null : await base64(s.blob);  // the photo itself never changes, so it is sent once
  const { blob, saved, ...info } = s; if (photo) info.type = s.type = blob.type;
  await mac.postMessage({ op: 'put', id: s.id, info: JSON.stringify(info), photo });
  if (photo) { s.saved = true; s.blob = null; }
}
const loadAll = async () => mac ? (await mac.postMessage({ op: 'list' })).map(j => ({ ...JSON.parse(j), saved: true })) : store('readonly', o => o.getAll());
const erase = s => mac ? mac.postMessage({ op: 'delete', id: s.id }) : store('readwrite', o => o.delete(s.id));
async function photoOf(s) {
  if (s.blob) return s.blob;
  const r = await fetch(`/photos/${s.id}`); if (!r.ok) throw new Error('missing photo');
  return new Blob([await r.arrayBuffer()], { type: s.type });
}
const put = s => save(s).catch(e => toast(`Couldn’t save this photo: ${e.message}`));
let saveTimer;
function saveSoon() {
  const s = current; if (!s) return;
  s.settings = structuredClone(settings);
  clearTimeout(saveTimer); saveTimer = setTimeout(() => put(s), 400);
}
// Reads settings saved by any earlier version, dropping options that no longer exist.
function readSettings(s = {}) {
  const d = defaults(), pick = (from, base) => Object.fromEntries(Object.keys(base).map(k => [k, from?.[k] ?? base[k]]));
  const out = { ...pick(s, d), grid: pick(s.grid, d.grid), thresholds: [...(s.thresholds ?? [])] };
  if (!s.split && out.thresholds.length) out.split = 'custom';
  if (out.split === 'custom' && out.thresholds.length !== out.levels - 1) out.split = 'auto';
  if (out.split !== 'custom') out.thresholds = [];
  return out;
}

// ---------- Rendering ----------
const worker = new Worker('engine.js?v=6');
let busy = false, next = null, wanted = null;          // requests made while busy collapse into the latest
const send = m => { busy = true; worker.postMessage(m); };
worker.onmessage = ({ data: r }) => {
  busy = false; const n = next; next = null; if (n) send(n);
  if (!current || r.w !== base?.width || r.h !== base?.height) return;
  result = prepare(r); recolour();
  if (r.highlight == null) saveThumb(r);
  paint();
};
worker.onerror = e => { busy = false; toast(`Rendering failed: ${e.message}`); };
function refresh() {
  if (!base) return;
  const { levels, simplify, edges, split } = settings;
  const thresholds = split === 'custom' ? [...settings.thresholds] : split === 'even' ? Array.from({ length: levels - 1 }, (_, i) => (i + 1) / levels) : [];
  const m = { settings: { levels, simplify, edges, thresholds }, highlight };
  if (wanted !== base) {
    wanted = base;
    m.base = { rgba: base.getContext('2d').getImageData(0, 0, base.width, base.height).data, w: base.width, h: base.height };
  }
  if (busy) next = { ...m, base: m.base || next?.base }; else send(m);
}
function shrink(src) {
  const k = Math.min(1, MAX / Math.max(src.width, src.height)), c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
// Turns the engine's outlines into paths that can be drawn at any size.
function prepare(r) {
  r.shapes = r.paths.map(a => {
    const p = new Path2D(); let start = true;
    for (let i = 0; i < a.length; i += 2) {
      if (a[i] !== a[i]) { p.closePath(); start = true; }
      else if (start) { p.moveTo(a[i], a[i + 1]); start = false; }
      else p.lineTo(a[i], a[i + 1]);
    }
    return p;
  });
  r.share = r.swatches.map(() => 0);                   // how much of the picture each tone covers
  for (const l of r.labels) r.share[l] += 1 / r.labels.length;
  r.below = new Float64Array(257);                     // share of the photo darker than each of 256 steps
  r.histogram.forEach((v, i) => { r.below[i + 1] = r.below[i] + v; });
  const all = r.below[256] || 1; for (let i = 0; i <= 256; i++) r.below[i] /= all;
  return r;
}
function recolour() {                                   // palette changes don't need the engine
  const s = PALETTES[settings.palette], n = result.swatches.length;
  result.swatches = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1) * (s.length - 1), k = Math.min(Math.floor(t), s.length - 2);
    return s[k].map((a, c) => Math.round(a + (s[k + 1][c] - a) * (t - k)));
  });
}
function saveThumb(r) {
  const c = document.createElement('canvas'), k = 96 / Math.max(r.w, r.h); c.width = Math.max(1, r.w * k); c.height = Math.max(1, r.h * k);
  drawPicture(c.getContext('2d'), r, { x: 0, y: 0, w: c.width, h: c.height });
  current.thumb = c.toDataURL();
  const img = document.querySelector(`#studies li[data-id="${current.id}"] img`); if (img) img.src = current.thumb;
  saveSoon();
}

// ---------- Drawing (shared by the stage and exports) ----------
// Paints a result into rect R, as values or as the photo with any highlight over it. `unit` is one screen point.
function drawPicture(x, r, R, photo = null, unit = 1) {
  const k = R.w / r.w;
  x.save(); x.beginPath(); x.rect(R.x, R.y, R.w, R.h); x.clip(); x.imageSmoothingQuality = 'high';
  if (photo) x.drawImage(photo, R.x, R.y, R.w, R.h);
  x.translate(R.x, R.y); x.scale(k, k);
  if (!photo) {
    const colour = i => i === r.highlight ? HIGHLIGHT : `rgb(${r.swatches[i]})`;
    x.fillStyle = colour(0); x.fillRect(0, 0, r.w, r.h);
    r.shapes.forEach((p, i) => { x.fillStyle = colour(i + 1); x.fill(p, 'evenodd'); });
  } else if (r.highlight != null) {                     // this level, minus everything lighter
    const p = new Path2D(); if (r.highlight) p.addPath(r.shapes[r.highlight - 1]); else p.rect(0, 0, r.w, r.h);
    if (r.shapes[r.highlight]) p.addPath(r.shapes[r.highlight]);
    x.globalAlpha = .6; x.fillStyle = HIGHLIGHT; x.fill(p, 'evenodd'); x.globalAlpha = 1;
  }
  if (settings.outlines) {
    const lw = 1.5 * unit / k;                          // inset the clip so shapes aren't lined along the picture's edge
    x.beginPath(); x.rect(lw / 2, lw / 2, r.w - lw, r.h - lw); x.clip();
    x.lineWidth = lw; x.lineJoin = 'round'; x.strokeStyle = '#e23e30';
    for (const p of r.shapes) x.stroke(p);
  }
  x.restore();
}
// Square cells are sized by the column count; the bottom row is cut off where the picture ends.
const cellSize = aspect => ({ w: 1 / settings.grid.columns, h: settings.grid.square ? aspect / settings.grid.columns : 1 / settings.grid.rows });
const rowCount = aspect => settings.grid.square ? Math.max(1, Math.ceil(settings.grid.columns / aspect - .001)) : settings.grid.rows;
const colName = i => i < 26 ? String.fromCharCode(65 + i) : 'A' + colName(i - 26);
function cellRect(cell, aspect) {                       // in fractions of the picture
  const s = cellSize(aspect), y = cell.row * s.h;
  return { x: cell.col * s.w, y, w: s.w, h: Math.min(1, y + s.h) - y };
}
function drawGrid(x, R, unit, ink) {
  const g = settings.grid, s = cellSize(R.w / R.h), cw = s.w * R.w, ch = s.h * R.h, rows = rowCount(R.w / R.h);
  const stroke = width => {                             // light lines get a dark edge so they show on white
    if (g.colour === 'White' || g.colour === 'Yellow') { x.strokeStyle = '#0009'; x.lineWidth = (width + 1.3) * unit; x.stroke(); }
    x.strokeStyle = GRID_COLOURS[g.colour]; x.lineWidth = width * unit; x.stroke();
  };
  x.save();
  if (g.diagonals) {
    x.save(); x.beginPath(); x.rect(R.x, R.y, R.w, R.h); x.clip(); x.beginPath(); x.globalAlpha = .6;
    for (let r = 0; r < rows; r++) for (let c = 0; c < g.columns; c++) {
      const l = R.x + c * cw, t = R.y + r * ch;
      x.moveTo(l, t); x.lineTo(l + cw, t + ch); x.moveTo(l + cw, t); x.lineTo(l, t + ch);
    }
    stroke(g.width * .6); x.restore();
  }
  x.beginPath(); x.rect(R.x, R.y, R.w, R.h);
  for (let c = 1; c < g.columns; c++) { x.moveTo(R.x + c * cw, R.y); x.lineTo(R.x + c * cw, R.y + R.h); }
  for (let r = 1; r < rows; r++) { x.moveTo(R.x, R.y + r * ch); x.lineTo(R.x + R.w, R.y + r * ch); }
  stroke(g.width);
  if (g.labels) {
    x.fillStyle = ink; x.font = `600 ${11 * unit}px system-ui`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let c = 0; c < g.columns; c++) x.fillText(colName(c), R.x + (c + .5) * cw, R.y - 13 * unit);
    for (let r = 0; r < rows; r++) {
      const t = r * ch, b = Math.min(R.h, t + ch); if (b - t > 12 * unit) x.fillText(r + 1, R.x - 14 * unit, R.y + (t + b) / 2);
    }
  }
  x.restore();
}
function fitCanvas(c) {
  const d = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); return { x, w, h };
}
// Photo and values, side by side (stacked when narrow). Both share zoom, pan, grid cell and highlight.
function panes() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (w < 560) { const H = (h - PANE_GAP) / 2; return [{ photo: true, x: 0, y: 0, w, h: H }, { x: 0, y: H + PANE_GAP, w, h: H }]; }
  const W = (w - PANE_GAP) / 2; return [{ photo: true, x: 0, y: 0, w: W, h }, { x: W + PANE_GAP, y: 0, w: W, h }];
}
const zoomedCell = () => focus && settings.grid.action === 'Zoom';
const paneAt = p => panes().find(b => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h);
// MARGIN always leaves room for the grid labels, so showing the grid never resizes the picture.
function imageRect(b) {
  const a = result.w / result.h, aw = Math.max(40, b.w - 2 * MARGIN), ah = Math.max(40, b.h - 2 * MARGIN), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (zoomedCell()) {
    const u = cellRect(focus, a), W = Math.min(aw / u.w, ah / u.h * a), H = W / a;
    return { x: cx - (u.x + u.w / 2) * W, y: cy - (u.y + u.h / 2) * H, w: W, h: H };
  }
  const W = Math.min(aw, ah * a) * zoom, H = W / a;
  return { x: cx - W / 2 + pan.x, y: cy - H / 2 + pan.y, w: W, h: H };
}
function drawStage() {
  const { x, w, h } = fitCanvas(stage);
  if (!result) return;
  const css = getComputedStyle($('#stage')), all = panes();
  for (const b of all) {
    const R = imageRect(b);
    x.save(); x.beginPath(); x.rect(b.x, b.y, b.w, b.h); x.clip();
    if (focus) {                                        // show only the chosen cell
      const u = cellRect(focus, result.w / result.h);
      x.beginPath(); x.rect(R.x + u.x * R.w, R.y + u.y * R.h, u.w * R.w, u.h * R.h); x.clip();
    }
    drawPicture(x, result, R, b.photo ? base : null, 1);
    if (settings.grid.on) drawGrid(x, R, 1, css.color);
    x.restore();
  }
  x.fillStyle = getComputedStyle(document.body).backgroundColor;
  if (all[1].x) x.fillRect(all[1].x - PANE_GAP, 0, PANE_GAP, h); else x.fillRect(0, all[1].y - PANE_GAP, w, PANE_GAP);
}
const histogramBins = () => Array.from({ length: 64 }, (_, i) => Math.sqrt(result.histogram.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0)));
// Hand-set markers are shown at once; the picture catches up when its render finishes.
const liveCuts = () => settings.split === 'custom' && settings.thresholds.length === result.swatches.length - 1 ? settings.thresholds : result.thresholds;
function drawHistogram() {
  const { x, w, h } = fitCanvas(hist); if (!result) return;
  const bins = histogramBins(), held = cut?.held ? cut.i : -1;
  const top = Math.max(1, ...bins), H = h - 11, cuts = liveCuts();
  x.fillStyle = '#8883'; x.fillRect(0, 0, w, H);
  bins.forEach((v, i) => {
    const y = H * (1 - v / top);
    x.fillStyle = `rgb(${result.swatches[cuts.filter(c => (i + .5) / 64 >= c).length]})`; x.fillRect(i * w / 64, y, w / 64 + .5, H - y);
    x.fillStyle = '#888'; x.fillRect(i * w / 64, y, w / 64 + .5, 1);
  });
  x.strokeStyle = getComputedStyle(hist).color; x.lineWidth = 1;
  for (const [i, c] of cuts.entries()) {
    x.fillStyle = HIGHLIGHT; x.fillRect(c * w - 1, 0, 2, H);
    x.beginPath(); x.arc(c * w, H + 5, i === held ? 5.8 : 4.5, 0, 7); x.fill(); x.stroke();
  }
}

// ---------- Interface ----------
function setLevels(s, n) {
  n = clamp(n, 2, 10); if (n === s.levels) return;
  s.levels = n; if (s.split === 'custom') { s.split = 'auto'; s.thresholds = []; }
}
function change(fn) {
  if (!current) return;
  const old = JSON.stringify({ ...settings, grid: 0 }), oldGrid = JSON.stringify(settings.grid);
  fn(settings);
  if (highlight >= settings.levels) highlight = null;
  if (oldGrid !== JSON.stringify(settings.grid)) focus = null;
  saveSoon();
  if (old !== JSON.stringify({ ...settings, grid: 0 })) { if (result) recolour(); refresh(); }
  paint();
}
for (const p in PALETTES) $('#palette').add(new Option(p));
for (const el of document.querySelectorAll('[data-k]')) {
  const path = el.dataset.k.split('.'), key = path.pop();
  el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
    let v = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? el.value : +el.value;
    if (el.type === 'number') { v = Math.round(v); if (!(v >= 1)) return; v = clamp(v, +el.min, +el.max); }
    change(s => {
      if (key === 'split') s.thresholds = v === 'custom' ? [...(result?.thresholds ?? [])] : [];
      (path.length ? s[path[0]] : s)[key] = v;
    });
  });
  if (el.type === 'number') el.onblur = () => paint();
}
$('#fewer').onclick = () => change(s => setLevels(s, s.levels - 1));
$('#more').onclick = () => change(s => setLevels(s, s.levels + 1));
$('#reset').onclick = () => change(s => { s.split = 'auto'; s.thresholds = []; });
try { $('#advanced').open = localStorage.advanced === '1'; $('#advanced').ontoggle = e => { localStorage.advanced = e.target.open ? '1' : '0'; }; } catch {}

// Safari and the Mac app start selecting the page when a plain element is dragged, even with user-select: none.
const noSelect = el => el.addEventListener('selectstart', e => e.preventDefault());

// The Photos panel's right edge. style.css holds the default width and the limits.
const edge = $('#edge'), sidebar = $('#sidebar');
const setPhotos = w => { if (w > 0) document.body.style.setProperty('--photos', `${w}px`); else document.body.style.removeProperty('--photos'); };
const keepPhotos = w => { try { if (w) localStorage.photos = w; else delete localStorage.photos; } catch {} };
try { setPhotos(+localStorage.photos); } catch {}
noSelect(edge);
let edgeGrab = null;                                    // from the pointer to the panel's edge, while dragging
edge.onpointerdown = e => {
  if (e.button) return;
  edge.setPointerCapture(e.pointerId); edgeGrab = { off: sidebar.offsetWidth - e.clientX, moved: false }; edge.classList.add('held');
};
edge.onpointermove = e => { if (edgeGrab) { edgeGrab.moved = true; setPhotos(Math.max(1, e.clientX + edgeGrab.off)); } };
edge.onpointerup = edge.onpointercancel = () => {
  if (edgeGrab?.moved) { const w = sidebar.offsetWidth; setPhotos(w); keepPhotos(w); }
  edgeGrab = null; edge.classList.remove('held');
};
edge.ondblclick = () => { setPhotos(0); keepPhotos(0); };

function paint() {
  document.body.classList.toggle('empty', !current);
  if (!$('#title input')) $('#title').textContent = current?.name || APP;
  $('#title').title = current ? `${current.name}\nClick to rename` : '';
  document.title = current ? `${current.name} – ${APP}` : APP;
  for (const el of document.querySelectorAll('[data-k]')) {
    if (el === document.activeElement && el.type === 'number') continue;
    const v = el.dataset.k.split('.').reduce((o, k) => o[k], settings);
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
  $('#fewer').disabled = settings.levels <= 2; $('#more').disabled = settings.levels >= 10;
  $('#columnsRow').hidden = $('#gridAdvanced').hidden = !settings.grid.on; $('#rowsRow').hidden = settings.grid.square;
  $('#reset').hidden = settings.split !== 'custom';
  $('#badge').hidden = !focus;
  if (focus) $('#badge').textContent = `Cell ${colName(focus.col)}${focus.row + 1}. Arrow keys move, Esc closes.`;
  paintScale(); drawStage(); drawHistogram();
}
// The strip of tones. Block widths come straight from the histogram and the live markers, so the strip
// moves in step with them instead of waiting for a render. Dividers between blocks can be dragged.
const BLOCK = 22, GAP = 4;                              // narrowest block and divider width; matches style.css
const shareBelow = t => { const p = clamp(t, 0, 1) * 256, i = Math.min(255, Math.floor(p)), b = result.below; return b[i] + (b[i + 1] - b[i]) * (p - i); };
function valueAt(share) {                               // the inverse of shareBelow
  const b = result.below; let i = 0; while (i < 255 && b[i + 1] < share) i++;
  return (i + clamp((share - b[i]) / (b[i + 1] - b[i] || 1), 0, 1)) / 256;
}
function paintScale() {
  const strip = $('#scale'); if (!result) return strip.replaceChildren();
  const n = result.swatches.length, edges = [0, ...liveCuts().map(shareBelow), 1];
  while (strip.children.length > 2 * n - 1) strip.lastChild.remove();
  while (strip.children.length < 2 * n - 1) {
    const i = strip.children.length >> 1;
    if (strip.children.length % 2) {
      const d = document.createElement('div'); d.className = 'divider'; d.title = 'Drag to change where this tone ends';
      noSelect(d); draggable(d, () => i, stripDrag); strip.append(d);
    } else { const b = document.createElement('button'); b.onclick = () => pick(i); strip.append(b); }
  }
  strip.classList.toggle('live', !!cut);
  result.swatches.forEach((c, i) => {
    const b = strip.children[2 * i];
    b.style.background = `rgb(${c})`; b.style.flexGrow = Math.max(0, edges[i + 1] - edges[i]); b.setAttribute('aria-pressed', highlight === i);
    b.title = b.ariaLabel = `Tone ${i + 1}, ${Math.round(result.share[i] * 100)}% of the picture`;
    if (i < n - 1) strip.children[2 * i + 1].classList.toggle('held', !!cut?.held && cut.i === i);
  });
}
function pick(i) { highlight = highlight === i ? null : i; refresh(); paint(); }

let toastTimer;
function toast(text, action, run) {
  const t = $('#toast'); t.replaceChildren(text); t.hidden = false;
  if (action) { const b = Object.assign(document.createElement('button'), { textContent: action }); b.onclick = () => { t.hidden = true; run(); }; t.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

// ---------- Studies ----------
function row(s) {
  const li = document.createElement('li'); li.dataset.id = s.id;
  li.innerHTML = '<button class="open"><img alt=""><span><b></b><small></small></span></button><button class="del" title="Delete">✕</button>';
  const [open_, del] = li.children;
  open_.querySelector('small').textContent = new Date(s.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  if (s.thumb) open_.firstChild.src = s.thumb;
  open_.onclick = e => {
    $('#studies').focus({ preventScroll: true });
    if (s !== current) open(s); else if (e.detail === 1 && e.target.matches('b') && !strayed(e)) renameSoon(s, li);
  };
  del.onclick = () => remove(s);
  return li;
}
// Rows are kept while the list stays the same, so a double-click still finds the row its first click opened.
function paintList() {
  const list = $('#studies'), old = new Map([...list.children].map(li => [li.dataset.id, li])), rows = studies.map(s => old.get(s.id) ?? row(s));
  if (rows.length !== list.children.length || rows.some((li, i) => li !== list.children[i])) list.replaceChildren(...rows);
  studies.forEach((s, i) => {
    const [open_, del] = rows[i].children;
    rows[i].className = s === current ? 'on' : ''; del.ariaLabel = `Delete ${s.name}`;
    open_.querySelector('b').textContent = s.name; open_.lastChild.title = s.name;
  });
}
let opening = 0;
async function open(s) {
  notSoon(); endRename();
  const turn = ++opening;
  if (current && studies.includes(current)) { clearTimeout(saveTimer); put(current); }
  current = s; result = base = null; highlight = focus = null; zoom = 1; pan = { x: 0, y: 0 };
  if (s) settings = readSettings(s.settings);
  paintList(); paint();
  if (!s) return;
  try {
    const bmp = await createImageBitmap(await photoOf(s));
    if (turn !== opening) return;
    base = shrink(bmp); refresh();
  } catch { toast(`“${s.name}” couldn’t be opened.`); }
}
async function add(blob, name) {
  try { (await createImageBitmap(blob)).close(); } catch { return toast(`“${name}” isn’t an image ${APP} can open.`); }
  const study = { id: crypto.randomUUID(), name, created: Date.now(), settings: structuredClone(settings), blob };
  if (study.settings.split === 'custom') Object.assign(study.settings, { split: 'auto', thresholds: [] });
  studies.unshift(study); await put(study); await open(study);
}
async function addFiles(files) { for (const f of files) await add(f, f.name.replace(/\.[^.]+$/, '')); }
async function remove(s) {
  endRename();
  const at = studies.indexOf(s); studies.splice(at, 1);
  if (s === current) { clearTimeout(saveTimer); await open(studies[Math.min(at, studies.length - 1)] || null); } else { paintList(); paint(); }
  if (mac) { s.blob = await photoOf(s).catch(() => null); s.saved = false; }   // kept in memory for Undo
  await erase(s);
  toast(`Deleted “${s.name}”.`, 'Undo', () => { studies.splice(at, 0, s); put(s); open(s); });
}
// Renaming works as in Finder. A click on the selected photo's name starts it, after a pause that tells it from a
// double-click, and so does Return in the list. Return or leaving the box saves, Escape doesn't.
let doubleClick = 500, soon = 0, press = null;          // milliseconds; the Mac app passes on the system's own setting
const notSoon = () => clearTimeout(soon);
const renameSoon = (s, li) => { soon = setTimeout(() => { if (s === current) rename(s, li); }, doubleClick); };
const strayed = e => press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4;   // a drag, not a click
addEventListener('pointerdown', e => { notSoon(); press = { x: e.clientX, y: e.clientY }; }, true);
addEventListener('keydown', notSoon, true);
addEventListener('blur', notSoon);
$('#studies').addEventListener('keydown', e => {
  const li = $('#studies .on');                         // the list itself or the selected row, not a Delete button
  if (e.key !== 'Enter' || e.repeat || composing(e) || e.metaKey || e.ctrlKey || e.altKey || !li || (e.target !== $('#studies') && e.target !== li.firstChild)) return;
  e.preventDefault(); rename(current, li);
});
const composing = e => e.isComposing || e.keyCode === 229;   // Return that confirms input-method text; Safari only sets the code
const EXTENSION = /\.(jpe?g|png|hei[cf]|gif|tiff?|webp|avif|bmp|svg|psd|dng|raw|cr[23]|nef|arw|pdf)$/i;
const ruler = document.createElement('canvas').getContext('2d');

let endRename = () => {};                               // saves and closes the box, if one is open
function rename(s, host) {
  notSoon(); if (!s || host.querySelector('.rename')) return;
  endRename();
  const i = Object.assign(document.createElement('input'), { className: 'rename', value: s.name, ariaLabel: 'Photo name', spellcheck: false });
  const end = (keep, back) => {
    if (endRename !== save) return; endRename = () => {};
    const name = i.value.trim().replace(/\s+/g, ' '); i.remove();
    if (keep && name && name !== s.name) { s.name = name; if (studies.includes(s)) put(s); }
    paintList(); paint();
    if (back) $('#studies').focus({ preventScroll: true });
  };
  const save = endRename = () => end(true);
  const fit = () => {
    const c = getComputedStyle(i); ruler.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
    i.style.width = `${Math.ceil(ruler.measureText(i.value).width + 2 * parseFloat(c.paddingLeft)) + 4}px`;
  };
  i.oninput = fit;
  i.onkeydown = e => {
    e.stopPropagation(); if (composing(e)) return;
    if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); end(true, true); } else if (e.key === 'Escape') { e.preventDefault(); end(false, true); }
  };
  i.onblur = save;
  if (host === $('#title')) host.replaceChildren(i); else host.append(i);
  fit(); i.focus(); i.setSelectionRange(0, s.name.replace(EXTENSION, '').length || s.name.length);
}
$('#title').onclick = e => { if (!e.target.matches('input')) rename(current, $('#title')); };

// ---------- Pointer and keyboard ----------
let drag = null;
const local = e => { const b = stage.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
stage.onpointerdown = e => {
  if (!result || e.button) return;
  stage.setPointerCapture(e.pointerId); drag = { p: local(e), pan: { ...pan }, moved: false };
};
stage.onpointermove = e => {
  if (!drag) return;
  const p = local(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y;
  if (Math.hypot(dx, dy) > 4) drag.moved = true;
  if (drag.moved && zoom > 1 && !zoomedCell()) { pan = { x: drag.pan.x + dx, y: drag.pan.y + dy }; drawStage(); }
};
stage.onpointercancel = () => { drag = null; };
stage.onpointerup = e => {
  const d = drag; drag = null; if (!d || d.moved || !result) return;
  if (focus) { focus = null; return paint(); }
  const p = local(e), pane = paneAt(p); if (!pane) return;
  const R = imageRect(pane), u = (p.x - R.x) / R.w, v = (p.y - R.y) / R.h;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) { if (highlight != null) pick(highlight); return; }
  if (settings.grid.on && settings.grid.action !== 'Nothing') {
    const a = result.w / result.h, s = cellSize(a);
    focus = { col: Math.min(Math.floor(u / s.w), settings.grid.columns - 1), row: Math.min(Math.floor(v / s.h), rowCount(a) - 1) }; paint();
  } else pick(result.labels[Math.floor(v * result.h) * result.w + Math.floor(u * result.w)]);
};
function zoomAt(p, to) {                                // keeps the point under the pointer still
  const pane = paneAt(p); if (!pane) return;
  const R = imageRect(pane), z = clamp(to, 1, 12), k = z / zoom;
  pan = z === 1 ? { x: 0, y: 0 } : { x: pan.x + (p.x - R.x - R.w / 2) * (1 - k), y: pan.y + (p.y - R.y - R.h / 2) * (1 - k) }; zoom = z;
  drawStage();
}
let pinchFrom = 1;                                      // Safari and the Mac app report trackpad pinches this way
stage.addEventListener('gesturestart', e => { e.preventDefault(); pinchFrom = zoom; });
stage.addEventListener('gesturechange', e => { e.preventDefault(); if (result && !zoomedCell()) zoomAt(local(e), pinchFrom * e.scale); });
stage.addEventListener('wheel', e => {
  if (!result || zoomedCell()) return; e.preventDefault();
  if (e.ctrlKey || e.metaKey) return zoomAt(local(e), zoom * Math.exp(-e.deltaY * .01));   // pinch, or Cmd/Ctrl + wheel
  if (zoom > 1) pan = { x: pan.x - e.deltaX, y: pan.y - e.deltaY };
  drawStage();
}, { passive: false });
stage.ondblclick = () => { if (zoom > 1) { zoom = 1; pan = { x: 0, y: 0 }; drawStage(); } };

addEventListener('keydown', e => {
  if (!result || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input, select')) return;
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (move && focus) {
    focus = { col: clamp(focus.col + move[0], 0, settings.grid.columns - 1), row: clamp(focus.row + move[1], 0, rowCount(result.w / result.h) - 1) };
    e.preventDefault(); return paint();
  }
  if (e.key === 'Escape') { if (focus) { focus = null; paint(); } else if (highlight != null) pick(highlight); }
  else if (e.key === '[') change(s => setLevels(s, s.levels - 1));
  else if (e.key === ']') change(s => setLevels(s, s.levels + 1));
  else if (e.key === 'g') change(s => { s.grid.on = !s.grid.on; });
});

// Markers have some weight: they trail the pointer, and on the histogram more so through tall parts, where a
// small move changes a lot of the picture. They always settle where the pointer was let go.
const DRAG = { base: .06, extra: .136 };                 // seconds of lag: everywhere, and added at the tallest bar
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const across = (e, el) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, w: r.width }; };
// Each slider moves in its own coordinate: brightness on the histogram, share of the photo on the strip.
const histDrag = {
  at: e => { const { x, w } = across(e, hist); return x / w; },
  from: t => t, to: p => p, reach: .04,
  lag: p => { const b = histogramBins(); return DRAG.base + DRAG.extra * b[clamp(Math.floor(p * 64), 0, 63)] / Math.max(1, ...b); },
};
const stripDrag = {
  at: (e, i) => {
    const { x, w } = across(e, $('#scale')), n = result.swatches.length;
    return (x - (i + 1) * BLOCK - (i + .5) * GAP) / Math.max(1, w - n * BLOCK - (n - 1) * GAP);
  },
  from: t => shareBelow(t), to: p => valueAt(p), reach: 1, lag: () => DRAG.base + DRAG.extra * .3,
};
let cut = null;                                         // the marker being moved, or still settling
function draggable(el, which, kind) {
  el.addEventListener('pointerdown', e => {
    if (!result || cut?.held || e.button) return;
    el.setPointerCapture(e.pointerId);
    const t = [...liveCuts()], i = which(e, t), pos = kind.from(t[i]), off = pos - kind.at(e, i);
    if (cut) cancelAnimationFrame(cut.frame);
    cut = { el, kind, i, t, pos, held: true, grab: Math.abs(off) < kind.reach ? off : 0, goal: pos, frame: 0, time: 0, mine: settings.thresholds };
    drawHistogram(); paintScale();
  });
  el.addEventListener('pointermove', e => {
    if (!cut?.held || cut.el !== el) return;
    const { i, t } = cut, lo = i ? t[i - 1] + .01 : .005, hi = Math.max(lo, i < t.length - 1 ? t[i + 1] - .01 : .995);
    cut.lo = lo; cut.hi = hi; cut.goal = clamp(kind.at(e, i) + cut.grab, kind.from(lo), kind.from(hi));
    if (!cut.frame) { cut.time = performance.now(); cut.frame = requestAnimationFrame(glide); }
  });
  const release = () => {
    if (cut?.el !== el) return; cut.held = false; if (!cut.frame) cut = null; drawHistogram(); paintScale();
  };
  el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
}
function glide(now) {
  if (!cut) return; cut.frame = 0;
  if (!result || settings.thresholds !== cut.mine) { cut = null; return paint(); }   // reset, or another photo opened
  const { i, t, kind, goal, lo, hi } = cut, dt = clamp((now - cut.time) / 1000, 0, .05); cut.time = now;
  const left = (goal - cut.pos) * Math.exp(-dt / kind.lag(cut.pos)), done = calm.matches || Math.abs(left) < .001;
  cut.pos = done ? goal : goal - left; t[i] = clamp(kind.to(cut.pos), lo, hi);
  change(s => { s.split = 'custom'; s.thresholds = [...t]; }); cut.mine = settings.thresholds;
  if (!done) cut.frame = requestAnimationFrame(glide); else if (!cut.held) { cut = null; drawHistogram(); paintScale(); }
}
draggable(hist, (e, t) => { const u = histDrag.at(e); return t.reduce((b, c, i) => Math.abs(c - u) < Math.abs(t[b] - u) ? i : b, 0); }, histDrag);

$('#add').onclick = $('#choose').onclick = () => $('#file').click();
$('#file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
$('#example').onclick = () => still().toBlob(b => add(b, 'Example still life'), 'image/jpeg', .92);
addEventListener('dragover', e => { e.preventDefault(); $('#stage').classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('#stage').classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); $('#stage').classList.remove('drop'); addFiles([...e.dataTransfer.files]); });
addEventListener('paste', e => { const f = [...e.clipboardData.files]; if (f.length) addFiles(f.map(x => new File([x], x.name === 'image.png' ? 'Pasted image' : x.name))); });
new ResizeObserver(() => { drawStage(); drawHistogram(); }).observe($('#stage'));
matchMedia('(prefers-color-scheme: dark)').onchange = paint;

// ---------- Export: photo and values in one image ----------
function fileName(s) {                                  // without what Macs or Windows refuse, or a leading dot, which hides a file
  s = s.replace(/[\/\\:*?"<>|\x00-\x1f\x7f]+/g, '-').replace(/^[.\s]+/, '');
  const c = [...s]; while (new TextEncoder().encode(c.join('')).length > 200) c.pop();
  return c.join('').trim() || 'Photo';
}
$('#export').onclick = () => {
  if (!result) return;
  endRename();
  const k = 1600 / Math.max(result.w, result.h), unit = 2, m = settings.grid.on && settings.grid.labels ? 26 * unit : 0;
  const w = Math.round(result.w * k), h = Math.round(result.h * k), step = w + (m || 32);
  const c = document.createElement('canvas'); c.width = step + w + 2 * m; c.height = h + 2 * m;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  [base, null].forEach((photo, i) => {
    const R = { x: m + i * step, y: m, w, h };
    drawPicture(x, result, R, photo, unit); if (settings.grid.on) drawGrid(x, R, unit, '#222');
  });
  const name = `${fileName(current.name)} – ${APP}.png`;
  c.toBlob(async b => {
    if (mac) return mac.postMessage({ op: 'export', name, data: await base64(b) }).catch(e => toast(`Couldn’t export: ${e.message ?? e}`));
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
};

// ---------- Example: a small ray-traced still life, so there is something to try without a photo ----------
function still() {
  const W = 960, H = 720, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
  const norm = v => { const l = Math.hypot(...v); return v.map(a => a / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const balls = [{ c: [-.75, 1, 5.2], r: 1, k: [.86, .3, .16] }, { c: [.95, .62, 4.3], r: .62, k: [.93, .7, .2] }, { c: [1.5, .85, 6.2], r: .85, k: [.3, .5, .34] }];
  const L = norm([-.75, 1, -.75]), eye = [0, 1.7, -1.5];
  const hit = (o, v, skip) => {
    let t = Infinity, b = null;
    for (const s of balls) { if (s === skip) continue; const q = o.map((a, i) => a - s.c[i]), B = dot(q, v), D = B * B - dot(q, q) + s.r * s.r; if (D > 0) { const n = -B - Math.sqrt(D); if (n > 1e-3 && n < t) { t = n; b = s; } } }
    return [t, b];
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = norm([(i - W / 2) / H, (H * .42 - j) / H, 1.25]); let [t, b] = hit(eye, v), col, n;
    const floor = v[1] < 0 ? -eye[1] / v[1] : Infinity, wall = (9 - eye[2]) / v[2];
    if (floor < t) { t = floor; b = null; }
    if (wall < t) { const f = .2 + .16 * (i / W); col = [f, f * 1.04, f * 1.12]; } else {
      const p = eye.map((a, k) => a + v[k] * t); n = b ? p.map((a, k) => (a - b.c[k]) / b.r) : [0, 1, 0];
      const lit = hit(p, L, b)[1] ? 0 : Math.max(0, dot(n, L)), k = b ? b.k : [.72, .66, .58];
      const spec = b && lit ? Math.max(0, dot(n, norm(L.map((a, q) => a - v[q])))) ** 60 * .6 : 0;
      const bounce = b ? Math.max(0, -n[1]) * .16 : 0;
      col = k.map((a, q) => a * (.1 + lit * 1.05 + bounce) * (b ? 1 : Math.max(.55, 1.25 - t * .06)) + spec);
    }
    const o = (j * W + i) * 4, g = (Math.random() - .5) * 6;
    for (let q = 0; q < 3; q++) d[o + q] = 255 * Math.min(1, col[q]) ** (1 / 2.2) + g; d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}

// ---------- Start ----------
try { studies = (await loadAll()).sort((a, b) => b.created - a.created); }
catch { toast('Saved photos couldn’t be read, so changes may not be kept.'); }
await open(studies[0] || null);
if (mac) {
  globalThis.valueTool = {                              // called by the app's menus, Dock and Quit
    async open(files) { for (const f of files) await add(await (await fetch(f.url)).blob(), f.name); },
    async flush() { endRename(); clearTimeout(saveTimer); if (current) await put(current); },
  };
  addEventListener('contextmenu', e => { if (!e.target.matches('input')) e.preventDefault(); });
  doubleClick = await mac.postMessage({ op: 'ready' });
}
