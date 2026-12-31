import test from 'node:test';
import assert from 'node:assert/strict';
import { engine } from './load.mjs';
const { LIGHTNESS, luminanceMap, median, absorbSmall, findJunctions, contours, reduceLine, simplifyContour, traceShapes, rasterise, flatten, thresholds, Engine } = engine;

let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (n, k) => Uint8Array.from({ length: n }, () => Math.floor(random() * k));
const grid = (...rows) => Uint8Array.from(rows.join('').replace(/\s/g, ''), Number);
const area = pts => Math.abs(pts.reduce((s, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return s + x * b - a * y; }, 0)) / 2;

test('black, mid grey and white land where a painter puts them', () => {
  const px = Uint8ClampedArray.from([0, 0, 0, 255, 119, 119, 119, 255, 255, 255, 255, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
  const [black, mid, white, green, blue] = luminanceMap(px, LIGHTNESS);
  assert.equal(black, 0); assert.equal(white, 255); assert.ok(Math.abs(mid - 127) <= 2, `${mid}`); assert.ok(green > 200 && blue < 90);
});

test('the median matches sorting every neighbourhood', () => {
  for (const [w, h, r] of [[9, 7, 1], [9, 7, 2], [3, 12, 5], [12, 3, 4], [1, 1, 2]]) {
    const src = noise(w * h, 256), out = median(src, w, h, r);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = []; for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) v.push(src[j * w + i]);
      assert.equal(out[y * w + x], v.sort((a, b) => a - b)[v.length >> 1], `${w}x${h} r${r} at ${x},${y}`);
    }
  }
  const src = noise(4, 9); assert.equal(median(src, 2, 2, 0), src);
});

test('small patches join the neighbour they touch most', () => {
  const l = grid('00001', '02001', '00001', '00111');
  assert.deepEqual(absorbSmall(l, 5, 4, 3), grid('00001', '00001', '00001', '00111'));
  assert.deepEqual(absorbSmall(grid('0111', '1111', '1111'), 4, 3, 2), new Uint8Array(12).fill(1));
  assert.equal(absorbSmall(l, 5, 4, 1), l);
  assert.deepEqual(absorbSmall(grid('00', '00'), 2, 2, 9), grid('00', '00'));      // nothing to join
  assert.deepEqual(absorbSmall(grid('0011', '0011'), 4, 2, 3), grid('0011', '0011'));
  assert.deepEqual(absorbSmall(grid('010', '010', '000'), 3, 3, 3), new Uint8Array(9));   // a U is one patch, found going down and back up
});
test('a picture of specks settles without small patches in open areas', () => {
  const l = new Uint8Array(400); for (let i = 21; i < 400; i += 7) l[i] = 1 + i % 3;
  assert.deepEqual(absorbSmall(l, 20, 20, 5), new Uint8Array(400));
});

test('junctions are where three or more tones meet', () => {
  const at = (j, w) => [...j].flatMap((v, i) => v ? [[i % (w + 1), Math.floor(i / (w + 1))]] : []);
  assert.deepEqual(at(findJunctions(grid('01', '22'), 2, 2), 2), [[1, 1]]);
  assert.deepEqual(at(findJunctions(grid('01', '10'), 2, 2), 2), []); assert.deepEqual(at(findJunctions(grid('00', '11'), 2, 2), 2), []);
});

test('outlines enclose exactly the region, holes included', () => {
  for (const [w, h] of [[8, 6], [5, 9], [11, 11]]) for (let n = 0; n < 6; n++) {
    const l = noise(w * h, 4), j = findJunctions(l, w, h);
    const shapes = [1, 2, 3].map(k => contours(l, w, h, k, j)); assert.deepEqual(rasterise(shapes, w, h), l);
  }
  const ring = contours(grid('111', '101', '111'), 3, 3, 1, new Uint8Array(16)); assert.deepEqual(ring.map(area).sort(), [1, 9]);
});

test('lines lose points only within the tolerance', () => {
  const p = [[0, 0], [1, .1], [2, 0], [3, 2], [4, 0]]; assert.deepEqual(reduceLine(p, .5), [[0, 0], [2, 0], [3, 2], [4, 0]]);
  assert.deepEqual(reduceLine(p, 9), [p[0], p[4]]);
  assert.deepEqual(reduceLine([[0, 0], [3, 0], [0, 0]], 1), [[0, 0], [3, 0], [0, 0]]);    // a loop back to its start
  assert.deepEqual(reduceLine([[0, 0], [1, 1]], 1), [[0, 0], [1, 1]]);
});

