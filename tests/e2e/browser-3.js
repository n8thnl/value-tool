// Not waiting for a slow start
delete sessionStorage.slow; const begun = performance.now(); q('#example').click(); await checkUntil('a photo added before the saved ones are read stays', () => performance.now() - begun > 1500 && tones() === 3 && names().length === 1, () => [tones(), names()]);
await settled(); q('#studies .del').click(); await until(() => !names().length); await wait(300);
