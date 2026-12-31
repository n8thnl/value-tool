// The app opened a second time, with a photo that was double-clicked in Finder before it had started
await ready(); await until(() => names()[0] === 'early'); await settled();
check('a photo opened while the app starts is added', names().length === 3 && names()[0] === 'early', names());
check('every photo is still there', names()[2] === 'From long ago'); check('the panel keeps its width', q('#sidebar').offsetWidth === 260); check('Advanced stays open', q('#advanced').open);
qa('#studies .open')[1].click(); await ready(); await settled(); check('the change made just before quitting was saved', tones() === 4 && get('simplify') === '0.5', [tones(), get('simplify')]);
