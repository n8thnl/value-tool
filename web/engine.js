// Photo -> study pipeline. Runs in a worker; mirrors Engine.swift and Shapes.swift in the Mac app.
'use strict';

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const LIGHTNESS = Uint8Array.from({ length: 4096 }, (_, i) => {   // perceived lightness L*, the painter's "value"
  const y = i / 4095; return Math.round(Math.min(255, Math.max(0, (y <= 0.008856 ? y * 903.3 : 116 * Math.cbrt(y) - 16) * 2.55)));
});
function luminanceMap(d, table) {
  const out = new Uint8Array(d.length / 4);
  for (let i = 0, p = 0; i < out.length; i++, p += 4)
    out[i] = table[Math.min(4095, (0.2126 * LINEAR[d[p]] + 0.7152 * LINEAR[d[p + 1]] + 0.0722 * LINEAR[d[p + 2]]) * 4095 + 0.5) | 0];
  return out;
}

// Removes detail but, unlike a blur, keeps edges crisp.
function median(src, w, h, r) {
  if (r <= 0) return src;
  const out = new Uint8Array(w * h), hist = new Int32Array(256);
  for (let y = 0; y < h; y++) {
    hist.fill(0);
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r), rows = y1 - y0 + 1;
    let n = 0, med = 128, below = 0;
    const from = y0 * w, to = y1 * w;
    for (let x = 0; x < Math.min(r, w); x++) {
      for (let p = from + x; p <= to + x; p += w) { const v = src[p]; hist[v]++; if (v < med) below++; }
      n += rows;
    }
    for (let x = 0; x < w; x++) {
      if (x + r < w) {
        for (let p = from + x + r, e = to + x + r; p <= e; p += w) { const v = src[p]; hist[v]++; if (v < med) below++; }
        n += rows;
      }
      if (x - r - 1 >= 0) {
        for (let p = from + x - r - 1, e = to + x - r - 1; p <= e; p += w) { const v = src[p]; hist[v]--; if (v < med) below--; }
        n -= rows;
      }
      const half = n >> 1;
      while (below > half) below -= hist[--med];
      while (below + hist[med] <= half) below += hist[med++];
      out[y * w + x] = med;
    }
  }
  return out;
}

// Merges every patch smaller than minArea into the neighbour it touches most.
function absorbSmall(labels, w, h, minArea) {
  if (minArea <= 1) return labels;
  const out = labels.slice(), N = w * h, queue = new Int32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    const seen = new Uint8Array(N), small = [];
    let tail = 0;
    for (let s = 0; s < N; s++) {
      if (seen[s]) continue;
      const first = tail, l = out[s];
      queue[tail++] = s; seen[s] = 1;
      for (let head = first; head < tail; head++) {
        const p = queue[head], x = p % w;
        if (x > 0 && !seen[p - 1] && out[p - 1] === l) { seen[p - 1] = 1; queue[tail++] = p - 1; }
        if (x < w - 1 && !seen[p + 1] && out[p + 1] === l) { seen[p + 1] = 1; queue[tail++] = p + 1; }
        if (p >= w && !seen[p - w] && out[p - w] === l) { seen[p - w] = 1; queue[tail++] = p - w; }
        if (p + w < N && !seen[p + w] && out[p + w] === l) { seen[p + w] = 1; queue[tail++] = p + w; }
      }
      if (tail - first < minArea) small.push([first, tail]);
    }
    if (!small.length) break;
    small.sort((a, b) => (a[1] - a[0]) - (b[1] - b[0]));
    for (const [a, b] of small) {
      const votes = new Int32Array(256), own = out[queue[a]];
      for (let i = a; i < b; i++) {
        const p = queue[i], x = p % w;
        if (x > 0) votes[out[p - 1]]++;
        if (x < w - 1) votes[out[p + 1]]++;
        if (p >= w) votes[out[p - w]]++;
        if (p + w < N) votes[out[p + w]]++;
      }
      votes[own] = 0;
      let best = 0;
      for (let v = 1; v < 256; v++) if (votes[v] > votes[best]) best = v;
      if (votes[best] > 0) for (let i = a; i < b; i++) out[queue[i]] = best;
    }
  }
  return out;
}

// Marks grid points where three or more labels meet. Every outline is pinned there, so shapes
// that share an edge simplify it identically and never leave slivers between them.
function findJunctions(l, w, h) {
  const out = new Uint8Array((w + 1) * (h + 1));
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
    const i = y * w + x, a = l[i - w - 1], b = l[i - w], c = l[i - 1], d = l[i];
    if (a === b && c === d) continue;
    if (new Set([a, b, c, d]).size > 2) out[y * (w + 1) + x] = 1;
  }
  return out;
}

