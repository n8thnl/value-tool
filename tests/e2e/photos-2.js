// When something is wrong with the files, and settings from earlier versions
await ready(); await settled(); const ids = qa('#studies li').map(li => li.dataset.id), other = i => qa('#studies .open')[i];
check('the last two photos are here', ids.length === 2);
{ const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function () { Object.defineProperty(this, 'error', { value: new Error('unreadable') }); this.onerror(); };
  await click('#export'); await checkUntil('an export that fails is reported', () => toast() === 'Couldn’t export: unreadable', toast); FileReader.prototype.readAsDataURL = read; }
await native('exportTo', { path: 'no such folder/x.png' }); await click('#export'); await checkUntil('so is one that can’t be written', () => /^Couldn’t export: .*(folder|exist)/.test(toast()), toast); await native('exportTo', { path: 'export-photos.png' }); await native('exported');
await native('lock', { on: true }); await set('outlines', true); await checkUntil('a change that can’t be saved is reported', () => toast().startsWith('Couldn’t save this photo:'), toast);
{ const n = names().length; drop([await file('nospace', 'png')]); await until(() => names().length === n + 1); await checkUntil('so is a photo', () => toast().startsWith('Couldn’t save this photo:'), toast); }
await native('lock', { on: false }); await set('outlines', false); await valueTool.flush(); check('and it is saved as soon as that works', await until(async () => (await native('stored')).length === 3), (await native('stored')).length);
qa('#studies .del')[0].click(); await until(() => names().length === 2); await settled();

await native('write', { id: ids[1], photo: 'not a picture' }); other(1).click(); await checkUntil('a damaged photo is reported', () => /^“.+” couldn’t be opened\.$/.test(toast()), toast); check('and shows nothing', tones() === 0); await set('split', 'custom'); check('nor do its steps', !q('#reset').hidden && !tones()); q('#reset').click(); check('but they can be reset', get('split') === 'auto');
await click('#export'); await wait(200); check('nor can it be exported', (await native('exported')).name === '');
other(0).click(); await ready(); q('#toast').hidden = true; await native('write', { id: ids[1], remove: true }); other(1).click(); await checkUntil('a missing photo too', () => toast().includes('couldn’t be opened'), toast);
qa('#studies .del')[1].click(); await until(() => names().length === 1); await checkUntil('it can still be deleted', async () => (await native('stored')).length === 1); await ready();
testWorker.dispatchEvent(new ErrorEvent('error', { message: 'test' })); check('a failing engine is reported', toast() === 'Rendering failed: test', toast());
await (q('#more').click(), ready()); await checkUntil('and tried again at the next change', () => tones() === 4);

{ const mac = webkit.messageHandlers.mac, refused = async m => { try { await mac.postMessage(m); return ''; } catch (e) { return e.message ?? `${e}`; } };
  check('odd requests are refused', (await refused('x')).includes('Bad message') && (await refused({})).includes('Bad message') && (await refused({ op: 'nope' })).includes('Unknown request nope') && (await refused({ op: 'export' })).includes('No picture'));
  check('so are odd ids', (await refused({ op: 'put', id: '../x', info: '' })) !== '' && (await refused({ op: 'put' })) !== '' && (await refused({ op: 'delete', id: '../../x' })) !== '');
  check('an export without a name gets one', (await refused({ op: 'export', data: btoa('x') })) === '' && (await native('exported')).name === 'Value Tool.png'); }
for (const u of ['/photos/nope', '/photos/../../x', '/incoming/nope', '/style.txt', '/nope.js', '/a/b/c', '/']) check(`${u} is not found`, (await fetch(u)).status === 404);
await key('['); await until(() => tones() === 3); await settled(); await valueTool.flush();

// Photos saved by earlier versions, and one whose details can't be read
const info = (await native('stored'))[0].info, made = { ...info, id: crypto.randomUUID(), name: 'From long ago', created: 1, settings: { levels: 3, thresholds: [.3, .6], blur: 2 } };
await webkit.messageHandlers.mac.postMessage({ op: 'put', id: made.id, info: JSON.stringify(made), photo: btoa(String.fromCharCode(...new Uint8Array(await (await fetch(`/photos/${info.id}`)).arrayBuffer().then(b => b)).reduce((a, b) => (a.push(b), a), []).slice(0, 60000))) });
await webkit.messageHandlers.mac.postMessage({ op: 'put', id: made.id, info: JSON.stringify(made), photo: await (async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); for (let i = 0; i < 6; i++) { x.fillStyle = `rgb(${i * 50},${i * 50},${i * 50})`; x.fillRect(i * 50, 0, 50, 200); } return c.toDataURL().split(',')[1]; })() });
