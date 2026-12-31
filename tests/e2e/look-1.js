// An empty app, the example, tones, sliders and the look of the picture
check('welcome is shown when there are no photos', document.body.className === 'empty' && rect('#welcome').width > 0 && q('#title').textContent === 'Value Tool' && document.title === 'Value Tool');
check('there is nothing to export or adjust yet', getComputedStyle(q('#export')).visibility === 'hidden' && getComputedStyle(q('#inspector')).visibility === 'hidden');
for (const t of ['Export…', 'Add Tone', 'Remove Tone', 'Rename Photo', 'Show or Hide Grid']) await menu(t);
await click(canvas); await key('g'); await key('Escape'); q('#studies').focus(); await key('Enter');
canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 9, cancelable: true })); canvas.dispatchEvent(new Event('gesturechange', { cancelable: true }));
q('#histogram').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await wait(100);
check('menus, keys and clicks do nothing without a photo', document.body.className === 'empty' && tones() === 0 && !q('.rename') && (await native('exported')).name === '');
await native('choose', { names: [] }); await menu('Add Photo…'); await wait(300);
check('choosing no photo adds none', names().length === 0); await valueTool.flush(); check('and there is nothing to save', (await native('stored')).length === 0);

q('#example').click(); await ready();
check('the example opens with 3 tones', tones() === 3 && same(names(), ['Example still life']) && document.title === 'Example still life – Value Tool');
check('photo on the left, values on the right', (() => { const w = canvas.clientWidth, h = canvas.clientHeight, c = stageAt(w * .19, h * .5), v = stageAt(w * .69, h * .5); return Math.max(...c) - Math.min(...c) > 40 && v[0] === v[1] && v[1] === v[2]; })());
check('it is saved with a thumbnail', await until(async () => { const s = await native('stored'); return s.length === 1 && s[0].bytes > 1000 && s[0].info.thumb?.startsWith('data:image/png') && !('blob' in s[0].info); }));

// Tones
await click('#more'); await checkUntil('+ adds a tone', () => tones() === 4);
await click('#fewer'); await checkUntil('− removes a tone', () => tones() === 3);
await key(']'); await checkUntil('] adds a tone', () => tones() === 4);
await key('['); await checkUntil('[ removes a tone', () => tones() === 3);
await menu('Add Tone'); await checkUntil('the menu adds a tone', () => tones() === 4);
await key('[', { mods: 'cmd' }); await checkUntil('Command-[ removes a tone', () => tones() === 3);
await key('g', { mods: 'ctrl' }); check('other keys with a modifier are left alone', !get('grid.on'));
for (let i = 0; i < 12; i++) q('#more').click(); await until(() => tones() === 10); await key(']'); await wait(300);
check('10 tones at most', tones() === 10 && q('#more').disabled);
await until(() => markers().length === 9); for (let i = 0; i < 12; i++) q('#fewer').click(); await until(() => tones() === 2); await key('['); await wait(300);
check('2 tones at least', tones() === 2 && q('#fewer').disabled);
await key(']'); await key(']'); await until(() => markers().length === 3); await settled();
check('blocks are labelled with their share, which adds up to all of it', (() => { const n = qa('#scale button').map(b => +/(\d+)%/.exec(b.title)[1]); return Math.abs(n.reduce((a, b) => a + b) - 100) <= 2; })(), qa('#scale button').map(b => b.title));