// Follows the pixel boundary of the region "label >= k", recording corners and junctions.
function contours(l, w, h, k, junctions) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && l[y * w + x] >= k;
  const visited = new Uint8Array(w * h), DX = [1, 0, -1, 0], DY = [0, 1, 0, -1], result = [];
  for (let sy = 0; sy < h; sy++) for (let sx = 0; sx < w; sx++) {
    const s = sy * w + sx;
    if (l[s] < k || (sy > 0 && l[s - w] >= k) || visited[s]) continue;
    const pts = []; let x = sx, y = sy, dir = 0;
    do {                                       // region stays on the right-hand side
      if (dir === 0) visited[y * w + x] = 1;
      x += DX[dir]; y += DY[dir];
      let right, left;
      if (dir === 0) { right = inside(x, y); left = inside(x, y - 1); }
      else if (dir === 1) { right = inside(x - 1, y); left = inside(x, y); }
      else if (dir === 2) { right = inside(x - 1, y - 1); left = inside(x - 1, y); }
      else { right = inside(x, y - 1); left = inside(x - 1, y - 1); }
      if (!right) { dir = (dir + 1) % 4; pts.push([x, y]); }
      else if (left) { dir = (dir + 3) % 4; pts.push([x, y]); }
      else if (junctions[y * (w + 1) + x]) pts.push([x, y]);
    } while (!(x === sx && y === sy && dir === 0));
    result.push(pts);
  }
  return result;
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function reduceLine(p, tol) {                    // Douglas-Peucker
  if (p.length <= 2) return p;
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const stack = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], len = Math.hypot(dx, dy);
    let worst = 0, at = a;
    for (let i = a + 1; i < b; i++) {
      const e = len < 1e-6 ? Math.sqrt(dist2(p[i], p[a])) : Math.abs(dx * (p[i][1] - p[a][1]) - dy * (p[i][0] - p[a][0])) / len;
      if (e > worst) { worst = e; at = i; }
    }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

function simplifyContour(pts, w, h, tol, curved, junctions) {
  if (tol === 0) return pts;
  // Corners on the image border are pinned too, so shapes stay flush with the edge.
  let anchors = [];
  pts.forEach((p, i) => { if (p[0] === 0 || p[1] === 0 || p[0] === w || p[1] === h || junctions[p[1] * (w + 1) + p[0]]) anchors.push(i); });
  const free = !anchors.length;
  if (free) {
    let far = 0;
    pts.forEach((p, i) => { if (dist2(p, pts[0]) > dist2(pts[far], pts[0])) far = i; });
    anchors = [0, far];
  }
  let chains = anchors.map((a, i) => {
    const b = anchors[(i + 1) % anchors.length];
    return reduceLine(b > a ? pts.slice(a, b + 1) : pts.slice(a).concat(pts.slice(0, b + 1)), tol);
  });
  if (curved && free) {
    let ring = chains.flatMap(c => c.slice(0, -1));
    if (ring.length < 3) return [];
    for (let k = 0; k < 3; k++) ring = ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length]; return [lerp(p, q, .25), lerp(p, q, .75)]; });
    return ring;
  }
  if (curved) chains = chains.map(c => {
    for (let k = 0; k < 3 && c.length > 2; k++) {
      const next = [c[0]];
      for (let i = 0; i < c.length - 1; i++) {
        if (i > 0) next.push(lerp(c[i], c[i + 1], .25));
        if (i < c.length - 2) next.push(lerp(c[i], c[i + 1], .75));
      }
      next.push(c[c.length - 1]); c = next;
    }
    return c;
  });
  return chains.flatMap(c => c.slice(0, -1));
}

// Outlines of "this level or lighter" for each level. Labels run dark to light, so painting
// them in order leaves no gaps.
function traceShapes(labels, w, h, levels, tol, curved) {
  const junctions = findJunctions(labels, w, h);
  return Array.from({ length: levels - 1 }, (_, i) =>
    contours(labels, w, h, i + 1, junctions).map(c => simplifyContour(c, w, h, tol, curved, junctions)).filter(p => p.length > 2));
}

