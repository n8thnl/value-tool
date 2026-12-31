// The drawing grid, zooming and window sizes
await example(); await click('#advanced summary');
await key("'", { mods: 'cmd' }); check("Command-' shows the grid", get('grid.on') && !q('#gridAdvanced').hidden && !q('#columnsRow').hidden && q('#rowsRow').hidden);
await key('g'); check('g hides it', !get('grid.on') && q('#gridAdvanced').hidden && q('#columnsRow').hidden);
await changes('Show grid draws it', () => set('grid.on', true)); await native('snapshot', { name: 'grid' });
await changes('more columns', () => set('grid.columns', 6)); await changes('fewer columns', () => set('grid.columns', 4));
{ const was = picture(); await set('grid.columns', ''); await set('grid.columns', 0); check('an empty or zero number is ignored', picture() === was); }
q('[data-k="grid.columns"]').focus(); await set('grid.columns', 99); check('a number being typed is not touched', get('grid.columns') === '99'); q('[data-k="grid.columns"]').blur(); check('and is limited to 30 after', get('grid.columns') === '30');
await set('grid.columns', 4);
await changes('cells need not be square', () => set('grid.square', false)); check('then rows can be set', !q('#rowsRow').hidden); await changes('more rows', () => set('grid.rows', 9)); await set('grid.rows', 5);
await changes('Diagonals', () => set('grid.diagonals', true)); await changes('no labels', () => set('grid.labels', false)); await set('grid.labels', true); await set('grid.diagonals', false);
for (const c of ['Black', 'Red', 'Cyan', 'Yellow', 'White']) await changes(`${c} lines`, () => set('grid.colour', c));
await changes('Line width', () => set('grid.width', 5)); await set('grid.width', 1.5); await set('grid.square', true); await settled();
{ const h = canvas.clientHeight; const was = picture(); await native('resize', { w: 1320, h: 640 }); await wait(200); await set('grid.columns', 30); check('labels are left out where rows are too thin', picture() !== was); await set('grid.columns', 4); await native('resize', { w: 1320, h: 820 }); await checkUntil('the picture refits when the window changes', () => canvas.clientHeight === h && canvas.height === h * devicePixelRatio, () => [h, canvas.clientHeight, canvas.height]); }

// A cell
const spot = right(.35, .45), whole = picture(); q('#badge').hidden || check('no cell is open', false);
await mouse([onPage(spot)]); check('clicking a cell zooms into it', !q('#badge').hidden && /^Cell B2\./.test(q('#badge').textContent) && picture() !== whole, q('#badge').textContent);
const cell = () => q('#badge').hidden ? '' : /Cell (\w+)/.exec(q('#badge').textContent)[1];
for (const [k, to] of [['ArrowRight', 'C2'], ['ArrowDown', 'C3'], ['ArrowLeft', 'B3'], ['ArrowUp', 'B2']]) { await key(k); check(`${k} moves to ${to}`, cell() === to, cell()); }
for (let i = 0; i < 9; i++) { await key('ArrowLeft'); await key('ArrowUp'); } check('and stops at the first cell', cell() === 'A1'); for (let i = 0; i < 9; i++) { await key('ArrowRight'); await key('ArrowDown'); } check('and at the last', cell() === 'D3', cell());
{ const was = picture(); canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -50, ctrlKey: true, cancelable: true, clientX: 700, clientY: 400 }));
  for (const t of ['gesturestart', 'gesturechange']) canvas.dispatchEvent(Object.assign(new Event(t, { cancelable: true }), { scale: 3, clientX: 700, clientY: 400 })); await mouse([onPage(spot), onPage(right(.5, .6))]); check('a cell stays put when pinched or dragged', picture() === was); }
await key('Escape'); check('Escape closes the cell', cell() === '' && picture() === whole);
await key('ArrowRight'); check('arrows do nothing without a cell', cell() === '');
await mouse([onPage(spot)]); await mouse([onPage(right(.6, .6))]); check('a click closes it too', cell() === '');
await mouse([onPage(spot)]); await set('grid.columns', 5); check('changing the grid closes it', cell() === ''); await set('grid.columns', 4);
await set('grid.action', 'Isolate'); const R = () => stageAt(...right(.1, .5)); const full = R(); await mouse([onPage(spot)]); check('Isolate keeps the size and hides the rest', cell() === 'B2' && !near(R(), full, 1), [R(), full]); await key('Escape');
await set('grid.action', 'Nothing'); await mouse([onPage(spot)]); await checkUntil('a cell can also just pick its value', () => cell() === '' && blue() > 300); await key('Escape'); await until(() => blue() === 0);
await set('grid.action', 'Zoom'); await set('grid.on', false); await settled();

