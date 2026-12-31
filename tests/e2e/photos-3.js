await ready(); check('newest first', names().length === 2 && names()[1] === 'From long ago', names());
qa('#studies .open')[1].click(); await until(() => q('#title').textContent === 'From long ago'); await ready(); await settled();
check('steps set by hand in an earlier version are kept', get('split') === 'custom' && Math.abs(markers()[0] - .3) < .01 && Math.abs(markers()[1] - .6) < .01, markers());
check('and it gets a thumbnail', await until(() => q('#studies .on img').src.startsWith('data:image/png')));
qa('#studies .open')[0].click(); await until(() => q('#title').textContent !== 'From long ago'); await ready(); await settled(); await set('simplify', .5); await settled(); await valueTool.flush();
