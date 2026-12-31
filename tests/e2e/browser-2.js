await ready(); await settled(); check('photos and changes are kept', names().length === 2 && names().includes('Example still life'), names());
qa('#studies .open')[names().indexOf('Example still life')].click(); await ready(); await settled(); check('with their settings', tones() === 4, tones());
qa('#studies .del')[0].click(); await until(() => q('#toast button')); q('#toast button').click(); await until(() => names().length === 2); await ready(); check('delete and undo', names().length === 2);
qa('#studies .del')[0].click(); await until(() => names().length === 1); await wait(300);
const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (o) { return this.add(o); };     // refused by the database, as it is there already
q('#more').click(); await checkUntil('a change that can’t be saved is reported', () => toast().startsWith('Couldn’t save this photo'), toast); IDBObjectStore.prototype.put = put;
q('#studies .del').click(); await until(() => document.body.className === 'empty'); check('deleting the last photo brings back the welcome', q('#title').textContent === 'Value Tool' && names().length === 0); await wait(300);
sessionStorage.slow = 1;                              // the next page takes a second to read its photos
