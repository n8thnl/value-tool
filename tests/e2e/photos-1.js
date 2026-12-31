// Adding, switching, exporting, deleting and undoing
await example(); await click('#title'); q('.rename').value = 'Kept name'; await key('Enter'); await mouse([[199, 400], [230, 400], [259, 400]]); await click('#advanced summary');
await native('photo', { name: 'phone', type: 'heic' }); await native('photo', { name: 'portrait', type: 'jpg' });
const upright = () => { const i = q('#studies .on img'); return i?.complete && i.naturalHeight > i.naturalWidth; }, first = async n => until(() => names()[0] === n && upright());
await native('open', { names: ['phone.heic'] }); await first('phone'); check('a HEIC photo opened from Finder is added upright', same(names(), ['phone', 'Kept name']) && upright(), names());
await native('choose', { names: ['portrait.jpeg'] }); await menu('Add Photo…'); await first('portrait'); check('Add Photo takes a JPEG', same(names(), ['portrait', 'phone', 'Kept name']), names());
await native('choose', { names: ['phone.heic', 'portrait.jpeg'] }); await key('o', { mods: 'cmd' }); await until(() => names().length === 5); await settled(); check('several at once, with Command-O', names().length === 5, names());
await native('copy', { name: 'phone.heic', to: 'phone.xyzzy' }); await native('open', { names: ['phone.xyzzy'] }); await until(() => names().length === 6); check('a photo with an unknown extension opens too', names().length === 6 && names()[0] === 'phone', [names(), toast()]); await settled(); qa('#studies .del')[0].click(); await until(() => names().length === 5 && toast()); q('#toast').hidden = true; await settled();
await native('choose', { names: [] });
{ const over = new DragEvent('dragover', { bubbles: true, cancelable: true }); q('#stage').dispatchEvent(over); check('dragging a file over shows where it goes', over.defaultPrevented && q('#stage').className === 'drop');
  dispatchEvent(new DragEvent('dragleave', { relatedTarget: q('#sidebar') })); check('until it leaves', q('#stage').className === 'drop'); dispatchEvent(new DragEvent('dragleave')); check('the window', q('#stage').className === ''); q('#stage').dispatchEvent(over); }
await set('split', 'custom'); await settled();
const e = drop([await file('dropped', 'png'), new File(['x'], 'note.txt')]); await until(() => toast()); await until(() => names()[0] === 'dropped');
check('dropped photos are added, and other files refused', e.defaultPrevented && names()[0] === 'dropped' && names().length === 6 && toast().includes('“note” isn’t an image'), [names(), toast()]); check('the drop mark is gone', q('#stage').className === '');
await settled(); check('a new photo starts with the same look, but its own steps', get('split') === 'auto');
for (const [n, to] of [['image', 'Pasted image'], ['clip', 'clip']]) { const c = new ClipboardEvent('paste', { bubbles: true, cancelable: true }), t = transfer([await file(n, 'png')]); Object.defineProperty(c, 'clipboardData', { value: t }); dispatchEvent(c); await until(() => names()[0] === to); check(`a pasted ${n} is added as “${to}”`, names()[0] === to, names()); }
{ const c = new ClipboardEvent('paste'); Object.defineProperty(c, 'clipboardData', { value: new DataTransfer() }); dispatchEvent(c); await wait(100); check('pasting text adds nothing', names().length === 8); }

// Each photo has its own settings
await settled(); await set('simplify', .8); await set('palette', 'Sepia'); await click(qa('#studies .open')[7]); await until(() => q('#title').textContent === 'Kept name'); await ready(); check('another photo keeps its own settings', get('simplify') === '0.3' && get('palette') === 'Grey', [get('simplify'), get('palette')]);
await click(qa('#studies .open')[0]); await until(() => q('#title').textContent === 'clip'); await ready(); await settled(); check('and so does the first', get('simplify') === '0.8' && get('palette') === 'Sepia');
qa('#studies .open')[1].click(); qa('#studies .open')[7].click(); await until(() => tones()); await settled(); check('switching quickly ends on the last one', q('#title').textContent === 'Kept name' && qa('#studies .on').length === 1 && canvas.getContext('2d').getImageData(canvas.width * .25, 180 * devicePixelRatio, 1, 1).data[3] === 0, [q('#title').textContent, qa('#studies .on').length]);     // nothing is drawn above a wide picture
{ const pause = await native('interval') + 150, name = i => { const r = rect(qa('#studies b')[i]); return [r.left + 5, r.top + 8]; }; await mouse([name(1)]); await wait(pause); check('a click on another name only opens it', q('#title').textContent === 'Pasted image' && !q('.rename'));
  await mouse([name(0)], { clicks: 2 }); await wait(pause); check('a double-click too', q('#title').textContent === 'clip' && !q('.rename')); await mouse([name(0)]); qa('#studies .open')[7].click(); await wait(pause); check('switching stops a pending rename', !q('.rename')); await settled(); }
{ await mouse([[rect('#studies .on b').left + 5, rect('#studies .on b').top + 8]]); const real = await native('interval'); await wait(real / 2); q('#studies').lastChild.querySelector('.open').click(); }
await until(() => q('#title').textContent === 'Kept name'); await wait(700); press(document.body, 'Escape'); await key('Escape'); await settled();

{ const was = tones(); qa('#studies .open')[0].click(); q('#more').click(); check('settings can be changed while a photo opens', !tones() && !q('#more').disabled); await ready(); await settled(); check('and are used once it has', tones() === was + 1, [was, tones()]); q('#fewer').click(); await until(() => tones() === was); await settled();
  const before = picture(); testWorker.busy++; testWorker.dispatchEvent(new MessageEvent('message', { data: { w: 1, h: 1 } })); check('a picture that arrives after switching is dropped', picture() === before && tones() === was); qa('#studies .open')[7].click(); await until(() => q('#title').textContent === 'Kept name'); await ready(); await settled(); }

// Export
await key('e', { mods: 'cmd' }); await until(async () => (window.got = await native('exported')).name); check('Export saves both pictures side by side', got.name === 'Kept name – Value Tool.png' && got.w === 3232 && got.h === 1200, got);
await set('grid.on', true); await click('#export'); await until(async () => (window.got = await native('exported')).name); check('with room for the labels when the grid is on', got.w === 3200 + 52 * 3 && got.h === 1200 + 104, got);
await set('grid.labels', false); await click('#export'); await until(async () => (window.got = await native('exported')).name); check('and without when they are off', got.w === 3232 && got.h === 1200, got); await set('grid.labels', true); await set('grid.on', false);

// Delete and undo
const before = names(), count = before.length; await click(qa('#studies .on .del')[0]); await wait(200); check('delete removes the photo and opens the next', names().length === count - 1 && qa('#studies .on').length === 1 && toast().startsWith('Deleted “Kept name”.'), [names(), toast()]);
await checkUntil('its files are gone', async () => (await native('stored')).length === count - 1);
await click('#toast button'); await until(() => names().length === count); await ready(); check('Undo puts it back in its place', same(names(), before) && q('#title').textContent === 'Kept name' && q('#toast').hidden); await checkUntil('files and all', async () => (await native('stored')).length === count && (await native('stored')).every(s => s.bytes > 500));
await click(qa('#studies .del')[2]); await wait(200); check('deleting another photo keeps this one open', names().length === count - 1 && q('#title').textContent === 'Kept name');
check('the message goes away by itself', await until(() => !toast(), 9000));
while (names().length > 2) { qa('#studies .del')[0].click(); await until(async () => (await native('stored')).length === names().length); }
qa('#studies .open')[0].click(); await ready(); await settled(); await valueTool.flush();