// Zoom and pan
const fit = picture(), c = onPage(right(.4, .5)), wheel = (o, p = c) => { const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: p[0], clientY: p[1], ...o }); canvas.dispatchEvent(e); return e; };
{ const under = stageAt(...right(.4, .5)); check('Control and the wheel zooms, and the page does not scroll', wheel({ deltaY: -60, ctrlKey: true }).defaultPrevented && picture() !== fit); check('the point under the mouse stays', near(stageAt(...right(.4, .5)), under, 2)); }
let now = picture(); wheel({ deltaY: -30, metaKey: true }); check('Command and the wheel too', picture() !== now); now = picture(); wheel({ deltaX: 30, deltaY: 20 }); check('the wheel alone moves the picture', picture() !== now);
now = picture(); await mouse([c, [c[0] + 40, c[1] + 30], [c[0] + 80, c[1] + 50]]); check('dragging moves it', picture() !== now && blue() === 0);
now = picture(); await mouse([c, [c[0] + 2, c[1] + 1]]); await checkUntil('a click that wobbles is still a click', () => blue() > 0); await key('Escape'); await until(() => blue() === 0);
await mouse([c], { clicks: 2 }); await until(() => blue() === 0, 1500); check('a double-click fits the picture again', picture() === fit); await mouse([c], { clicks: 2 }); await wait(300); check('and does nothing more', picture() === fit);
wheel({ deltaY: -60, ctrlKey: true }); wheel({ deltaY: 900, ctrlKey: true }); check('zooming out stops at the whole picture', picture() === fit);
wheel({ deltaY: 5 }); check('which the wheel does not move', picture() === fit);
wheel({ deltaY: -60, ctrlKey: true }, onPage([canvas.clientWidth / 2, 300])); check('the gap between the pictures does not zoom', picture() === fit);
const pinch = (t, s) => canvas.dispatchEvent(Object.assign(new Event(t, { cancelable: true }), { scale: s, clientX: c[0], clientY: c[1] }));
pinch('gesturestart', 1); pinch('gesturechange', 3); check('a pinch zooms', picture() !== fit); await mouse([c], { clicks: 2 }); await until(() => picture() === fit, 1500); check('and a double-click resets it', picture() === fit);
canvas.setPointerCapture = () => {}; canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: c[0], clientY: c[1], bubbles: true })); canvas.dispatchEvent(new PointerEvent('pointercancel')); canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: c[0], clientY: c[1] })); delete canvas.setPointerCapture; await wait(200);
check('a cancelled press picks nothing', blue() === 0);
{ const was = picture(); canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: c[0] + 90, clientY: c[1] })); check('moving over the picture does nothing', picture() === was); }
{ const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); q('[data-k="grid.columns"]').dispatchEvent(e); check('boxes to type in keep their menu', !e.defaultPrevented); }
 check('the pointer is a normal arrow over the pictures', getComputedStyle(canvas).cursor === 'auto');

// Narrow windows
await native('resize', { w: 900, h: 560 }); q('#sidebar').style.width = ''; document.body.style.setProperty('--photos', '360px'); await wait(250);
check('side by side becomes stacked when there is little room', rect(canvas).width < 560 && (() => { const w = canvas.clientWidth, h = canvas.clientHeight, a = stageAt(w * .4, h * .25), b = stageAt(w * .4, h * .75); return !near(a, b, 3); })(), rect(canvas).width);
check('the Photos panel leaves room for it', rect('#sidebar').width <= 316.5 && document.documentElement.scrollWidth <= 900); document.body.style.removeProperty('--photos'); await native('snapshot', { name: 'narrow' });
await native('resize', { w: 1320, h: 820 }); await wait(200); await valueTool.flush();
