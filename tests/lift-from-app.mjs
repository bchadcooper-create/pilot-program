// Lifts named top-level functions and consts straight out of app.js on disk,
// so a test runs the real code rather than a copy that can drift.
import { readFileSync } from 'node:fs';

export const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

// The full text of `function name(...) {...}` (async too), found by brace
// matching. Strings, template literals, regex-free comments are skipped so a
// brace inside a message does not end the function early.
export function lift(name) {
  const re = new RegExp('(?:^|\\n)((?:async\\s+)?function\\s+' + name + '\\s*\\()');
  const m = re.exec(src);
  if (!m) throw new Error('not found in app.js: ' + name);
  let d = 0, j = m.index + m[0].length - 1;
  for (; j < src.length; j++) { if (src[j] === '(') d++; else if (src[j] === ')') { d--; if (!d) break; } }
  const i = src.indexOf('{', j);
  let depth = 0, q = null;
  for (let k = i; k < src.length; k++) {
    const c = src[k], n = src[k + 1];
    if (q) { if (c === '\\') { k++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && n === '/') { k = src.indexOf('\n', k); continue; }
    if (c === '/' && n === '*') { k = src.indexOf('*/', k) + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) return src.slice(m.index, k + 1).trim(); }
  }
  throw new Error('unbalanced: ' + name);
}

// One-line `const NAME = ...;`
export function liftConst(name) {
  const m = new RegExp('\\nconst ' + name + '\\s*=[^\\n]*;').exec(src);
  if (!m) throw new Error('const not found in app.js: ' + name);
  return m[0].trim();
}
