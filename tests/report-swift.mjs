import { readFileSync } from 'node:fs';
const { files, totals } = JSON.parse(readFileSync(process.argv[2], 'utf8')).data[0], kinds = ['lines', 'functions', 'regions'];
const show = (name, s) => console.log(name.padEnd(24), kinds.map(k => `${k} ${s[k].percent.toFixed(2)}% (${s[k].covered}/${s[k].count})`).join('  '));
for (const f of files) show(f.filename.split('/').pop(), f.summary);
show('All Mac code', totals);
process.exitCode = kinds.every(k => totals[k].covered === totals[k].count) ? 0 : 1;