const box = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], none = new Uint8Array(41 * 41);
test('no tolerance leaves an outline alone', () => { const b = box(5, 5, 9); assert.equal(simplifyContour(b, 40, 40, 0, true, none), b); });
test('free shapes are rounded, angular ones keep their corners', () => {
  const round = simplifyContour(box(10, 10, 20), 40, 40, 1, true, none), sharp = simplifyContour(box(10, 10, 20), 40, 40, 1, false, none);
  assert.ok(round.length > 20 && area(round) < 400 && area(round) > 300); assert.equal(area(sharp), 400);
  assert.deepEqual(simplifyContour(box(10, 10, 1), 40, 40, 5, true, none), []);       // too small to survive
});
test('outlines stay flush with the edge of the picture and pinned at junctions', () => {
  const pts = [[0, 0], [20, 0], [20, 10], [30, 20], [20, 30], [20, 40], [0, 40]];
  for (const curved of [true, false]) {
    const s = simplifyContour(pts, 40, 40, 1, curved, none); for (const c of [[0, 0], [20, 0], [20, 40], [0, 40]]) assert.ok(s.some(p => p[0] === c[0] && p[1] === c[1]), `${c}`);
  }
  const pinned = new Uint8Array(41 * 41); pinned[10 * 41 + 10] = 1;
  assert.ok(simplifyContour(box(10, 10, 20), 40, 40, 1, true, pinned).some(p => p[0] === 10 && p[1] === 10));
  assert.ok(!simplifyContour(box(10, 10, 20), 40, 40, 1, true, none).some(p => p[0] === 10 && p[1] === 10));
});

test('shapes nest: each lighter tone lies inside the darker one', () => {
  const w = 60, h = 40, l = Uint8Array.from({ length: w * h }, (_, i) => Math.min(3, Math.floor((i % w) / 15)));
  for (const curved of [true, false]) assert.deepEqual(rasterise(traceShapes(l, w, h, 4, 1, curved), w, h), l);
});
test('polygons are packed with a gap after each', () => {
  assert.deepEqual([...flatten([[[1, 2], [3, 4]], [[5, 6]]])], [1, 2, 3, 4, NaN, NaN, 5, 6, NaN, NaN]); assert.equal(flatten([]).length, 0);
});

const hist = f => Array.from({ length: 256 }, (_, v) => f(v));
test('hand-set steps are used as they are', () => { const t = [.1, .2]; assert.equal(thresholds({ levels: 3, thresholds: t }, hist(() => 1)), t); });
test('automatic steps fall between the tones the photo has', () => {
  const t = thresholds({ levels: 3, thresholds: [] }, hist(v => [30, 120, 220].includes(v) ? 100 : 0));
  assert.ok(t[0] > 30 / 255 && t[0] < 120 / 255 && t[1] > 120 / 255 && t[1] < 220 / 255, `${t}`);
  for (const flat of [hist(v => v === 0 ? 9 : 0), hist(v => v === 255 ? 9 : 0), hist(() => 0)]) {   // one tone, or none
    const u = thresholds({ levels: 10, thresholds: [] }, flat); assert.equal(u.length, 9); assert.ok(u.every((x, i) => x >= .001 && x <= .999 && (!i || x >= u[i - 1])), `${u}`);
  }
});

const photo = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set([...Array(3).fill(f(i % w, Math.floor(i / w))), 255], i * 4); return d; };
const settings = o => ({ levels: 3, thresholds: [], simplify: 0, edges: 'Natural', ...o });
test('a picture of three flat bands becomes those three tones', () => {
  const e = new Engine(), w = 90, h = 60; e.setBase(photo(w, h, x => [20, 120, 240][Math.floor(x / 30)]), w, h);
  for (const edges of ['Natural', 'Angular', 'Curved']) for (const simplify of [0, .5, 1]) {
    const r = e.render(settings({ edges, simplify })); assert.equal(r.paths.length, 2);
    for (const [x, tone] of [[10, 0], [45, 1], [80, 2]]) assert.equal(r.labels[30 * w + x], tone, `${edges} ${simplify}`);
  }
  const r = e.render(settings()); assert.deepEqual(r.swatches, [[0, 0, 0], [128, 128, 128], [255, 255, 255]]);
  assert.equal(r.histogram.reduce((a, b) => a + b), w * h); assert.deepEqual([r.w, r.h], [w, h]);
});
test('work is reused until a setting or the photo changes', () => {
  const e = new Engine(); e.setBase(photo(40, 40, x => x * 6), 40, 40);
  const a = e.buildRegions(settings()), luma = e.luma; assert.equal(e.buildRegions(settings()), a);
  assert.notEqual(e.buildRegions(settings({ levels: 4 })), a); assert.equal(e.luma, luma);
  e.buildRegions(settings({ simplify: 1 })); assert.notEqual(e.luma, luma);
  e.setBase(photo(40, 40, () => 0), 40, 40); assert.ok(e.buildRegions(settings()).labels.every(l => l === 0));
});