// Tone bar and histogram, with a real mouse
{
  const d = qa('.divider')[1], [x, y] = middle(d), before = markers();
  await mouse([[x, y], [x + 25, y], [x + 60, y]], { hold: 900, snapshot: 'dragging-tone' }); await settled();
  check('a tone bar divider follows the mouse', Math.abs(middle(d)[0] - x - 60) < 1.5, [middle(d)[0] - x, lastMouse]);
  check('and moves the histogram marker with it', markers()[1] > before[1] && Math.abs(markers()[0] - before[0]) < .01);
  check('Reset appears', !q('#reset').hidden && get('split') === 'custom');
  await click('#reset'); await settled();
  check('Reset puts the markers back', q('#reset').hidden && get('split') === 'auto' && markers().every((m, i) => Math.abs(m - before[i]) < .01), [before, markers()]);

  const h = rect('#histogram'), at = t => [h.left + t * h.width, h.top + 40], m = markers();
  await mouse([at(m[0]), at(m[0] - .1)], { hold: 1200 }); await settled();
  check('a histogram marker follows the mouse', Math.abs(markers()[0] - (m[0] - .1)) < .012, [m[0], markers()[0]]);
  await mouse([at(m[0] - .25), at(m[0] - .2)], { hold: 1200 }); await settled();
  check('pressing away from the markers brings the nearest one to the mouse', Math.abs(markers()[0] - (m[0] - .2)) < .012, [m[0] - .2, markers()]);
  await mouse([at(m[0] - .2), at(.99)], { hold: 1500 }); await settled();
  check('a marker stops just before the next one', (() => { const c = markers(); return c.length < 3 || c[1] - c[0] < .03; })(), markers());
  await click('#reset'); await settled();
  await mouse([at(markers()[2]), at(1.4)], { hold: 1500 }); await settled(); check('and before the end', Math.max(...markers()) > .97, markers());
  await mouse([at(markers().at(-1)), at(.7)], { hold: 1500 }); await click('#reset'); await settled();
  await mouse([at(markers()[0]), at(-.4)], { hold: 1500 }); await settled(); check('and before the start', markers()[0] < .03, [markers(), get('split'), lastMouse]);
  await click('#reset'); await settled();

  // Letting go early still lands where the mouse was
  const goal = markers()[1] + .06; await mouse([at(markers()[1]), at(goal)]); await settled(); await wait(400);
  check('a marker let go early glides to the mouse', Math.abs(markers()[1] - goal) < .012, [goal, markers()]);
  await mouse([at(goal), at(goal - .05)]); await mouse([at(goal - .02), at(goal + .02)]); await settled(); check('and can be caught again while gliding', get('split') === 'custom' && markers().length === 3);
  const fire = (t, u, more) => q('#histogram').dispatchEvent(new PointerEvent(t, { clientX: at(u)[0], clientY: at(u)[1], pointerId: 1, bubbles: true, ...more }));
  q('#histogram').setPointerCapture = () => {}; await click('#reset'); await settled(); let c = markers();
  fire('pointerdown', c[0], { button: 2 }); fire('pointermove', .1); await wait(200); check('the right button drags nothing', get('split') === 'auto');
  fire('pointermove', .1); fire('pointerup', .1); await wait(100); check('moving over the histogram changes nothing', get('split') === 'auto');
  fire('pointerdown', c[0]); fire('pointerdown', c[2]); fire('pointermove', c[0] - .05); await wait(900);
  qa('.divider')[2].dispatchEvent(new PointerEvent('pointermove', { clientX: 900, bubbles: true })); qa('.divider')[2].dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  check('only one marker is held at a time', Math.abs(markers()[0] - c[0] + .05) < .012 && Math.abs(markers()[2] - c[2]) < .01, [c, markers()]);
  fire('pointercancel', c[0]); fire('pointermove', .2); await wait(300); check('a cancelled drag lets go', Math.abs(markers()[0] - c[0] + .05) < .012);
  await click('#reset'); await settled(); c = markers();
  fire('pointerdown', c[1]); fire('pointermove', c[1] + .2); await wait(60); q('#reset').click(); fire('pointermove', c[1] + .2); await settled(); fire('pointerup', c[1]); await wait(300);
  check('Reset during a drag wins', get('split') === 'auto' && markers().every((x, i) => Math.abs(x - c[i]) < .01), [c, markers()]);

  // Reduced motion: no trailing
  const real = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, 'matches');
  Object.defineProperty(MediaQueryList.prototype, 'matches', { configurable: true, get() { return this.media.includes('reduced-motion') || real.get.call(this); } });
  fire('pointerdown', c[0]); fire('pointermove', c[0] - .1); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  check('with reduced motion a marker moves at once', Math.abs(markers()[0] - c[0] + .1) < .012, [c, markers()]); fire('pointerup', c[0]);
  Object.defineProperty(MediaQueryList.prototype, 'matches', real); delete q('#histogram').setPointerCapture; await click('#reset'); await settled();
}

