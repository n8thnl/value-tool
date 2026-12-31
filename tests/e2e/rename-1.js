// The Photos panel's edge and renaming, with a real mouse and Return key
await example();
const width = () => q('#sidebar').offsetWidth, picked = new Set(), edge = q('#edge');
document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.type === 'Range' && !document.activeElement.matches('input')) picked.add(`${s.anchorNode.nodeName} to ${s.focusNode.nodeName}`); });
const nothing = async name => { await wait(120); check(`${name} selects nothing`, picked.size === 0, [...picked]); picked.clear(); getSelection().removeAllRanges(); };
const at = (x, y = 400) => [x, y], tour = [[250, 420], [120, 60], [100, 500], [100, 790], [700, 400], [700, 790], [1200, 300]];
check('the Photos panel starts at 200', width() === 200 && getComputedStyle(edge).cursor === 'col-resize');
await mouse([at(199), ...tour, [259, 500]], { snapshot: 'dragging-edge' }); check('dragging its edge resizes it', width() === 260, [width(), lastMouse]); await nothing('dragging the edge anywhere');
check('the pictures refit', Math.abs(canvas.width - canvas.clientWidth * devicePixelRatio) <= 1 && canvas.clientWidth === 1320 - 260 - 264, canvas.clientWidth);
await mouse([at(259), at(5)]); check('160 at least', width() === 160 && localStorage.photos === '160'); await mouse([at(159), at(900)]); check('360 at most', width() === 360 && localStorage.photos === '360');
await mouse([at(359)], { clicks: 2 }); check('a double-click resets it', width() === 200 && !('photos' in localStorage)); await nothing('double-clicking the edge');
await mouse([at(199)]); check('a plain click keeps the width unsaved', width() === 200 && !('photos' in localStorage)); await mouse([at(199)], { right: true }); check('the right button does not drag', !edge.classList.contains('held'));
edge.addEventListener('pointermove', e => edge.dispatchEvent(new PointerEvent('pointercancel', { pointerId: e.pointerId })), { once: true });
await mouse([at(199), at(150, 300), at(100, 500), at(700)]); check('a cancelled drag lets go', !edge.classList.contains('held')); await nothing('a cancelled drag'); edge.dispatchEvent(new MouseEvent('dblclick'));
for (const [name, el] of [['a histogram marker', '#histogram'], ['a tone bar divider', '.divider']]) { const [x, y] = middle(el); await mouse([[x, y], [x + 20, y], ...tour, [x + 20, y]]); await nothing(`dragging ${name}`); }
await settled(); if (!q('#reset').hidden) await click('#reset'); await settled();
{ const [x, y] = middle(canvas); canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, ctrlKey: true, cancelable: true, clientX: x - 200, clientY: y })); await mouse([[x - 200, y], ...tour, [x - 180, y]]); await nothing('dragging a zoomed picture'); canvas.dispatchEvent(new MouseEvent('dblclick')); }
await mouse([at(199), at(259)]);

