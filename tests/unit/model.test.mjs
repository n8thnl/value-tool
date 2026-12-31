import test from 'node:test';
import assert from 'node:assert/strict';
import { model } from './load.mjs';
const { PALETTES, ramp, defaults, readSettings, cellSize, rowCount, cellRect, colName, shareBelow, valueAt, stemLength, fileName, clamp } = model;
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('clamp keeps a value inside its limits', () => assert.deepEqual([-1, 5, 11].map(v => clamp(v, 0, 10)), [0, 5, 10]));

test('every palette runs from its darkest to its lightest colour', () => {
  for (const name in PALETTES) for (const n of [2, 3, 7, 10]) {
    const r = ramp(name, n); assert.equal(r.length, n);
    assert.deepEqual(r[0], PALETTES[name][0]); assert.deepEqual(r.at(-1), PALETTES[name].at(-1));
    const light = r.map(c => c[0] + c[1] + c[2]); assert.deepEqual(light, light.toSorted((a, b) => a - b), name);
  }
  assert.deepEqual(ramp('Grey', 3)[1], [128, 128, 128]);
  assert.deepEqual(ramp('Sepia', 3)[1], [150, 108, 70]);       // the palette's own middle colour
});

test('settings from nothing are the defaults', () => {
  assert.deepEqual(readSettings(), defaults()); assert.deepEqual(readSettings({}), defaults());
  assert.notEqual(readSettings().grid, readSettings().grid);
});
test('settings keep what was saved and drop options that no longer exist', () => {
  const s = readSettings({ levels: 5, simplify: 0, outlines: true, blur: 9, grid: { on: true, colour: 'Red', old: 1 } });
  assert.deepEqual(s, { ...defaults(), levels: 5, simplify: 0, outlines: true, grid: { ...defaults().grid, on: true, colour: 'Red' } });
});
test('hand-set steps from before "split" existed are kept', () => {
  const s = readSettings({ levels: 3, thresholds: [.2, .7] }); assert.equal(s.split, 'custom'); assert.deepEqual(s.thresholds, [.2, .7]);
});
test('hand-set steps that no longer fit the number of tones go back to automatic', () => {
  for (const s of [{ levels: 4, split: 'custom', thresholds: [.5] }, { levels: 4, thresholds: [.5] }]) {
    const r = readSettings(s); assert.equal(r.split, 'auto'); assert.deepEqual(r.thresholds, []);
  }
  assert.deepEqual(readSettings({ split: 'even', thresholds: [.1, .2] }).thresholds, []);
});
test('settings never share the saved list', () => { const t = [.2, .7]; assert.notEqual(readSettings({ split: 'custom', thresholds: t }).thresholds, t); });

const square = { columns: 4, square: true, rows: 5 }, free = { ...square, square: false };
test('square cells are square on the picture', () => {
  for (const aspect of [.5, 1, 1.5, 3]) { const c = cellSize(square, aspect); near(c.w * aspect, c.h); }
  assert.deepEqual(cellSize(free, 2), { w: .25, h: .2 });
});
test('rows cover the whole picture', () => {
  assert.equal(rowCount(square, 1), 4); assert.equal(rowCount(square, 4 / 3), 3); assert.equal(rowCount(square, 1.5), 3);
  assert.equal(rowCount(square, 100), 1); assert.equal(rowCount(free, 1.5), 5);
});
test('the bottom row is cut off where the picture ends', () => {
  const r = cellRect(square, { col: 1, row: 2 }, 1.5); near(r.x, .25); near(r.y, .75); near(r.h, .25);
  near(cellRect(square, { col: 0, row: 0 }, 1.5).h, .375);
});
test('columns are lettered like a spreadsheet', () => assert.deepEqual([0, 25, 26, 29].map(colName), ['A', 'Z', 'AA', 'AD']));

const below = new Float64Array(257); for (let i = 0; i < 256; i++) below[i + 1] = below[i] + (i >= 64 && i < 192 ? 1 / 128 : 0);
test('share of the picture below a brightness, and back', () => {
  near(shareBelow(below, 0), 0); near(shareBelow(below, .5), .5); near(shareBelow(below, 1), 1); near(shareBelow(below, 7), 1); near(shareBelow(below, -1), 0);
  for (const t of [.3, .41, .5, .66]) near(valueAt(below, shareBelow(below, t)), t);
  near(valueAt(below, 0), 0); near(valueAt(below, 1), .75);
  assert.ok(valueAt(new Float64Array(257), .5) <= 1);           // an empty histogram doesn't divide by zero
});

test('a known extension is left out of the selection', () => {
  assert.equal(stemLength('Beach.JPG'), 5); assert.equal(stemLength('Study v1.2'), 10); assert.equal(stemLength('.png'), 4); assert.equal(stemLength('a.b.heic'), 3);
});
test('file names are safe everywhere', () => {
  assert.equal(fileName('Beach at dusk'), 'Beach at dusk'); assert.equal(fileName('../a/b:c\\d*?"<e>|f'), '-a-b-c-d-e-f'); assert.equal(fileName('a\nb\x7f'), 'a-b-');
  assert.equal(fileName('...'), 'Photo'); assert.equal(fileName('  .hidden '), 'hidden');
  const long = fileName('🎨'.repeat(200)); assert.equal(long, '🎨'.repeat(50));   // cut by bytes, never through a character
});