function rasterise(shapes, w, h) {
  const out = new Uint8Array(w * h);
  shapes.forEach((polygons, level) => {
    const rows = Array.from({ length: h }, () => []);
    for (const pts of polygons) for (let i = 0; i < pts.length; i++) {
      let a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[1] === b[1]) continue;
      if (a[1] > b[1]) [a, b] = [b, a];
      const slope = (b[0] - a[0]) / (b[1] - a[1]);
      for (let y = Math.max(0, Math.ceil(a[1] - 0.5)); y < h && y + 0.5 < b[1]; y++) rows[y].push(a[0] + (y + 0.5 - a[1]) * slope);
    }
    for (let y = 0; y < h; y++) {                // even-odd fill, sampled at pixel centres
      const xs = rows[y].sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2)
        out.fill(level + 1, y * w + Math.max(0, Math.ceil(xs[i] - 0.5)), y * w + Math.min(w, Math.max(0, Math.ceil(xs[i + 1] - 0.5))));
    }
  });
  return out;
}

// One level's polygons as x,y pairs, with NaN,NaN after each polygon.
function flatten(polygons) {
  const out = new Float32Array(polygons.reduce((n, p) => n + p.length * 2 + 2, 0)); let i = 0;
  for (const p of polygons) { for (const [x, y] of p) { out[i++] = x; out[i++] = y; } out[i++] = NaN; out[i++] = NaN; }
  return out;
}

function thresholds(s, hist) {
  const n = s.levels;
  if (s.thresholds.length === n - 1) return s.thresholds;   // set by hand
  // Auto: cluster the histogram so steps fall where the photo's own tones group together.
  const total = hist.reduce((a, b) => a + b, 0), c = [];
  for (let i = 0; i < n; i++) {
    const target = total * (i + 0.5) / n; let sum = 0, v = 0;
    while (v < 255 && sum + hist[v] < target) sum += hist[v++];
    c.push(i && v <= c[i - 1] ? c[i - 1] + 1 : v);
  }
  for (let it = 0; it < 40; it++) {
    const sum = Array(n).fill(0), count = Array(n).fill(0); let k = 0;
    for (let v = 0; v < 256; v++) {
      while (k < n - 1 && v >= (c[k] + c[k + 1]) / 2) k++;
      sum[k] += v * hist[v]; count[k] += hist[v];
    }
    for (let i = 0; i < n; i++) if (count[i]) c[i] = sum[i] / count[i];
  }
  return Array.from({ length: n - 1 }, (_, i) => Math.min(.999, Math.max(.001, (c[i] + c[i + 1]) / 510)));
}

class Engine {
  setBase(rgba, w, h) { Object.assign(this, { px: rgba, w, h, luma: null, regions: null }); }

  buildRegions(s) {
    const { px, w, h } = this;
    const key = JSON.stringify([s.levels, s.thresholds, s.simplify, s.edges]);
    if (this.regions?.key === key) return this.regions;
    const short = Math.min(w, h), r = Math.round(short * .022 * s.simplify);
    if (this.luma?.r !== r) this.luma = { r, data: median(luminanceMap(px, LIGHTNESS), w, h, r) };
    const hist = new Array(256).fill(0);
    for (const v of this.luma.data) hist[v]++;
    const cuts = thresholds(s, hist);
    const table = Uint8Array.from({ length: 256 }, (_, v) => cuts.filter(c => v / 255 >= c).length);
    let labels = this.luma.data.map(v => table[v]);
    const minArea = Math.floor(short * short * .003 * s.simplify ** 1.5);
    labels = absorbSmall(labels, w, h, minArea);
    // Natural follows the photo closely, smoothing only the pixel stairs.
    const natural = s.edges === 'Natural', tol = natural ? 1 : short * (.003 + .011 * s.simplify);
    const shapes = traceShapes(labels, w, h, s.levels, tol, s.edges !== 'Angular');
    if (!natural) labels = rasterise(shapes, w, h);  // clicks follow the redrawn shapes
    return this.regions = { key, labels, hist, cuts, paths: shapes.map(flatten) };
  }

  render(s) {
    const { w, h } = this, { labels, hist, cuts, paths } = this.buildRegions(s);
    const swatches = Array.from({ length: s.levels }, (_, i) => Array(3).fill(Math.round(255 * i / (s.levels - 1))));
    return { paths, labels, w, h, swatches, histogram: hist, thresholds: cuts };
  }
}

if (typeof WorkerGlobalScope !== 'undefined') {
  const engine = new Engine();
  onmessage = ({ data: m }) => {
    if (m.base) engine.setBase(m.base.rgba, m.base.w, m.base.h);
    const t = performance.now(), r = engine.render(m.settings);
    Object.assign(r, { highlight: m.highlight ?? null, ms: performance.now() - t });
    postMessage(r);
  };
}
