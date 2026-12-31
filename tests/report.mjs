// Merges the JavaScript counters in coverage/js and prints lines, branches and functions. Fails below 100%.
import { readFileSync, readdirSync } from 'node:fs';
import coverage from 'istanbul-lib-coverage';

const dir = process.argv[2], map = coverage.createCoverageMap();
for (const f of readdirSync(dir)) for (const c of [JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))].flat()) map.merge(c);
const show = (name, s) => console.log(`${name.padEnd(24)} lines ${s.lines.pct}%  branches ${s.branches.pct}% (${s.branches.covered}/${s.branches.total})  functions ${s.functions.pct}%  statements ${s.statements.pct}%`);
for (const f of map.files()) {
  const c = map.fileCoverageFor(f); show(f, c.toSummary());
  if (process.argv.includes('--missing')) {
    const src = readFileSync(f, 'utf8').split('\n'), at = l => `${f}:${l.start.line}:${l.start.column}  ${src[l.start.line - 1].slice(l.start.column, l.start.column + 70)}`;
    for (const [k, n] of Object.entries(c.s)) if (!n) console.log('  statement', at(c.statementMap[k]));
    for (const [k, n] of Object.entries(c.f)) if (!n) console.log('  function ', at(c.fnMap[k].loc));
    for (const [k, v] of Object.entries(c.b)) v.forEach((n, i) => { if (!n) { const b = c.branchMap[k], l = b.locations[i]; console.log(`  branch ${i} of ${b.type}`, at(l.start?.line ? l : b.loc)); } });
  }
}
const all = map.getCoverageSummary(); show('All web code', all);
process.exitCode = ['lines', 'branches', 'functions', 'statements'].every(k => all[k].pct === 100) ? 0 : 1;