// Renaming, as in Finder
const pause = await native('interval') + 150, box = () => q('.rename'), list = q('#studies'), all = n => same([q('#studies .on b').textContent, q('#title').textContent, document.title], [n, n, `${n} – Value Tool`]);
const shown = () => [q('#studies .on b').textContent, q('#title').textContent, document.title], type = t => { box().focus(); box().select(); document.execCommand('insertText', false, t); };
const word = () => { const r = rect('#studies .on b'); return [r.left + Math.min(20, r.width / 2), r.top + r.height / 2]; }, listed = () => !box() && document.activeElement === list && !!q('#studies .on');
await click('#title'); check('a click on the name in the top bar edits it', q('#title .rename') === document.activeElement); await click('#title .rename'); check('and clicking in the box keeps it open', !!q('#title .rename'));
type('From the top bar'); await key('Enter'); check('Return saves, everywhere at once', all('From the top bar') && listed(), shown());
await checkUntil('and on disk', async () => (await native('stored'))[0].info.name === 'From the top bar');
await mouse([word()]); const early = !!box(); await wait(pause); check('a click on the selected name edits it after a pause', !early && q('#studies .on .rename') === document.activeElement, [early, !!box()]);
check('with the whole name selected', box().selectionStart === 0 && box().selectionEnd === box().value.length); await native('snapshot', { name: 'renaming' });
{ const w = []; for (const t of ['A', 'A longer name', 'W'.repeat(80)]) { type(t); w.push(box().offsetWidth); } check('the box grows with the text, inside the panel', w[0] < w[1] && w[1] < w[2] && rect(box()).right < rect('#sidebar').right - 3, w); }
type('Some words here'); box().setSelectionRange(0, 0); { const r = rect(box()); await mouse([[r.left + 5, r.top + 10], [r.left + 40, r.top + 10], [r.left + 70, r.top + 10]]); } check('text in the box can be selected with the mouse', box().selectionEnd - box().selectionStart > 2); picked.clear();
type('From the list'); await mouse([[100, 500]]); check('clicking away saves', all('From the list'), shown());
await mouse([word()], { clicks: 2 }); await wait(pause); check('a double-click on a name does not edit it', !box());
{ const [x, y] = word(); await mouse([[x, y], [x + 12, y], [x + 25, y]]); await wait(pause); check('nor does dragging from it', !box()); }
await mouse([word()]); await click('#studies .on img'); await wait(pause); check('a click on the thumbnail does not, and stops a pending edit', !box());
await click('#studies .on small'); await wait(pause); check('nor does the rest of the row', !box());
await mouse([word()]); dispatchEvent(new Event('blur')); await wait(pause); check('leaving the window stops a pending edit', !box());
await click('#studies .on img'); await key('Enter'); check('Return in the list edits the name', !!q('#studies .rename')); await key('Enter'); await wait(150); check('Return saves and does not edit again', listed());
await key('Enter', { again: true }); check('nor does holding Return', !box());
for (const mods of ['ctrlKey', 'altKey', 'metaKey']) press(list, 'Enter', { [mods]: true }); press(list, 'a'); press(list, 'Enter', { isComposing: true }); check('Return with a modifier does not', !box());
for (const s of ['#more', '#studies .del', '[data-k=simplify]', '#canvas']) { q(s).focus(); press(q(s), 'Enter'); await wait(40); check(`Return on ${s} does not`, !box()); }
q('#studies .on .open').focus(); press(document.activeElement, 'Enter'); check('Return on the selected row does', !!box());
press(box(), 'Enter', { isComposing: true }); press(box(), 'Enter', { keyCode: 229 }); press(box(), 'Enter', { repeat: true }); check('Return that confirms input-method text, or is held, does not save', !!box());
{ const was = [tones(), get('grid.on')]; for (const k of ['[', ']', 'g']) await key(k); check('typing triggers no shortcuts', same(was, [tones(), get('grid.on')]) && box().value.includes('g'), box()?.value); }
type('Not this'); { const b = box(); await key('Escape'); b.dispatchEvent(new Event('blur')); }      // some browsers send one as the box goes
check('Escape cancels', all('From the list') && listed(), shown());
await menu('Rename Photo'); check('the menu renames in the top bar', !!q('#title .rename')); type('   '); await key('Enter'); check('an empty name keeps the old one', all('From the list'));
await click('#title'); type('  Two   words '); await key('Enter'); check('spaces are tidied', all('Two words'), shown());
await click('#title'); q('#more').click(); await wait(400); check('changing the picture leaves the box alone', !!q('#title .rename')); q('#fewer').click(); await key('Escape'); await settled();
for (const [t, n] of [['Beach.JPG', 5], ['Study v1.2', 10]]) { await click('#title'); type(t); await key('Enter'); await click('#title'); check(`in ${t} only the part before an extension is selected`, box().selectionStart === 0 && box().selectionEnd === n, box().selectionEnd); await key('Escape'); }
const long = Array(20).fill('A very long name').join(' '); await click('#title'); type(long); await key('Enter');
check('a long name is cut off tidily', all(long) && (() => { const s = q('#studies .on span'), t = q('#title'); return s.scrollWidth > s.clientWidth && rect(s).right <= rect('#sidebar').right && t.scrollWidth > t.clientWidth && rect(t).right <= rect('#export').left && document.documentElement.scrollWidth <= innerWidth; })());
await menu('Export…'); await until(async () => (window.got = await native('exported')).name); check('its file name is shorter', got.name.startsWith('A very long name') && got.name.length < 240 && got.w > 1000, got);
await click('#title'); type('../a/b:c\\d*?"<e>|f'); await menu('Export…'); await until(async () => (window.got = await native('exported')).name); check('exporting saves an open name first, and makes it safe for a file', got.name === '-a-b-c-d-e-f – Value Tool.png' && all('../a/b:c\\d*?"<e>|f'), got.name);
await click('#title'); type('Kept name'); await valueTool.flush();     // quitting with the box still open
