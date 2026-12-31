// Loads the page's own scripts, with counters when the test runner has made them, and saves the counts at the end.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { after } from 'node:test';

const from = existsSync('coverage/web') ? 'coverage/web' : 'web';
export const model = await import(pathToFileURL(`${from}/model.js`).href);
export const engine = new Function(readFileSync(`${from}/engine.js`, 'utf8') +
  '\nreturn { LIGHTNESS, luminanceMap, median, absorbSmall, findJunctions, contours, reduceLine, simplifyContour, traceShapes, rasterise, flatten, thresholds, Engine };')();
after(() => {
  if (!globalThis.__coverage__) return;
  mkdirSync('coverage/js', { recursive: true }); writeFileSync(`coverage/js/unit-${process.pid}.json`, JSON.stringify(globalThis.__coverage__));
});