// Highlighting a tone
await click(qa('#scale button')[1]); await checkUntil('clicking a tone highlights it in the picture', () => blue() > 500 && qa('#scale button')[1].ariaPressed === 'true');
await wait(300); check('and over the photo', (() => { const w = canvas.width, d = canvas.getContext('2d').getImageData(0, 0, w / 2 - 4, canvas.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 50) n++; return n > 500; })());
await click(qa('#scale button')[0]); await checkUntil('the darkest tone too', () => qa('#scale button')[0].ariaPressed === 'true' && blue() > 500);
await click(qa('#scale button')[3]); await checkUntil('and the lightest', () => qa('#scale button')[3].ariaPressed === 'true' && blue() > 500);
q('#fewer').click(); await checkUntil('removing the highlighted tone ends the highlight', () => tones() === 3 && blue() === 0 && !qa('#scale button').some(b => b.ariaPressed === 'true'));
await click(qa('#scale button')[1]); await until(() => blue() > 0); await click(qa('#scale button')[1]); await checkUntil('clicking it again turns it off', () => blue() === 0);
{
  const spot = right(.3, .4), tone = stageAt(...spot);
  await mouse([onPage(spot)]); await checkUntil('clicking the picture highlights the tone there', () => near(stageAt(...spot), BLUE, 3), () => [tone, stageAt(...spot)]);
  await key('Escape'); await checkUntil('Escape ends it', () => blue() === 0);
  await mouse([onPage(spot)]); await until(() => blue() > 0); await mouse([onPage(right(.5, .02))]); await checkUntil('so does a click beside the picture', () => blue() === 0);
  await mouse([onPage(right(.5, .02))]); await mouse([onPage([canvas.clientWidth / 2, 200])]); await key('Escape'); await wait(200); check('clicks beside the picture or between the two do nothing else', blue() === 0);
  await mouse([onPage(spot)], { right: true }); await wait(200); check('a right click picks nothing', blue() === 0);
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); canvas.dispatchEvent(e); check('there is no web page menu', e.defaultPrevented);
}

// Shapes, palettes and outlines
await settled(); await changes('Simplify changes the shapes', () => set('simplify', 1)); await settled(); await changes('and back', () => set('simplify', 0)); await set('simplify', .3); await settled();
await click('#advanced summary'); await checkUntil('Advanced opens', () => q('#advanced').open && localStorage.advanced === '1');
await changes('Angular edges look different', () => set('edges', 'Angular')); await settled(); await changes('so do Natural ones', () => set('edges', 'Natural')); await settled(); await set('edges', 'Curved'); await settled();
{
  const colours = () => qa('#scale button').map(b => b.style.background).join(), seen = new Set();
  for (const o of q('#palette').options) { await set('palette', o.value); seen.add(colours()); check(`palette ${o.value} colours the picture`, (() => { const c = qa('#scale button')[0].style.background.match(/\d+/g).map(Number), d = canvas.getContext('2d').getImageData(canvas.width / 2 + 4, 0, canvas.width / 2 - 4, canvas.height).data; for (let i = 0; i < d.length; i += 4) if (near(d.subarray(i, i + 3), c, 2)) return true; })()); }
  check('there are six palettes, all different', seen.size === 6); await set('palette', 'Grey'); await settled();
}
const red = () => { const d = canvas.getContext('2d').getImageData(canvas.width / 2 + 4, 0, canvas.width / 2 - 4, canvas.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 110 && d[i + 2] < 110) n++; return n; };
check('no outlines at first', red() === 0); await set('outlines', true); check('Show outlines draws them', red() > 300, red()); await set('outlines', false); check('and hides them', red() === 0);
await set('split', 'even'); await settled(); check('Even steps are spaced equally', markers().every((m, i) => Math.abs(m - (i + 1) / 3) < .01), markers());
await set('split', 'custom'); await settled(); check('Custom starts from where they are', !q('#reset').hidden && markers().every((m, i) => Math.abs(m - (i + 1) / 3) < .01));
await key(']'); await until(() => tones() === 4); await settled(); check('adding a tone to custom steps places them all again', get('split') === 'auto' && q('#reset').hidden); await key('['); await until(() => tones() === 3); await settled();
await click('#advanced summary'); await checkUntil('Advanced closes', () => !q('#advanced').open && localStorage.advanced === '0'); await click('#advanced summary');

// Light and dark
await native('dark', { on: false }); await wait(300); const light = getComputedStyle(q('#stage')).backgroundColor; await native('snapshot', { name: 'light' });
await native('dark', { on: true }); await checkUntil('dark appearance is followed', () => getComputedStyle(q('#stage')).backgroundColor !== light); await wait(200);
check('the divider between the pictures is redrawn in it', near(stageAt(canvas.clientWidth / 2, 5), getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number), 3)); await native('snapshot', { name: 'dark' });
await native('dark', { on: false }); await wait(200);
await valueTool.flush();
