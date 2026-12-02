// Chad, Dec 1 2026: "go through all the exercises and make sure they all have
// alternates and they are symmetrical. I thought we did this already, but
// obviously something fell through the cracks so check them all again."
//
// This reads the REAL tables out of app.js rather than a copy, so adding a new
// exercise without giving it any way to be swapped fails here instead of being
// found by a pilot in a hotel gym.

import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

function grab(name) {
  const i = src.indexOf('const ' + name + ' = {');
  if (i < 0) throw new Error(name + ' not found in app.js');
  const j = src.indexOf('\n};', i);
  return new Function('return ' + src.slice(i + ('const ' + name + ' = ').length, j + 2))();
}

// Every exercise the templates and the catalog define.
const names = new Set();
for (const m of src.matchAll(/\bex\(\s*'[^']*'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) names.add(m[1].replace(/\\'/g, "'"));
for (const m of src.matchAll(/\baltEx\(\s*'((?:[^'\\]|\\.)*)'/g)) names.add(m[1].replace(/\\'/g, "'"));

const A = grab('ALTERNATES');
const B = grab('ALTERNATES_ADDED_2026_12_01');
Object.keys(B).forEach(k => {
  if (!A[k]) { A[k] = B[k]; return; }
  B[k].forEach(it => { if (!A[k].some(x => x.name === it.name)) A[k].push(it); });
});

// The same derivation getAlternates uses.
const idx = {};
const add = (k, it) => {
  if (!k || !it || !it.name || it.name === k) return;
  if (!idx[k]) idx[k] = [];
  if (!idx[k].some(x => x.name === it.name)) idx[k].push(it);
};
Object.keys(A).forEach(h => (A[h] || []).forEach(a => add(h, a)));
Object.keys(A).forEach(h => {
  const g = A[h] || [];
  g.forEach(a => { add(a.name, { name: h }); g.forEach(b => { if (b.name !== a.name) add(a.name, b); }); });
});

let pass = 0, fail = 0;
const t = (n, c) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n)); };

const all = [...names].sort();
const missing = all.filter(n => !(idx[n] && idx[n].length));

t('app.js defines a healthy number of exercises (sanity: the regex still works)', all.length > 250);
t('every catalog exercise has at least one alternate' +
  (missing.length ? '\n         missing: ' + missing.join(', ') : ''), missing.length === 0);

// Symmetry: if A offers B, B must offer A.
const asymmetric = [];
Object.keys(idx).forEach(a => idx[a].forEach(b => {
  if (!(idx[b.name] || []).some(x => x.name === a)) asymmetric.push(a + ' -> ' + b.name);
}));
t('every alternate relation goes both ways' +
  (asymmetric.length ? '\n         one-way: ' + asymmetric.slice(0, 10).join(', ') : ''), asymmetric.length === 0);

t('nothing is its own alternate',
  Object.keys(idx).every(k => !idx[k].some(x => x.name === k)));

t('no list contains the same exercise twice',
  Object.keys(idx).every(k => new Set(idx[k].map(x => x.name)).size === idx[k].length));

t('every alternate has a name and a target',
  Object.keys(A).every(k => (A[k] || []).every(x => x.name && typeof x.name === 'string' && 'target' in x)));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
