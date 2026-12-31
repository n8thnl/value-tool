await checkUntil('photos that can’t be read are reported', () => toast().startsWith('Saved photos couldn’t be read'), toast); check('and the page still works', document.body.className === 'empty');
