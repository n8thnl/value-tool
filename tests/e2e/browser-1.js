// The same page in a browser, with no Mac app behind it
check('it starts empty', document.body.className === 'empty' && !webkit.messageHandlers.mac);
q('#example').click(); await ready(); check('the example opens', tones() === 3, [tones(), names(), toast(), Math.round(performance.now()), document.visibilityState]); await set('levels', 3).catch(() => {});
q('#more').click(); await until(() => tones() === 4); await settled(); await wait(600);
drop([await file('second', 'png')]); await checkUntil('a dropped photo is added', () => names().length === 2, () => [names(), toast(), Math.round(performance.now())]); await settled(); qa('#studies .open')[1].click(); await until(() => q('#title').textContent === 'Example still life'); await ready();
check('photos can be switched', tones() === 4); let freed = 0; const free = URL.revokeObjectURL; URL.revokeObjectURL = u => { freed++; free.call(URL, u); }; await click('#export'); await wait(1500);
{ const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); q('#stage').dispatchEvent(e); check('the browser keeps its own menu', !e.defaultPrevented); }
let hits = 0; q('#file').addEventListener('click', e => { hits++; e.preventDefault(); }); q('#add').click(); q('#choose').click(); check('Add photo asks the browser for files', hits === 2);
await wait(500);
check('the exported picture does not stay in memory', await until(() => freed === 1, 9000));
