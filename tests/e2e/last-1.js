// The app opened a third time
await ready(); await settled(); check('it opens the newest photo', q('#title').textContent === 'early');
qa('#studies .open')[1].click(); await until(() => q('#title').textContent !== 'early'); await ready(); await settled();
check('the change made just before closing the window was saved', tones() === 5, tones());
