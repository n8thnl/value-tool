// The interface's plain calculations: no page, no storage, so they can be tested on their own.
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const PALETTES = {
  'Grey': [[0, 0, 0], [255, 255, 255]],
  'Sepia': [[38, 24, 14], [150, 108, 70], [250, 240, 220]],
  'Indigo': [[14, 18, 48], [82, 104, 168], [238, 243, 252]],
  'Verdaccio': [[28, 34, 24], [118, 128, 94], [240, 240, 218]],
  'Sanguine': [[58, 14, 10], [182, 84, 58], [253, 236, 222]],
  'Warm Light, Cool Shadow': [[20, 30, 62], [124, 110, 132], [255, 232, 178]],
};
export function ramp(palette, n) {                      // n colours, dark to light
  const s = PALETTES[palette];
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1) * (s.length - 1), k = Math.min(Math.floor(t), s.length - 2);
    return s[k].map((a, c) => Math.round(a + (s[k + 1][c] - a) * (t - k)));
  });
}

// split: 'auto' lets the engine place the steps, 'even' spaces them equally, 'custom' uses thresholds.
export const defaults = () => ({
  levels: 3, split: 'auto', thresholds: [], simplify: 0.3, edges: 'Curved', palette: 'Grey', outlines: false,
  grid: { on: false, columns: 4, square: true, rows: 5, diagonals: false, labels: true, colour: 'White', width: 1.5, action: 'Zoom' },
});
// Reads settings saved by any earlier version, dropping options that no longer exist.
export function readSettings(s = {}) {
  const d = defaults(), pick = (from, base) => Object.fromEntries(Object.keys(base).map(k => [k, from?.[k] ?? base[k]]));
  const out = { ...pick(s, d), grid: pick(s.grid, d.grid), thresholds: [...(s.thresholds ?? [])] };
  if (!s.split && out.thresholds.length) out.split = 'custom';
  if (out.split === 'custom' && out.thresholds.length !== out.levels - 1) out.split = 'auto';
  if (out.split !== 'custom') out.thresholds = [];
  return out;
}

// Square cells are sized by the column count; the bottom row is cut off where the picture ends.
export const cellSize = (grid, aspect) => ({ w: 1 / grid.columns, h: grid.square ? aspect / grid.columns : 1 / grid.rows });
export const rowCount = (grid, aspect) => grid.square ? Math.max(1, Math.ceil(grid.columns / aspect - .001)) : grid.rows;
export const colName = i => i < 26 ? String.fromCharCode(65 + i) : 'A' + colName(i - 26);
export function cellRect(grid, cell, aspect) {          // in fractions of the picture
  const s = cellSize(grid, aspect), y = cell.row * s.h;
  return { x: cell.col * s.w, y, w: s.w, h: Math.min(1, y + s.h) - y };
}

// `below` holds the share of the photo darker than each of 256 steps, from 0 to 1.
export function shareBelow(below, t) {
  const p = clamp(t, 0, 1) * 256, i = Math.min(255, Math.floor(p)); return below[i] + (below[i + 1] - below[i]) * (p - i);
}
export function valueAt(below, share) {                 // the inverse of shareBelow
  let i = 0; while (i < 255 && below[i + 1] < share) i++;
  return (i + clamp((share - below[i]) / (below[i + 1] - below[i] || 1), 0, 1)) / 256;
}

const EXTENSION = /\.(jpe?g|png|hei[cf]|gif|tiff?|webp|avif|bmp|svg|psd|dng|raw|cr[23]|nef|arw|pdf)$/i;
export const stemLength = name => name.replace(EXTENSION, '').length || name.length;
export function fileName(s) {                           // without what Macs or Windows refuse, or a leading dot, which hides a file
  s = s.replace(/[\/\\:*?"<>|\x00-\x1f\x7f]+/g, '-').replace(/^[.\s]+/, '');
  const c = [...s]; while (new TextEncoder().encode(c.join('')).length > 200) c.pop();
  return c.join('').trim() || 'Photo';
}
